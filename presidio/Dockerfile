FROM python:3.12-slim AS base

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        build-essential && \
    rm -rf /var/lib/apt/lists/*

RUN groupadd -r aisg && useradd -r -g aisg -s /sbin/nologin aisg

WORKDIR /app

# The spaCy stack is large (~400MB model); tolerate slow/flaky networks by
# raising pip's timeout and retry count instead of failing the whole build.
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_DEFAULT_TIMEOUT=180 \
    PIP_RETRIES=10

COPY requirements.txt .
# Split from the model download so a flaky ~400MB download does not force a
# full reinstall of the Python dependency layer. The pip cache is a BuildKit
# cache mount (not baked into the image) so retries after a network stall only
# fetch the wheels that are still missing.
RUN --mount=type=cache,id=s/56312d42-2156-4909-8eb3-07baa9e7fdfe-/root/.cache/pip,target=/root/.cache/pip \
    pip install -r requirements.txt

RUN --mount=type=cache,id=s/56312d42-2156-4909-8eb3-07baa9e7fdfe-/root/.cache/pip,target=/root/.cache/pip \
    python -m spacy download en_core_web_lg

COPY . .

RUN chown -R aisg:aisg /app

USER aisg

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD ["python", "-c", "import os, httpx; httpx.get('http://localhost:' + os.environ.get('PORT', '3000') + '/health').raise_for_status()"]

# Honor $PORT for managed hosts (Railway) while keeping 3000 for compose.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-3000}"]
