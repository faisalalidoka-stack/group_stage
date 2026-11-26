"use client";

import { useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import {
  Trophy,
  Users,
  Shirt,
  Swords,
  Radio,
  GraduationCap,
  School,
  Flag,
} from "lucide-react";

/* ---------- sample data (clearly example content) ---------- */

type Card = { d: string; t: string; l: string; b: string; bg: string };

const rowA: Card[] = [
  { d: "Example · groups + knockouts", t: "Block C Campus Cup", l: "7-a-side", b: "CUP", bg: "linear-gradient(135deg,#991B1B,#1E1B4B)" },
  { d: "Example · league format", t: "Inter-Faculty League", l: "11-a-side", b: "LGE", bg: "linear-gradient(135deg,#0284C7,#1E3A8A)" },
  { d: "Example · one-day cup", t: "Freshers Five-a-side", l: "5-a-side", b: "5v5", bg: "linear-gradient(135deg,#B91C1C,#450A0A)" },
  { d: "Example · knockout", t: "Alumni Charity Match", l: "11-a-side", b: "ALU", bg: "linear-gradient(135deg,#4338CA,#0F172A)" },
];
const rowB: Card[] = [
  { d: "Example · groups + knockouts", t: "Hall Cup", l: "7-a-side", b: "7v7", bg: "linear-gradient(135deg,#1D4ED8,#0F172A)" },
  { d: "Example · league format", t: "Staff vs Students Series", l: "5-a-side", b: "S&S", bg: "linear-gradient(135deg,#0369A1,#172554)" },
  { d: "Example · one-day cup", t: "Community Cup", l: "11-a-side", b: "COM", bg: "linear-gradient(135deg,#DC2626,#7F1D1D)" },
  { d: "Example · knockout", t: "School Champions Day", l: "7-a-side", b: "SCH", bg: "linear-gradient(135deg,#047857,#064E3B)" },
];

const roles = [
  {
    label: "Organizers",
    title: "For organizers",
    kicker: "FOR ORGANIZERS ● LIVE",
    cap: "Set up teams, lineups and fixtures, then record results from your phone.",
    desc: "From registration to the final whistle: the tools you need to run and present your tournament with confidence.",
    btn: "Organize event",
    href: "/",
    bg: "linear-gradient(155deg,#D97742,#9A3412,#1E293B)",
  },
  {
    label: "Players",
    title: "For players",
    kicker: "FOR PLAYERS ● MATCHDAY",
    cap: "Check your kickoff time, your lineup and your group standing.",
    desc: "Your captain registers your squad, and you follow fixtures, lineups and standings from one link.",
    btn: "See how it works",
    href: "#features",
    bg: "linear-gradient(155deg,#059669,#065F46,#0F172A)",
  },
  {
    label: "Fans",
    title: "For fans",
    kicker: "FOR FANS ● REAL-TIME",
    cap: "Follow your team's path from the group stage to the final.",
    desc: "Live scores, results and shareable match cards, with nothing to install and no account needed.",
    btn: "See how it works",
    href: "#features",
    bg: "linear-gradient(155deg,#2563EB,#1E3A8A,#0F172A)",
  },
];

const features = [
  {
    icon: Users,
    title: "Team & player management",
    text: "Add teams and players with photos, or send captains a registration link and approve their squads.",
    bg: "linear-gradient(135deg,#5B42FF,#3B2BB8)",
  },
  {
    icon: Swords,
    title: "Groups and knockouts",
    text: "Group standings are worked out for you, then semi-finals, a third-place match and the final follow.",
    bg: "linear-gradient(135deg,#059669,#065F46)",
  },
  {
    icon: Shirt,
    title: "Lineups on a pitch view",
    text: "Choose 5-, 7- or 11-a-side for your tournament, set lineups with subs and add team kit colours.",
    bg: "linear-gradient(135deg,#D97742,#9A3412)",
  },
  {
    icon: Radio,
    title: "Live scoring",
    text: "Record goals as they happen, even on a weak connection, or share scorekeeper links with helpers.",
    bg: "linear-gradient(135deg,#E11D48,#9F1239)",
  },
];

const panels = [
  {
    icon: GraduationCap,
    title: "Campus leagues",
    text: "Run inter-hall, inter-faculty or freshers competitions with groups, fixtures and a live table everyone can check.",
    tag: "Built for campus football",
    bg: "linear-gradient(180deg,#991B1B,#0B0F19)",
  },
  {
    icon: Users,
    title: "Community cups",
    text: "Let each team captain register their own squad through a link, and approve players before the first whistle.",
    tag: "Built for neighbourhood teams",
    bg: "linear-gradient(180deg,#065F46,#0B0F19)",
  },
  {
    icon: School,
    title: "School competitions",
    text: "Keep a draft private while you set things up, then publish one page for parents, players and staff.",
    tag: "Built for schools",
    bg: "linear-gradient(180deg,#1D4ED8,#0B0F19)",
  },
  {
    icon: Flag,
    title: "Knockout days",
    text: "Take a cup from quarter-finals to a shareable final card, with penalty shootouts recorded when it comes to that.",
    tag: "Built for one-day cups",
    bg: "linear-gradient(180deg,#BE185D,#0B0F19)",
  },
];

const TEAMS: Record<string, { name: string; color: string }> = {
  A: { name: "Block C FC", color: "#E11D48" },
  B: { name: "Eng Rovers", color: "#2563EB" },
  C: { name: "Med United", color: "#059669" },
  D: { name: "Law Lions", color: "#D97706" },
  E: { name: "Biz Stars", color: "#7C3AED" },
  F: { name: "Tech City", color: "#0891B2" },
  G: { name: "Arts FC", color: "#DB2777" },
  H: { name: "Main Hall", color: "#4B5563" },
};

/* ---------- small pieces ---------- */

function Watermark({ id }: { id: string }) {
  // Simple pitch-style watermark (centre circle + halfway line).
  return (
    <svg viewBox="0 0 375 369" fill="none" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <g stroke="white" strokeOpacity="0.22" strokeWidth="14" key={id}>
        <circle cx="260" cy="184" r="120" />
        <circle cx="260" cy="184" r="12" fill="white" fillOpacity="0.22" />
        <line x1="260" y1="-40" x2="260" y2="410" />
        <rect x="-60" y="60" width="150" height="250" rx="6" />
      </g>
    </svg>
  );
}

function Crest({ k }: { k: string }) {
  const t = TEAMS[k];
  return (
    <span className="ab-crest" style={{ background: t.color }}>
      {t.name[0]}
    </span>
  );
}

function TRow({
  side,
  k,
  score,
  bold,
  tight,
}: {
  side: "l" | "r";
  k: string;
  score: number;
  bold?: boolean;
  tight?: boolean;
}) {
  const t = TEAMS[k];
  const w = bold ? 800 : 700;
  const flag = (
    <span className="ab-flag" style={{ color: "#fff", background: t.color }}>
      {t.name[0]}
    </span>
  );
  const nameEl = <span style={bold ? { fontWeight: 800 } : undefined}>{t.name}</span>;
  const scoreEl = <span className="ab-score" style={{ fontWeight: w }}>{score}</span>;
  return (
    <div className="ab-trow">
      {side === "l" && flag}
      <div className={`ab-tpill ${side}${tight ? " tight" : ""}`}>
        {side === "l" ? (
          <>
            {nameEl}
            {scoreEl}
          </>
        ) : (
          <>
            {scoreEl}
            {nameEl}
          </>
        )}
      </div>
      {side === "r" && flag}
    </div>
  );
}

function Col({
  style,
  children,
}: {
  style: CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <div className="ab-col" style={style}>
      {children}
    </div>
  );
}

function MatchCard({
  when,
  a,
  b,
  time,
}: {
  when: string;
  a: string;
  b: string;
  time: string;
}) {
  return (
    <div className="ab-mcard ab-tint">
      <Watermark id={when} />
      <div style={{ textAlign: "center" }}>
        <span className="ab-badge">Match</span>
        <span style={{ fontSize: 12, marginLeft: 6, fontWeight: 600 }}>{when}</span>
      </div>
      <div className="ab-mteams">
        <div>
          <div className="ab-mteam"><Crest k={a} /> {TEAMS[a].name}</div>
          <div className="ab-mteam"><Crest k={b} /> {TEAMS[b].name}</div>
        </div>
        <div>{time}</div>
      </div>
      <div className="ab-mfoot">
        <span>Group phase • 7-a-side</span>
        <span>Main Pitch</span>
      </div>
    </div>
  );
}

/* ---------- page ---------- */

export default function AboutClient() {
  const [role, setRole] = useState(0);
  const [mode, setMode] = useState<"website" | "app" | "slideshow">("website");
  const [tint, setTint] = useState("#5D43FF");
  const [open, setOpen] = useState(panels.length - 1);

  const r = roles[role];
  const tintVars = { "--tint": tint } as CSSProperties;

  return (
    <div className="ab">
      <div className="ab-hero-shell">
        <div className="ab-hero-curve" />

        <header className="ab-navbar">
          <Link href="/about" className="ab-brand">
            <Trophy size={26} />
            <span>Group Stage</span>
          </Link>
          <nav className="ab-nav-menu">
            <a href="#features">Features</a>
            <a href="#present">Preview</a>
            <a href="#stories">Who it&rsquo;s for</a>
            <Link href="/explore">Explore</Link>
            <a href="#cta">Get started</a>
          </nav>
          <div className="ab-nav-actions">
            <a href="#events" className="ab-pill-glass">See examples</a>
            <Link href="/" className="ab-pill-lime">Log in</Link>
          </div>
        </header>

        <section className="ab-hero-content">
          <h1>Run football tournaments your campus will remember</h1>
          <p>
            Group Stage lets you manage teams, build lineups, record live
            scores and share results, all from one simple link.
          </p>
          <div className="ab-hero-btns">
            <Link href="/" className="ab-pill-lime">Create a tournament</Link>
            <a href="#events" className="ab-pill-glass">See examples</a>
          </div>
          <div className="ab-powered">
            <span>Made for football organisers</span>
            <Trophy size={14} />
          </div>
        </section>

        <section id="events" className="ab-marquee-zone">
          <div className="ab-fade-l" />
          <div className="ab-fade-r" />
          {[
            { list: rowA, cls: "ab-left" },
            { list: rowB, cls: "ab-right" },
          ].map(({ list, cls }) => (
            <div key={cls} className={`ab-track ${cls}`}>
              {[...list, ...list].map((x, i) => (
                <a key={i} href="#present" className="ab-tcard">
                  <div className="ab-poster" style={{ background: x.bg }}>{x.b}</div>
                  <div>
                    <div className="ab-tdate">{x.d}</div>
                    <div className="ab-tname">{x.t}</div>
                    <span className="ab-tloc">⚽ {x.l}</span>
                  </div>
                </a>
              ))}
            </div>
          ))}
        </section>
      </div>

      <main className="ab-obsidian">
        <div className="ab-wrap">
          {/* 1. ROLES */}
          <section className="ab-section ab-roles">
            <div>
              <h2 className="ab-h2">
                Connecting <em>organizers</em>, <em>players</em> and <em>fans</em>
              </h2>
            </div>
            <div className="ab-role-photo" style={{ background: r.bg }}>
              <div className="ab-role-cap">
                <div className="ab-role-kicker">{r.kicker}</div>
                <div className="ab-role-text">{r.cap}</div>
              </div>
            </div>
            <div>
              <div className="ab-role-tabs">
                {roles.map((x, i) => (
                  <button
                    key={x.label}
                    className={`ab-dot${i === role ? " active" : ""}`}
                    onClick={() => setRole(i)}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
              <h3 className="ab-role-title">{r.title}</h3>
              <p className="ab-role-desc">{r.desc}</p>
              {r.href.startsWith("/") ? (
                <Link href={r.href} className="ab-pill-lime">{r.btn}</Link>
              ) : (
                <a href={r.href} className="ab-pill-lime">{r.btn}</a>
              )}
            </div>
          </section>

          {/* 2. FEATURES */}
          <section id="features" className="ab-section">
            <div style={{ maxWidth: 740, marginBottom: 44 }}>
              <h2 className="ab-h2">Everything you need to run a great tournament</h2>
              <p className="ab-sub">
                No more spreadsheets and group chats. Pick your format, build
                lineups and record results in one place.
              </p>
            </div>
            <div className="ab-feat-grid">
              {features.map(({ icon: Icon, title, text, bg }) => (
                <div key={title} className="ab-feat-border">
                  <div className="ab-feat">
                    <div className="ab-feat-art">
                      <div className="ab-feat-tile" style={{ background: bg }}>
                        <Icon size={64} strokeWidth={1.5} />
                      </div>
                    </div>
                    <div className="ab-feat-body">
                      <h3>{title}</h3>
                      <p>{text}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. PRESENT */}
          <section id="present" className="ab-section">
            <h2 className="ab-h2">Present your tournament, your way</h2>
            <p className="ab-sub">
              Players and fans follow the action on a clean public page, on
              their phones, or on a screen at the venue.
            </p>

            <div className="ab-present" style={tintVars}>
              <div className="ab-switch">
                {(["website", "app", "slideshow"] as const).map((m) => (
                  <button
                    key={m}
                    className={`mode${mode === m ? " on" : ""}`}
                    onClick={() => setMode(m)}
                  >
                    {m === "website" ? "Website" : m === "app" ? "App" : "Slideshow"}
                  </button>
                ))}
                {["#5D43FF", "#059669", "#E11D48"].map((c) => (
                  <button
                    key={c}
                    aria-label={`Use colour ${c}`}
                    className="ab-swatch"
                    style={{ background: c }}
                    onClick={() => setTint(c)}
                  />
                ))}
              </div>

              {mode === "website" && (
                <div className="ab-web">
                  <div className="ab-web-head ab-tint">
                    <Watermark id="wh" />
                    <div className="ab-web-bar">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className="ab-chip">🏆 ▾</span>
                        <span className="ab-chip round">🌐</span>
                      </div>
                      <div style={{ fontWeight: 600, fontSize: 15 }}>Fixtures</div>
                      <span className="ab-chip round">👤</span>
                    </div>
                  </div>
                  <div className="ab-web-body">
                    <h3>Upcoming</h3>
                    <div className="ab-mgrid">
                      <MatchCard when="Today" a="B" b="C" time="2:30 PM" />
                      <MatchCard when="Tomorrow" a="E" b="B" time="4:00 PM" />
                    </div>
                  </div>
                </div>
              )}

              {mode === "app" && (
                <div className="ab-app">
                  <div className="ab-app-head ab-tint">
                    <Watermark id="ah" />
                    <div className="ab-app-title">Block C Campus Cup</div>
                  </div>
                  <div className="ab-app-body">
                    <div className="ab-tabs">
                      <span>Schedule</span>
                      <span className="on">Standings</span>
                      <span>Statistics</span>
                    </div>
                    <div className="ab-table">
                      <div className="g">Group A</div>
                      <div className="rows">
                        <div className="row"><span>1. {TEAMS.B.name}</span><span>9 PTS (+5)</span></div>
                        <div className="row"><span>2. {TEAMS.C.name}</span><span>6 PTS (+2)</span></div>
                        <div className="row"><span>3. {TEAMS.D.name}</span><span>3 PTS (-2)</span></div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {mode === "slideshow" && (
                <div className="ab-show ab-tint">
                  {/* connector lines */}
                  <div className="ab-line" style={{ inset: "calc(10% + 20px) calc(75% - 60px) calc(67% - 20px) 10%", borderLeft: 0, borderRadius: "0 24px 24px 0" }} />
                  <div className="ab-line" style={{ inset: "calc(67% - 20px) calc(75% - 60px) calc(10% + 20px) 10%", borderLeft: 0, borderRadius: "0 24px 24px 0" }} />
                  <div className="ab-line" style={{ inset: "calc(10% + 20px) 10% calc(67% - 20px) calc(75% - 60px)", borderRight: 0, borderRadius: "24px 0 0 24px" }} />
                  <div className="ab-line" style={{ inset: "calc(67% - 20px) 10% calc(10% + 20px) calc(75% - 60px)", borderRight: 0, borderRadius: "24px 0 0 24px" }} />
                  <div className="ab-line" style={{ inset: "calc(21.4% + 20px) calc(25% + 60px) calc(21.4% + 20px) calc(50% + 70px)", borderRight: 0, borderRadius: "24px 0 0 24px" }} />
                  <div className="ab-line" style={{ inset: "calc(21.4% + 20px) calc(50% + 70px) calc(21.4% + 20px) calc(25% + 60px)", borderLeft: 0, borderRadius: "0 24px 24px 0" }} />

                  {/* quarter-finals, left */}
                  <Col style={{ left: "3%", top: "10%", width: "18%", gap: 48 }}>
                    <TRow side="l" k="A" score={1} />
                    <TRow side="l" k="B" score={3} bold />
                  </Col>
                  <Col style={{ left: "3%", top: "60%", width: "18%", gap: 48 }}>
                    <TRow side="l" k="C" score={2} bold />
                    <TRow side="l" k="D" score={1} />
                  </Col>
                  {/* semi-final, left */}
                  <Col style={{ left: "21%", top: "21.3%", width: "18%", gap: 168 }}>
                    <TRow side="l" k="B" score={3} bold />
                    <TRow side="l" k="C" score={0} />
                  </Col>
                  {/* final */}
                  <div style={{ position: "absolute", left: "36%", top: "46%", width: "28%", display: "flex", alignItems: "center", gap: 6 }}>
                    <div style={{ flex: 1 }}><TRow side="l" k="B" score={3} bold tight /></div>
                    <div style={{ flex: 1 }}><TRow side="r" k="E" score={1} tight /></div>
                  </div>
                  {/* semi-final, right */}
                  <Col style={{ right: "21%", top: "21.3%", width: "18%", gap: 168 }}>
                    <TRow side="r" k="E" score={2} bold />
                    <TRow side="r" k="F" score={0} />
                  </Col>
                  {/* quarter-finals, right */}
                  <Col style={{ right: "3%", top: "10%", width: "18%", gap: 48 }}>
                    <TRow side="r" k="G" score={0} />
                    <TRow side="r" k="E" score={2} bold />
                  </Col>
                  <Col style={{ right: "3%", top: "60%", width: "18%", gap: 48 }}>
                    <TRow side="r" k="F" score={2} bold />
                    <TRow side="r" k="H" score={0} />
                  </Col>
                </div>
              )}
            </div>
          </section>

          {/* 4. WHO IT'S FOR */}
          <section id="stories" className="ab-section">
            <h2 className="ab-h2">Built for every kind of football tournament</h2>
            <p className="ab-sub">
              From a Saturday campus cup to a school competition, Group Stage
              keeps organisers, captains and fans on the same page.
            </p>
            <div className="ab-acc">
              {panels.map(({ icon: Icon, title, text, tag, bg }, i) => (
                <div
                  key={title}
                  className={`ab-panel${open === i ? " open" : ""}`}
                  style={{ background: bg }}
                  onClick={() => setOpen(i)}
                >
                  <div className="ab-panel-in">
                    <div className="ab-panel-icon"><Icon size={34} /></div>
                    <div className="ab-panel-copy">
                      <p>{text}</p>
                      <strong>{title}</strong> • {tag}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section id="cta" className="ab-cta">
            <div className="ab-cta-in">
              <h2>
                Run <em>smooth</em>, professional tournaments with Group Stage
              </h2>
              <div className="ab-cta-btns">
                <Link href="/" style={{ background: "#5B42FF", color: "#fff" }}>Create event</Link>
                <a href="#features" style={{ background: "rgba(0,0,0,0.08)" }}>See features</a>
              </div>
              <p className="ab-cta-note">Start with a private draft and publish when you&rsquo;re ready.</p>
            </div>
          </section>
        </div>
      </main>

      <footer className="ab-footer">
        <div className="ab-footer-cap" />
        <div className="ab-footer-in">
          <h2>Ready to run your next tournament?</h2>
          <div className="ab-footer-btns">
            <Link href="/" className="ab-pill-lime">Organize event</Link>
            <a href="#features" className="ab-pill-glass">See features</a>
          </div>
          <p className="ab-footer-note">
            Group Stage. Create. Compete. Share. &nbsp;·&nbsp;{" "}
            <Link href="/privacy">Privacy notice</Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
