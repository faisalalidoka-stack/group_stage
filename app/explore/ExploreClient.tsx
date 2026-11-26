"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, Search, Trophy, Users } from "lucide-react";

import SiteBar from "@/components/brand/SiteBar";
import { supabase } from "@/lib/supabase";

type Row = Record<string, unknown>;
type Status = "live" | "upcoming" | "finished";

type Card = {
  id: string;
  slug: string;
  name: string;
  venue: string | null;
  startsOn: string | null;
  endsOn: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  teams: number;
  played: number;
  total: number;
  status: Status;
};

const FILTERS: { id: "all" | Status; label: string }[] = [
  { id: "all", label: "All" },
  { id: "live", label: "Live now" },
  { id: "upcoming", label: "Upcoming" },
  { id: "finished", label: "Finished" },
];

const str = (v: unknown) => (typeof v === "string" ? v : null);

function gradient(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;

  return `linear-gradient(135deg, hsl(${h} 70% 38%), hsl(${(h + 50) % 360} 60% 14%))`;
}

function dateText(start: string | null, end: string | null) {
  if (!start) return "";

  const f = (v: string) =>
    new Date(`${v}T00:00:00`).toLocaleDateString("en-UG", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  return end && end !== start ? `${f(start)} – ${f(end)}` : f(start);
}

export default function ExploreClient() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | Status>("all");

  useEffect(() => {
    let active = true;

    async function load() {
      const { data, error: err } = await supabase
        .from("tournaments")
        .select("id, public_slug, name, venue, starts_on, ends_on, logo_url, cover_url, published_at")
        .eq("visibility", "PUBLISHED")
        .eq("listed", true)
        .order("published_at", { ascending: false })
        .limit(48);

      if (!active) return;

      // For example phase10.sql not applied yet: show the empty state, not a crash.
      if (err) {
        setError(true);
        setCards([]);
        return;
      }

      const rows = (data ?? []) as Row[];
      const ids = rows.map((r) => String(r.id));

      const [teamsRes, matchesRes] = ids.length
        ? await Promise.all([
            supabase.from("teams").select("tournament_id").in("tournament_id", ids),
            supabase.from("matches").select("tournament_id, status").in("tournament_id", ids),
          ])
        : [{ data: [] }, { data: [] }];

      if (!active) return;

      const teamCount = new Map<string, number>();
      for (const t of (teamsRes.data ?? []) as Row[]) {
        const id = String(t.tournament_id);
        teamCount.set(id, (teamCount.get(id) ?? 0) + 1);
      }

      const stats = new Map<string, { total: number; played: number; live: number }>();
      for (const m of (matchesRes.data ?? []) as Row[]) {
        const id = String(m.tournament_id);
        const s = stats.get(id) ?? { total: 0, played: 0, live: 0 };
        s.total += 1;
        if (m.status === "FINISHED") s.played += 1;
        if (m.status === "LIVE") s.live += 1;
        stats.set(id, s);
      }

      setCards(
        rows.map((r) => {
          const id = String(r.id);
          const s = stats.get(id) ?? { total: 0, played: 0, live: 0 };
          const status: Status =
            s.live > 0
              ? "live"
              : s.total > 0 && s.played === s.total
                ? "finished"
                : "upcoming";

          return {
            id,
            slug: String(r.public_slug),
            name: String(r.name ?? ""),
            venue: str(r.venue),
            startsOn: str(r.starts_on),
            endsOn: str(r.ends_on),
            logoUrl: str(r.logo_url),
            coverUrl: str(r.cover_url),
            teams: teamCount.get(id) ?? 0,
            played: s.played,
            total: s.total,
            status,
          };
        })
      );
    }

    void load();

    return () => {
      active = false;
    };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const order: Record<Status, number> = { live: 0, upcoming: 1, finished: 2 };

    return (cards ?? [])
      .filter((c) => (filter === "all" ? true : c.status === filter))
      .filter((c) => !q || `${c.name} ${c.venue ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => order[a.status] - order[b.status]);
  }, [cards, query, filter]);

  return (
    <main className="min-h-screen bg-[#070B14] text-white">
      <SiteBar active="explore" />

      <section className="relative overflow-hidden border-b border-white/10 bg-[#5B42FF]">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#4830E6] blur-2xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <h1 className="max-w-2xl text-4xl font-black leading-tight tracking-tight sm:text-5xl">
            Find a tournament to follow
          </h1>
          <p className="mt-4 max-w-xl text-lg text-white/85">
            Live scores, fixtures and standings from football tournaments run on Group Stage.
          </p>

          <div className="mt-7 flex max-w-xl items-center gap-3 rounded-full bg-white px-5 py-3 text-slate-900 shadow-lg">
            <Search className="h-5 w-5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or venue"
              className="w-full bg-transparent text-base outline-none placeholder:text-slate-400"
              aria-label="Search tournaments"
            />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8">
        <div className="mb-6 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                filter === f.id
                  ? "bg-[#DDF932] text-[#070B14]"
                  : "bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {cards === null && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-white/5" />
            ))}
          </div>
        )}

        {cards !== null && shown.length === 0 && (
          <div className="rounded-3xl border border-white/10 bg-[#0F1524] px-6 py-16 text-center">
            <Trophy className="mx-auto mb-4 h-12 w-12 text-slate-500" />
            <h2 className="text-xl font-bold">
              {cards.length === 0 ? "No tournaments listed yet" : "Nothing matches that search"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
              {error
                ? "The list could not be loaded right now. Please try again in a moment."
                : cards.length === 0
                  ? "Organisers choose whether to show their tournament here. If you run one, you can list it from the Share tab."
                  : "Try a different name, or clear the filter."}
            </p>
            {cards.length === 0 && (
              <Link
                href="/"
                className="mt-6 inline-block rounded-full bg-[#DDF932] px-6 py-3 text-sm font-bold text-[#070B14] hover:bg-[#e4fa4f]"
              >
                Run your own tournament
              </Link>
            )}
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <Link
              key={c.id}
              href={`/t/${c.slug}`}
              className="group overflow-hidden rounded-2xl border border-white/10 bg-[#0F1524] transition hover:-translate-y-0.5 hover:border-[#DDF932]/60"
            >
              <div
                className="relative flex h-36 items-end p-4"
                style={
                  c.coverUrl
                    ? {
                        backgroundImage: `linear-gradient(rgba(7,11,20,0.2), rgba(7,11,20,0.85)), url(${c.coverUrl})`,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                      }
                    : { background: gradient(c.name) }
                }
              >
                {c.status === "live" && (
                  <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-xs font-extrabold tracking-wider text-red-200 ring-1 ring-red-400/40">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> LIVE
                  </span>
                )}
                {c.status === "finished" && (
                  <span className="absolute right-3 top-3 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                    Finished
                  </span>
                )}
                {c.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white object-cover" />
                ) : (
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#DDF932] text-[#070B14]">
                    <Trophy className="h-6 w-6" />
                  </span>
                )}
              </div>

              <div className="p-5">
                <h3 className="text-lg font-bold leading-snug group-hover:text-[#DDF932]">{c.name}</h3>

                <div className="mt-3 space-y-1.5 text-sm text-slate-400">
                  {c.venue && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0" /> {c.venue}
                    </div>
                  )}
                  {c.startsOn && (
                    <div className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 shrink-0" /> {dateText(c.startsOn, c.endsOn)}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 shrink-0" />
                    {c.teams} {c.teams === 1 ? "team" : "teams"}
                    {c.total > 0 && ` · ${c.played}/${c.total} played`}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-4 pb-10 pt-4 text-xs text-slate-500">
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-6">
          <span>Group Stage. Create. Compete. Share.</span>
          <span className="flex gap-4">
            <Link href="/about" className="hover:text-white">
              About
            </Link>
            <Link href="/privacy" className="hover:text-white">
              Privacy notice
            </Link>
          </span>
        </div>
      </footer>
    </main>
  );
}
