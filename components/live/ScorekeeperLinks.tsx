"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Plus } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { describeDbError } from "@/lib/squad";
import { getSiteUrl } from "@/lib/site";

type LinkRow = {
  id: string;
  label: string | null;
  token: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
};

const DURATIONS = [
  { label: "6 hours", hours: 6 },
  { label: "1 day", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "7 days", hours: 168 },
];

export default function ScorekeeperLinks({ tournamentId }: { tournamentId: string }) {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState("");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from("scorekeeper_links")
      .select("id, label, token, expires_at, revoked_at, created_at")
      .eq("tournament_id", tournamentId)
      .order("created_at", { ascending: false });

    if (loadError) {
      setError(
        describeDbError(loadError, "Could not load scorekeeper links. Has phase8.sql been run?")
      );
    } else {
      setLinks((data ?? []) as LinkRow[]);
      setNow(Date.now());
    }

    setLoading(false);
  }, [tournamentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    setError("");

    const { error: rpcError } = await supabase.rpc("create_scorekeeper_link", {
      p_tournament_id: tournamentId,
      p_label: label.trim() || null,
      p_expires_at: new Date(Date.now() + hours * 3600_000).toISOString(),
    });

    setBusy(false);

    if (rpcError) {
      setError(describeDbError(rpcError, "Could not create the link."));
      return;
    }

    setLabel("");
    await load();
  }

  async function revoke(id: string) {
    if (!window.confirm("Stop this link working? Anyone using it will be locked out.")) return;

    const { error: updateError } = await supabase
      .from("scorekeeper_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id);

    if (updateError) {
      setError(describeDbError(updateError, "Could not revoke the link."));
      return;
    }

    await load();
  }

  async function copy(token: string) {
    const url = `${getSiteUrl()}/score/${token}`;

    try {
      await navigator.clipboard.writeText(url);
      setCopied(token);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex items-center gap-2">
        <Link2 size={17} className="text-emerald-400" />
        <h3 className="font-bold">Scorekeeper links</h3>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Give a helper a link and they can score this tournament&apos;s matches from their phone.
        They cannot change anything else. Links expire and you can switch one off at any time.
      </p>

      {error && (
        <p className="mt-3 rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={60}
          placeholder="Who is it for? (e.g. Pitch 2)"
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-emerald-400"
        />
        <select
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
          className="rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-emerald-400"
        >
          {DURATIONS.map((d) => (
            <option key={d.hours} value={d.hours}>
              {d.label}
            </option>
          ))}
        </select>
        <button
          onClick={create}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
          Create
        </button>
      </div>

      <div className="mt-4 space-y-2">
        {loading && <p className="text-sm text-gray-500">Loading...</p>}
        {!loading && links.length === 0 && (
          <p className="text-sm text-gray-600">No links yet.</p>
        )}
        {links.map((l) => {
          const expired = now > 0 && new Date(l.expires_at).getTime() <= now;
          const active = !l.revoked_at && !expired;

          return (
            <div
              key={l.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{l.label || "Scorekeeper"}</p>
                <p className="text-xs text-gray-500">
                  {l.revoked_at
                    ? "Switched off"
                    : expired
                      ? "Expired"
                      : `Works until ${new Date(l.expires_at).toLocaleString()}`}
                </p>
              </div>
              {active && (
                <>
                  <button
                    onClick={() => copy(l.token)}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-400/20"
                  >
                    {copied === l.token ? <Check size={14} /> : <Copy size={14} />}
                    {copied === l.token ? "Copied" : "Copy link"}
                  </button>
                  <button
                    onClick={() => revoke(l.id)}
                    className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-gray-400 hover:border-red-400/30 hover:text-red-300"
                  >
                    Switch off
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
