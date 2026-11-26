"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Trophy } from "lucide-react";

import "./screen.css";

import { calculateStandings } from "@/lib/algorithms";
import { isKnockoutMatch, matchWinnerId, penaltiesText } from "@/lib/knockout";
import { qrSvgDataUrl } from "@/lib/qr";
import { getSiteUrl } from "@/lib/site";
import {
  usePublicTournament,
  type FullMatch,
  type PublicTournamentData,
} from "@/lib/usePublicTournament";
import type { Team } from "@/types";

/* ---------- small helpers ---------- */

const SLIDE_NAMES = [
  "champions",
  "live",
  "bracket",
  "standings",
  "results",
  "upcoming",
  "scorers",
  "news",
] as const;
type SlideName = (typeof SLIDE_NAMES)[number];

type Slide = { id: string; name: SlideName; node: ReactNode };

function initials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function Badge({ team }: { team: Team }) {
  if (team.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={team.logoUrl} alt="" className="scr-badge" />;
  }

  return (
    <span className="scr-badge" style={{ background: team.primaryColor || "#5B42FF" }}>
      {initials(team.name)}
    </span>
  );
}

function when(iso: string | null) {
  if (!iso) return "TBC";

  return new Intl.DateTimeFormat("en-UG", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

const byTime = (a: FullMatch, b: FullMatch) => {
  const ta = a.scheduledAt ? Date.parse(a.scheduledAt) : Number.POSITIVE_INFINITY;
  const tb = b.scheduledAt ? Date.parse(b.scheduledAt) : Number.POSITIVE_INFINITY;

  return ta - tb || a.roundNumber - b.roundNumber;
};

function stageText(m: FullMatch) {
  switch (m.stage) {
    case "SEMI_FINAL":
      return "Semi-final";
    case "THIRD_PLACE":
      return "Third place";
    case "FINAL":
      return "Final";
    default:
      return `Round ${m.roundNumber}`;
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/* ---------- slide contents ---------- */

function MatchCard({ m }: { m: FullMatch }) {
  const done = m.status === "FINISHED";
  const live = m.status === "LIVE";

  return (
    <div className="scr-match">
      <div className="meta">
        <span>{stageText(m)}</span>
        <span>{live ? "Live" : done ? "Full time" : m.location || ""}</span>
      </div>
      <div className="scr-row">
        <div className="scr-side home">
          <span className="n">{m.homeTeam.name}</span>
          <Badge team={m.homeTeam} />
        </div>
        {done || live ? (
          <div className="scr-score">
            {m.homeScore} - {m.awayScore}
          </div>
        ) : (
          <div className="scr-score vs">{when(m.scheduledAt)}</div>
        )}
        <div className="scr-side">
          <Badge team={m.awayTeam} />
          <span className="n">{m.awayTeam.name}</span>
        </div>
      </div>
    </div>
  );
}

function scorersFor(data: PublicTournamentData, m: FullMatch) {
  const playerById = new Map(data.players.map((p) => [p.id, p]));
  const home: string[] = [];
  const away: string[] = [];

  for (const g of data.goals
    .filter((x) => x.matchId === m.id)
    .sort((a, b) => a.minute - b.minute)) {
    const p = playerById.get(g.playerId);
    if (!p) continue;

    let isHome = p.teamId === m.homeTeamId;
    // An own goal counts for the other side.
    if (g.ownGoal) isHome = !isHome;

    (isHome ? home : away).push(`${p.name} ${g.minute}'${g.ownGoal ? " (OG)" : ""}`);
  }

  return { home, away };
}

function buildSlides(data: PublicTournamentData): Slide[] {
  const slides: Slide[] = [];
  const { matches, teams } = data;

  const live = matches.filter((m) => m.status === "LIVE");
  const finished = matches.filter((m) => m.status === "FINISHED");
  const upcoming = matches.filter((m) => m.status === "SCHEDULED").sort(byTime);
  const ko = matches.filter(isKnockoutMatch);

  // Champions
  const final = matches.find((m) => m.stage === "FINAL");
  const winnerId = final ? matchWinnerId(final) : null;
  const champion = winnerId ? teams.find((t) => t.id === winnerId) : null;

  if (champion) {
    slides.push({
      id: "champions",
      name: "champions",
      node: (
        <div className="scr-center">
          <Trophy size="4em" color="#DDF932" />
          <p style={{ textTransform: "uppercase", letterSpacing: "0.2em", fontWeight: 800 }}>
            Champions
          </p>
          <h2 style={{ fontSize: "4em", display: "flex", alignItems: "center", gap: "0.4em" }}>
            <Badge team={champion} /> {champion.name}
          </h2>
        </div>
      ),
    });
  }

  // Live now
  if (live.length) {
    slides.push({
      id: "live",
      name: "live",
      node: (
        <>
          <div className="scr-h">Live now</div>
          <div className="scr-list" style={{ gap: "0.9em" }}>
            {live.slice(0, 3).map((m) => {
              const s = scorersFor(data, m);

              return (
                <div key={m.id} className="scr-live-card">
                  <div className="scr-row">
                    <div className="scr-side home">
                      <span className="n">{m.homeTeam.name}</span>
                      <Badge team={m.homeTeam} />
                    </div>
                    <div className="scr-score">
                      {m.homeScore} - {m.awayScore}
                    </div>
                    <div className="scr-side">
                      <Badge team={m.awayTeam} />
                      <span className="n">{m.awayTeam.name}</span>
                    </div>
                  </div>
                  {(s.home.length > 0 || s.away.length > 0) && (
                    <div className="scr-scorers">
                      <div className="home">{s.home.join("  ·  ")}</div>
                      <div>{s.away.join("  ·  ")}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ),
    });
  }

  // Knockout bracket
  if (ko.length) {
    const col = (title: string, list: FullMatch[], final = false) =>
      list.length ? (
        <div className="scr-col" key={title}>
          <h3>{title}</h3>
          {list.map((m) => {
            const w = matchWinnerId(m);
            const pens = penaltiesText(m);
            const row = (team: Team, score: number) => (
              <div className={`t${w === team.id ? " win" : ""}`}>
                <span className="l">
                  <Badge team={team} />
                  <span className="n">{team.name}</span>
                </span>
                <b>{m.status === "SCHEDULED" ? "–" : score}</b>
              </div>
            );

            return (
              <div key={m.id} className={`scr-ko${final ? " final" : ""}`}>
                {row(m.homeTeam, m.homeScore)}
                {row(m.awayTeam, m.awayScore)}
                {pens && <div className="pen">{pens}</div>}
              </div>
            );
          })}
        </div>
      ) : null;

    const semis = ko
      .filter((m) => m.stage === "SEMI_FINAL")
      .sort((a, b) => (a.bracketSlot ?? 0) - (b.bracketSlot ?? 0));
    const fin = ko.filter((m) => m.stage === "FINAL");
    const third = ko.filter((m) => m.stage === "THIRD_PLACE");
    const cols = [col("Semi-finals", semis), col("Final", fin, true), col("Third place", third)].filter(
      Boolean
    );

    slides.push({
      id: "bracket",
      name: "bracket",
      node: (
        <>
          <div className="scr-h">Knockout stage</div>
          <div className="scr-bracket" style={{ gridTemplateColumns: `repeat(${cols.length}, 1fr)` }}>
            {cols}
          </div>
        </>
      ),
    });
  }

  // Standings (group matches), 8 rows per slide
  if (teams.length) {
    const table = calculateStandings(teams, matches);
    const pages = chunk(table, 8);

    pages.forEach((rows, page) => {
      slides.push({
        id: `standings-${page}`,
        name: "standings",
        node: (
          <>
            <div className="scr-h">
              Standings
              {pages.length > 1 && (
                <small>
                  {page + 1} / {pages.length}
                </small>
              )}
            </div>
            <table className="scr-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th className="l">Team</th>
                  <th>P</th>
                  <th>W</th>
                  <th>D</th>
                  <th>L</th>
                  <th>GD</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t, i) => {
                  const pos = page * 8 + i + 1;

                  return (
                    <tr key={t.id} className={pos <= 2 ? "top" : ""}>
                      <td>{pos}</td>
                      <td className="l">
                        <div className="scr-team">
                          <Badge team={t} />
                          {t.name}
                        </div>
                      </td>
                      <td>{t.played}</td>
                      <td>{t.won}</td>
                      <td>{t.drawn}</td>
                      <td>{t.lost}</td>
                      <td>{t.goalDiff > 0 ? `+${t.goalDiff}` : t.goalDiff}</td>
                      <td>{t.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ),
      });
    });
  }

  // Latest results
  if (finished.length) {
    const latest = [...finished].sort((a, b) => byTime(b, a)).slice(0, 8);

    slides.push({
      id: "results",
      name: "results",
      node: (
        <>
          <div className="scr-h">Latest results</div>
          <div className="scr-list two">
            {latest.map((m) => (
              <MatchCard key={m.id} m={m} />
            ))}
          </div>
        </>
      ),
    });
  }

  // Up next
  if (upcoming.length) {
    slides.push({
      id: "upcoming",
      name: "upcoming",
      node: (
        <>
          <div className="scr-h">Up next</div>
          <div className="scr-list two">
            {upcoming.slice(0, 8).map((m) => (
              <MatchCard key={m.id} m={m} />
            ))}
          </div>
        </>
      ),
    });
  }

  // Top scorers
  const playerById = new Map(data.players.map((p) => [p.id, p]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const counts = new Map<string, number>();
  for (const g of data.goals) {
    if (g.ownGoal) continue;
    counts.set(g.playerId, (counts.get(g.playerId) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .map(([id, n]) => ({ p: playerById.get(id), n }))
    .filter((x): x is { p: NonNullable<typeof x.p>; n: number } => !!x.p)
    .sort((a, b) => b.n - a.n || a.p.name.localeCompare(b.p.name))
    .slice(0, 8);

  if (top.length) {
    slides.push({
      id: "scorers",
      name: "scorers",
      node: (
        <>
          <div className="scr-h">Top scorers</div>
          <div className="scr-bars">
            {top.map(({ p, n }, i) => {
              const team = teamById.get(p.teamId);

              return (
                <div key={p.id} className="scr-bar">
                  <span className="rank">{i + 1}</span>
                  <span className="who">
                    {p.name}
                    {team && <small>{team.name}</small>}
                  </span>
                  <span className="cnt">{n}</span>
                </div>
              );
            })}
          </div>
        </>
      ),
    });
  }

  // News
  if (data.news.length) {
    slides.push({
      id: "news",
      name: "news",
      node: (
        <>
          <div className="scr-h">Announcements</div>
          <div className="scr-news">
            {data.news.slice(0, 3).map((n) => (
              <div key={n.id} className="scr-note">
                {n.pinned && <div className="pin">Pinned</div>}
                {n.title && <h3>{n.title}</h3>}
                <p>{n.body}</p>
              </div>
            ))}
          </div>
        </>
      ),
    });
  }

  return slides;
}

/* ---------- the screen ---------- */

export default function ScreenClient({ slug }: { slug: string }) {
  const params = useSearchParams();
  const { data, loading, error } = usePublicTournament(slug);

  const interval = Math.min(60, Math.max(5, Number(params.get("interval")) || 12));
  const slidesParam = params.get("slides") ?? "";

  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [paused, setPaused] = useState(params.get("pause") === "1");
  const [idle, setIdle] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [qr, setQr] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const slides = useMemo(() => {
    if (!data) return [];

    const only = slidesParam
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is SlideName => (SLIDE_NAMES as readonly string[]).includes(s));
    const all = buildSlides(data);

    return only.length ? all.filter((s) => only.includes(s.name)) : all;
  }, [data, slidesParam]);

  const count = slides.length;
  const current = count ? index % count : 0;

  // Advance on a timer; restarts whenever the slide changes or play resumes.
  useEffect(() => {
    if (paused || count < 2) return;

    const timer = setTimeout(() => {
      setIndex((i) => (i + 1) % count);
      setCycle((c) => c + 1);
    }, interval * 1000);

    return () => clearTimeout(timer);
  }, [paused, count, interval, current, cycle]);

  // Clock
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);

    return () => clearInterval(t);
  }, []);

  // QR code for the public page
  useEffect(() => {
    let active = true;

    void qrSvgDataUrl(`${getSiteUrl()}/t/${slug}`, 0).then((img) => {
      if (active) setQr(img);
    });

    return () => {
      active = false;
    };
  }, [slug]);

  // Hide the cursor and the hint when nobody is touching the screen.
  useEffect(() => {
    function wake() {
      setIdle(false);
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => setIdle(true), 4000);
    }

    wake();
    window.addEventListener("mousemove", wake);
    window.addEventListener("keydown", wake);
    window.addEventListener("touchstart", wake);

    return () => {
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("touchstart", wake);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  function go(delta: number) {
    if (!count) return;
    setIndex((i) => (i + delta + count) % count);
    setCycle((c) => c + 1);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.();
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key.toLowerCase() === "f") toggleFullscreen();
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  /* ----- states ----- */

  if (loading) {
    return (
      <div className="scr" ref={rootRef}>
        <div className="scr-center">
          <h2>Loading…</h2>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="scr">
        <div className="scr-center">
          <Trophy size="3em" color="#94a3b8" />
          <h2>Tournament unavailable</h2>
          <p>
            Check the link. A tournament has to be published before its venue screen will show.
          </p>
        </div>
      </div>
    );
  }

  const { tournament } = data;
  const hasLive = data.matches.some((m) => m.status === "LIVE");
  const dates = tournament.startsOn
    ? new Date(`${tournament.startsOn}T00:00:00`).toLocaleDateString("en-UG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  const sub = [tournament.venue, dates].filter(Boolean).join(" · ");
  const follow = `${getSiteUrl().replace(/^https?:\/\//, "")}/t/${slug}`;

  return (
    <div className={`scr${idle ? " idle" : ""}${paused ? " paused" : ""}`} ref={rootRef}>
      <header className="scr-head">
        <div className="scr-id">
          {tournament.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tournament.logoUrl} alt="" className="scr-logo" />
          ) : (
            <span className="scr-logo-ph">
              <Trophy size="1.6em" />
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <div className="scr-title">{tournament.name}</div>
            {sub && <div className="scr-sub">{sub}</div>}
          </div>
        </div>

        <div className="scr-right">
          {hasLive && (
            <span className="scr-live">
              <span className="scr-dot" /> LIVE
            </span>
          )}
          <span className="scr-clock">
            {now.toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit", hour12: false })}
          </span>
        </div>
      </header>

      <main className="scr-main">
        {count ? (
          <div className="scr-slide" key={`${slides[current].id}-${cycle}`}>
            {slides[current].node}
          </div>
        ) : (
          <div className="scr-center">
            <Trophy size="3em" color="#DDF932" />
            <h2>Fixtures and results will appear here</h2>
            <p>Scan the code to follow {tournament.name} on your phone.</p>
          </div>
        )}
      </main>

      <footer className="scr-foot">
        <div className="scr-prog" style={{ ["--dur" as string]: `${interval}s` }}>
          {slides.map((s, i) => (
            <span
              key={s.id}
              className={`scr-seg${i < current ? " done" : ""}${i === current && count > 1 ? " on" : ""}`}
              {...(i === current ? { "data-key": cycle } : {})}
            />
          ))}
        </div>

        <div className="scr-follow">
          <div>
            Follow live
            <b>{follow}</b>
          </div>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR code for the tournament page" className="scr-qr" />
          )}
        </div>
      </footer>

      <div className="scr-hint">
        <span>
          <kbd>Space</kbd> pause · <kbd>←</kbd> <kbd>→</kbd> change slide
        </span>
        <button onClick={() => setPaused((p) => !p)}>{paused ? "Play" : "Pause"}</button>
        <button onClick={toggleFullscreen}>Full screen</button>
      </div>
    </div>
  );
}
