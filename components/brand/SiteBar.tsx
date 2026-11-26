import Link from "next/link";
import { Trophy } from "lucide-react";

/**
 * Slim top bar shared by the public pages (Explore, tournament, match) so the
 * app has one recognisable header everywhere.
 */
export default function SiteBar({
  active,
}: {
  active?: "explore" | "about";
}) {
  const link = (current: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-medium transition hover:text-white ${
      current ? "bg-white/10 text-white" : "text-slate-300"
    }`;

  return (
    <div className="border-b border-white/10 bg-[#070B14]">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/explore" className="flex items-center gap-2 font-black tracking-tight text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DDF932] text-[#070B14]">
            <Trophy className="h-[18px] w-[18px]" />
          </span>
          Group Stage
        </Link>

        <nav className="flex items-center gap-1">
          <Link href="/explore" className={link(active === "explore")}>
            Explore
          </Link>
          <Link href="/about" className={link(active === "about")}>
            About
          </Link>
          <Link
            href="/"
            className="ml-1 rounded-full bg-[#DDF932] px-4 py-1.5 text-sm font-bold text-[#070B14] transition hover:bg-[#e4fa4f]"
          >
            Organise
          </Link>
        </nav>
      </div>
    </div>
  );
}
