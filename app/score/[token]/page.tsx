"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Loader2, Trophy } from "lucide-react";

import { supabase } from "@/lib/supabase";
import LiveScoring from "@/components/live/LiveScoring";

type LinkInfo = {
  valid: boolean;
  reason: "not_found" | "revoked" | "expired" | null;
  tournament_id?: string;
  tournament_name?: string;
  label?: string | null;
  expires_at?: string;
};

const reasonText: Record<string, string> = {
  not_found: "This scoring link is not valid. Check that you copied the whole link.",
  revoked: "The organiser has switched this link off.",
  expired: "This scoring link has expired. Ask the organiser for a new one.",
};

export default function ScorekeeperPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function check() {
      const { data, error: rpcError } = await supabase.rpc("get_scorekeeper_link", {
        p_token: token,
      });

      if (!active) return;

      if (rpcError) {
        setError(rpcError.message);
        return;
      }

      setInfo(data as LinkInfo);
    }

    void check();

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="min-h-screen bg-[#07090d] px-4 py-6 text-white">
      <div className="mx-auto max-w-xl">
        <div className="mb-5 flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-black">
            <Trophy size={19} />
          </div>
          <div className="min-w-0">
            <p className="truncate font-bold">{info?.tournament_name ?? "Group Stage"}</p>
            <p className="text-xs text-gray-500">
              Scorekeeper{info?.label ? `: ${info.label}` : ""}
            </p>
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}

        {!info && !error && (
          <div className="flex items-center gap-3 text-gray-400">
            <Loader2 size={20} className="animate-spin" />
            Checking link...
          </div>
        )}

        {info && !info.valid && (
          <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-6 text-center text-gray-300">
            {reasonText[info.reason ?? "not_found"]}
          </p>
        )}

        {info?.valid && info.tournament_id && (
          <LiveScoring tournamentId={info.tournament_id} token={token} />
        )}
      </div>
    </main>
  );
}
