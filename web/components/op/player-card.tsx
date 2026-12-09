"use client";

import { motion } from "framer-motion";
import { Crown, Ghost, Lock, MailCheck, Skull, User } from "lucide-react";
import { agentId, GHOST_PROFILES, hasSubmitted, Phase, shortAddr, type GameSnapshot, type GhostPersona } from "@/lib/game";

export function PlayerCard({
  game,
  seat,
  me,
  persona,
  myRole,
  accusations,
  note,
  onNote,
}: {
  game: GameSnapshot;
  seat: number;
  me: boolean;
  persona?: GhostPersona;
  myRole?: boolean; // decrypted role when this card is mine
  accusations: number;
  note?: "suspect" | "trust";
  onNote?: (n?: "suspect" | "trust") => void;
}) {
  const addr = game.players[seat];
  const empty = !addr || /^0x0+$/.test(addr);
  const name = game.names[seat];
  const finished = game.phase === Phase.Finished;
  const isMole = finished ? game.moleSeat === seat : me ? myRole : undefined;
  const active = game.phase === Phase.Mission || game.phase === Phase.Voting;
  const sealed = !empty && active && hasSubmitted(game, seat);

  if (empty) {
    return (
      <div className="flex h-[92px] items-center justify-center border border-dashed border-line font-mono text-[11px] tracking-widest text-faint">
        SEAT {seat + 1} · AWAITING OPERATIVE
      </div>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      className={`panel relative overflow-hidden p-3.5 ${me ? "border-ice-dim" : ""} ${finished && isMole ? "border-crimson" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {persona ? <Ghost size={13} className="text-crimson" /> : <User size={13} className="text-ice" />}
            <span className="truncate font-display text-xl font-extrabold tracking-wide">{name}</span>
            {me && <span className="font-mono text-[9px] tracking-widest text-ice">YOU</span>}
            {game.host.toLowerCase() === addr.toLowerCase() && <Crown size={11} className="text-amber" />}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-faint">
            {agentId(addr, seat)} · {shortAddr(addr)}
          </div>
          {persona && <div className="mt-0.5 font-mono text-[10px] tracking-widest text-mute">{GHOST_PROFILES[persona].title}</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          {isMole === undefined ? (
            <span className="redacted px-2 font-mono text-[10px]">CLASSIFIED</span>
          ) : isMole ? (
            <span className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-crimson">
              <Skull size={11} /> MOLE
            </span>
          ) : (
            <span className="font-mono text-[10px] tracking-widest text-ice">AGENT</span>
          )}
          {active && (
            <span className={`flex items-center gap-1 font-mono text-[10px] tracking-widest ${sealed ? "text-moss" : "text-faint"}`}>
              {sealed ? <MailCheck size={11} /> : <Lock size={11} className="opacity-40" />}
              {sealed ? "SEALED" : "PENDING"}
            </span>
          )}
        </div>
      </div>
      {!finished && game.phase !== Phase.Lobby && (
        <div className="mt-2 flex items-center justify-between">
          <div className="flex items-center gap-1" title="Public accusations against this operative">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`h-1 w-4 ${i < accusations ? "bg-crimson" : "bg-line"}`} />
            ))}
            <span className="ml-1 font-mono text-[9px] text-faint">SUSPICION</span>
          </div>
          {!me && onNote && (
            <div className="flex gap-1 font-mono text-[9px] tracking-widest">
              <button onClick={() => onNote(note === "suspect" ? undefined : "suspect")} className={`border px-1.5 py-0.5 ${note === "suspect" ? "border-crimson text-crimson" : "border-line text-faint hover:text-fog"}`}>
                SUSPECT
              </button>
              <button onClick={() => onNote(note === "trust" ? undefined : "trust")} className={`border px-1.5 py-0.5 ${note === "trust" ? "border-ice text-ice" : "border-line text-faint hover:text-fog"}`}>
                TRUST
              </button>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
