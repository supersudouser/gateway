import type { Metadata } from "next";
import Link from "next/link";

import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-2xl shadow-black/40">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
          Occludra Cloud
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Sign in</h1>
        <p className="mt-1 text-sm text-slate-400">
          Access your organizations, projects, and security configuration.
        </p>
      </div>

      <LoginForm />

      <p className="mt-6 text-center text-sm text-slate-400">
        No account?{" "}
        <Link className="font-medium text-cyan-400 hover:text-cyan-300" href="/signup">
          Create one
        </Link>
      </p>
    </div>
  );
}
