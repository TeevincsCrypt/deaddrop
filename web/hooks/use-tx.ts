"use client";

import { useCallback, useState } from "react";
import type { Hex } from "viem";
import { useAccount, useChainId, useSwitchChain, useWriteContract } from "wagmi";
import { getPublicClient, waitForTransactionReceipt } from "wagmi/actions";
import { wagmiConfig } from "@/components/providers";
import { deadDropAbi } from "@/lib/abi";
import { CHAIN, DEADDROP_ADDRESS } from "@/lib/config";

export type TxStage = "idle" | "encrypting" | "signing" | "pending" | "confirmed" | "error";
export type TxRecord = { label: string; hash: Hex; at: number; status: "pending" | "confirmed" | "failed" };

type DeadDropFn =
  | "createGame"
  | "joinGame"
  | "startGame"
  | "cancelGame"
  | "submitAction"
  | "castVote"
  | "revealMission"
  | "revealVerdict"
  | "transmit";

function friendly(e: unknown): string {
  const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  if (/User rejected|denied/i.test(msg)) return "Transmission cancelled in wallet.";
  const custom = /reverted with the following reason:\s*(.+)|error (\w+)\(/i.exec(msg);
  if (custom) return `Contract rejected: ${custom[1] ?? custom[2]}`;
  return msg.split("\n")[0].slice(0, 220);
}

export const gasWithHeadroom = (estimate: bigint) => (estimate * 13n) / 10n;

/** Wallet transaction lifecycle (+ optional FHE encryption step) with a per-session log. */
export function useDeadDropTx() {
  const { address } = useAccount();
  const chainId = useChainId();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const [stage, setStage] = useState<TxStage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<TxRecord[]>([]);

  const run = useCallback(
    async (
      label: string,
      functionName: DeadDropFn,
      buildArgs: () => Promise<readonly unknown[]> | readonly unknown[],
      opts: { encrypts?: boolean } = {},
    ): Promise<{ hash: Hex; logs: readonly { topics: readonly Hex[]; data: Hex }[] } | null> => {
      setError(null);
      try {
        if (!address) throw new Error("Connect a wallet first.");
        if (chainId !== CHAIN.id) await switchChainAsync({ chainId: CHAIN.id });
        setStage(opts.encrypts ? "encrypting" : "signing");
        const args = await buildArgs();
        setStage("signing");
        const call = {
          address: DEADDROP_ADDRESS,
          abi: deadDropAbi,
          functionName,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          args: args as any,
          chainId: CHAIN.id,
        } as const;
        // Explicit limit with 30% headroom: an exact estimate can run out of gas on Sepolia,
        // and not every wallet pads estimates. Also surfaces contract reverts before signing.
        const est = await getPublicClient(wagmiConfig, { chainId: CHAIN.id })!.estimateContractGas({ ...call, account: address });
        const hash = await writeContractAsync({ ...call, gas: gasWithHeadroom(est) });
        setLog((l) => [{ label, hash, at: Date.now(), status: "pending" as const }, ...l]);
        setStage("pending");
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: CHAIN.id });
        const ok = receipt.status === "success";
        setLog((l) => l.map((t) => (t.hash === hash ? { ...t, status: ok ? "confirmed" : "failed" } : t)));
        if (!ok) throw new Error("Transaction reverted on-chain.");
        setStage("confirmed");
        return { hash, logs: receipt.logs as never };
      } catch (e) {
        setStage("error");
        setError(friendly(e));
        return null;
      }
    },
    [address, chainId, switchChainAsync, writeContractAsync],
  );

  return { run, stage, error, log, busy: stage === "encrypting" || stage === "signing" || stage === "pending", reset: () => setStage("idle") };
}
