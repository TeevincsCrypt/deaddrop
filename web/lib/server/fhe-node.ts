import "server-only";
// Server-side Zama FHEVM access for Ghost Players (relayer SDK, Node build).
import { createInstance, SepoliaConfig, type FhevmInstance } from "@zama-fhe/relayer-sdk/node";
import { bytesToHex, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { DEADDROP_ADDRESS, IS_LOCAL } from "../config";
import { SERVER_RPC_URL } from "./env";

let _instance: Promise<FhevmInstance> | null = null;
export function fhevm(): Promise<FhevmInstance> {
  const apiKey = process.env.ZAMA_FHEVM_API_KEY;
  _instance ??= (
    IS_LOCAL
      ? (import("../fhe-local").then((m) => m.createLocalInstance(SERVER_RPC_URL)) as unknown as Promise<FhevmInstance>)
      : createInstance({
          ...SepoliaConfig,
          network: SERVER_RPC_URL,
          ...(apiKey ? { auth: { __type: "ApiKeyHeader", header: "x-api-key", value: apiKey } } : {}),
        } as Parameters<typeof createInstance>[0])
  ).catch((e) => {
    _instance = null;
    throw e;
  });
  return _instance;
}

export async function encryptU8For(user: Address, value: number) {
  const fhe = await fhevm();
  const input = fhe.createEncryptedInput(DEADDROP_ADDRESS, user);
  input.add8(value);
  const { handles, inputProof } = await input.encrypt();
  return { handle: bytesToHex(handles[0]) as Hex, inputProof: bytesToHex(inputProof) as Hex };
}

type Session = { publicKey: string; privateKey: string; signature: Hex; start: number; days: number };
const sessions = new Map<string, Session>();

/**
 * User-decrypts ciphertexts that the ACL grants to this Ghost's own wallet. The KMS refuses
 * any handle the Ghost is not allowed to read — a Ghost cannot peek at other seats.
 */
export async function ghostDecrypt(account: PrivateKeyAccount, handles: Hex[]): Promise<Record<Hex, bigint | boolean | Hex>> {
  if (!handles.length) return {};
  const fhe = await fhevm();
  let s = sessions.get(account.address);
  const now = Math.floor(Date.now() / 1000);
  if (!s || s.start + s.days * 86400 - 600 < now) {
    const { publicKey, privateKey } = fhe.generateKeypair();
    const eip712 = fhe.createEIP712(publicKey, [DEADDROP_ADDRESS], now, 1);
    const { EIP712Domain: _d, ...types } = eip712.types as unknown as Record<string, { name: string; type: string }[]>;
    void _d;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const typed: any = {
      domain: eip712.domain,
      types,
      primaryType: "UserDecryptRequestVerification",
      message: eip712.message,
    };
    const signature = await account.signTypedData(typed);
    s = { publicKey, privateKey, signature, start: now, days: 1 };
    sessions.set(account.address, s);
  }
  return (await fhe.userDecrypt(
    handles.map((handle) => ({ handle, contractAddress: DEADDROP_ADDRESS })),
    s.privateKey,
    s.publicKey,
    s.signature,
    [DEADDROP_ADDRESS],
    account.address,
    s.start,
    s.days,
  )) as Record<Hex, bigint | boolean | Hex>;
}

export async function kmsPublicDecrypt(handles: Hex[]) {
  const fhe = await fhevm();
  return fhe.publicDecrypt(handles);
}
