// Chain reads shared by the browser and the Ghost server.
import {
  createPublicClient,
  decodeEventLog,
  http,
  pad,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { deadDropAbi } from "./abi";
import { CHAIN, DEADDROP_ADDRESS, RPC_URL } from "./config";
import { type GameSnapshot, Phase } from "./game";

let _client: PublicClient | undefined;
export function publicClient(rpcUrl?: string): PublicClient {
  if (rpcUrl) return createPublicClient({ chain: CHAIN, transport: http(rpcUrl) }) as PublicClient;
  _client ??= createPublicClient({ chain: CHAIN, transport: http(RPC_URL) }) as PublicClient;
  return _client;
}

const contract = { address: DEADDROP_ADDRESS, abi: deadDropAbi } as const;

export async function readGameCount(client = publicClient()): Promise<bigint> {
  return client.readContract({ ...contract, functionName: "gameCount" });
}

export async function readGame(gameId: bigint, client = publicClient()): Promise<GameSnapshot> {
  const [g, [players, names], invitees, outcomes] = await Promise.all([
    client.readContract({ ...contract, functionName: "getGame", args: [gameId] }),
    client.readContract({ ...contract, functionName: "getPlayers", args: [gameId] }),
    client.readContract({ ...contract, functionName: "getInvitees", args: [gameId] }),
    client.readContract({ ...contract, functionName: "getOutcomes", args: [gameId] }),
  ]);
  return {
    id: gameId,
    host: g.host,
    phase: g.phase as Phase,
    inviteOnly: g.inviteOnly,
    playerCount: g.playerCount,
    currentMission: g.currentMission,
    submittedMask: g.submittedMask,
    compromisedCount: g.compromisedCount,
    moleVotes: g.moleVotes,
    moleSeat: g.moleSeat,
    agentsWin: g.agentsWin,
    createdAt: Number(g.createdAt),
    updatedAt: Number(g.updatedAt),
    createdBlock: g.createdBlock,
    players: [...players] as Address[],
    names: [...names],
    invitees: [...invitees] as Address[],
    outcomes: outcomes.map(Number),
  };
}

export type GameEvent = {
  name: string;
  args: Record<string, unknown>;
  txHash: Hex;
  blockNumber: bigint;
  logIndex: number;
};

/**
 * All DeadDrop events for one game. Every event's first indexed topic is the gameId,
 * so a single eth_getLogs with a topic filter returns the game's full public record.
 */
export async function readGameEvents(
  gameId: bigint,
  fromBlock: bigint,
  client = publicClient(),
): Promise<GameEvent[]> {
  const latest = await client.getBlockNumber();
  const topic = pad(toHex(gameId), { size: 32 });
  const out: GameEvent[] = [];
  // Public RPCs cap log ranges; walk in chunks.
  const STEP = 9_000n;
  for (let start = fromBlock; start <= latest; start += STEP + 1n) {
    const last = start + STEP >= latest;
    // The final chunk asks for "latest": load-balanced public RPCs can have backends a block
    // or two behind the head we just read, and reject an explicit toBlock past their tip.
    const query = (toBlock: Hex | "latest") =>
      client.request({
        method: "eth_getLogs",
        params: [{ address: DEADDROP_ADDRESS, fromBlock: toHex(start), toBlock, topics: [null, topic] }],
      });
    const logs = (await query(last ? "latest" : toHex(start + STEP)).catch(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return query(last ? "latest" : toHex(start + STEP));
    })) as { data: Hex; topics: [Hex, ...Hex[]]; transactionHash: Hex; blockNumber: Hex; logIndex: Hex }[];
    for (const log of logs) {
      try {
        const decoded = decodeEventLog({ abi: deadDropAbi, data: log.data, topics: log.topics });
        out.push({
          name: decoded.eventName,
          args: (decoded.args ?? {}) as Record<string, unknown>,
          txHash: log.transactionHash,
          blockNumber: BigInt(log.blockNumber),
          logIndex: Number(log.logIndex),
        });
      } catch {
        /* not ours */
      }
    }
  }
  return out.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber)));
}

export async function readHandle(
  fn: "roleHandle" | "intelHandle" | "actionHandle" | "voteHandle" | "moleSeatHandle",
  args: readonly bigint[] | readonly (bigint | number)[],
  client = publicClient(),
): Promise<Hex> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await client.readContract({ ...contract, functionName: fn, args: args as any })) as Hex;
}

export async function readPendingReveal(gameId: bigint, client = publicClient()): Promise<Hex[]> {
  return [...(await client.readContract({ ...contract, functionName: "pendingRevealHandles", args: [gameId] }))] as Hex[];
}
