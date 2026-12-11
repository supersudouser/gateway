import type { Metadata } from "next";
import Link from "next/link";

import { SignupForm } from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-2xl shadow-black/40">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
          Occludra Cloud
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Create your account</h1>
        <p className="mt-1 text-sm text-slate-400">
          Start by creating an account, then set up your first organization.
        </p>
      </div>

      <SignupForm />

      <p className="mt-6 text-center text-sm text-slate-400">
        Already have an account?{" "}
        <Link className="font-medium text-cyan-400 hover:text-cyan-300" href="/login">
          Sign in
        </Link>
      </p>
    </div>
  );
}
