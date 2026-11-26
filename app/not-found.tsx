import Link from "next/link";
import { Trophy } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#070B14] px-4 text-white">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0F1524] p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#DDF932] text-[#070B14]">
          <Trophy className="h-7 w-7" />
        </span>

        <h1 className="mt-5 text-3xl font-black tracking-tight">Page not found</h1>
        <p className="mt-2 text-sm text-slate-400">
          The link may be wrong, or the tournament may not be published yet.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/explore"
            className="rounded-full bg-[#DDF932] px-5 py-2.5 text-sm font-bold text-[#070B14] hover:bg-[#e4fa4f]"
          >
            Explore tournaments
          </Link>
          <Link
            href="/"
            className="rounded-full border border-white/15 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/5"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
