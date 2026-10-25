"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Swords, Trophy } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { describeDbError } from "@/lib/squad";
import { calculateStandings } from "@/lib/algorithms";
import {
  findSeedTies,
  knockoutStageName,
  matchWinnerId,
  penaltiesText,
  seedCount,
  type KnockoutFormat,
} from "@/lib/knockout";
import type { Match as StandingsMatch, MatchStage, Team as StandingsTeam } from "@/types";

type TeamRow = {
  id: string;
  tournament_id: string;
  name: string;
  logo_url: string | null;
};

export type KnockoutMatchRow = {
  id: string;
  tournament_id: string;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
  status: "SCHEDULED" | "LIVE" | "FINISHED";
  stage: string;
  round_number: number;
  home_penalties?: number | null;
  away_penalties?: number | null;
  bracket_slot?: number | null;
};

type Props = {
  tournamentId: string;
  teams: TeamRow[];
  matches: KnockoutMatchRow[];
  /** Reload the dashboard after the bracket changes. */
  onChanged: () => Promise<void> | void;
  /** Jump to the Fixtures tab so results can be entered. */
  onOpenFixtures: () => void;
};

const panel = "rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6";

export default function KnockoutManager({
  tournamentId,
  teams,
  matches,
  onChanged,
  onOpenFixtures,
}: Props) {
  const [format, setFormat] = useState<KnockoutFormat>("SEMIS_AND_FINAL");
  const [thirdPlace, setThirdPlace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [override, setOverride] = useState<string[] | null>(null);

  const groupMatches = matches.filter((m) => m.stage === "GROUP");
  const knockoutMatches = matches
    .filter((m) => m.stage !== "GROUP")
    .sort(
      (a, b) =>
        stageOrder(a.stage) - stageOrder(b.stage) ||
        (a.bracket_slot ?? 0) - (b.bracket_slot ?? 0)
    );

  const unfinished = groupMatches.filter((m) => m.status !== "FINISHED").length;
  const teamName = (id: string) =>
    teams.find((t) => t.id === id)?.name ?? "Unknown team";

  const standings = useMemo(() => {
    const asTeams: StandingsTeam[] = teams.map((t) => ({
      id: t.id,
      tournamentId: t.tournament_id,
      name: t.name,
      logoUrl: t.logo_url,
      points: 0,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
    }));

    const asMatches: StandingsMatch[] = matches.map((m) => ({
      id: m.id,
      tournamentId: m.tournament_id,
      homeTeamId: m.home_team_id,
      awayTeamId: m.away_team_id,
      homeScore: m.home_score,
      awayScore: m.away_score,
      status: m.status,
      stage: m.stage as MatchStage,
      roundNumber: m.round_number,
      scheduledAt: null,
      location: null,
      refereeName: null,
      mvpPlayerId: null,
    }));

    return calculateStandings(asTeams, asMatches);
  }, [teams, matches]);

  // Seeding order: the table order unless the organiser has reordered it.
  const order = useMemo(() => {
    const ids = standings.map((t) => t.id);

    if (!override) return ids;

    const known = override.filter((id) => ids.includes(id));
    const missing = ids.filter((id) => !known.includes(id));

    return [...known, ...missing];
  }, [standings, override]);

  const seeded = seedCount(format);
  const ties = findSeedTies(standings, seeded);

  function move(index: number, delta: number) {
    const next = [...order];
    const target = index + delta;

    if (target < 0 || target >= next.length) return;

    [next[index], next[target]] = [next[target], next[index]];
    setOverride(next);
  }

  async function generate() {
    setError("");
    setBusy(true);

    const { error: rpcError } = await supabase.rpc("generate_knockout", {
      p_tournament_id: tournamentId,
      p_format: format,
      p_third_place: format === "SEMIS_AND_FINAL" ? thirdPlace : false,
      p_seeds: order.slice(0, seeded),
    });

    setBusy(false);

    if (rpcError) {
      setError(describeDbError(rpcError, "Could not update the knockout stage."));
      return;
    }

    setOverride(null);
    await onChanged();
  }

  async function reset() {
    if (
      !window.confirm(
        "Remove the knockout bracket? Only possible while no knockout match has started."
      )
    ) {
      return;
    }

    setError("");
    setBusy(true);

    const { error: rpcError } = await supabase.rpc("reset_knockout", {
      p_tournament_id: tournamentId,
    });

    setBusy(false);

    if (rpcError) {
      setError(describeDbError(rpcError, "Could not update the knockout stage."));
      return;
    }

    await onChanged();
  }

  const started = knockoutMatches.some((m) => m.status !== "SCHEDULED");

  return (
    <section className="mt-6 space-y-6">
      {error && (
        <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {knockoutMatches.length > 0 ? (
        <div className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Swords size={18} className="text-emerald-400" />
              <h2 className="text-lg font-bold">Knockout bracket</h2>
            </div>
            <div className="flex gap-2">
              <button
                onClick={onOpenFixtures}
                className="rounded-lg bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-400/20"
              >
                Enter results
              </button>
              {!started && (
                <button
                  onClick={reset}
                  disabled={busy}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-gray-400 hover:border-red-400/30 hover:text-red-400 disabled:opacity-50"
                >
                  Reset bracket
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {knockoutMatches.map((m) => {
              const winner = matchWinnerId(toKnockoutMatch(m));
              const pens = penaltiesText({
                homePenalties: m.home_penalties,
                awayPenalties: m.away_penalties,
              });

              return (
                <div
                  key={m.id}
                  className="rounded-xl border border-white/10 bg-black/20 p-4"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {knockoutStageName(m.stage)}
                    {m.stage === "SEMI_FINAL" && m.bracket_slot
                      ? ` ${m.bracket_slot}`
                      : ""}
                  </p>
                  <div className="mt-3 space-y-1.5 text-sm">
                    {[
                      [m.home_team_id, m.home_score],
                      [m.away_team_id, m.away_score],
                    ].map(([id, score]) => (
                      <div
                        key={id as string}
                        className={`flex items-center justify-between ${
                          winner === id ? "font-bold text-emerald-400" : ""
                        }`}
                      >
                        <span>{teamName(id as string)}</span>
                        <span>{m.status === "SCHEDULED" ? "–" : score}</span>
                      </div>
                    ))}
                  </div>
                  {pens && (
                    <p className="mt-2 text-xs text-gray-500">{pens}</p>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-4 text-xs text-gray-500">
            {matches.some((m) => m.stage === "SEMI_FINAL") &&
            !matches.some((m) => m.stage === "FINAL")
              ? "The final (and third-place match, if enabled) appear automatically once both semi-finals are finished."
              : "Enter knockout results in Fixtures & Scoring."}
          </p>
        </div>
      ) : unfinished > 0 || groupMatches.length === 0 ? (
        <div className={`${panel} text-center`}>
          <Trophy size={28} className="mx-auto text-gray-600" />
          <h2 className="mt-3 text-lg font-bold">Group stage still in progress</h2>
          <p className="mt-1 text-sm text-gray-500">
            {groupMatches.length === 0
              ? "There are no group matches yet."
              : `${unfinished} of ${groupMatches.length} group matches still to finish before the knockout stage can start.`}
          </p>
        </div>
      ) : (
        <div className={panel}>
          <div className="flex items-center gap-2">
            <Swords size={18} className="text-emerald-400" />
            <h2 className="text-lg font-bold">Create the knockout stage</h2>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {(
              [
                ["FINAL_ONLY", "Final only", "Top 2 play the final"],
                [
                  "SEMIS_AND_FINAL",
                  "Semi-finals and final",
                  "Top 4: 1st v 4th, 2nd v 3rd",
                ],
              ] as const
            ).map(([value, title, hint]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFormat(value)}
                disabled={teams.length < seedCount(value)}
                className={`rounded-xl border p-4 text-left disabled:opacity-40 ${
                  format === value
                    ? "border-emerald-400 bg-emerald-400/10"
                    : "border-white/10 hover:bg-white/5"
                }`}
              >
                <p className="font-semibold">{title}</p>
                <p className="mt-1 text-xs text-gray-500">{hint}</p>
              </button>
            ))}
          </div>

          {format === "SEMIS_AND_FINAL" && (
            <label className="mt-4 flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={thirdPlace}
                onChange={(e) => setThirdPlace(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              Include a third-place match
            </label>
          )}

          <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-gray-400">
            Seeding
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            Taken from the group table. Use the arrows to reorder; only the top{" "}
            {seeded} qualify.
          </p>

          {ties.length > 0 && (
            <div className="mt-3 rounded-xl border border-yellow-400/20 bg-yellow-400/10 px-4 py-3 text-sm text-yellow-200">
              {ties.map((group) => (
                <p key={group.join()}>
                  {group.join(", ")} are level on points, goal difference and
                  goals scored. Their order here is alphabetical, so check
                  head-to-head and reorder if needed.
                </p>
              ))}
            </div>
          )}

          <ol className="mt-4 space-y-2">
            {order.map((id, index) => {
              const row = standings.find((t) => t.id === id);
              const qualifies = index < seeded;

              return (
                <li key={id}>
                  {index === seeded && (
                    <div className="my-3 border-t border-dashed border-white/20" />
                  )}
                  <div
                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${
                      qualifies
                        ? "border-emerald-400/30 bg-emerald-400/5"
                        : "border-white/10 opacity-60"
                    }`}
                  >
                    <span className="w-6 text-sm font-black text-gray-500">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {teamName(id)}
                    </span>
                    {row && (
                      <span className="hidden text-xs text-gray-500 sm:block">
                        {row.points} pts · GD {row.goalDiff > 0 ? "+" : ""}
                        {row.goalDiff} · GF {row.goalsFor}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => move(index, -1)}
                      disabled={index === 0}
                      className="rounded-lg p-1.5 text-gray-400 hover:bg-white/5 disabled:opacity-30"
                      aria-label="Move up"
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, 1)}
                      disabled={index === order.length - 1}
                      className="rounded-lg p-1.5 text-gray-400 hover:bg-white/5 disabled:opacity-30"
                      aria-label="Move down"
                    >
                      <ArrowDown size={16} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <button
            onClick={generate}
            disabled={busy || order.length < seeded}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy ? (
              <>
                <Loader2 size={17} className="animate-spin" />
                Creating...
              </>
            ) : (
              "Generate knockout matches"
            )}
          </button>
        </div>
      )}
    </section>
  );
}

function stageOrder(stage: string): number {
  return stage === "SEMI_FINAL" ? 0 : stage === "THIRD_PLACE" ? 1 : 2;
}

function toKnockoutMatch(m: KnockoutMatchRow) {
  return {
    id: m.id,
    stage: m.stage,
    status: m.status,
    homeTeamId: m.home_team_id,
    awayTeamId: m.away_team_id,
    homeScore: m.home_score,
    awayScore: m.away_score,
    homePenalties: m.home_penalties,
    awayPenalties: m.away_penalties,
    bracketSlot: m.bracket_slot,
  };
}
