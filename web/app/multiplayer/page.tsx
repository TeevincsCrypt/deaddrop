"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Loader2, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAccount } from "wagmi";
import { CodenameField, gameIdFromLogs, useCodename } from "@/components/codename";
import { WalletButton } from "@/components/top-bar";
import { TxStatus } from "@/components/tx-status";
import { useDeadDropTx } from "@/hooks/use-tx";
import { readGame, readGameCount } from "@/lib/chain";
import { IS_CONFIGURED } from "@/lib/config";
import { Phase } from "@/lib/game";

const NO_INVITES = [
  "0x0000000000000000000000000000000000000000",
  "0x0000000000000000000000000000000000000000",
  "0x0000000000000000000000000000000000000000",
] as const;

export default function MultiplayerPage() {
  const router = useRouter();
  const { address } = useAccount();
  const { name, setName, shuffle } = useCodename();
  const tx = useDeadDropTx();
  const [roomId, setRoomId] = useState("");

  const open = useQuery({
    queryKey: ["open-lobbies"],
    enabled: IS_CONFIGURED,
    refetchInterval: 10_000,
    queryFn: async () => {
      const count = await readGameCount();
      const out = [];
      for (let i = count; i > 0n && i > count - 25n && out.length < 6; i--) {
        const g = await readGame(i);
        if (g.phase === Phase.Lobby && !g.inviteOnly && g.playerCount < 4) out.push(g);
      }
      return out;
    },
  });

  async function create() {
    const res = await tx.run("Open operation room", "createGame", () => [name, NO_INVITES]);
    const id = res && gameIdFromLogs(res.logs);
    if (id) router.push(`/op/${id}`);
  }

  return (
    <div className="grid-bg min-h-[calc(100vh-3.5rem)]">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="label text-ice">MODE B</div>
        <h1 className="mt-2 font-display text-6xl font-black tracking-wide">MULTIPLAYER OPERATION</h1>
        <p className="mt-3 font-mono text-sm tracking-widest text-fog">Four players. One Mole. Nobody is safe.</p>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div className="panel corner p-6">
            <div className="flex items-center gap-2 text-ice">
              <Plus size={16} /> <span className="font-mono text-[11px] tracking-widest">CREATE GAME</span>
            </div>
            <p className="mt-3 text-sm text-mute">Open a room on-chain. You become the host and take seat 1.</p>
            <div className="mt-5 space-y-4">
              {!address ? (
                <WalletButton big />
              ) : (
                <>
                  <CodenameField value={name} onChange={setName} onShuffle={shuffle} />
                  <button onClick={create} disabled={tx.busy || !name || !IS_CONFIGURED} className="btn btn-crimson w-full">
                    {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Create operation room
                  </button>
                  <TxStatus stage={tx.stage} error={tx.error} last={tx.log[0]} />
                </>
              )}
            </div>
          </div>

          <div className="panel corner p-6">
            <div className="flex items-center gap-2 text-ice">
              <Users size={16} /> <span className="font-mono text-[11px] tracking-widest">JOIN GAME</span>
            </div>
            <p className="mt-3 text-sm text-mute">Enter the operation ID your host shared.</p>
            <form
              className="mt-5 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (/^\d+$/.test(roomId)) router.push(`/op/${roomId}`);
              }}
            >
              <input className="input" placeholder="OPERATION ID e.g. 12" value={roomId} onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ""))} />
              <button className="btn btn-ice" disabled={!roomId}>
                Go <ArrowRight size={14} />
              </button>
            </form>

            <div className="label mt-8">OPEN ROOMS</div>
            <div className="mt-2 divide-y divide-line border border-line">
              {!IS_CONFIGURED ? (
                <div className="p-4 font-mono text-xs text-faint">Contract not configured.</div>
              ) : open.isLoading ? (
                <div className="p-4 font-mono text-xs text-faint">Scanning…</div>
              ) : open.data?.length ? (
                open.data.map((g) => (
                  <Link key={g.id.toString()} href={`/op/${g.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-steel/40">
                    <span className="font-mono text-xs">OP-{g.id.toString().padStart(4, "0")}</span>
                    <span className="truncate px-3 text-sm text-mute">{g.names.filter(Boolean).join(" · ")}</span>
                    <span className="font-mono text-xs text-ice">{g.playerCount}/4</span>
                  </Link>
                ))
              ) : (
                <div className="p-4 font-mono text-xs text-faint">No open rooms. Create one.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
