"use client";

import { Ghost, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { CodenameField, gameIdFromLogs, useCodename } from "@/components/codename";
import { WalletButton } from "@/components/top-bar";
import { TxStatus } from "@/components/tx-status";
import { useGhostRoster } from "@/hooks/use-game";
import { useDeadDropTx } from "@/hooks/use-tx";
import { GHOST_PROFILES, shortAddr } from "@/lib/game";

export default function SoloPage() {
  const router = useRouter();
  const { address } = useAccount();
  const { data: roster, isLoading } = useGhostRoster();
  const { name, setName, shuffle } = useCodename();
  const tx = useDeadDropTx();

  const ghostAddrs = roster?.ghosts.map((g) => g.address) ?? [];
  const selfIsGhost = !!address && ghostAddrs.some((a) => a.toLowerCase() === address.toLowerCase());

  async function begin() {
    const res = await tx.run("Open solo operation", "createGame", () => [name, ghostAddrs as [string, string, string]]);
    const id = res && gameIdFromLogs(res.logs);
    if (id) router.push(`/op/${id}`);
  }

  return (
    <div className="grid-bg min-h-[calc(100vh-3.5rem)]">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="label text-crimson">MODE A</div>
        <h1 className="mt-2 font-display text-6xl font-black tracking-wide">SOLO OPERATION</h1>
        <p className="mt-3 font-mono text-sm tracking-widest text-fog">Enter a classified operation alone. Trust nobody.</p>
        <p className="mt-4 max-w-2xl text-mute">
          Three Ghost Players join your room with their own Sepolia wallets. They receive encrypted roles, decrypt only
          their own, and submit encrypted actions and votes through exactly the same contract functions a human uses.
          One of the four of you is the Mole — possibly you.
        </p>

        <div className="mt-10 grid gap-3 md:grid-cols-3">
          {(roster?.ghosts.length ? roster.ghosts : (["ANALYST", "OPPORTUNIST", "PHANTOM"] as const).map((p) => ({ persona: p, address: "" }))).map((g) => (
            <div key={g.persona} className="panel corner p-5">
              <div className="flex items-center gap-2 text-crimson">
                <Ghost size={16} />
                <span className="font-mono text-[11px] tracking-widest">GHOST · {g.persona}</span>
              </div>
              <div className="mt-3 font-display text-2xl font-extrabold">{GHOST_PROFILES[g.persona].title}</div>
              <p className="mt-1 text-sm text-mute">{GHOST_PROFILES[g.persona].blurb}</p>
              <div className="mt-3 font-mono text-[11px] text-faint">{g.address ? shortAddr(g.address) : "—"}</div>
            </div>
          ))}
        </div>

        <div className="panel corner mt-8 max-w-xl p-6">
          {isLoading ? (
            <div className="flex items-center gap-2 font-mono text-xs text-mute"><Loader2 size={14} className="animate-spin" /> Contacting Ghost server…</div>
          ) : !roster?.soloEnabled ? (
            <div className="font-mono text-xs text-amber">
              Solo is unavailable: the Ghost server has no wallets configured (set GHOST_PRIVATE_KEYS) or the contract address is missing.
            </div>
          ) : !address ? (
            <div className="space-y-4">
              <p className="text-sm text-mute">Connect the wallet you will play with (Sepolia).</p>
              <WalletButton big />
            </div>
          ) : selfIsGhost ? (
            <div className="font-mono text-xs text-amber">This wallet is one of the Ghost wallets. Connect a different wallet to play.</div>
          ) : (
            <div className="space-y-5">
              <CodenameField value={name} onChange={setName} onShuffle={shuffle} />
              <button onClick={begin} disabled={tx.busy || !name} className="btn btn-crimson w-full">
                {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Ghost size={14} />} Open solo operation
              </button>
              <p className="font-mono text-[11px] text-faint">
                Creates an invite-only room on-chain reserved for the three Ghost wallets above.
              </p>
              <TxStatus stage={tx.stage} error={tx.error} last={tx.log[0]} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
