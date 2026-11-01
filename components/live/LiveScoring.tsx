"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Loader2,
  Play,
  RotateCcw,
  Undo2,
  WifiOff,
  X,
} from "lucide-react";

import { supabase } from "@/lib/supabase";
import {
  flushQueue,
  loadQueue,
  newId,
  saveQueue,
  type FailedOp,
  type QueueOp,
} from "@/lib/liveQueue";
import { knockoutStageName } from "@/lib/knockout";

type TeamRow = { id: string; name: string };
type PlayerRow = {
  id: string;
  name: string;
  number: number | null;
  team_id: string;
};
type MatchRow = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
  status: "SCHEDULED" | "LIVE" | "FINISHED";
  stage: string;
  round_number: number;
  scoring_mode?: string;
  live_started_at?: string | null;
  home_penalties?: number | null;
  away_penalties?: number | null;
  bracket_slot?: number | null;
};
type GoalRow = {
  id: string;
  match_id: string;
  player_id: string;
  minute: number;
  own_goal?: boolean | null;
};

type ShownGoal = {
  key: string;
  goalId?: string;
  playerId: string;
  minute: number;
  ownGoal: boolean;
  pending: boolean;
  opId?: string;
};

type Props = {
  tournamentId: string;
  /** Scorekeeper link token. Omit when the signed-in organiser is scoring. */
  token?: string;
  /** Organisers can reopen a finished match. */
  isOwner?: boolean;
  /** Called after changes reach the server (lets the admin page refresh). */
  onChanged?: () => void;
};

const card = "rounded-2xl border border-white/10 bg-white/[0.03]";

export default function LiveScoring({
  tournamentId,
  token,
  isOwner = false,
  onChanged,
}: Props) {
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [pending, setPending] = useState<QueueOp[]>([]);
  const [failed, setFailed] = useState<FailedOp[]>([]);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const [sheet, setSheet] = useState<{ side: "home" | "away" } | null>(null);
  const [sheetOwn, setSheetOwn] = useState(false);
  const [sheetMinute, setSheetMinute] = useState(1);
  const [finishing, setFinishing] = useState(false);
  const [homePens, setHomePens] = useState("");
  const [awayPens, setAwayPens] = useState("");

  const flushing = useRef(false);

  const teamName = useCallback(
    (id: string) => teams.find((t) => t.id === id)?.name ?? "Team",
    [teams]
  );
  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  // ---------- loading ----------

  const load = useCallback(async () => {
    const teamsResult = await supabase
      .from("teams")
      .select("id, name")
      .eq("tournament_id", tournamentId)
      .order("name");

    if (teamsResult.error) {
      setLoadError(teamsResult.error.message);
      setLoading(false);
      return;
    }

    const teamRows = (teamsResult.data ?? []) as TeamRow[];
    const [playersResult, matchesResult] = await Promise.all([
      supabase
        .from("players")
        .select("id, name, number, team_id")
        .in(
          "team_id",
          teamRows.map((t) => t.id)
        )
        .order("number", { ascending: true }),
      supabase
        .from("matches")
        .select("*")
        .eq("tournament_id", tournamentId)
        .order("round_number", { ascending: true }),
    ]);

    if (playersResult.error || matchesResult.error) {
      setLoadError(
        playersResult.error?.message ?? matchesResult.error?.message ?? "Load failed."
      );
      setLoading(false);
      return;
    }

    const matchRows = (matchesResult.data ?? []) as MatchRow[];
    const goalsResult = matchRows.length
      ? await supabase
          .from("goals")
          .select("*")
          .in(
            "match_id",
            matchRows.map((m) => m.id)
          )
      : { data: [], error: null };

    setTeams(teamRows);
    setPlayers((playersResult.data ?? []) as PlayerRow[]);
    setMatches(matchRows);
    setGoals((goalsResult.data ?? []) as GoalRow[]);
    setLoadError("");
    setLoading(false);
  }, [tournamentId]);

  const syncState = useCallback(() => {
    const state = loadQueue(tournamentId);
    setPending(state.pending);
    setFailed(state.failed);
  }, [tournamentId]);

  const flush = useCallback(async () => {
    if (flushing.current) return;

    flushing.current = true;

    try {
      if (loadQueue(tournamentId).pending.length === 0) return;

      const result = await flushQueue(tournamentId, token);

      setOnline(!result.stoppedOffline);
      syncState();

      if (result.sent > 0) {
        await load();
        onChanged?.();
      }
    } finally {
      flushing.current = false;
    }
  }, [tournamentId, token, syncState, load, onChanged]);

  useEffect(() => {
    // Syncs with the server and this device's saved queue (external systems).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().then(() => {
      syncState();
      setOnline(navigator.onLine);

      return flush();
    });
  }, [load, flush, syncState]);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      void flush();
    };
    const goOffline = () => setOnline(false);

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    const timer = window.setInterval(() => {
      if (loadQueue(tournamentId).pending.length > 0) {
        void flush();
      } else if (navigator.onLine && !flushing.current) {
        void load();
      }
    }, 8000);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.clearInterval(timer);
    };
  }, [flush, load, tournamentId]);

  // ---------- queueing ----------

  function enqueue(op: QueueOp) {
    const state = loadQueue(tournamentId);
    state.pending = [...state.pending, op];
    saveQueue(tournamentId, state);
    syncState();
    void flush();
  }

  function dismissFailed(index: number) {
    const state = loadQueue(tournamentId);
    state.failed = state.failed.filter((_, i) => i !== index);
    saveQueue(tournamentId, state);
    syncState();
  }

  // ---------- what is on screen: server state + queued actions ----------

  const view = useMemo(() => {
    return matches.map((m) => {
      const startQueued = pending.some((op) => op.kind === "start" && op.matchId === m.id);
      const finishOp = pending.find(
        (op): op is Extract<QueueOp, { kind: "finish" }> =>
          op.kind === "finish" && op.matchId === m.id
      );
      const undone = new Set(
        pending.filter((op) => op.kind === "undo").map((op) => (op as { goalId: string }).goalId)
      );

      const shown: ShownGoal[] = [
        ...goals
          .filter((g) => g.match_id === m.id && !undone.has(g.id))
          .map((g) => ({
            key: g.id,
            goalId: g.id,
            playerId: g.player_id,
            minute: g.minute,
            ownGoal: Boolean(g.own_goal),
            pending: false,
          })),
        ...pending
          .filter(
            (op): op is Extract<QueueOp, { kind: "goal" }> =>
              op.kind === "goal" && op.matchId === m.id
          )
          .map((op) => ({
            key: op.clientId,
            playerId: op.playerId,
            minute: op.minute,
            ownGoal: op.ownGoal,
            pending: true,
            opId: op.id,
          })),
      ].sort((a, b) => a.minute - b.minute);

      let home = 0;
      let away = 0;

      for (const goal of shown) {
        const team = playerMap.get(goal.playerId)?.team_id;
        if (!team) continue;

        const credited = goal.ownGoal
          ? team === m.home_team_id
            ? m.away_team_id
            : m.home_team_id
          : team;

        if (credited === m.home_team_id) home += 1;
        else if (credited === m.away_team_id) away += 1;
      }

      const live = m.scoring_mode === "EVENTS" || startQueued;
      const status: MatchRow["status"] = finishOp
        ? "FINISHED"
        : startQueued && m.status === "SCHEDULED"
          ? "LIVE"
          : m.status;

      return {
        match: m,
        status,
        home: live ? home : m.home_score,
        away: live ? away : m.away_score,
        goals: shown,
        scoredLive: live,
        queuedFinishPens: finishOp
          ? { home: finishOp.homePens, away: finishOp.awayPens }
          : null,
      };
    });
  }, [matches, goals, pending, playerMap]);

  const selected = view.find((v) => v.match.id === selectedId) ?? null;
  const liveNow = view.filter((v) => v.status === "LIVE");
  const upNext = view.filter((v) => v.status === "SCHEDULED");
  const done = view.filter((v) => v.status === "FINISHED").slice(-6).reverse();

  function label(v: (typeof view)[number]) {
    const stage =
      v.match.stage === "GROUP"
        ? `Round ${v.match.round_number}`
        : knockoutStageName(v.match.stage);

    return stage;
  }

  // ---------- actions ----------

  function startMatch(m: MatchRow) {
    setMessage("");
    enqueue({ id: newId(), kind: "start", matchId: m.id });
  }

  function openSheet(side: "home" | "away") {
    if (!selected) return;

    setSheetOwn(false);
    setSheetMinute(elapsedMinutes(selected.match.live_started_at));
    setSheet({ side });
  }

  function recordGoal(playerId: string) {
    if (!selected) return;

    enqueue({
      id: newId(),
      kind: "goal",
      matchId: selected.match.id,
      playerId,
      minute: sheetMinute,
      ownGoal: sheetOwn,
      clientId: newId(),
    });
    setSheet(null);
  }

  function undoGoal(goal: ShownGoal) {
    if (goal.pending && goal.opId) {
      // Not sent yet: just take it back out of the queue.
      const state = loadQueue(tournamentId);
      state.pending = state.pending.filter((op) => op.id !== goal.opId);
      saveQueue(tournamentId, state);
      syncState();
      return;
    }

    if (goal.goalId) {
      enqueue({ id: newId(), kind: "undo", goalId: goal.goalId });
    }
  }

  function finishMatch() {
    if (!selected) return;

    const level = selected.home === selected.away;
    const needsPens = selected.match.stage !== "GROUP" && level;

    if (needsPens && !finishing) {
      setHomePens("");
      setAwayPens("");
      setFinishing(true);
      return;
    }

    const hp = needsPens ? Number(homePens) : null;
    const ap = needsPens ? Number(awayPens) : null;

    if (needsPens && (homePens === "" || awayPens === "" || hp === ap)) {
      setMessage("Enter the shootout score. It cannot be level.");
      return;
    }

    setMessage("");
    setFinishing(false);
    enqueue({
      id: newId(),
      kind: "finish",
      matchId: selected.match.id,
      homePens: hp,
      awayPens: ap,
    });
  }

  async function reopen(m: MatchRow) {
    setBusy(true);
    setMessage("");

    const { error } = await supabase.rpc("live_reopen", { p_match_id: m.id });

    setBusy(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    await load();
    onChanged?.();
  }

  // ---------- render ----------

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-10 text-gray-400">
        <Loader2 size={20} className="animate-spin" />
        Loading matches...
      </div>
    );
  }

  if (loadError) {
    return (
      <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300">
        {loadError}
      </p>
    );
  }

  const sheetTeamId =
    selected && sheet
      ? sheet.side === "home"
        ? selected.match.home_team_id
        : selected.match.away_team_id
      : null;
  const sheetOpponentId =
    selected && sheet
      ? sheet.side === "home"
        ? selected.match.away_team_id
        : selected.match.home_team_id
      : null;
  const sheetPlayers = players.filter(
    (p) => p.team_id === (sheetOwn ? sheetOpponentId : sheetTeamId)
  );

  const row = (v: (typeof view)[number]) => (
    <button
      key={v.match.id}
      onClick={() => {
        setSelectedId(v.match.id);
        setFinishing(false);
        setMessage("");
      }}
      className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left ${
        selectedId === v.match.id
          ? "border-emerald-400 bg-emerald-400/10"
          : "border-white/10 hover:bg-white/5"
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          {teamName(v.match.home_team_id)} v {teamName(v.match.away_team_id)}
        </p>
        <p className="text-xs text-gray-500">{label(v)}</p>
      </div>
      {v.status !== "SCHEDULED" && (
        <span className="text-lg font-black">
          {v.home}-{v.away}
        </span>
      )}
      {v.status === "LIVE" && (
        <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
          LIVE
        </span>
      )}
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Connection / queue status */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {online ? (
          <span className="flex items-center gap-1.5 text-emerald-400">
            <Circle size={8} className="fill-emerald-400" /> Online
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-yellow-300">
            <WifiOff size={13} /> Offline. Goals are saved on this phone and sent when the
            connection returns.
          </span>
        )}
        {pending.length > 0 && (
          <span className="rounded-full bg-yellow-400/10 px-2.5 py-1 font-semibold text-yellow-300">
            {pending.length} waiting to send
          </span>
        )}
      </div>

      {failed.length > 0 && (
        <div className="space-y-2 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200">
          <p className="font-semibold">Some actions were refused and were not saved:</p>
          {failed.map((f, i) => (
            <div key={f.op.id} className="flex items-start justify-between gap-3">
              <span>
                {describeOp(f.op, teamName, playerMap, matches)}: {f.message}
              </span>
              <button onClick={() => dismissFailed(i)} className="shrink-0 text-red-300">
                <X size={16} />
              </button>
            </div>
          ))}
          <p className="text-xs text-red-300/80">
            Ask the organiser to fix these in Fixtures &amp; Scoring.
          </p>
        </div>
      )}

      {message && (
        <p className="rounded-xl border border-yellow-400/20 bg-yellow-400/10 px-4 py-3 text-sm text-yellow-200">
          {message}
        </p>
      )}

      {/* Match picker */}
      <div className="space-y-4">
        {liveNow.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-red-300">Live now</h3>
            {liveNow.map(row)}
          </div>
        )}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500">Up next</h3>
          {upNext.length === 0 ? (
            <p className="text-sm text-gray-600">No matches waiting.</p>
          ) : (
            upNext.map(row)
          )}
        </div>
        {done.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500">Finished</h3>
            {done.map(row)}
          </div>
        )}
      </div>

      {/* Scoring panel */}
      {selected && (
        <div className={`${card} p-5`}>
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-gray-500">
            {label(selected)}
          </p>
          <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
            <p className="truncate font-bold">{teamName(selected.match.home_team_id)}</p>
            <p className="text-5xl font-black">
              {selected.home}-{selected.away}
            </p>
            <p className="truncate font-bold">{teamName(selected.match.away_team_id)}</p>
          </div>

          {(selected.match.home_penalties != null || selected.queuedFinishPens) &&
            selected.status === "FINISHED" && (
              <p className="mt-2 text-center text-sm text-gray-400">
                ({selected.queuedFinishPens?.home ?? selected.match.home_penalties}-
                {selected.queuedFinishPens?.away ?? selected.match.away_penalties} on penalties)
              </p>
            )}

          {selected.status === "SCHEDULED" && (
            <button
              onClick={() => startMatch(selected.match)}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-4 text-base font-bold text-black hover:bg-emerald-400"
            >
              <Play size={18} /> Start match
            </button>
          )}

          {selected.status === "LIVE" && (
            <>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {(["home", "away"] as const).map((side) => (
                  <button
                    key={side}
                    onClick={() => openSheet(side)}
                    className="rounded-xl bg-emerald-500 px-3 py-5 text-sm font-bold text-black hover:bg-emerald-400"
                  >
                    ⚽ Goal
                    <span className="mt-0.5 block truncate text-xs font-semibold opacity-80">
                      {teamName(
                        side === "home" ? selected.match.home_team_id : selected.match.away_team_id
                      )}
                    </span>
                  </button>
                ))}
              </div>

              {finishing ? (
                <div className="mt-4 rounded-xl border border-yellow-400/20 bg-yellow-400/10 p-4">
                  <p className="text-sm font-semibold text-yellow-200">
                    Level after full time: enter the penalty shootout
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      min="0"
                      value={homePens}
                      onChange={(e) => setHomePens(e.target.value)}
                      placeholder="Home pens"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-3 text-center text-lg font-bold outline-none focus:border-emerald-400"
                    />
                    <input
                      type="number"
                      min="0"
                      value={awayPens}
                      onChange={(e) => setAwayPens(e.target.value)}
                      placeholder="Away pens"
                      className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-3 text-center text-lg font-bold outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <button
                      onClick={() => setFinishing(false)}
                      className="rounded-xl border border-white/10 px-3 py-3 text-sm text-gray-300"
                    >
                      Back
                    </button>
                    <button
                      onClick={finishMatch}
                      className="rounded-xl bg-white px-3 py-3 text-sm font-bold text-black"
                    >
                      Full time
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={finishMatch}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold hover:bg-white/5"
                >
                  <CheckCircle2 size={16} /> Full time
                </button>
              )}
            </>
          )}

          {selected.status === "FINISHED" && isOwner && selected.scoredLive && (
            <button
              onClick={() => reopen(selected.match)}
              disabled={busy}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold hover:bg-white/5 disabled:opacity-50"
            >
              <RotateCcw size={16} /> Reopen to fix a mistake
            </button>
          )}
          {selected.status === "FINISHED" && !isOwner && (
            <p className="mt-4 text-center text-xs text-gray-500">
              This match has finished. Ask the organiser to correct anything.
            </p>
          )}

          {/* Events */}
          {selected.goals.length > 0 && (
            <div className="mt-5 border-t border-white/10 pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Goals
              </p>
              <ul className="space-y-1.5">
                {selected.goals.map((g) => {
                  const p = playerMap.get(g.playerId);

                  return (
                    <li key={g.key} className="flex items-center gap-2 text-sm">
                      <span className="w-9 text-gray-500">{g.minute}&apos;</span>
                      <span className="min-w-0 flex-1 truncate">
                        ⚽ {p ? `${p.number != null ? `#${p.number} ` : ""}${p.name}` : "Player"}
                        {g.ownGoal && <span className="ml-1 text-gray-500">(OG)</span>}
                        {g.pending && <span className="ml-1 text-yellow-300">· waiting to send</span>}
                      </span>
                      {selected.status === "LIVE" && (
                        <button
                          onClick={() => undoGoal(g)}
                          className="flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-gray-400 hover:border-red-400/30 hover:text-red-300"
                        >
                          <Undo2 size={13} /> Undo
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Goal sheet */}
      {sheet && selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center">
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-[#0d1117] p-5 sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">Goal for {teamName(sheetTeamId!)}</h3>
              <button onClick={() => setSheet(null)} className="text-gray-500">
                <X size={20} />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <label className="text-xs text-gray-500">Minute</label>
              <input
                type="number"
                min="0"
                max="130"
                value={sheetMinute}
                onChange={(e) => setSheetMinute(Math.max(0, Number(e.target.value)))}
                className="w-24 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-center text-lg font-bold outline-none focus:border-emerald-400"
              />
              <label className="ml-auto flex items-center gap-2 text-sm text-gray-300">
                <input
                  type="checkbox"
                  checked={sheetOwn}
                  onChange={(e) => setSheetOwn(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Own goal
              </label>
            </div>

            <p className="mt-4 text-xs text-gray-500">
              {sheetOwn
                ? `Who put it in their own net? (${teamName(sheetOpponentId!)} players)`
                : "Who scored?"}
            </p>

            <div className="mt-2 grid grid-cols-2 gap-2">
              {sheetPlayers.length === 0 && (
                <p className="col-span-2 text-sm text-gray-500">
                  This team has no players yet. Add them in Teams &amp; Players first.
                </p>
              )}
              {sheetPlayers.map((p) => (
                <button
                  key={p.id}
                  onClick={() => recordGoal(p.id)}
                  className="rounded-xl border border-white/10 px-3 py-3 text-left text-sm hover:border-emerald-400 hover:bg-emerald-400/10"
                >
                  <span className="font-black text-emerald-400">{p.number ?? "–"}</span>{" "}
                  <span className="font-semibold">{p.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Match minute from the kick-off time (1 until it is known), capped at 120. */
function elapsedMinutes(startedAt: string | null | undefined) {
  if (!startedAt) return 1;

  const elapsed = Math.floor((Date.now() - new Date(startedAt).getTime()) / 60000) + 1;

  return Math.min(120, Math.max(1, elapsed));
}

function describeOp(
  op: QueueOp,
  teamName: (id: string) => string,
  playerMap: Map<string, PlayerRow>,
  matches: MatchRow[]
) {
  const match = (id: string) => {
    const m = matches.find((x) => x.id === id);

    return m ? `${teamName(m.home_team_id)} v ${teamName(m.away_team_id)}` : "a match";
  };

  switch (op.kind) {
    case "start":
      return `Start ${match(op.matchId)}`;
    case "goal":
      return `Goal by ${playerMap.get(op.playerId)?.name ?? "a player"} (${op.minute}') in ${match(op.matchId)}`;
    case "undo":
      return "Undo a goal";
    case "finish":
      return `Full time ${match(op.matchId)}`;
  }
}
