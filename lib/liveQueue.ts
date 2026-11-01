import { supabase } from "@/lib/supabase";

/**
 * Offline queue for match-day scoring. Every action is stored on the device
 * first, then sent in order. Goals carry a client id, so sending one twice
 * (a retry after a dropped connection) never counts it twice.
 */

export type QueueOp =
  | { id: string; kind: "start"; matchId: string }
  | {
      id: string;
      kind: "goal";
      matchId: string;
      playerId: string;
      minute: number;
      ownGoal: boolean;
      clientId: string;
    }
  | { id: string; kind: "undo"; goalId: string }
  | {
      id: string;
      kind: "finish";
      matchId: string;
      homePens: number | null;
      awayPens: number | null;
    };

export type FailedOp = { op: QueueOp; message: string };

type Stored = { pending: QueueOp[]; failed: FailedOp[] };

const key = (tournamentId: string) => `gs-live-queue:${tournamentId}`;

export function newId(): string {
  return crypto.randomUUID();
}

export function loadQueue(tournamentId: string): Stored {
  try {
    const raw = window.localStorage.getItem(key(tournamentId));

    if (!raw) return { pending: [], failed: [] };

    const parsed = JSON.parse(raw) as Partial<Stored>;

    return {
      pending: Array.isArray(parsed.pending) ? parsed.pending : [],
      failed: Array.isArray(parsed.failed) ? parsed.failed : [],
    };
  } catch {
    return { pending: [], failed: [] };
  }
}

export function saveQueue(tournamentId: string, value: Stored) {
  try {
    window.localStorage.setItem(key(tournamentId), JSON.stringify(value));
  } catch {
    // Storage full or blocked: the in-memory state still works this visit.
  }
}

/** True for "the request never reached the server", false for a real answer. */
export function isNetworkError(error: { message?: string } | null): boolean {
  if (!error) return false;
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;

  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(
    error.message ?? ""
  );
}

async function send(op: QueueOp, token?: string) {
  const p_token = token ?? null;

  switch (op.kind) {
    case "start":
      return supabase.rpc("live_start", { p_match_id: op.matchId, p_token });
    case "goal":
      return supabase.rpc("live_goal", {
        p_match_id: op.matchId,
        p_player_id: op.playerId,
        p_minute: op.minute,
        p_own_goal: op.ownGoal,
        p_client_id: op.clientId,
        p_token,
      });
    case "undo":
      return supabase.rpc("live_undo_goal", { p_goal_id: op.goalId, p_token });
    case "finish":
      return supabase.rpc("live_finish", {
        p_match_id: op.matchId,
        p_home_pens: op.homePens,
        p_away_pens: op.awayPens,
        p_token,
      });
  }
}

/**
 * Sends queued actions in order. Stops (keeping everything) when the network
 * is down; moves an action the server refused into `failed` with its reason
 * so one bad action never blocks the rest.
 */
export async function flushQueue(
  tournamentId: string,
  token?: string
): Promise<{ sent: number; stoppedOffline: boolean }> {
  let state = loadQueue(tournamentId);
  let sent = 0;

  while (state.pending.length > 0) {
    const op = state.pending[0];
    const { error } = await send(op, token);

    if (error && isNetworkError(error)) {
      return { sent, stoppedOffline: true };
    }

    state = loadQueue(tournamentId);
    state.pending = state.pending.filter((item) => item.id !== op.id);

    if (error) {
      state.failed = [...state.failed, { op, message: error.message }];
    } else {
      sent += 1;
    }

    saveQueue(tournamentId, state);
  }

  return { sent, stoppedOffline: false };
}
