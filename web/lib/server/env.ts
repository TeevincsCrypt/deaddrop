import "server-only";
import { createHmac } from "node:crypto";
import { createWalletClient, http, type Hex, type WalletClient } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CHAIN, RPC_URL } from "../config";
import { GHOST_PERSONAS, type GhostPersona } from "../game";

export const SERVER_RPC_URL = process.env.SEPOLIA_RPC_URL || RPC_URL;

export type Ghost = { persona: GhostPersona; account: PrivateKeyAccount; wallet: WalletClient };

function parseKeys(raw: string | undefined): Hex[] {
  return (raw ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => (k.startsWith("0x") ? k : `0x${k}`) as Hex);
}

let _ghosts: Ghost[] | null | undefined;
/** The three server-held demo wallets. Keys come only from server env vars. */
export function ghosts(): Ghost[] | null {
  if (_ghosts !== undefined) return _ghosts;
  const keys = parseKeys(process.env.GHOST_PRIVATE_KEYS);
  if (keys.length !== 3) return (_ghosts = null);
  _ghosts = keys.map((k, i) => {
    const account = privateKeyToAccount(k);
    return {
      persona: GHOST_PERSONAS[i],
      account,
      wallet: createWalletClient({ account, chain: CHAIN, transport: http(SERVER_RPC_URL) }),
    };
  });
  return _ghosts;
}

let _keeper: WalletClient | null | undefined;
/** Wallet that relays KMS-signed public decryptions (permissionless; any funded key works). */
export function keeper(): WalletClient | null {
  if (_keeper !== undefined) return _keeper;
  const [k] = parseKeys(process.env.KEEPER_PRIVATE_KEY);
  if (k) {
    const account = privateKeyToAccount(k);
    return (_keeper = createWalletClient({ account, chain: CHAIN, transport: http(SERVER_RPC_URL) }));
  }
  return (_keeper = ghosts()?.[0]?.wallet ?? null);
}

/**
 * Deterministic Ghost randomness: HMAC(GHOST_SEED, gameId:seat:tag). The salt is secret,
 * so players cannot pre-compute Ghost behaviour from the open-source code.
 */
export function ghostRng(gameId: bigint, seat: number) {
  const seed = process.env.GHOST_SEED || "deaddrop-dev-seed";
  return (tag: string) => {
    const h = createHmac("sha256", seed).update(`${gameId}:${seat}:${tag}`).digest();
    return h.readUInt32BE(0) / 0x1_0000_0000;
  };
}
