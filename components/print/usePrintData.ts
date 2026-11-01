"use client";

import { useEffect, useState } from "react";

import { supabase } from "@/lib/supabase";

export type PrintTournament = {
  id: string;
  name: string;
  venue: string | null;
  starts_on: string | null;
  ends_on: string | null;
  logo_url: string | null;
};
export type PrintTeam = { id: string; name: string };
export type PrintMatch = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
  status: string;
  stage: string;
  round_number: number;
  scheduled_at: string | null;
  location: string | null;
};

type State =
  | { status: "loading" }
  | { status: "notfound" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      tournament: PrintTournament;
      teams: PrintTeam[];
      matches: PrintMatch[];
    };

/**
 * Loads what a printed page needs. It uses the visitor's own session, so the
 * organiser can print a draft while everyone else sees "not found".
 */
export function usePrintData(slug: string): State {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let active = true;

    async function load() {
      const tournamentResult = await supabase
        .from("tournaments")
        .select("id, name, venue, starts_on, ends_on, logo_url")
        .eq("public_slug", slug)
        .maybeSingle();

      if (!active) return;

      if (tournamentResult.error) {
        setState({ status: "error", message: tournamentResult.error.message });
        return;
      }

      if (!tournamentResult.data) {
        setState({ status: "notfound" });
        return;
      }

      const tournament = tournamentResult.data as PrintTournament;
      const [teams, matches] = await Promise.all([
        supabase.from("teams").select("id, name").eq("tournament_id", tournament.id).order("name"),
        supabase
          .from("matches")
          .select(
            "id, home_team_id, away_team_id, home_score, away_score, status, stage, round_number, scheduled_at, location"
          )
          .eq("tournament_id", tournament.id)
          .order("round_number", { ascending: true })
          .order("scheduled_at", { ascending: true, nullsFirst: false }),
      ]);

      if (!active) return;

      if (teams.error || matches.error) {
        setState({
          status: "error",
          message: teams.error?.message ?? matches.error?.message ?? "Could not load.",
        });
        return;
      }

      setState({
        status: "ready",
        tournament,
        teams: (teams.data ?? []) as PrintTeam[],
        matches: (matches.data ?? []) as PrintMatch[],
      });
    }

    void load();

    return () => {
      active = false;
    };
  }, [slug]);

  return state;
}

export function formatDateRange(start: string | null, end: string | null): string | null {
  const fmt = (value: string) =>
    new Date(`${value}T00:00:00`).toLocaleDateString([], { dateStyle: "long" });

  if (start && end && start !== end) return `${fmt(start)} to ${fmt(end)}`;
  if (start) return fmt(start);
  if (end) return fmt(end);

  return null;
}
