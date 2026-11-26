"use client";

import { useEffect, useRef, useState } from "react";

import { supabase } from "@/lib/supabase";
import type { Goal, Match, MatchStatus, Player, Team, Tournament } from "@/types";

export type NewsItem = {
  id: string;
  title: string | null;
  body: string;
  pinned: boolean;
  createdAt: string;
};

export type FullMatch = Match & { homeTeam: Team; awayTeam: Team };

export type PublicTournamentData = {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  matches: FullMatch[];
  goals: Goal[];
  news: NewsItem[];
};

type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);

/**
 * Loads everything a read-only public view needs (the venue screen uses this)
 * and keeps it fresh: Supabase realtime when available, plus a gentle poll so
 * a screen left running all day still catches up if the connection drops.
 */
export function usePublicTournament(slug: string, pollMs = 30000) {
  const [data, setData] = useState<PublicTournamentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const matchIds = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;

    async function load() {
      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select("*")
        .eq("public_slug", slug)
        .maybeSingle();

      if (!mounted) return;

      if (tErr || !t) {
        // On a refresh keep showing what we have rather than blanking a TV.
        if (!data) setError(tErr?.message ?? "Tournament not found.");
        setLoading(false);
        return;
      }

      const trow = t as Row;
      const tournament: Tournament = {
        id: String(trow.id),
        adminId: String(trow.admin_id ?? ""),
        name: String(trow.name ?? ""),
        format: trow.format === "SINGLE_ELIMINATION" ? "SINGLE_ELIMINATION" : "ROUND_ROBIN",
        publicSlug: String(trow.public_slug),
        createdAt: String(trow.created_at ?? ""),
        logoUrl: str(trow.logo_url),
        coverUrl: str(trow.cover_url),
        venue: str(trow.venue),
        startsOn: str(trow.starts_on),
        endsOn: str(trow.ends_on),
      };

      const teamsRes = await supabase
        .from("teams")
        .select("*")
        .eq("tournament_id", tournament.id)
        .order("name");

      const teams: Team[] = ((teamsRes.data ?? []) as Row[]).map((r) => ({
        id: String(r.id),
        tournamentId: String(r.tournament_id),
        name: String(r.name ?? ""),
        logoUrl: str(r.logo_url),
        points: num(r.points),
        played: num(r.played),
        won: num(r.won),
        drawn: num(r.drawn),
        lost: num(r.lost),
        goalsFor: num(r.goals_for),
        goalsAgainst: num(r.goals_against),
        goalDiff: num(r.goal_diff),
        primaryColor: str(r.primary_color),
        secondaryColor: str(r.secondary_color),
      }));

      const teamIds = teams.map((x) => x.id);

      const [playersRes, matchesRes, newsRes] = await Promise.all([
        teamIds.length
          ? supabase.from("players").select("id, team_id, name, number").in("team_id", teamIds)
          : Promise.resolve({ data: [] as Row[], error: null }),
        supabase
          .from("matches")
          .select("*")
          .eq("tournament_id", tournament.id)
          .order("round_number")
          .order("scheduled_at", { ascending: true, nullsFirst: true }),
        // Optional: a failure (phase9 not applied) just means "no news".
        supabase
          .from("announcements")
          .select("id, title, body, pinned, created_at")
          .eq("tournament_id", tournament.id)
          .order("pinned", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(10),
      ]);

      if (!mounted) return;

      if (playersRes.error || matchesRes.error) {
        if (!data) setError(playersRes.error?.message ?? matchesRes.error?.message ?? "Failed to load.");
        setLoading(false);
        return;
      }

      const teamById = new Map(teams.map((x) => [x.id, x]));

      const matches: FullMatch[] = [];
      for (const r of (matchesRes.data ?? []) as Row[]) {
        const homeTeam = teamById.get(String(r.home_team_id));
        const awayTeam = teamById.get(String(r.away_team_id));
        if (!homeTeam || !awayTeam) continue;

        matches.push({
          id: String(r.id),
          tournamentId: String(r.tournament_id),
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          homeScore: num(r.home_score),
          awayScore: num(r.away_score),
          status: (str(r.status) ?? "SCHEDULED") as MatchStatus,
          stage: (str(r.stage) ?? "GROUP") as Match["stage"],
          roundNumber: num(r.round_number, 1),
          scheduledAt: str(r.scheduled_at),
          location: str(r.location),
          refereeName: str(r.referee_name),
          mvpPlayerId: str(r.mvp_player_id),
          homePenalties: typeof r.home_penalties === "number" ? r.home_penalties : null,
          awayPenalties: typeof r.away_penalties === "number" ? r.away_penalties : null,
          bracketSlot: typeof r.bracket_slot === "number" ? r.bracket_slot : null,
          homeTeam,
          awayTeam,
        });
      }

      matchIds.current = new Set(matches.map((m) => m.id));

      let goals: Goal[] = [];
      if (matches.length) {
        const goalsRes = await supabase
          .from("goals")
          .select("id, match_id, player_id, minute, own_goal")
          .in("match_id", [...matchIds.current]);

        goals = ((goalsRes.data ?? []) as Row[]).map((r) => ({
          id: String(r.id),
          matchId: String(r.match_id),
          playerId: String(r.player_id),
          minute: num(r.minute),
          ownGoal: r.own_goal === true,
        }));
      }

      if (!mounted) return;

      setData({
        tournament,
        teams,
        players: ((playersRes.data ?? []) as Row[]).map((r) => ({
          id: String(r.id),
          teamId: String(r.team_id),
          name: String(r.name ?? ""),
          number: typeof r.number === "number" ? r.number : null,
        })),
        matches,
        goals,
        news: newsRes.error
          ? []
          : ((newsRes.data ?? []) as Row[]).map((r) => ({
              id: String(r.id),
              title: str(r.title),
              body: String(r.body ?? ""),
              pinned: r.pinned === true,
              createdAt: String(r.created_at ?? ""),
            })),
      });
      setError(null);
      setLoading(false);
    }

    void load();

    return () => {
      mounted = false;
    };
    // `data` is intentionally left out: it is only read to avoid blanking the
    // screen when a background refresh fails.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, reloadKey]);

  const tournamentId = data?.tournament.id;

  useEffect(() => {
    if (!tournamentId) return;

    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setReloadKey((k) => k + 1), 400);
    };

    const filter = `tournament_id=eq.${tournamentId}`;
    const channel = supabase
      .channel(`screen-${tournamentId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements", filter }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "goals" }, (payload) => {
        const row = { ...(payload.old ?? {}), ...(payload.new ?? {}) } as { match_id?: string };
        if (row.match_id && !matchIds.current.has(row.match_id)) return;
        schedule();
      })
      .subscribe();

    const poll = setInterval(() => setReloadKey((k) => k + 1), pollMs);

    return () => {
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [tournamentId, pollMs]);

  return { data, loading, error };
}
