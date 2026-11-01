// Unit tests for lib/liveQueue.ts (offline scoring queue).
// Run with: npm run test:unit   (Node's built-in test runner, no extra packages)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

const require = createRequire(import.meta.url);

// ---- load the real module with a fake Supabase and browser globals ----
function loadModule(fakeSupabase) {
  const source = readFileSync(new URL("../../lib/liveQueue.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  const fakeRequire = (name) => {
    if (name === "@/lib/supabase") return { supabase: fakeSupabase };
    return require(name);
  };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, fakeRequire);
  return mod.exports;
}

function browser() {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
}

// A fake server with the same rules as the SQL: goals are keyed by client id.
function fakeServer() {
  const state = { goals: new Map(), calls: [], offline: false, lostReplies: 0, refuse: new Set() };
  const reply = (data) => ({ data, error: null });

  state.supabase = {
    async rpc(name, args) {
      state.calls.push(name);

      if (state.offline) return { data: null, error: { message: "TypeError: Failed to fetch" } };
      if (state.refuse.has(name)) return { data: null, error: { message: "This match is not live." } };

      if (name === "live_goal") {
        const duplicate = state.goals.has(args.p_client_id);
        state.goals.set(args.p_client_id, args.p_match_id);

        if (state.lostReplies > 0) {
          state.lostReplies -= 1; // server did the work, the phone never heard back
          return { data: null, error: { message: "Failed to fetch" } };
        }

        return reply({ duplicate });
      }

      return reply({});
    },
  };

  return state;
}

const goal = (id, matchId = "m1") => ({
  id: `op-${id}`,
  kind: "goal",
  matchId,
  playerId: "p1",
  minute: 10,
  ownGoal: false,
  clientId: `c-${id}`,
});

test("queued actions are sent in order and the queue empties", async () => {
  browser();
  const server = fakeServer();
  const q = loadModule(server.supabase);

  q.saveQueue("t", {
    pending: [{ id: "a", kind: "start", matchId: "m1" }, goal(1), goal(2),
      { id: "z", kind: "finish", matchId: "m1", homePens: null, awayPens: null }],
    failed: [],
  });

  const result = await q.flushQueue("t");

  assert.equal(result.sent, 4);
  assert.deepEqual(server.calls, ["live_start", "live_goal", "live_goal", "live_finish"]);
  assert.equal(q.loadQueue("t").pending.length, 0);
});

test("going offline keeps everything, and nothing is lost or doubled afterwards", async () => {
  browser();
  const server = fakeServer();
  const q = loadModule(server.supabase);

  q.saveQueue("t", { pending: [goal(1), goal(2), goal(3)], failed: [] });
  server.offline = true;

  const first = await q.flushQueue("t");
  assert.equal(first.stoppedOffline, true);
  assert.equal(first.sent, 0);
  assert.equal(q.loadQueue("t").pending.length, 3);

  server.offline = false;
  const second = await q.flushQueue("t");

  assert.equal(second.sent, 3);
  assert.equal(server.goals.size, 3);
  assert.equal(q.loadQueue("t").pending.length, 0);
});

test("a goal whose reply was lost is re-sent and still counts once", async () => {
  browser();
  const server = fakeServer();
  const q = loadModule(server.supabase);

  q.saveQueue("t", { pending: [goal(1)], failed: [] });
  server.lostReplies = 1;

  const first = await q.flushQueue("t");
  assert.equal(first.stoppedOffline, true); // phone thinks it failed, keeps it queued
  assert.equal(q.loadQueue("t").pending.length, 1);

  const second = await q.flushQueue("t");
  assert.equal(second.sent, 1);
  assert.equal(server.goals.size, 1); // same client id: one goal, not two
});

test("an action the server refuses moves to 'failed' and does not block the rest", async () => {
  browser();
  const server = fakeServer();
  const q = loadModule(server.supabase);

  q.saveQueue("t", {
    pending: [{ id: "a", kind: "start", matchId: "m1" }, goal(1), goal(2)],
    failed: [],
  });
  server.refuse.add("live_start");

  const result = await q.flushQueue("t");
  const state = q.loadQueue("t");

  assert.equal(result.sent, 2);
  assert.equal(state.pending.length, 0);
  assert.equal(state.failed.length, 1);
  assert.equal(state.failed[0].op.kind, "start");
  assert.match(state.failed[0].message, /not live/);
});

test("queues for different tournaments never mix", async () => {
  browser();
  const server = fakeServer();
  const q = loadModule(server.supabase);

  q.saveQueue("t1", { pending: [goal(1)], failed: [] });
  q.saveQueue("t2", { pending: [goal(2), goal(3)], failed: [] });

  await q.flushQueue("t1");

  assert.equal(q.loadQueue("t1").pending.length, 0);
  assert.equal(q.loadQueue("t2").pending.length, 2);
});

test("a corrupt saved queue is treated as empty, not a crash", () => {
  browser();
  const q = loadModule(fakeServer().supabase);

  window.localStorage.setItem("gs-live-queue:t", "{not json");

  assert.deepEqual(q.loadQueue("t"), { pending: [], failed: [] });
});

test("scorekeeper token is sent with every action", async () => {
  browser();
  const seen = [];
  const q = loadModule({
    async rpc(name, args) {
      seen.push(args.p_token);
      return { data: {}, error: null };
    },
  });

  q.saveQueue("t", { pending: [goal(1), { id: "u", kind: "undo", goalId: "g1" }], failed: [] });
  await q.flushQueue("t", "secret-token");

  assert.deepEqual(seen, ["secret-token", "secret-token"]);
});
