"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, Ghost, Loader2, Radio, Send, Target } from "lucide-react";
import { useMemo, useState } from "react";
import type { GameEvent } from "@/lib/chain";
import { txUrl } from "@/lib/config";
import { OUTCOME_LABEL, type GameSnapshot } from "@/lib/game";
import type { Statement } from "@/lib/ghost-brain";

type Line =
  | { kind: "ghost"; round: number; order: number; seat: number; text: string; accuses?: number }
  | { kind: "human"; round: number; order: number; seat: number; text: string; accuses?: number; tx: string }
  | { kind: "system"; round: number; order: number; text: string; tx?: string; tone?: "crimson" | "ice" };

export function parseHumanTransmission(msg: string): { accuses?: number; text: string } {
  const m = /^ACCUSE:(\d)\s*(.*)$/s.exec(msg);
  return m ? { accuses: Number(m[1]), text: m[2] } : { text: msg };
}

/** Accusation counts per seat from public comms (Ghost statements + on-chain transmissions). */
export function accusationCounts(statements: Statement[], events: GameEvent[]): number[] {
  const c = [0, 0, 0, 0];
  for (const s of statements) if (s.accuses !== undefined) c[s.accuses]++;
  for (const e of events)
    if (e.name === "Transmission") {
      const p = parseHumanTransmission(String(e.args.message));
      if (p.accuses !== undefined && p.accuses >= 0 && p.accuses < 4) c[p.accuses]++;
    }
  return c;
}

export function Comms({
  game,
  events,
  statements,
  mySeat,
  onTransmit,
  sending,
}: {
  game: GameSnapshot;
  events: GameEvent[];
  statements: Statement[];
  mySeat: number;
  onTransmit: (msg: string) => Promise<boolean>;
  sending: boolean;
}) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState<number | null>(null);
  const name = (s: number) => game.names[s] || `SEAT ${s + 1}`;

  const lines = useMemo(() => {
    const out: Line[] = [];
    let round = 0;
    let order = 0;
    for (const e of events) {
      order++;
      if (e.name === "GameStarted") out.push({ kind: "system", round: 0, order, text: "OPERATION LIVE · ROLES SEALED", tx: e.txHash });
      if (e.name === "MissionResolved") {
        round++;
        const o = Number(e.args.outcome);
        out.push({ kind: "system", round, order: -1, text: `M${Number(e.args.mission) + 1} · ${OUTCOME_LABEL[o]}`, tx: e.txHash, tone: o === 1 ? "crimson" : "ice" });
      }
      if (e.name === "VoteAwaitingReveal") out.push({ kind: "system", round: 4, order: -1, text: "BALLOTS SEALED · TALLY ON CIPHERTEXTS", tx: e.txHash });
      if (e.name === "Transmission") {
        const p = parseHumanTransmission(String(e.args.message));
        out.push({ kind: "human", round: Math.max(round, 0), order, seat: Number(e.args.seat), text: p.text, accuses: p.accuses, tx: e.txHash });
      }
    }
    statements.forEach((s, i) => out.push({ kind: "ghost", round: s.round, order: 1000 + i, seat: s.seat, text: s.text, accuses: s.accuses }));
    return out.sort((a, b) => a.round - b.round || a.order - b.order);
  }, [events, statements]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body && target === null) return;
    const msg = target !== null ? `ACCUSE:${target} ${body}`.trim() : body;
    if (await onTransmit(msg.slice(0, 180))) {
      setText("");
      setTarget(null);
    }
  }

  return (
    <div className="panel corner flex h-full min-h-[360px] flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Radio size={13} className="text-crimson animate-flicker" />
          <span className="label text-fog">SECURE CHANNEL</span>
        </div>
        <span className="font-mono text-[9px] tracking-widest text-faint">PUBLIC · ON THE RECORD</span>
      </div>
      <div className="scroll-thin flex-1 space-y-2.5 overflow-y-auto px-4 py-3" style={{ maxHeight: 420 }}>
        {lines.length === 0 && <div className="font-mono text-[11px] text-faint">Channel quiet.</div>}
        <AnimatePresence initial={false}>
          {lines.map((l, i) => (
            <motion.div key={`${l.kind}-${l.round}-${l.order}-${i}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              {l.kind === "system" ? (
                <div className={`flex items-center gap-2 font-mono text-[10px] tracking-widest ${l.tone === "crimson" ? "text-crimson" : l.tone === "ice" ? "text-ice" : "text-faint"}`}>
                  <span className="h-px flex-1 bg-line" />
                  {l.text}
                  {l.tx && (
                    <a href={txUrl(l.tx)} target="_blank" rel="noreferrer" className="text-faint hover:text-fog">
                      <ExternalLink size={9} />
                    </a>
                  )}
                  <span className="h-px flex-1 bg-line" />
                </div>
              ) : (
                <div className="text-sm">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-widest">
                    {l.kind === "ghost" ? <Ghost size={10} className="text-crimson" /> : <span className={`h-1.5 w-1.5 rounded-full ${l.seat === mySeat ? "bg-ice" : "bg-mute"}`} />}
                    <span className={l.seat === mySeat ? "text-ice" : "text-mute"}>{name(l.seat)}</span>
                    {l.kind === "human" && (
                      <a href={txUrl(l.tx)} target="_blank" rel="noreferrer" className="text-faint hover:text-fog">
                        <ExternalLink size={9} />
                      </a>
                    )}
                  </div>
                  <div className="mt-0.5 text-fog/90">
                    {l.accuses !== undefined && l.kind === "human" && (
                      <span className="mr-1.5 inline-flex items-center gap-1 border border-crimson-dim px-1 font-mono text-[10px] text-crimson">
                        <Target size={9} /> ACCUSES {name(l.accuses)}
                      </span>
                    )}
                    {l.text}
                  </div>
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {mySeat >= 0 && (
        <form onSubmit={submit} className="space-y-2 border-t border-line p-3">
          <div className="flex flex-wrap gap-1">
            <span className="mr-1 self-center font-mono text-[9px] tracking-widest text-faint">ACCUSE:</span>
            {[0, 1, 2, 3]
              .filter((s) => s !== mySeat)
              .map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => setTarget(target === s ? null : s)}
                  className={`border px-2 py-0.5 font-mono text-[10px] ${target === s ? "border-crimson bg-crimson/10 text-crimson" : "border-line text-mute hover:text-fog"}`}
                >
                  {name(s)}
                </button>
              ))}
          </div>
          <div className="flex gap-2">
            <input className="input py-2 text-xs" placeholder="Transmit on the record (on-chain)…" maxLength={160} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn px-3 py-2" disabled={sending || (!text.trim() && target === null)}>
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
