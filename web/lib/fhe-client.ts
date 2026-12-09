"use client";
// Browser-side Zama FHEVM integration (relayer SDK 0.4.x, self-hosted UMD bundle).
//  - encrypt inputs with a ZK proof of knowledge bound to (contract, user)
//  - user-decrypt ciphertexts the ACL grants to the connected wallet (EIP-712 authorisation)
//  - fetch KMS-signed public decryptions to relay on-chain
import { bytesToHex, type Address, type Hex } from "viem";
import { DEADDROP_ADDRESS, IS_LOCAL, RPC_URL } from "./config";

type ClearValue = bigint | boolean | Hex;
type EIP712 = {
  domain: Record<string, unknown>;
  types: Record<string, readonly { name: string; type: string }[]>;
  primaryType: string;
  message: Record<string, unknown>;
};
type Instance = {
  createEncryptedInput(contract: string, user: string): {
    add8(v: number): unknown;
    encrypt(): Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }>;
  };
  generateKeypair(): { publicKey: string; privateKey: string };
  createEIP712(publicKey: string, contracts: string[], start: number, days: number): EIP712;
  userDecrypt(
    handles: { handle: string; contractAddress: string }[],
    privateKey: string,
    publicKey: string,
    signature: string,
    contracts: string[],
    user: string,
    start: number,
    days: number,
  ): Promise<Record<Hex, ClearValue>>;
  publicDecrypt(handles: string[]): Promise<{
    clearValues: Record<Hex, ClearValue>;
    abiEncodedClearValues: Hex;
    decryptionProof: Hex;
  }>;
};

declare global {
  interface Window {
    relayerSDK?: {
      initSDK: (opts?: unknown) => Promise<boolean>;
      createInstance: (cfg: unknown) => Promise<Instance>;
      SepoliaConfig: Record<string, unknown>;
    };
  }
}

const SDK_SRC = "/relayer-sdk-js.umd.js";
let instancePromise: Promise<Instance> | null = null;

function loadScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser only"));
  if (window.relayerSDK) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SDK_SRC}"]`);
    const s = existing ?? document.createElement("script");
    s.addEventListener("load", () => resolve());
    s.addEventListener("error", () => reject(new Error("Failed to load the Zama relayer SDK")));
    if (!existing) {
      s.src = SDK_SRC;
      s.async = true;
      document.head.appendChild(s);
    }
  });
}

export function getFhevm(): Promise<Instance> {
  instancePromise ??= (async () => {
    if (IS_LOCAL) {
      // The mock still uses the SDK's WASM (TKMS keypairs) for user decryption.
      const web = await import("@zama-fhe/relayer-sdk/web");
      await web.initSDK();
      const { createLocalInstance } = await import("./fhe-local");
      return (await createLocalInstance(RPC_URL)) as unknown as Instance;
    }
    await loadScript();
    const sdk = window.relayerSDK!;
    await sdk.initSDK();
    return sdk.createInstance({ ...sdk.SepoliaConfig, network: RPC_URL });
  })().catch((e) => {
    instancePromise = null;
    throw e;
  });
  return instancePromise;
}

/** Encrypts a uint8 for `contract`, bound to `user` (the tx sender). */
export async function encryptU8(user: Address, value: number, contract: Address = DEADDROP_ADDRESS) {
  const fhe = await getFhevm();
  const input = fhe.createEncryptedInput(contract, user);
  input.add8(value);
  const { handles, inputProof } = await input.encrypt();
  return { handle: bytesToHex(handles[0]) as Hex, inputProof: bytesToHex(inputProof) as Hex };
}

// ── user decryption ───────────────────────────────────────────────────────────

type Session = { publicKey: string; privateKey: string; signature: string; start: number; days: number };
const DAYS = 1;
const sessionKey = (user: string, contract: string) => `deaddrop:fhe-session:${user.toLowerCase()}:${contract.toLowerCase()}`;

export type SignTypedData = (args: {
  domain: Record<string, unknown>;
  types: Record<string, readonly { name: string; type: string }[]>;
  primaryType: string;
  message: Record<string, unknown>;
}) => Promise<Hex>;

/**
 * One EIP-712 signature authorises a throwaway keypair to receive re-encrypted results for
 * this contract for 24h. The keypair stays in sessionStorage (never leaves the browser);
 * the KMS re-encrypts each plaintext under it only if the on-chain ACL allows this wallet.
 */
async function getSession(user: Address, contract: Address, sign: SignTypedData): Promise<Session> {
  const k = sessionKey(user, contract);
  try {
    const cached = sessionStorage.getItem(k);
    if (cached) {
      const s = JSON.parse(cached) as Session;
      if (s.start + s.days * 86400 - 600 > Math.floor(Date.now() / 1000)) return s;
    }
  } catch {
    /* ignore */
  }
  const fhe = await getFhevm();
  const { publicKey, privateKey } = fhe.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const eip712 = fhe.createEIP712(publicKey, [contract], start, DAYS);
  const { EIP712Domain: _omit, ...types } = eip712.types;
  void _omit;
  const signature = await sign({
    domain: eip712.domain,
    types,
    primaryType: eip712.primaryType,
    message: eip712.message,
  });
  const s: Session = { publicKey, privateKey, signature, start, days: DAYS };
  try {
    sessionStorage.setItem(k, JSON.stringify(s));
  } catch {
    /* ignore */
  }
  return s;
}

export function hasDecryptSession(user?: string, contract: string = DEADDROP_ADDRESS) {
  if (!user || typeof window === "undefined") return false;
  try {
    return !!sessionStorage.getItem(sessionKey(user, contract));
  } catch {
    return false;
  }
}

export async function userDecrypt(
  handles: Hex[],
  user: Address,
  sign: SignTypedData,
  contract: Address = DEADDROP_ADDRESS,
): Promise<Record<Hex, ClearValue>> {
  const fhe = await getFhevm();
  const s = await getSession(user, contract, sign);
  return fhe.userDecrypt(
    handles.map((handle) => ({ handle, contractAddress: contract })),
    s.privateKey,
    s.publicKey,
    s.signature,
    [contract],
    user,
    s.start,
    s.days,
  );
}

/** KMS-signed public decryption (only works for handles marked makePubliclyDecryptable). */
export async function publicDecrypt(handles: Hex[]) {
  const fhe = await getFhevm();
  return fhe.publicDecrypt(handles);
}
