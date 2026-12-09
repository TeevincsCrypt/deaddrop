// Shared (browser + server) game model. Mirrors the constants in contracts/DeadDrop.sol.
import type { Address, Hex } from "viem";

export const PLAYERS = 4;
export const MISSIONS = 3;
export const SUPPORT_REQUIRED = 2;
export const VOTES_TO_CATCH = 2;

export enum Phase {
  Lobby = 0,
  Mission = 1,
  MissionReveal = 2,
  Voting = 3,
  VoteReveal = 4,
  Finished = 5,
  Cancelled = 6,
}

export const PHASE_LABEL: Record<Phase, string> = {
  [Phase.Lobby]: "RECRUITMENT",
  [Phase.Mission]: "MISSION ACTIVE",
  [Phase.MissionReveal]: "DECRYPTING OUTCOME",
  [Phase.Voting]: "TRIBUNAL",
  [Phase.VoteReveal]: "DECRYPTING VERDICT",
  [Phase.Finished]: "DECLASSIFIED",
  [Phase.Cancelled]: "ABORTED",
};

export const Action = {
  SUPPORT: 0,
  SABOTAGE: 1,
  BLEND_IN: 2,
  PROTECT_BASE: 4,
} as const;
export const protect = (seat: number) => Action.PROTECT_BASE + seat;

export enum Outcome {
  Success = 0,
  Compromised = 1,
  Intercepted = 2,
  Pending = 255,
}

export const OUTCOME_LABEL: Record<number, string> = {
  0: "MISSION SUCCESS",
  1: "MISSION COMPROMISED",
  2: "SABOTAGE INTERCEPTED",
  255: "PENDING",
};

export const SEAT_UNKNOWN = 255;
export const ZERO_HANDLE = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;

export type GameSnapshot = {
  id: bigint;
  host: Address;
  phase: Phase;
  inviteOnly: boolean;
  playerCount: number;
  currentMission: number;
  submittedMask: number;
  compromisedCount: number;
  moleVotes: number;
  moleSeat: number;
  agentsWin: boolean;
  createdAt: number;
  updatedAt: number;
  createdBlock: bigint;
  players: Address[];
  names: string[];
  invitees: Address[];
  outcomes: number[];
};

export const hasSubmitted = (g: GameSnapshot, seat: number) => (g.submittedMask & (1 << seat)) !== 0;
export const submittedCount = (g: GameSnapshot) =>
  [0, 1, 2, 3].reduce((n, s) => n + (hasSubmitted(g, s) ? 1 : 0), 0);
export const seatOf = (g: GameSnapshot, addr?: string) =>
  addr ? g.players.findIndex((p) => p.toLowerCase() === addr.toLowerCase()) : -1;
export const revealedOutcomes = (g: GameSnapshot) => g.outcomes.filter((o) => o !== Outcome.Pending);

export type Briefing = {
  code: string;
  name: string;
  location: string;
  objective: string;
  threat: string;
};

export const BRIEFINGS: Briefing[] = [
  {
    code: "MISSION 001",
    name: "OPERATION BLACKOUT",
    location: "VIENNA — HOTEL SACHER, SUITE 412",
    objective: "Recover a classified intelligence package from a dead drop before the courier is burned.",
    threat: "Counter-intelligence believes an insider will tip off the courier's handlers.",
  },
  {
    code: "MISSION 002",
    name: "OPERATION GLASS HARBOR",
    location: "ROTTERDAM — CONTAINER TERMINAL 7",
    objective: "Intercept an encrypted drive before it leaves port aboard the MV Kestrel.",
    threat: "Last night's comms intercept was leaked. Someone on this team is talking.",
  },
  {
    code: "MISSION 003",
    name: "OPERATION LAST LIGHT",
    location: "ISTANBUL — CISTERN BENEATH SULTANAHMET",
    objective: "Extract the asset CARDINAL before the network is rolled up at dawn.",
    threat: "Final window. If the Mole strikes again, the entire network collapses.",
  },
];

/** Public profile flavour for seats. Ghost seats use their personality; humans get a generic dossier. */
export const GHOST_PROFILES = {
  ANALYST: {
    title: "THE ANALYST",
    blurb: "Observant. Conservative. Builds a case before acting.",
  },
  OPPORTUNIST: {
    title: "THE OPPORTUNIST",
    blurb: "Aggressive. Takes risks. Not above looking suspicious.",
  },
  PHANTOM: {
    title: "THE PHANTOM",
    blurb: "Unpredictable. Unreadable. Nobody knows which side they play.",
  },
} as const;
export type GhostPersona = keyof typeof GHOST_PROFILES;
export const GHOST_PERSONAS: GhostPersona[] = ["ANALYST", "OPPORTUNIST", "PHANTOM"];

export const agentId = (addr: string, seat: number) => `AGT-${seat + 1}${addr.slice(2, 5).toUpperCase()}-${addr.slice(-3).toUpperCase()}`;

export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
