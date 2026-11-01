"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Megaphone, Pencil, Pin, Trash2, X } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { describeDbError } from "@/lib/squad";

type Row = {
  id: string;
  title: string | null;
  body: string;
  pinned: boolean;
  created_at: string;
};

const inputClass =
  "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-3 text-sm outline-none focus:border-emerald-400";

export default function AnnouncementsManager({
  tournamentId,
  published,
}: {
  tournamentId: string;
  published: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from("announcements")
      .select("id, title, body, pinned, created_at")
      .eq("tournament_id", tournamentId)
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false });

    if (loadError) {
      setError(describeDbError(loadError, "Could not load announcements. Has phase9.sql been run?"));
    } else {
      setRows((data ?? []) as Row[]);
    }

    setLoading(false);
  }, [tournamentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setTitle("");
    setBody("");
    setPinned(false);
  }

  function startEdit(row: Row) {
    setEditingId(row.id);
    setTitle(row.title ?? "");
    setBody(row.body);
    setPinned(row.pinned);
    setError("");
  }

  async function save() {
    const cleanBody = body.trim();

    if (!cleanBody) {
      setError("Write a message first.");
      return;
    }

    setBusy(true);
    setError("");

    const payload = {
      title: title.trim() || null,
      body: cleanBody,
      pinned,
    };

    const { error: saveError } = editingId
      ? await supabase.from("announcements").update(payload).eq("id", editingId)
      : await supabase.from("announcements").insert({ ...payload, tournament_id: tournamentId });

    setBusy(false);

    if (saveError) {
      setError(describeDbError(saveError, "Could not save the announcement."));
      return;
    }

    reset();
    await load();
  }

  async function remove(row: Row) {
    if (!window.confirm("Delete this announcement?")) return;

    const { error: deleteError } = await supabase.from("announcements").delete().eq("id", row.id);

    if (deleteError) {
      setError(describeDbError(deleteError, "Could not delete the announcement."));
      return;
    }

    if (editingId === row.id) reset();
    await load();
  }

  async function togglePin(row: Row) {
    const { error: updateError } = await supabase
      .from("announcements")
      .update({ pinned: !row.pinned })
      .eq("id", row.id);

    if (updateError) {
      setError(describeDbError(updateError, "Could not update the announcement."));
      return;
    }

    await load();
  }

  return (
    <section className="mt-6 space-y-6">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Megaphone size={18} className="text-emerald-400" />
          <h2 className="text-lg font-bold">{editingId ? "Edit announcement" : "News & announcements"}</h2>
        </div>
        <p className="mt-1 text-sm text-gray-500">
          Short updates shown at the top of the public tournament page: delays, pitch changes,
          reminders.{" "}
          {!published && "Nobody else can see them until you publish the tournament."}
        </p>

        {error && (
          <p className="mt-4 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}

        <div className="mt-4 space-y-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            placeholder="Headline (optional)"
            className={inputClass}
          />
          <div>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={1000}
              rows={4}
              placeholder="What do followers need to know?"
              className={inputClass}
            />
            <p className="mt-1 text-right text-xs text-gray-600">{body.length}/1000</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            Pin to the top
          </label>
          <div className="flex gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
            >
              {busy && <Loader2 size={15} className="animate-spin" />}
              {editingId ? "Save changes" : "Post announcement"}
            </button>
            {editingId && (
              <button
                onClick={reset}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-300 hover:bg-white/5"
              >
                <X size={15} /> Cancel
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {loading && <p className="text-sm text-gray-500">Loading...</p>}
        {!loading && rows.length === 0 && (
          <p className="rounded-2xl border border-dashed border-white/10 px-6 py-8 text-center text-sm text-gray-600">
            No announcements yet.
          </p>
        )}
        {rows.map((row) => (
          <div key={row.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {row.pinned && (
                  <p className="mb-1 flex items-center gap-1 text-xs font-bold text-emerald-400">
                    <Pin size={12} /> Pinned
                  </p>
                )}
                {row.title && <p className="font-bold">{row.title}</p>}
                <p className="mt-1 whitespace-pre-wrap text-sm text-gray-300">{row.body}</p>
                <p className="mt-2 text-xs text-gray-600">
                  {new Date(row.created_at).toLocaleString([], {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  onClick={() => togglePin(row)}
                  title={row.pinned ? "Unpin" : "Pin"}
                  className="rounded-lg p-2 text-gray-500 hover:bg-white/5 hover:text-emerald-400"
                >
                  <Pin size={16} />
                </button>
                <button
                  onClick={() => startEdit(row)}
                  title="Edit"
                  className="rounded-lg p-2 text-gray-500 hover:bg-white/5 hover:text-white"
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => remove(row)}
                  title="Delete"
                  className="rounded-lg p-2 text-gray-500 hover:bg-white/5 hover:text-red-400"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
