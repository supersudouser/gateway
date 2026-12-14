"""POST /v1/chat/completions — the core proxy handler.

Request lifecycle:
1. Authenticate via gateway.yaml (self-hosted) or the cloud key store
2. Resolve the requested provider + model from headers or defaults
3. Enforce recursive loop protection (cloud mode only)
4. Enforce the project request budget (cloud mode only)
5. Validate the provider and resolve its API key from gateway.yaml
6. DLP: scan text messages via Presidio, block or redact per policy
7. Forward to upstream provider via LiteLLM
8. Emit one metadata-only audit event (cloud mode only)
"""

from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import litellm
import structlog
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse

from .. import dlp, providers
from ..audit_sink import build_audit_event
from ..auth import authenticate
from ..cloud_auth import CloudAuthUnavailable
from ..config import get_settings, get_provider_keys, get_dlp_policy
from ..log_utils import mask_key
from ..models import (
    ChatCompletionRequest,
    DLPBlockResponse,
    DLPViolation,
    Usage,
)
from ..project_config import ProjectConfigUnavailable, ensure_prompt_injection

log = structlog.get_logger()
router = APIRouter(prefix="/v1", tags=["proxy"])


@dataclass(frozen=True)
class _AuthInfo:
    name: str
    api_key_id: str | None
    project_id: str | None


def _generate_request_id() -> str:
    """Generate a unique opaque request ID (req_ + 16 hex chars)."""
    return f"req_{uuid.uuid4().hex[:16]}"


async def _authenticate_request(
    request: Request, raw_key: str, rlog: Any
) -> _AuthInfo | None:
    """Resolve the caller from YAML config or the cloud key store."""
    runtime = getattr(request.state, "cloud", None)

    if runtime is None:
        record = authenticate(raw_key)
        if record is None:
            return None
        return _AuthInfo(record.get("name", "unknown"), None, None)

    if not raw_key:
        return None

    try:
        cloud_key = await runtime.key_store.lookup(raw_key)
    except CloudAuthUnavailable:
        rlog.error("cloud_auth_unavailable")
        raise HTTPException(
            status_code=503,
            detail={
                "error": "auth_unavailable",
                "message": "Authentication is temporarily unavailable. Retry shortly.",
            },
        )

    if cloud_key is None:
        return None

    return _AuthInfo(cloud_key.name, cloud_key.api_key_id, cloud_key.project_id)


def _emit_audit(
    request: Request,
    *,
    project_id: str | None,
    request_id: str,
    api_key_id: str | None,
    provider: str | None,
    model: str | None,
    outcome: str,
    status_code: int,
    state: dict[str, Any],
    error_code: str | None = None,
    budget: Any | None = None,
    loop: Any | None = None,
) -> None:
    """Queue one metadata-only audit event. Never raises into the request path."""
    if project_id is None:
        return

    runtime = getattr(request.state, "cloud", None)
    if runtime is None or runtime.audit_sink is None:
        return

    loop_blocked = bool(
        loop is not None and getattr(loop, "applied", False) and not getattr(loop, "allowed", True)
    )

    try:
        if outcome == "redacted":
            dlp_action = "redact"
        elif outcome in {"blocked_pii", "blocked_prompt_injection"}:
            dlp_action = "block"
        else:
            dlp_action = None

        event = build_audit_event(
            project_id=project_id,
            request_id=request_id,
            api_key_id=api_key_id,
            provider=provider,
            model=model,
            outcome=outcome,
            status_code=status_code,
            pii_detected=state["pii_detected"],
            dlp_action=dlp_action,
            violation_count=len(state["violations"]),
            entity_types=[v.get("entity_type", "") for v in state["violations"]],
            latency_ms=state["latency_ms"],
            dlp_latency_ms=state["dlp_latency_ms"] or None,
            upstream_latency_ms=state["upstream_latency_ms"],
            error_code=error_code,
            budget_period=getattr(budget, "period", None),
            budget_limit=getattr(budget, "limit", None),
            budget_used=getattr(budget, "used", None),
            loop_fingerprint=getattr(loop, "fingerprint", None),
            loop_action=loop.action if loop_blocked else None,
            loop_repeat_count=loop.count if loop_blocked else None,
            loop_window_seconds=loop.window_seconds if loop_blocked else None,
            loop_cooldown_until=getattr(loop, "cooldown_until", None),
        )
        runtime.audit_sink.emit(event)
    except Exception:
        log.warning("audit_emit_failed", exc_info=True)


def _budget_headers(budget: Any | None) -> dict[str, str]:
    if budget is None:
        return {}
    if not budget.available:
        return {"x-occludra-budget": "unavailable"}
    if not budget.applied:
        return {}
    return {
        "x-occludra-budget": "ok",
        "x-occludra-budget-used": str(budget.used),
        "x-occludra-budget-limit": str(budget.limit),
    }


def _loop_headers(loop: Any | None) -> dict[str, str]:
    if loop is None:
        return {}
    if not getattr(loop, "available", True):
        return {"x-occludra-loop": "unavailable"}
    if getattr(loop, "applied", False) and not getattr(loop, "allowed", True):
        return {
            "x-occludra-loop": "cooldown" if loop.action == "cooldown" else "blocked",
            "x-occludra-loop-count": str(loop.count),
            "x-occludra-loop-limit": str(loop.threshold),
            "Retry-After": str(max(1, getattr(loop, "retry_after_seconds", 1))),
        }
    return {}


def _set_response_headers(request: Request, headers: dict[str, str]) -> None:
    """Merge response headers that must survive error responses."""
    current = getattr(request.state, "response_headers", None)
    merged = dict(current) if isinstance(current, dict) else {}
    merged.update(headers)
    request.state.response_headers = merged


def _retry_after_seconds(period_end: datetime | None) -> str:
    if period_end is None:
        return "1"
    remaining = (period_end - datetime.now(timezone.utc)).total_seconds()
    return str(max(1, int(remaining)))


@router.post("/chat/completions")
async def chat_completions(
    body: ChatCompletionRequest,
    request: Request,
):
    """Core proxy handler: authenticate, check budget, DLP-scan, and forward."""
    request_id = _generate_request_id()
    start = time.monotonic()
    settings = get_settings()

    client_ip = getattr(request.state, "client_ip", "unknown")
    rlog = log.bind(request_id=request_id, client_ip=client_ip)

    state: dict[str, Any] = {
        "pii_detected": False,
        "violations": [],
        "dlp_latency_ms": 0,
        "upstream_latency_ms": None,
        "latency_ms": None,
    }

    project_id: str | None = None
    api_key_id: str | None = None
    provider_name: str | None = None
    model_name: str | None = None

    def finish_state() -> None:
        state["latency_ms"] = int((time.monotonic() - start) * 1000)

    def emit(
        outcome: str,
        status_code: int,
        *,
        error_code: str | None = None,
        budget: Any | None = None,
        loop: Any | None = None,
    ) -> None:
        finish_state()
        _emit_audit(
            request,
            project_id=project_id,
            request_id=request_id,
            api_key_id=api_key_id,
            provider=provider_name,
            model=model_name,
            outcome=outcome,
            status_code=status_code,
            state=state,
            error_code=error_code,
            budget=budget,
            loop=loop,
        )

    # ── 0. Validate request ──────────────────────────────────────────────────
    if not body.messages:
        raise HTTPException(status_code=400, detail={"error": "invalid_request", "message": "messages array must not be empty."})

    last_msg = body.messages[-1]
    last_content = last_msg.content
    if isinstance(last_content, str):
        last_empty = last_content.strip() == ""
    elif isinstance(last_content, list):
        last_empty = len(last_content) == 0
    else:
        last_empty = last_content is None

    if last_empty:
        raise HTTPException(status_code=400, detail={"error": "invalid_request", "message": "Last message content cannot be empty."})

    # ── 1. Auth ──────────────────────────────────────────────────────────────
    raw_key = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()

    auth_info = await _authenticate_request(request, raw_key, rlog)
    if auth_info is None:
        raise HTTPException(status_code=403, detail="Invalid or missing API key")

    project_id = auth_info.project_id
    api_key_id = auth_info.api_key_id
    log_key = mask_key(raw_key) if raw_key else "open-mode"
    rlog = rlog.bind(auth=auth_info.name)

    # ── 2. Requested provider/model (validated in step 5) ────────────────────
    # Resolved before loop/budget so audit events still record the provider and
    # model the caller asked for.
    requested_model = request.headers.get("x-model") or body.model
    model_name = requested_model or settings.default_model
    provider_name = request.headers.get("x-provider") or settings.default_provider
    body.model = model_name

    runtime = getattr(request.state, "cloud", None)
    response_headers: dict[str, str] = {}
    budget = None

    # ── 3. Recursive loop protection (cloud mode only) ───────────────────────
    # Runs before budget/DLP/upstream: a runaway loop is stopped before it
    # consumes quota or provider cost, and loop-blocked requests are not
    # "admitted", so they never increment the budget counter.
    if runtime is not None and project_id is not None:
        loop = await runtime.loop_service.check(
            project_id=project_id,
            api_key_id=api_key_id,
            provider=provider_name,
            model=model_name,
            messages=body.messages,
            tools=body.tools if body.tools else body.functions,
        )
        loop_headers = _loop_headers(loop)
        if loop_headers:
            response_headers.update(loop_headers)
            _set_response_headers(request, loop_headers)

        if loop.applied and not loop.allowed:
            headers = {"x-request-id": request_id, **loop_headers}
            _set_response_headers(request, headers)
            emit("blocked_loop", 429, error_code="loop_detected", loop=loop)
            rlog.warning(
                "loop_detected",
                action=loop.action,
                repeats=loop.count,
                threshold=loop.threshold,
                window_seconds=loop.window_seconds,
            )
            raise HTTPException(
                status_code=429,
                detail={
                    "error": "loop_detected",
                    "message": "Repeated request blocked by loop protection.",
                    "action": loop.action,
                    "repeats": loop.count,
                    "threshold": loop.threshold,
                    "window_seconds": loop.window_seconds,
                    "retry_after_seconds": loop.retry_after_seconds,
                },
                headers=headers,
            )

    # ── 4. Request budget (cloud mode only) ──────────────────────────────────
    # Admission happens after auth and loop protection but before provider
    # work, DLP, and upstream: every authenticated request consumes one slot,
    # including ones later blocked by DLP, so quota cannot be bypassed with
    # blocked traffic.
    if runtime is not None and project_id is not None:
        budget = await runtime.budget_service.check(project_id)

        if budget.applied and not budget.allowed:
            budget_headers = {
                "x-occludra-budget": "exceeded",
                "x-occludra-budget-used": str(budget.used),
                "x-occludra-budget-limit": str(budget.limit),
                "Retry-After": _retry_after_seconds(budget.period_end),
            }
            headers = {"x-request-id": request_id, **response_headers, **budget_headers}
            emit("blocked_budget", 429, error_code="budget_exhausted", budget=budget)
            rlog.warning(
                "budget_exhausted",
                period=budget.period,
                limit=budget.limit,
                used=budget.used,
            )
            _set_response_headers(request, headers)
            raise HTTPException(
                status_code=429,
                detail={
                    "error": "budget_exhausted",
                    "message": "Project request budget exhausted. Retry after the period resets.",
                    "period": budget.period,
                    "limit": budget.limit,
                    "used": budget.used,
                    "reset_at": budget.period_end.isoformat() if budget.period_end else None,
                },
                headers=headers,
            )

        budget_headers = _budget_headers(budget)
        if budget_headers:
            response_headers.update(budget_headers)
            _set_response_headers(request, budget_headers)

    # ── 5. Provider validation and credentials ───────────────────────────────
    provider_spec = providers.get_provider(provider_name)
    if not provider_spec:
        emit("error", 400, error_code="unsupported_provider")
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported provider: '{provider_name}'. Available: {', '.join(providers.list_providers())}",
        )

    if runtime is not None:
        # Cloud mode: the control plane owns tenant credentials. Never fall back
        # to the shared gateway.yaml keys, so one tenant cannot fund another.
        if runtime.project_config is None:
            rlog.error("project_config_unavailable", reason="not_configured")
            emit("error", 503, error_code="config_unavailable")
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "config_unavailable",
                    "message": "Project configuration is unavailable. Contact your administrator.",
                },
            )

        try:
            credential = await runtime.project_config.credential(
                project_id, provider_name
            )
        except ProjectConfigUnavailable:
            rlog.error("project_config_unavailable", reason="credential_lookup")
            emit("error", 503, error_code="config_unavailable")
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "config_unavailable",
                    "message": "Project configuration is temporarily unavailable. Retry shortly.",
                },
            )

        if credential is None:
            emit("error", 402, error_code="no_credentials")
            raise HTTPException(
                status_code=402,
                detail={
                    "error": "no_credentials",
                    "message": f"No active credentials configured for provider '{provider_name}'. "
                    f"Add one in the dashboard under project settings.",
                },
            )

        api_key = credential.api_key

        # A project default model applies only when the caller did not ask for one.
        if credential.default_model and not requested_model:
            model_name = credential.default_model
            body.model = model_name
    else:
        api_key = get_provider_keys().get(provider_name)

    if not api_key:
        emit("error", 402, error_code="no_credentials")
        raise HTTPException(
            status_code=402,
            detail={
                "error": "no_credentials",
                "message": f"No API key configured for provider '{provider_name}'. "
                f"Add it to gateway.yaml under providers.{provider_name}.api_key",
            },
        )

    rlog.info("provider_resolved", provider=provider_name, model=model_name)

    # ── 6. DLP policy enforcement ────────────────────────────────────────────
    db_policy = None
    if runtime is not None and runtime.project_config is not None:
        try:
            db_policy = await runtime.project_config.dlp_policy(project_id)
        except ProjectConfigUnavailable:
            rlog.error("project_config_unavailable", reason="policy_lookup")
            emit("error", 503, error_code="config_unavailable")
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "config_unavailable",
                    "message": "Project configuration is temporarily unavailable. Retry shortly.",
                },
            )

    if db_policy is not None:
        pii_action = db_policy.action.lower()
        score_threshold = min(1.0, max(0.0, float(db_policy.confidence_threshold)))
        entities = list(db_policy.entities) or None
    else:
        dlp_config = get_dlp_policy()
        pii_action = dlp_config.get("action", "redact").lower()
        score_threshold = dlp_config.get("confidence_threshold", 0.4)
        entities = dlp_config.get("entities") or None

    # Prompt injection is always enforced, even if a stored policy omits it.
    entities = ensure_prompt_injection(entities)

    violations_list: list[dict[str, Any]] = []
    redacted_user_prompt: str | None = None

    http_client = request.state.http_client

    should_anonymize = pii_action == "redact"

    dlp_start = time.monotonic()
    try:
        dlp_result = await dlp.process_messages(
            http_client,
            body.messages,
            entities=entities,
            score_threshold=score_threshold,
            anonymize=should_anonymize,
        )
    except dlp.PresidioError:
        rlog.error("presidio_unavailable", exc_info=True)
        emit("blocked_dlp_unavailable", 500, error_code="dlp_unavailable")
        raise HTTPException(
            status_code=500,
            detail={
                "error": "security_processing_error",
                "message": "PII safety scan is temporarily unavailable. "
                "Request blocked to protect your data. Please retry shortly.",
            },
        )

    state["dlp_latency_ms"] = int((time.monotonic() - dlp_start) * 1000)
    rlog.info("dlp_scan_complete", dlp_latency_ms=state["dlp_latency_ms"])

    # Text violations
    raw_violations = dlp_result.violations
    if raw_violations:
        state["pii_detected"] = True
        violations_list = [v.model_dump() for v in raw_violations]
        state["violations"] = violations_list

        has_injection = any(v.entity_type == "PROMPT_INJECTION" for v in raw_violations)
        effective_action = "block" if has_injection else pii_action

        if effective_action == "block":
            block_msg = (
                "Request blocked: prompt injection / jailbreak attempt detected"
                if has_injection
                else "Request blocked: PII detected in prompt"
            )
            emit(
                "blocked_prompt_injection" if has_injection else "blocked_pii",
                400,
                error_code="prompt_injection_detected" if has_injection else "pii_detected",
            )
            return JSONResponse(
                status_code=400,
                content=DLPBlockResponse(
                    request_id=request_id,
                    message=block_msg,
                    violations=[
                        DLPViolation(entity_type=v.entity_type, start=v.start, end=v.end, score=v.score)
                        for v in raw_violations
                    ],
                ).model_dump(),
                headers={"x-request-id": request_id, **response_headers},
            )

        if pii_action == "redact" and dlp_result.redacted_messages:
            rlog.info("dlp_redacting", violations=len(raw_violations))
            body.messages = dlp_result.redacted_messages
            for rm in reversed(body.messages):
                if rm.role == "user" and isinstance(rm.content, str):
                    redacted_user_prompt = rm.content
                    break

    success_outcome = "redacted" if redacted_user_prompt is not None else "allowed"

    # ── 7. Forward to upstream via LiteLLM ───────────────────────────────────
    upstream_body = body.model_dump(exclude_none=True)
    upstream_start = time.monotonic()

    # ── 6a. Streaming path ────────────────────────────────────────────────
    if body.stream:
        try:
            stream_response = await providers.forward_chat_completion_stream(
                provider_spec, api_key, dict(upstream_body),
            )
        except litellm.exceptions.Timeout:
            rlog.error("upstream_timeout", provider=provider_name, exc_info=True)
            emit("error", 504, error_code="upstream_timeout")
            raise HTTPException(status_code=504, detail="The AI provider took too long to respond. Please try again.")
        except litellm.exceptions.AuthenticationError:
            rlog.error("upstream_auth_error", provider=provider_name, exc_info=True)
            emit("error", 502, error_code="upstream_auth_error")
            raise HTTPException(status_code=502, detail="Your API key was rejected by the provider. Check gateway.yaml.")
        except litellm.exceptions.BadRequestError as exc:
            rlog.error("upstream_bad_request", provider=provider_name, detail=str(exc)[:300])
            emit("error", 400, error_code="upstream_bad_request")
            raise HTTPException(status_code=400, detail={"error": "upstream_bad_request", "message": str(exc)[:500]})
        except Exception:
            rlog.exception("upstream_unexpected_error")
            emit("error", 502, error_code="upstream_error")
            raise HTTPException(status_code=502, detail={"error": "upstream_error", "message": f"Could not complete request to '{provider_name}'. Please retry."})

        async def _sse_generator():
            try:
                async for chunk in stream_response:
                    chunk_dict = chunk.model_dump() if hasattr(chunk, "model_dump") else dict(chunk)
                    chunk_dict["model"] = model_name
                    yield f"data: {json.dumps(chunk_dict)}\n\n"
                yield "data: [DONE]\n\n"
            except Exception:
                rlog.exception("stream_chunk_error", provider=provider_name)
                yield f"data: {json.dumps({'error': {'message': 'Stream interrupted', 'type': 'server_error'}})}\n\n"
                yield "data: [DONE]\n\n"
            finally:
                state["upstream_latency_ms"] = int((time.monotonic() - upstream_start) * 1000)
                emit(success_outcome, 200)
                _now = time.monotonic()
                rlog.info(
                    "stream_completed",
                    status_code=200,
                    provider=provider_name,
                    model=model_name,
                    latency_ms=int((_now - start) * 1000),
                    dlp_latency_ms=state["dlp_latency_ms"],
                    pii_detected=state["pii_detected"],
                    is_streaming=True,
                )

        return StreamingResponse(
            _sse_generator(),
            media_type="text/event-stream",
            headers={
                "x-request-id": request_id,
                "x-aisg-latency": str(int((time.monotonic() - start) * 1000)),
                "x-dlp-latency": str(state["dlp_latency_ms"]),
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
                **response_headers,
            },
        )

    # ── 6b. Non-streaming path ────────────────────────────────────────────
    try:
        response: litellm.ModelResponse = await providers.forward_chat_completion(
            provider_spec, api_key, upstream_body,
        )
    except litellm.exceptions.Timeout:
        rlog.error("upstream_timeout", provider=provider_name, exc_info=True)
        emit("error", 504, error_code="upstream_timeout")
        raise HTTPException(status_code=504, detail="The AI provider took too long to respond. Please try again.")
    except litellm.exceptions.AuthenticationError:
        rlog.error("upstream_auth_error", provider=provider_name, exc_info=True)
        emit("error", 502, error_code="upstream_auth_error")
        raise HTTPException(status_code=502, detail="Your API key was rejected by the provider. Check gateway.yaml.")
    except litellm.exceptions.BadRequestError as exc:
        rlog.error("upstream_bad_request", provider=provider_name, detail=str(exc)[:300])
        emit("error", 400, error_code="upstream_bad_request")
        raise HTTPException(status_code=400, detail={"error": "upstream_bad_request", "message": str(exc)[:500]})
    except litellm.exceptions.RateLimitError:
        rlog.error("upstream_rate_limit", provider=provider_name)
        emit("error", 429, error_code="upstream_rate_limit")
        raise HTTPException(
            status_code=429,
            detail={"error": "rate_limit", "message": f"Provider '{provider_name}' rate-limited this request. Retry shortly."},
        )
    except Exception:
        rlog.exception("upstream_unexpected_error")
        emit("error", 502, error_code="upstream_error")
        raise HTTPException(
            status_code=502,
            detail={"error": "upstream_error", "message": f"Could not complete request to '{provider_name}'. Please retry."},
        )

    state["upstream_latency_ms"] = int((time.monotonic() - upstream_start) * 1000)
    elapsed_ms = int((time.monotonic() - start) * 1000)

    usage_info = response.usage
    usage = Usage(
        prompt_tokens=usage_info.prompt_tokens or 0,
        completion_tokens=usage_info.completion_tokens or 0,
        total_tokens=usage_info.total_tokens or 0,
    )

    hub_latency_ms = max(elapsed_ms - state["upstream_latency_ms"], 0)

    emit(success_outcome, 200)

    rlog.info(
        "request_completed",
        status_code=200,
        provider=provider_name,
        model=model_name,
        tokens=usage.total_tokens,
        latency_ms=elapsed_ms,
        hub_latency_ms=hub_latency_ms,
        dlp_latency_ms=state["dlp_latency_ms"],
        pii_detected=state["pii_detected"],
        api_key_id=log_key,
    )

    # ── 8. Response ──────────────────────────────────────────────────────────
    data = response.model_dump()
    data["model"] = model_name
    data["x_request_id"] = request_id

    aisg_meta: dict[str, Any] = {
        "provider_selected": provider_name,
        "latency_ms": hub_latency_ms,
        "dlp_latency_ms": state["dlp_latency_ms"],
        "pii_detected": state["pii_detected"],
        "upstream_latency_ms": state["upstream_latency_ms"],
    }
    if violations_list:
        aisg_meta["dlp_action"] = "redact" if redacted_user_prompt else "detect"
        aisg_meta["violations_count"] = len(violations_list)
        aisg_meta["entity_types_detected"] = sorted({v["entity_type"] for v in violations_list})
    data["aisg_metadata"] = aisg_meta

    resp_headers = {
        "x-request-id": request_id,
        "x-aisg-latency": str(hub_latency_ms),
        "x-dlp-latency": str(state["dlp_latency_ms"]),
        **response_headers,
    }
    return JSONResponse(content=data, headers=resp_headers)
