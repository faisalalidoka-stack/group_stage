"use client";

import { useState } from "react";
import { Compass, Eye, EyeOff, Loader2 } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { describeDbError } from "@/lib/squad";

export type Visibility = "DRAFT" | "PUBLISHED";

type Props = {
  tournamentId: string;
  visibility: Visibility;
  onChanged: (visibility: Visibility) => void;
  /** Whether the tournament is listed on /explore (phase10.sql). */
  listed?: boolean;
  onListedChanged?: (listed: boolean) => void;
  /** A slim banner (used at the top of a draft) instead of the full card. */
  compact?: boolean;
};

export default function PublishPanel({
  tournamentId,
  visibility,
  onChanged,
  listed = false,
  onListedChanged,
  compact = false,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isDraft = visibility === "DRAFT";

  async function changeListed(next: boolean) {
    setBusy(true);
    setError("");

    const { error: updateError } = await supabase
      .from("tournaments")
      .update({ listed: next })
      .eq("id", tournamentId);

    setBusy(false);

    if (updateError) {
      setError(
        /listed/i.test(updateError.message)
          ? "Listing needs the latest database update (supabase/phase10.sql)."
          : describeDbError(updateError, "Could not change listing.")
      );
      return;
    }

    onListedChanged?.(next);
  }

  async function change(next: Visibility) {
    if (
      next === "DRAFT" &&
      !window.confirm(
        "Take this tournament offline? Its public link, QR code and share cards will stop working until you publish again."
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");

    const { error: updateError } = await supabase
      .from("tournaments")
      .update({ visibility: next })
      .eq("id", tournamentId);

    setBusy(false);

    if (updateError) {
      setError(describeDbError(updateError, "Could not change visibility."));
      return;
    }

    onChanged(next);
  }

  const button = (
    <button
      onClick={() => change(isDraft ? "PUBLISHED" : "DRAFT")}
      disabled={busy}
      className={
        isDraft
          ? "flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
          : "flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-gray-300 hover:bg-white/5 disabled:opacity-50"
      }
    >
      {busy ? (
        <Loader2 size={15} className="animate-spin" />
      ) : isDraft ? (
        <Eye size={15} />
      ) : (
        <EyeOff size={15} />
      )}
      {isDraft ? "Publish" : "Move back to draft"}
    </button>
  );

  if (compact) {
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-yellow-400/20 bg-yellow-400/10 px-5 py-4">
        <div>
          <p className="text-sm font-bold text-yellow-200">Draft: only you can see this</p>
          <p className="text-xs text-yellow-200/70">
            Set up teams and registration first. Publish when you want followers to see it.
          </p>
          {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
        </div>
        {button}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">Visibility</h3>
          <p className="mt-1 text-sm text-gray-500">
            {isDraft
              ? "Draft: hidden from everyone but you. Captain registration links still work."
              : "Published: anyone with the link can follow this tournament."}
          </p>
          {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              isDraft ? "bg-yellow-400/15 text-yellow-200" : "bg-emerald-400/15 text-emerald-300"
            }`}
          >
            {isDraft ? "DRAFT" : "PUBLISHED"}
          </span>
          {button}
        </div>
      </div>

      {!isDraft && onListedChanged && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div className="flex items-start gap-3">
            <Compass size={18} className="mt-0.5 text-emerald-400" />
            <div>
              <h4 className="text-sm font-bold">Show on the Explore page</h4>
              <p className="mt-0.5 text-sm text-gray-500">
                {listed
                  ? "Listed: anyone browsing Explore can find this tournament."
                  : "Not listed: only people with your link can find it."}
              </p>
            </div>
          </div>
          <button
            onClick={() => changeListed(!listed)}
            disabled={busy}
            className={
              listed
                ? "rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-gray-300 hover:bg-white/5 disabled:opacity-50"
                : "rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
            }
          >
            {listed ? "Remove from Explore" : "List on Explore"}
          </button>
        </div>
      )}
    </div>
  );
}
