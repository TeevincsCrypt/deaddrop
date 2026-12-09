import "server-only";
import type { Address, Hex } from "viem";
import { deadDropAbi } from "../abi";
import { publicClient, readGame, readGameEvents, readHandle, readPendingReveal, type GameEvent } from "../chain";
import { DEADDROP_ADDRESS } from "../config";
import { hasSubmitted, Outcome, Phase, type GameSnapshot } from "../game";
import {
  decideAction,
  decideVote,
  missionStatement,
  openingStatement,
  tribunalStatement,
  type GhostView,
  type PublicState,
  type Statement,
} from "../ghost-brain";
import { ghostRng, ghosts, keeper, SERVER_RPC_URL, type Ghost } from "./env";
import { encryptU8For, ghostDecrypt, kmsPublicDecrypt } from "./fhe-node";

const client = () => publicClient(SERVER_RPC_URL);
const contract = { address: DEADDROP_ADDRESS, abi: deadDropAbi } as const;

// ── helpers ───────────────────────────────────────────────────────────────────

export function ghostRoster() {
  const g = ghosts();
  return g ? g.map((x) => ({ persona: x.persona, address: x.account.address })) : null;
}

/** A Solo game is an invite-only room whose three invitees are exactly our Ghost wallets. */
export function isSoloGame(g: GameSnapshot): boolean {
  const gs = ghosts();
  if (!gs || !g.inviteOnly) return false;
  const inv = new Set(g.invitees.map((a) => a.toLowerCase()));
  return gs.every((x) => inv.has(x.account.address.toLowerCase()));
}

function ghostSeats(g: GameSnapshot): { ghost: Ghost; seat: number }[] {
  const gs = ghosts() ?? [];
  return gs
    .map((ghost) => ({ ghost, seat: g.players.findIndex((p) => p.toLowerCase() === ghost.account.address.toLowerCase()) }))
    .filter((x) => x.seat >= 0);
}

// Decrypted plaintexts are immutable per handle, so cache by handle.
const plainCache = new Map<string, bigint | boolean | Hex>();
async function decryptOwn(ghost: Ghost, handles: Hex[]) {
  const need = handles.filter((h) => !plainCache.has(`${ghost.account.address}:${h}`) && !/^0x0+$/.test(h));
  if (need.length) {
    // One retry: a decryption request can fail transiently (relayer busy / local mock log race).
    const res = await ghostDecrypt(ghost.account, need).catch(async () => {
      await new Promise((r) => setTimeout(r, 800));
      return ghostDecrypt(ghost.account, need);
    });
    for (const h of need) plainCache.set(`${ghost.account.address}:${h}`, res[h]);
  }
  return (h: Hex) => plainCache.get(`${ghost.account.address}:${h}`);
}

/** Builds ONE Ghost's private view, using only ciphertexts its own wallet may decrypt. */
async function privateView(g: GameSnapshot, ghost: Ghost, seat: number): Promise<GhostView> {
  const roleH = await readHandle("roleHandle", [g.id, seat], client());
  const resolved = g.outcomes.map((o, m) => (o !== Outcome.Pending ? m : -1)).filter((m) => m >= 0);
  const intelH = await Promise.all(resolved.map((m) => readHandle("intelHandle", [g.id, m, seat], client())));
  const actH = await Promise.all(resolved.map((m) => readHandle("actionHandle", [g.id, m, seat], client())));
  const get = await decryptOwn(ghost, [roleH, ...intelH, ...actH]);
  const myIntel: (boolean | undefined)[] = [];
  const myActions: (number | undefined)[] = [];
  resolved.forEach((m, i) => {
    myIntel[m] = get(intelH[i]) === true;
    const a = get(actH[i]);
    myActions[m] = a === undefined ? undefined : Number(a);
  });
  return { seat, persona: ghost.persona, isMole: get(roleH) === true, myActions, myIntel, rng: ghostRng(g.id, seat) };
}

const truncate = (v: GhostView, upTo: number): GhostView => ({
  ...v,
  myActions: v.myActions.slice(0, upTo),
  myIntel: v.myIntel.slice(0, upTo),
});

export function parseAccusations(events: GameEvent[], g: GameSnapshot) {
  const ghostSet = new Set((ghosts() ?? []).map((x) => x.account.address.toLowerCase()));
  const out: PublicState["humanAccusations"] = [];
  let revealed = 0;
  for (const e of events) {
    if (e.name === "MissionResolved") revealed++;
    if (e.name !== "Transmission") continue;
    const seat = Number(e.args.seat);
    if (ghostSet.has(g.players[seat]?.toLowerCase())) continue;
    const m = /^ACCUSE:(\d)/.exec(String(e.args.message));
    if (m) out.push({ by: seat, target: Number(m[1]), round: revealed });
  }
  return out;
}

function publicState(g: GameSnapshot, events: GameEvent[]): PublicState {
  const ghostSet = new Set((ghosts() ?? []).map((x) => x.account.address.toLowerCase()));
  return {
    gameId: g.id,
    names: g.names,
    humanSeats: g.players.map((p, i) => (ghostSet.has(p.toLowerCase()) ? -1 : i)).filter((i) => i >= 0),
    outcomes: g.outcomes,
    compromisedCount: g.compromisedCount,
    currentMission: g.currentMission,
    humanAccusations: parseAccusations(events, g),
  };
}

/**
 * Public Ghost comms, derived deterministically from public state and each Ghost's own view.
 * Rounds: 0 = briefing, 1..3 = after each revealed mission, 4 = tribunal.
 */
function buildStatements(g: GameSnapshot, pub: PublicState, views: GhostView[]): Statement[] {
  const out: Statement[] = [];
  if (g.phase === Phase.Lobby || g.phase === Phase.Cancelled) return out;
  for (const v of views) out.push(openingStatement(v));
  for (let m = 0; m < 3; m++) {
    if (pub.outcomes[m] === Outcome.Pending) break;
    const roundPub: PublicState = {
      ...pub,
      outcomes: pub.outcomes.map((o, i) => (i <= m ? o : Outcome.Pending)),
      compromisedCount: pub.outcomes.slice(0, m + 1).filter((o) => o === Outcome.Compromised).length,
      humanAccusations: pub.humanAccusations.filter((a) => a.round <= m),
    };
    const prior = [...out];
    for (const v of views) out.push(missionStatement(truncate(v, m + 1), roundPub, prior, m));
  }
  if (g.phase >= Phase.Voting) {
    const prior = [...out];
    for (const v of views) out.push(tribunalStatement(v, pub, prior));
  }
  return out;
}

// ── comms (public) ────────────────────────────────────────────────────────────

export async function ghostComms(gameId: bigint): Promise<Statement[]> {
  const g = await readGame(gameId, client());
  if (!isSoloGame(g)) return [];
  const events = await readGameEvents(gameId, g.createdBlock, client());
  const pub = publicState(g, events);
  const views = await Promise.all(ghostSeats(g).map(({ ghost, seat }) => privateView(g, ghost, seat)));
  return buildStatements(g, pub, views);
}

// ── tick (Ghost turns + keeper) ──────────────────────────────────────────────

export type TickReport = {
  phase: Phase;
  sent: { seat: number; persona: string; kind: string; hash: Hex }[];
  waiting: string[];
  errors: string[];
};

const inflight = new Map<string, number>(); // key → timestamp, avoids double-sending within one instance
const INFLIGHT_MS = 90_000;
function claim(key: string) {
  const t = inflight.get(key);
  if (t && Date.now() - t < INFLIGHT_MS) return false;
  inflight.set(key, Date.now());
  return true;
}

const DELAY_S: Record<string, number> = { ANALYST: 9, OPPORTUNIST: 3, PHANTOM: 15 };

// When did this phase/mission start, as far as this server can tell? Deliberation delays count
// from here (not from the latest submission, which would make Ghost delays stack). The chain's
// updatedAt is used when it is not ahead of our clock; otherwise the first time we saw the state.
const phaseSeen = new Map<string, number>();
function phaseStart(g: { id: bigint; phase: number; currentMission: number; updatedAt: number }, now: number) {
  const key = `${g.id}:${g.phase}:${g.currentMission}`;
  let t = phaseSeen.get(key);
  if (t === undefined) {
    t = Math.min(g.updatedAt, now);
    phaseSeen.set(key, t);
    if (phaseSeen.size > 500) phaseSeen.delete(phaseSeen.keys().next().value!);
  }
  return t;
}

async function send(
  wallet: NonNullable<ReturnType<typeof keeper>>,
  functionName: "joinGame" | "submitAction" | "castVote" | "revealMission" | "revealVerdict",
  args: readonly unknown[],
): Promise<Hex> {
  const account = wallet.account!;
  const { request } = await client().simulateContract({
    ...contract,
    account,
    functionName,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    args: args as any,
  });
  // Explicit limit with 30% headroom over the estimate (exact estimates can run out of gas).
  const gas = await client().estimateContractGas({ ...contract, account, functionName, args: args as any }); // eslint-disable-line @typescript-eslint/no-explicit-any
  return wallet.writeContract({ ...request, gas: (gas * 13n) / 10n });
}

/** Relays a KMS-signed public decryption for a game awaiting a reveal. Works for any game. */
export async function keeperReveal(g: GameSnapshot, report: TickReport) {
  if (g.phase !== Phase.MissionReveal && g.phase !== Phase.VoteReveal) return;
  const w = keeper();
  if (!w) return void report.errors.push("no keeper wallet configured");
  const key = `${g.id}:reveal:${g.phase}:${g.currentMission}`;
  if (!claim(key)) return void report.waiting.push("reveal already relayed; waiting for confirmation");
  try {
    const handles = await readPendingReveal(g.id, client());
    const res = await kmsPublicDecrypt(handles);
    const fn = g.phase === Phase.MissionReveal ? "revealMission" : "revealVerdict";
    const hash = await send(w, fn, [g.id, res.abiEncodedClearValues, res.decryptionProof]);
    report.sent.push({ seat: -1, persona: "KEEPER", kind: fn, hash });
  } catch (e) {
    inflight.delete(key); // coprocessor may not be done yet — retry next tick
    report.waiting.push(`KMS decryption not ready: ${(e as Error).message.slice(0, 140)}`);
  }
}

export async function tick(gameId: bigint): Promise<TickReport> {
  const g = await readGame(gameId, client());
  const report: TickReport = { phase: g.phase, sent: [], waiting: [], errors: [] };
  await keeperReveal(g, report);
  if (!isSoloGame(g)) return report;

  const now = Math.floor(Date.now() / 1000);
  const gs = ghosts()!;

  if (g.phase === Phase.Lobby) {
    for (const ghost of gs) {
      const seated = g.players.some((p) => p.toLowerCase() === ghost.account.address.toLowerCase());
      if (seated || !claim(`${g.id}:join:${ghost.account.address}`)) continue;
      try {
        const hash = await send(ghost.wallet, "joinGame", [g.id, ghost.persona]);
        report.sent.push({ seat: -1, persona: ghost.persona, kind: "joinGame", hash });
      } catch (e) {
        inflight.delete(`${g.id}:join:${ghost.account.address}`);
        report.errors.push(`${ghost.persona} join: ${(e as Error).message.slice(0, 160)}`);
      }
    }
    return report;
  }

  if (g.phase !== Phase.Mission && g.phase !== Phase.Voting) return report;

  const events = await readGameEvents(gameId, g.createdBlock, client());
  const pub = publicState(g, events);
  const seats = ghostSeats(g);
  const views = await Promise.all(seats.map(({ ghost, seat }) => privateView(g, ghost, seat)));
  const statements = buildStatements(g, pub, views);

  for (let i = 0; i < seats.length; i++) {
    const { ghost, seat } = seats[i];
    if (hasSubmitted(g, seat)) continue;
    const view = views[i];
    const delay = DELAY_S[ghost.persona] + Math.floor(view.rng(`delay:${g.phase}:${g.currentMission}`) * 6);
    if (now - phaseStart(g, now) < delay) {
      report.waiting.push(`${ghost.persona} deliberating`);
      continue;
    }
    const kind = g.phase === Phase.Mission ? "submitAction" : "castVote";
    const key = `${g.id}:${kind}:${g.currentMission}:${seat}`;
    if (!claim(key)) continue;
    try {
      // Decide using only this Ghost's own view + public info, then encrypt client-side-equivalent.
      const value =
        g.phase === Phase.Mission
          ? decideAction(view, pub, statements.filter((s) => s.round <= g.currentMission), g.currentMission)
          : decideVote(view, pub, statements.filter((s) => s.round <= 3));
      const enc = await encryptU8For(ghost.account.address as Address, value);
      const hash = await send(ghost.wallet, kind, [g.id, enc.handle, enc.inputProof]);
      report.sent.push({ seat, persona: ghost.persona, kind, hash });
    } catch (e) {
      inflight.delete(key);
      report.errors.push(`${ghost.persona} ${kind}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  return report;
}
