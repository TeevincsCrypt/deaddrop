"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { readGame, readGameEvents, type GameEvent } from "@/lib/chain";
import { IS_CONFIGURED } from "@/lib/config";
import { Phase, type GameSnapshot } from "@/lib/game";
import type { Statement } from "@/lib/ghost-brain";

export function useGame(gameId: bigint | null) {
  const game = useQuery({
    queryKey: ["game", gameId?.toString()],
    queryFn: () => readGame(gameId!),
    enabled: IS_CONFIGURED && !!gameId && gameId > 0n,
    refetchInterval: (q) => {
      const p = q.state.data?.phase;
      return p === Phase.Finished || p === Phase.Cancelled ? 20_000 : 3_500;
    },
  });
  const events = useQuery({
    queryKey: [
      "events",
      gameId?.toString(),
      game.data && `${game.data.updatedAt}:${game.data.phase}:${game.data.currentMission}:${game.data.submittedMask}:${game.data.playerCount}`,
    ],
    queryFn: () => readGameEvents(gameId!, game.data!.createdBlock),
    enabled: !!game.data,
    placeholderData: (prev) => prev,
    refetchInterval: 15_000,
  });
  return { game: game.data, events: events.data ?? [], error: game.error, isLoading: game.isLoading, refetch: game.refetch };
}

export type GhostRoster = {
  contractConfigured: boolean;
  soloEnabled: boolean;
  keeperEnabled: boolean;
  keeper: string | null;
  ghosts: { persona: "ANALYST" | "OPPORTUNIST" | "PHANTOM"; address: string }[];
};

export function useGhostRoster() {
  return useQuery({
    queryKey: ["ghosts"],
    queryFn: async () => (await (await fetch("/api/ghosts")).json()) as GhostRoster,
    staleTime: 60_000,
  });
}

export function isSoloGame(g: GameSnapshot | undefined, roster: GhostRoster | undefined) {
  if (!g || !roster || !g.inviteOnly || roster.ghosts.length !== 3) return false;
  const inv = new Set(g.invitees.map((a) => a.toLowerCase()));
  return roster.ghosts.every((x) => inv.has(x.address.toLowerCase()));
}

export type TickActivity = { at: number; persona: string; kind: string; hash: string };

/**
 * Drives the server-side Ghost turns and the reveal keeper. Purely a nudge: the server reads
 * the chain and decides what (if anything) is due. Requests are sequential, never overlapping.
 */
export function useTicker(game: GameSnapshot | undefined, solo: boolean, keeperEnabled: boolean) {
  const [activity, setActivity] = useState<TickActivity[]>([]);
  const [waiting, setWaiting] = useState<string[]>([]);
  const busy = useRef(false);
  const phase = game?.phase;
  const id = game?.id;
  const needsKeeper = phase === Phase.MissionReveal || phase === Phase.VoteReveal;
  const active = !!id && phase !== Phase.Finished && phase !== Phase.Cancelled && (solo || (keeperEnabled && needsKeeper));

  useEffect(() => {
    if (!active || !id) return;
    let stop = false;
    const run = async () => {
      if (busy.current || stop) return;
      busy.current = true;
      try {
        const res = await fetch("/api/tick", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ gameId: id.toString() }),
        });
        const r = (await res.json()) as { sent?: TickActivity[]; waiting?: string[] };
        if (r.sent?.length) setActivity((a) => [...r.sent!.map((s) => ({ ...s, at: Date.now() })), ...a].slice(0, 40));
        setWaiting(r.waiting ?? []);
      } catch {
        /* transient */
      } finally {
        busy.current = false;
      }
    };
    run();
    const t = setInterval(run, 5_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [active, id]);

  return { activity, waiting };
}

export function useGhostComms(game: GameSnapshot | undefined, solo: boolean) {
  return useQuery({
    queryKey: ["comms", game?.id.toString(), game?.phase, game?.currentMission, game?.outcomes.join(",")],
    queryFn: async () =>
      ((await (await fetch(`/api/comms?gameId=${game!.id}`)).json()) as { statements: Statement[] }).statements,
    enabled: !!game && solo && game.phase !== Phase.Lobby,
    placeholderData: (prev) => prev,
    staleTime: Infinity,
    retry: 3,
  });
}

export const eventsNamed = (events: GameEvent[], name: string) => events.filter((e) => e.name === name);
