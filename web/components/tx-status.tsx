"use client";

import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Lock } from "lucide-react";
import type { TxRecord, TxStage } from "@/hooks/use-tx";
import { txUrl } from "@/lib/config";

const STAGE_TEXT: Record<TxStage, string> = {
  idle: "",
  encrypting: "Encrypting locally with Zama FHE + generating ZK proof…",
  signing: "Confirm the transaction in your wallet…",
  pending: "Transmitting to Sepolia…",
  confirmed: "Confirmed on-chain.",
  error: "",
};

export function TxStatus({ stage, error, last }: { stage: TxStage; error: string | null; last?: TxRecord }) {
  if (stage === "idle" && !error) return null;
  return (
    <div className="mt-4 space-y-2 font-mono text-xs">
      {stage !== "error" && stage !== "idle" && (
        <div className={`flex items-center gap-2 ${stage === "confirmed" ? "text-moss" : "text-ice"}`}>
          {stage === "confirmed" ? <CheckCircle2 size={14} /> : stage === "encrypting" ? <Lock size={14} className="animate-pulse" /> : <Loader2 size={14} className="animate-spin" />}
          {STAGE_TEXT[stage]}
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 text-crimson-glow">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {last && (
        <a href={txUrl(last.hash)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-faint hover:text-fog">
          TX {last.hash.slice(0, 10)}…{last.hash.slice(-6)} <ExternalLink size={11} />
        </a>
      )}
    </div>
  );
}
