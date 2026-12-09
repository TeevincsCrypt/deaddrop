"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FileLock2,
  Fingerprint,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Shield,

  Skull,
  Swords,
  UserPlus,
  Vote,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { CodenameField, useCodename } from "@/components/codename";
import { WalletButton } from "@/components/top-bar";
import { TxStatus } from "@/components/tx-status";
import type { PrivateDossier } from "@/hooks/use-private";
import type { TxRecord, TxStage } from "@/hooks/use-tx";
import type { GameEvent } from "@/lib/chain";
import { txUrl } from "@/lib/config";
import {
  Action,
  BRIEFINGS,
  hasSubmitted,
  Outcome,
  OUTCOME_LABEL,
  Phase,
  protect,
  submittedCount,
  SUPPORT_REQUIRED,
  type GameSnapshot,
} from "@/lib/game";

type TxProps = { stage: TxStage; error: string | null; last?: TxRecord; busy: boolean };

export const actionLabel = (a?: number, names?: string[]) => {
  if (a === undefined) return "—";
  if (a === Action.SUPPORT) return "SUPPORT";
  if (a === Action.SABOTAGE) return "SABOTAGE";
  if (a === Action.BLEND_IN) return "BLEND IN";
  if (a >= Action.PROTECT_BASE) return `PROTECT ${names?.[a - Action.PROTECT_BASE] ?? `SEAT ${a - Action.PROTECT_BASE + 1}`}`;
  return `CODE ${a}`;
};

// ───────────────────────────────────────────────────────────── LOBBY

export function LobbyPanel({
  game,
  mySeat,
  isHost,
  solo,
  address,
  onJoin,
  onStart,
  onCancel,
  tx,
}: {
  game: GameSnapshot;
  mySeat: number;
  isHost: boolean;
  solo: boolean;
  address?: string;
  onJoin: (name: string) => void;
  onStart: () => void;
  onCancel: () => void;
  tx: TxProps;
}) {
  const { name, setName, shuffle } = useCodename();
  const [copied, setCopied] = useState(false);
  const full = game.playerCount === 4;
  const invited = !game.inviteOnly || game.invitees.some((a) => a.toLowerCase() === address?.toLowerCase());
  const link = typeof window !== "undefined" ? window.location.href : "";

  return (
    <div className="panel corner p-6">
      <div className="label">{solo ? "SOLO OPERATION · RECRUITMENT" : "OPERATION ROOM · RECRUITMENT"}</div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[11px] tracking-widest text-faint">OPERATION ID</div>
          <div className="font-display text-7xl font-black leading-none tracking-wider">{game.id.toString()}</div>
        </div>
        {!solo && (
          <button
            className="btn btn-ice"
            onClick={() => {
              void navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Invitation copied" : "Share invitation"}
          </button>
        )}
      </div>

      <div className="mt-6 flex items-center gap-3">
        <div className="flex gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-2 w-10 ${i < game.playerCount ? "bg-moss" : "bg-line"}`} />
          ))}
        </div>
        <span className="font-mono text-xs text-mute">{game.playerCount}/4 OPERATIVES READY</span>
      </div>
      <p className="mt-2 font-mono text-[11px] text-faint">
        Joining is an on-chain commitment: a seat shows READY once its join transaction confirms.
      </p>

      {solo && !full && (
        <div className="mt-6 flex items-center gap-2 font-mono text-xs text-crimson">
          <Loader2 size={14} className="animate-spin" /> Ghost Players are joining from their own wallets…
        </div>
      )}

      <div className="mt-6 space-y-3">
        {mySeat < 0 && !full && (
          <>
            {!address ? (
              <WalletButton big />
            ) : !invited ? (
              <div className="font-mono text-xs text-amber">This is an invite-only room.</div>
            ) : (
              <div className="max-w-md space-y-3">
                <CodenameField value={name} onChange={setName} onShuffle={shuffle} />
                <button className="btn btn-crimson w-full" disabled={tx.busy || !name} onClick={() => onJoin(name)}>
                  {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />} Join operation
                </button>
              </div>
            )}
          </>
        )}
        {isHost && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-crimson" disabled={!full || tx.busy} onClick={onStart}>
              {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {full ? "Start operation · draw encrypted roles" : "Waiting for 4 operatives"}
            </button>
            {!full && (
              <button className="btn btn-ghost" disabled={tx.busy} onClick={onCancel}>
                Abort
              </button>
            )}
          </div>
        )}
        {mySeat >= 0 && !isHost && <div className="font-mono text-xs text-mute">You are seated. Waiting for the host to start.</div>}
        <TxStatus stage={tx.stage} error={tx.error} last={tx.last} />
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── DOSSIER

export function DossierPanel({
  game,
  mySeat,
  dossier,
  status,
  error,
  onDecrypt,
}: {
  game: GameSnapshot;
  mySeat: number;
  dossier: PrivateDossier;
  status: "locked" | "decrypting" | "ready" | "error";
  error: string | null;
  onDecrypt: () => void;
}) {
  const ready = status === "ready" && dossier.isMole !== undefined;
  return (
    <div className={`panel corner relative overflow-hidden p-5 ${ready ? (dossier.isMole ? "border-crimson-dim" : "border-ice-dim") : ""}`}>
      <div className="flex items-center justify-between">
        <div className="label">YOUR CLASSIFIED DOSSIER</div>
        <span className="font-mono text-[9px] tracking-widest text-faint">SEAT {mySeat + 1} · EYES ONLY</span>
      </div>
      <AnimatePresence mode="wait">
        {!ready ? (
          <motion.div key="locked" exit={{ opacity: 0 }} className="mt-4">
            <div className="flex items-center gap-3">
              <FileLock2 size={28} className="text-faint" />
              <div>
                <div className="redacted inline-block px-3 font-display text-2xl">ROLE REDACTED</div>
                <p className="mt-1 text-xs text-mute">
                  Your role is an encrypted <span className="font-mono">ebool</span> only your wallet may decrypt. Sign once to let the Zama KMS
                  re-encrypt it to a key that never leaves this browser.
                </p>
              </div>
            </div>
            <button className="btn btn-ice mt-4 w-full" onClick={onDecrypt} disabled={status === "decrypting"}>
              {status === "decrypting" ? <Loader2 size={14} className="animate-spin" /> : <Fingerprint size={14} />}
              {status === "decrypting" ? "Decrypting via Zama KMS…" : "Decrypt my role"}
            </button>
            {error && <div className="mt-2 font-mono text-[11px] text-crimson-glow">{error}</div>}
          </motion.div>
        ) : (
          <motion.div key="open" initial={{ opacity: 0, filter: "blur(6px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: 0.8 }} className="mt-3">
            <div className={`font-display text-5xl font-black tracking-wider ${dossier.isMole ? "text-crimson" : "text-ice"}`}>
              {dossier.isMole ? "THE MOLE" : "AGENT"}
            </div>
            <p className="mt-1 text-sm text-mute">
              {dossier.isMole
                ? "Compromise two missions, or survive the tribunal. Nobody can prove what you did — unless you get caught by a guard."
                : "Hold the missions and unmask the Mole. Guard a suspect to catch them in the act."}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-1.5 font-mono text-[10px]">
              {[0, 1, 2].map((m) => (
                <div key={m} className="border border-line px-2 py-1.5">
                  <div className="text-faint">M{m + 1} · YOUR ACTION</div>
                  <div className="text-fog">{actionLabel(dossier.actions[m], game.names)}</div>
                  {dossier.intel[m] !== undefined && (dossier.actions[m] ?? 0) >= Action.PROTECT_BASE && (
                    <div className={dossier.intel[m] ? "text-crimson" : "text-faint"}>{dossier.intel[m] ? "INTEL: CAUGHT SABOTEUR" : "INTEL: NOTHING"}</div>
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── MISSION

/** Elapsed time on the current mission, as seen by this client. Informational only. */
function useMissionClock(mission: number) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    setSecs(0);
    const t = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [mission]);
  return `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
}

export function MissionPanel({
  game,
  mySeat,
  dossier,
  onSubmit,
  tx,
}: {
  game: GameSnapshot;
  mySeat: number;
  dossier: PrivateDossier;
  onSubmit: (action: number) => void;
  tx: TxProps;
}) {
  const m = game.currentMission;
  const b = BRIEFINGS[m];
  const [choice, setChoice] = useState<"SUPPORT" | "PROTECT" | "SABOTAGE" | "BLEND_IN" | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => {
    setChoice(null);
    setTarget(null);
  }, [m]);
  const clock = useMissionClock(m);

  const submitted = mySeat >= 0 && hasSubmitted(game, mySeat);
  const roleKnown = dossier.isMole !== undefined;
  const code =
    choice === "SUPPORT" ? Action.SUPPORT : choice === "SABOTAGE" ? Action.SABOTAGE : choice === "BLEND_IN" ? Action.BLEND_IN : choice === "PROTECT" && target !== null ? protect(target) : null;

  const options = dossier.isMole
    ? ([
        ["SABOTAGE", Skull, "Compromise the mission — unless a guard is shadowing you. Then you're caught red-handed."],
        ["BLEND_IN", EyeOff, "Act like an Agent. Counts toward staffing. Leaves no trace."],
      ] as const)
    : ([
        ["SUPPORT", Shield, `Work the objective. Missions need ${SUPPORT_REQUIRED} supporting operatives or they fail.`],
        ["PROTECT", Crosshair, "Shadow one operative. If they sabotage, you intercept it and get a private intel report. Doesn't count as support."],
      ] as const);

  return (
    <div className="panel corner overflow-hidden">
      <div className="border-b border-line bg-coal/80 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-[0.3em] text-crimson">{b.code}</span>
          <span className="font-mono text-[10px] tracking-widest text-faint">
            {b.location} · <span title="Time on this mission (no on-chain deadline)">T+{clock}</span>
          </span>
        </div>
        <motion.h2 key={b.name} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="mt-1 font-display text-5xl font-black tracking-wide">
          {b.name}
        </motion.h2>
        <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
          <div>
            <div className="label">OBJECTIVE</div>
            <p className="mt-1 text-fog/90">{b.objective}</p>
          </div>
          <div>
            <div className="label text-crimson">THREAT</div>
            <p className="mt-1 text-fog/90">{b.threat}</p>
          </div>
        </div>
      </div>

      <div className="p-6">
        <div className="flex items-center justify-between">
          <div className="label">ENCRYPTED SUBMISSIONS</div>
          <span className="font-mono text-xs text-mute">{submittedCount(game)}/4 SEALED</span>
        </div>
        <div className="mt-2 flex gap-1.5">
          {[0, 1, 2, 3].map((s) => (
            <div key={s} className={`h-1.5 flex-1 ${hasSubmitted(game, s) ? "bg-moss" : "bg-line"}`} />
          ))}
        </div>

        {mySeat < 0 ? (
          <p className="mt-6 font-mono text-xs text-faint">You are observing this operation.</p>
        ) : submitted ? (
          <div className="mt-6 flex items-start gap-3 border border-moss/30 bg-moss/5 p-4">
            <Lock size={18} className="mt-0.5 text-moss" />
            <div>
              <div className="font-mono text-xs tracking-widest text-moss">ACTION SEALED ON-CHAIN</div>
              <p className="mt-1 text-sm text-mute">
                Your choice{dossier.actions[m] !== undefined ? <> (<span className="text-fog">{actionLabel(dossier.actions[m], game.names)}</span>, visible only to you)</> : null} is an encrypted
                euint8. The contract will evaluate all four actions blind once everyone has submitted.
              </p>
            </div>
          </div>
        ) : !roleKnown ? (
          <p className="mt-6 font-mono text-xs text-amber">Decrypt your dossier to receive your orders.</p>
        ) : (
          <div className="mt-6">
            <div className="label mb-2">{dossier.isMole ? "MOLE DIRECTIVES" : "AGENT DIRECTIVES"}</div>
            <div className="grid gap-3 md:grid-cols-2">
              {options.map(([key, Icon, desc]) => (
                <button
                  key={key}
                  onClick={() => setChoice(key)}
                  className={`border p-4 text-left transition ${
                    choice === key ? (dossier.isMole ? "border-crimson bg-crimson/10" : "border-ice bg-ice/5") : "border-line hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon size={16} className={dossier.isMole ? "text-crimson" : "text-ice"} />
                    <span className="font-display text-2xl font-extrabold tracking-wide">{key.replace("_", " ")}</span>
                  </div>
                  <p className="mt-1 text-xs text-mute">{desc}</p>
                </button>
              ))}
            </div>
            {choice === "PROTECT" && (
              <div className="mt-4">
                <div className="label mb-2">GUARD WHICH OPERATIVE?</div>
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 2, 3]
                    .filter((s) => s !== mySeat)
                    .map((s) => (
                      <button key={s} data-testid={`guard-${s}`} onClick={() => setTarget(s)} className={`btn py-2 ${target === s ? "border-ice text-ice" : ""}`}>
                        <Crosshair size={12} /> {game.names[s]}
                      </button>
                    ))}
                </div>
              </div>
            )}
            <button className={`btn mt-5 w-full ${dossier.isMole ? "btn-crimson" : "btn-crimson"}`} disabled={code === null || tx.busy} onClick={() => code !== null && onSubmit(code)}>
              {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Encrypt &amp; submit action
            </button>
            <p className="mt-2 font-mono text-[10px] text-faint">
              Encrypted in your browser with Zama FHE and a ZK proof bound to your address. Cannot be changed once submitted.
            </p>
          </div>
        )}
        <TxStatus stage={tx.stage} error={tx.error} last={tx.last} />
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── REVEAL WAIT

export function RevealWaitPanel({
  game,
  events,
  keeperEnabled,
  waiting,
  onRelay,
  tx,
}: {
  game: GameSnapshot;
  events: GameEvent[];
  keeperEnabled: boolean;
  waiting: string[];
  onRelay: () => void;
  tx: TxProps;
}) {
  const verdict = game.phase === Phase.VoteReveal;
  const ev = [...events].reverse().find((e) => e.name === (verdict ? "VoteAwaitingReveal" : "MissionAwaitingReveal"));
  const handles = verdict ? [ev?.args.moleVotesHandle, ev?.args.moleSeatHandle] : [ev?.args.outcomeHandle];
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [game.phase, game.currentMission]);

  return (
    <div className="panel corner p-6">
      <div className="label text-ice">{verdict ? "TRIBUNAL CLOSED" : `MISSION ${game.currentMission + 1} COMPLETE`}</div>
      <div className="mt-2 font-display text-4xl font-black tracking-wide">{verdict ? "DECRYPTING THE VERDICT" : "DECRYPTING THE OUTCOME"}</div>
      <p className="mt-2 max-w-2xl text-sm text-mute">
        The contract has already {verdict ? "counted the ballots that landed on the Mole" : "evaluated all four sealed actions"} on ciphertexts.
        {verdict ? " That count and the Mole's seat" : " Only the aggregate outcome"} has been marked publicly decryptable. Zama's threshold KMS
        now signs the plaintext; the contract will only accept it after verifying those signatures on-chain.
      </p>
      <div className="mt-5 space-y-1.5">
        {handles.filter(Boolean).map((h) => (
          <div key={String(h)} className="flex items-center gap-2 font-mono text-[11px]">
            <Loader2 size={12} className="animate-spin text-ice" />
            <span className="text-faint">CIPHERTEXT</span>
            <span className="truncate text-mute">{String(h)}</span>
          </div>
        ))}
        {ev && (
          <a href={txUrl(ev.txHash)} target="_blank" rel="noreferrer" className="inline-block font-mono text-[10px] text-faint hover:text-fog">
            computed in tx {ev.txHash.slice(0, 12)}…
          </a>
        )}
      </div>
      <div className="mt-5 font-mono text-[11px] text-faint">
        {keeperEnabled ? "Keeper is relaying the KMS proof" : "No keeper configured — relay the proof yourself"} · {elapsed}s
        {waiting.slice(0, 1).map((w) => (
          <div key={w} className="mt-1 text-faint/80">{w}</div>
        ))}
      </div>
      {(!keeperEnabled || elapsed > 30) && (
        <button className="btn btn-ice mt-4" onClick={onRelay} disabled={tx.busy}>
          {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />} Fetch KMS proof &amp; relay it myself
        </button>
      )}
      <TxStatus stage={tx.stage} error={tx.error} last={tx.last} />
    </div>
  );
}

// ───────────────────────────────────────────────────────────── TRIBUNAL

export function TribunalPanel({
  game,
  mySeat,
  dossier,
  onVote,
  tx,
}: {
  game: GameSnapshot;
  mySeat: number;
  dossier: PrivateDossier;
  onVote: (seat: number) => void;
  tx: TxProps;
}) {
  const [target, setTarget] = useState<number | null>(null);
  const voted = mySeat >= 0 && hasSubmitted(game, mySeat);
  return (
    <div className="panel corner p-6">
      <div className="label text-crimson">PHASE 07 · CONFIDENTIAL VOTING</div>
      <div className="mt-2 font-display text-5xl font-black tracking-wide">THE TRIBUNAL</div>
      <p className="mt-2 max-w-2xl text-sm text-mute">
        Name the Mole with a sealed ballot. The contract compares each encrypted ballot with the encrypted Mole seat and reveals only
        how many landed on the Mole. Two or more unmask them. Nobody — ever — learns who voted for whom.
      </p>
      <div className="mt-4 flex items-center gap-3">
        <div className="flex gap-1.5">
          {[0, 1, 2, 3].map((s) => (
            <span key={s} className={`h-1.5 w-10 ${hasSubmitted(game, s) ? "bg-moss" : "bg-line"}`} />
          ))}
        </div>
        <span className="font-mono text-xs text-mute">{submittedCount(game)}/4 BALLOTS SEALED</span>
      </div>

      {mySeat < 0 ? null : voted ? (
        <div className="mt-6 flex items-start gap-3 border border-moss/30 bg-moss/5 p-4">
          <Vote size={18} className="mt-0.5 text-moss" />
          <div>
            <div className="font-mono text-xs tracking-widest text-moss">BALLOT SEALED</div>
            <p className="mt-1 text-sm text-mute">
              {dossier.vote !== undefined ? <>You accused <span className="text-fog">{game.names[dossier.vote]}</span>. Only you can decrypt that.</> : "Your encrypted ballot is on-chain."}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-2 sm:grid-cols-3">
            {[0, 1, 2, 3]
              .filter((s) => s !== mySeat)
              .map((s) => (
                <button key={s} data-testid={`vote-${s}`} onClick={() => setTarget(s)} className={`border p-4 text-left ${target === s ? "border-crimson bg-crimson/10" : "border-line hover:border-line-strong"}`}>
                  <div className="font-mono text-[10px] tracking-widest text-faint">SEAT {s + 1}</div>
                  <div className="font-display text-2xl font-extrabold">{game.names[s]}</div>
                </button>
              ))}
          </div>
          <button className="btn btn-crimson mt-5 w-full" disabled={target === null || tx.busy} onClick={() => target !== null && onVote(target)}>
            {tx.busy ? <Loader2 size={14} className="animate-spin" /> : <Swords size={14} />} Encrypt &amp; cast ballot
          </button>
        </>
      )}
      <TxStatus stage={tx.stage} error={tx.error} last={tx.last} />
    </div>
  );
}

// ───────────────────────────────────────────────────────────── OUTCOME OVERLAY

export function OutcomeOverlay({ outcome, mission, onDone }: { outcome: number | null; mission: number; onDone: () => void }) {
  useEffect(() => {
    if (outcome === null) return;
    const t = setTimeout(onDone, 4200);
    return () => clearTimeout(t);
  }, [outcome, onDone]);
  const tone = outcome === Outcome.Compromised ? "text-crimson" : "text-ice";
  return (
    <AnimatePresence>
      {outcome !== null && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onDone}
          className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-ink/90 backdrop-blur-sm"
        >
          <div className="text-center">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} className="font-mono text-xs tracking-[0.5em] text-mute">
              {BRIEFINGS[mission]?.name} · KMS-VERIFIED
            </motion.div>
            <motion.div
              initial={{ scale: 2.4, opacity: 0, rotate: -12 }}
              animate={{ scale: 1, opacity: 1, rotate: -4 }}
              transition={{ delay: 0.5, type: "spring", stiffness: 260, damping: 14 }}
              className={`stamp mt-6 text-6xl sm:text-8xl ${tone}`}
            >
              {OUTCOME_LABEL[outcome]}
            </motion.div>
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }} className="mt-8 font-mono text-xs text-mute">
              {outcome === Outcome.Intercepted
                ? "A guard caught the saboteur. Only that guard's private report says who."
                : outcome === Outcome.Compromised
                  ? "Sabotage — or an understaffed team. The ciphertexts won't say which."
                  : "Individual actions remain sealed."}
            </motion.p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ───────────────────────────────────────────────────────────── FINAL REVEAL

export function FinalReveal({
  game,
  events,
  mySeat,
  dossier,
  solo,
}: {
  game: GameSnapshot;
  events: GameEvent[];
  mySeat: number;
  dossier: PrivateDossier;
  solo: boolean;
}) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const ts = [setTimeout(() => setStage(1), 1400), setTimeout(() => setStage(2), 3000), setTimeout(() => setStage(3), 4400)];
    return () => ts.forEach(clearTimeout);
  }, []);
  const mole = game.moleSeat;
  const iWon = mySeat >= 0 && (mySeat === mole ? !game.agentsWin : game.agentsWin);
  const txs = events.filter((e) =>
    ["GameStarted", "ActionSubmitted", "MissionResolved", "VoteCast", "GameFinished", "PlayerJoined", "Transmission"].includes(e.name),
  );

  return (
    <div className="space-y-6">
      <div className="panel corner relative overflow-hidden p-8 text-center">
        <div className="font-mono text-xs tracking-[0.5em] text-mute">OPERATION {game.id.toString()} · DECLASSIFIED</div>
        <AnimatePresence>
          {stage >= 1 && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-6 font-mono text-sm tracking-[0.4em] text-fog">
              THE MOLE WAS
            </motion.div>
          )}
          {stage >= 2 && (
            <motion.div
              initial={{ opacity: 0, scale: 1.6, filter: "blur(12px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              transition={{ duration: 0.7 }}
              className="mt-3 font-display text-7xl font-black tracking-wider text-crimson sm:text-9xl"
            >
              {game.names[mole] ?? `SEAT ${mole + 1}`}
            </motion.div>
          )}
          {stage >= 3 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-6">
              <div className={`stamp text-3xl ${game.agentsWin ? "text-ice" : "text-crimson"}`}>{game.agentsWin ? "AGENTS WIN" : "THE MOLE WINS"}</div>
              <p className="mt-4 text-sm text-mute">
                {game.agentsWin
                  ? `${game.moleVotes} of 4 sealed ballots named the Mole, and the agents held ${3 - game.compromisedCount} of 3 missions.`
                  : game.compromisedCount >= 2
                    ? `The Mole compromised ${game.compromisedCount} of 3 missions.`
                    : `Only ${game.moleVotes} sealed ballot${game.moleVotes === 1 ? "" : "s"} named the Mole — not enough to unmask them.`}
              </p>
              {mySeat >= 0 && <div className={`mt-3 font-mono text-xs tracking-widest ${iWon ? "text-moss" : "text-crimson"}`}>{iWon ? "YOU WON" : "YOU LOST"}</div>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {stage >= 3 && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 md:grid-cols-3">
          <Stat label="MISSIONS HELD" value={`${3 - game.compromisedCount}/3`} />
          <Stat label="VOTES ON THE MOLE" value={`${game.moleVotes}/4`} />
          <Stat label="ON-CHAIN EVENTS" value={String(events.length)} />
          <div className="panel p-5 md:col-span-3">
            <div className="label">MISSION RECORD</div>
            <div className="mt-3 grid gap-2 md:grid-cols-3">
              {game.outcomes.map((o, m) => (
                <div key={m} className="border border-line p-3">
                  <div className="font-mono text-[10px] text-faint">{BRIEFINGS[m].code}</div>
                  <div className="font-display text-xl font-extrabold">{BRIEFINGS[m].name}</div>
                  <div className={`font-mono text-xs ${o === Outcome.Compromised ? "text-crimson" : "text-ice"}`}>{OUTCOME_LABEL[o]}</div>
                  {mySeat >= 0 && <div className="mt-1 font-mono text-[10px] text-faint">You: {actionLabel(dossier.actions[m], game.names)}</div>}
                </div>
              ))}
            </div>
            <p className="mt-3 font-mono text-[10px] text-faint">
              Every other operative&apos;s actions and ballots remain encrypted forever. You can only see your own.
            </p>
          </div>
          <div className="panel p-5 md:col-span-3">
            <div className="label">TRANSACTION HISTORY</div>
            <div className="scroll-thin mt-3 max-h-64 space-y-1 overflow-y-auto font-mono text-[11px]">
              {txs.map((e, i) => (
                <a key={i} href={txUrl(e.txHash)} target="_blank" rel="noreferrer" className="flex justify-between gap-4 text-mute hover:text-fog">
                  <span>
                    {e.name}
                    {e.args.seat !== undefined ? ` · ${game.names[Number(e.args.seat)] ?? ""}` : ""}
                    {e.name === "MissionResolved" ? ` · M${Number(e.args.mission) + 1} ${OUTCOME_LABEL[Number(e.args.outcome)]}` : ""}
                  </span>
                  <span className="text-faint">{(e.txHash as Hex).slice(0, 14)}…</span>
                </a>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-3 md:col-span-3">
            <Link href={solo ? "/solo" : "/multiplayer"} className="btn btn-crimson">
              <RotateCcw size={14} /> Play again
            </Link>
            <Link href="/" className="btn">
              Home
            </Link>
          </div>
        </motion.div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel p-5">
      <div className="label">{label}</div>
      <div className="mt-1 font-display text-5xl font-black">{value}</div>
    </div>
  );
}

