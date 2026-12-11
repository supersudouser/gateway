import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";

import { requireUser } from "@/lib/session";

import { signOutAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Overview",
    template: "%s · Occludra Cloud",
  },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/overview" className="text-sm font-semibold tracking-tight text-white">
              Occludra <span className="text-cyan-400">Cloud</span>
            </Link>
            <nav className="flex items-center gap-4 text-sm text-slate-400">
              <Link href="/overview" className="transition hover:text-slate-100">
                Overview
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">{user.email}</span>
            <form action={signOutAction}>
              <button
                type="submit"
                className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
