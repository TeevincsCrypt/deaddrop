"use client";

import { ExternalLink, Ghost, Loader2, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { accusationCounts, Comms } from "@/components/op/comms";
import {
  DossierPanel,
  FinalReveal,
  LobbyPanel,
  MissionPanel,
  OutcomeOverlay,
  RevealWaitPanel,
  TribunalPanel,
} from "@/components/op/panels";
import { PlayerCard } from "@/components/op/player-card";
import { ConfidentialityVisualizer } from "@/components/op/visualizer";
import { isSoloGame, useGame, useGhostComms, useGhostRoster, useTicker } from "@/hooks/use-game";
import { usePrivateDossier } from "@/hooks/use-private";
import { useDeadDropTx } from "@/hooks/use-tx";
import { readPendingReveal } from "@/lib/chain";
import { IS_CONFIGURED, txUrl } from "@/lib/config";
import { encryptU8, publicDecrypt } from "@/lib/fhe-client";
import { Action, BRIEFINGS, Outcome, OUTCOME_LABEL, Phase, PHASE_LABEL, seatOf, type GhostPersona } from "@/lib/game";
import { setSound, sfx, soundEnabled } from "@/lib/sfx";

export default function OperationRoom() {
  const params = useParams<{ id: string }>();
  const gameId = /^\d+$/.test(params.id ?? "") ? BigInt(params.id) : null;
  const { address } = useAccount();
  const { game, events, error, isLoading, refetch } = useGame(gameId);
  const { data: roster } = useGhostRoster();
  const solo = isSoloGame(game, roster);
  const mySeat = game ? seatOf(game, address) : -1;
  const { dossier, status, error: dossierError, decrypt } = usePrivateDossier(game, mySeat);
  const ticker = useTicker(game, solo, !!roster?.keeperEnabled);
  const { data: statements = [] } = useGhostComms(game, solo);
  const tx = useDeadDropTx();
  const chatTx = useDeadDropTx();

  const personas = useMemo(() => {
    const map = new Map<string, GhostPersona>();
    roster?.ghosts.forEach((g) => map.set(g.address.toLowerCase(), g.persona));
    return map;
  }, [roster]);

  // Private suspicion notes (local only).
  const [notes, setNotes] = useState<Record<number, "suspect" | "trust" | undefined>>({});
  useEffect(() => {
    if (gameId) setNotes(JSON.parse(localStorage.getItem(`deaddrop:notes:${gameId}`) || "{}"));
  }, [gameId]);
  const setNote = (s: number, n?: "suspect" | "trust") => {
    const next = { ...notes, [s]: n };
    setNotes(next);
    localStorage.setItem(`deaddrop:notes:${gameId}`, JSON.stringify(next));
  };

  // Outcome overlay when a new mission result lands.
  const seen = useRef<number | null>(null);
  const [overlay, setOverlay] = useState<{ outcome: number; mission: number } | null>(null);
  useEffect(() => {
    if (!game) return;
    const revealed = game.outcomes.filter((o) => o !== Outcome.Pending).length;
    if (seen.current === null) {
      seen.current = revealed;
      return;
    }
    if (revealed > seen.current) {
      const m = revealed - 1;
      setOverlay({ outcome: game.outcomes[m], mission: m });
      if (game.outcomes[m] === Outcome.Compromised) sfx.alarm();
      else sfx.success();
      sfx.stamp();
    }
    seen.current = revealed;
  }, [game]);
  const prevPhase = useRef<Phase | undefined>(undefined);
  useEffect(() => {
    if (game?.phase === Phase.Finished && prevPhase.current !== undefined && prevPhase.current !== Phase.Finished) sfx.drone();
    prevPhase.current = game?.phase;
  }, [game?.phase]);

  const [sound, setSoundState] = useState(false);
  useEffect(() => setSoundState(soundEnabled()), []);

  const accusations = useMemo(() => accusationCounts(statements, events), [statements, events]);
  const txProps = { stage: tx.stage, error: tx.error, last: tx.log[0], busy: tx.busy };

  const after = useCallback(() => void refetch(), [refetch]);

  if (!IS_CONFIGURED) return <Notice title="CONTRACT NOT CONFIGURED" body="Set NEXT_PUBLIC_DEADDROP_ADDRESS to the deployed DeadDrop address." />;
  if (!gameId) return <Notice title="INVALID OPERATION ID" body="Operation IDs are numbers." />;
  if (isLoading) return <Notice title="ESTABLISHING LINK" body="Reading the operation from Sepolia…" spinner />;
  if (error || !game) return <Notice title="OPERATION NOT FOUND" body={`No operation #${params.id} on this contract.`} />;

  const id = game.id;
  const isHost = !!address && game.host.toLowerCase() === address.toLowerCase();
  const lastResolved = game.outcomes.filter((o) => o !== Outcome.Pending).length - 1;

  const join = (name: string) => tx.run("Join operation", "joinGame", () => [id, name]).then(after);
  const start = () => tx.run("Start operation", "startGame", () => [id]).then(after);
  const cancel = () => tx.run("Abort operation", "cancelGame", () => [id]).then(after);
  const submitAction = async (code: number) => {
    const r = await tx.run("Sealed mission action", "submitAction", async () => {
      const e = await encryptU8(address!, code);
      return [id, e.handle, e.inputProof];
    }, { encrypts: true });
    if (r) sfx.seal();
    after();
  };
  const vote = async (seat: number) => {
    const r = await tx.run("Sealed ballot", "castVote", async () => {
      const e = await encryptU8(address!, seat);
      return [id, e.handle, e.inputProof];
    }, { encrypts: true });
    if (r) sfx.seal();
    after();
  };
  const relay = () =>
    tx
      .run("Relay KMS decryption proof", game.phase === Phase.MissionReveal ? "revealMission" : "revealVerdict", async () => {
        const handles = await readPendingReveal(id);
        const res = await publicDecrypt(handles);
        return [id, res.abiEncodedClearValues, res.decryptionProof];
      })
      .then(after);
  const transmit = async (msg: string) => !!(await chatTx.run("Transmission", "transmit", () => [id, msg]));

  return (
    <div className="grid-bg min-h-[calc(100vh-3.5rem)]">
      <OutcomeOverlay outcome={overlay?.outcome ?? null} mission={overlay?.mission ?? 0} onDone={() => setOverlay(null)} />

      {/* header strip */}
      <div className="border-b border-line bg-coal/70">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[11px] tracking-widest">
            <span className="text-fog">OP-{id.toString().padStart(4, "0")}</span>
            <span className={solo ? "text-crimson" : "text-ice"}>{solo ? "SOLO · 3 GHOSTS" : "MULTIPLAYER"}</span>
            <span className="text-mute">{PHASE_LABEL[game.phase]}</span>
            {game.phase >= Phase.Mission && game.phase <= Phase.MissionReveal && (
              <span className="text-mute">
                {BRIEFINGS[game.currentMission].code} / 003
              </span>
            )}
            <span className="flex gap-1">
              {game.outcomes.map((o, i) => (
                <span key={i} title={OUTCOME_LABEL[o]} className={`h-2 w-6 ${o === Outcome.Pending ? "bg-line" : o === Outcome.Compromised ? "bg-crimson" : "bg-ice"}`} />
              ))}
            </span>
          </div>
          <button
            className="flex items-center gap-1.5 font-mono text-[10px] tracking-widest text-faint hover:text-fog"
            onClick={() => {
              setSound(!sound);
              setSoundState(!sound);
            }}
          >
            {sound ? <Volume2 size={12} /> : <VolumeX size={12} />} SOUND {sound ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {game.phase === Phase.Finished ? (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
          <div className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((s) => (
              <PlayerCard key={s} game={game} seat={s} me={s === mySeat} persona={personas.get(game.players[s]?.toLowerCase())} myRole={dossier.isMole} accusations={0} />
            ))}
          </div>
          <FinalReveal game={game} events={events} mySeat={mySeat} dossier={dossier} solo={solo} />
          <div className="mt-6">
            <ConfidentialityVisualizer game={game} events={events} mySeat={mySeat} />
          </div>
        </div>
      ) : (
        <div className="mx-auto grid max-w-[1400px] gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[290px_1fr_360px]">
          {/* players */}
          <aside className="space-y-2">
            <div className="label mb-1">OPERATIVES</div>
            {[0, 1, 2, 3].map((s) => (
              <PlayerCard
                key={s}
                game={game}
                seat={s}
                me={s === mySeat}
                persona={personas.get(game.players[s]?.toLowerCase())}
                myRole={dossier.isMole}
                accusations={accusations[s]}
                note={notes[s]}
                onNote={mySeat >= 0 ? (n) => setNote(s, n) : undefined}
              />
            ))}
            {solo && (
              <div className="panel mt-4 p-3">
                <div className="flex items-center gap-1.5">
                  <Ghost size={11} className="text-crimson" />
                  <span className="label">GHOST WALLET ACTIVITY</span>
                </div>
                <div className="mt-2 space-y-1 font-mono text-[10px]">
                  {ticker.activity.length === 0 && <div className="text-faint">{ticker.waiting[0] ?? "Idle."}</div>}
                  {ticker.activity.slice(0, 8).map((a) => (
                    <a key={a.hash} href={txUrl(a.hash)} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 text-mute hover:text-fog">
                      <span>
                        {a.persona} · {a.kind === "submitAction" ? "sealed action" : a.kind === "castVote" ? "sealed ballot" : a.kind}
                      </span>
                      <ExternalLink size={9} />
                    </a>
                  ))}
                </div>
                <p className="mt-2 font-mono text-[9px] text-faint">Real on-chain transactions from the Ghosts&apos; own wallets. Their choices stay encrypted.</p>
              </div>
            )}
          </aside>

          {/* phase */}
          <section className="min-w-0 space-y-5">
            {game.phase === Phase.Cancelled && <Notice inline title="OPERATION ABORTED" body="The host cancelled this operation before it started." />}
            {game.phase === Phase.Lobby && (
              <LobbyPanel game={game} mySeat={mySeat} isHost={isHost} solo={solo} address={address} onJoin={join} onStart={start} onCancel={cancel} tx={txProps} />
            )}
            {game.phase >= Phase.Mission && game.phase <= Phase.VoteReveal && mySeat >= 0 && (
              <DossierPanel game={game} mySeat={mySeat} dossier={dossier} status={status} error={dossierError} onDecrypt={decrypt} />
            )}
            {lastResolved >= 0 && (game.phase === Phase.Mission || game.phase === Phase.Voting) && (
              <Investigation game={game} mission={lastResolved} intel={dossier.intel[lastResolved]} myAction={dossier.actions[lastResolved]} />
            )}
            {game.phase === Phase.Mission && <MissionPanel game={game} mySeat={mySeat} dossier={dossier} onSubmit={submitAction} tx={txProps} />}
            {(game.phase === Phase.MissionReveal || game.phase === Phase.VoteReveal) && (
              <RevealWaitPanel game={game} events={events} keeperEnabled={!!roster?.keeperEnabled} waiting={ticker.waiting} onRelay={relay} tx={txProps} />
            )}
            {game.phase === Phase.Voting && <TribunalPanel game={game} mySeat={mySeat} dossier={dossier} onVote={vote} tx={txProps} />}
          </section>

          {/* comms + visualizer */}
          <aside className="space-y-5">
            <Comms game={game} events={events} statements={statements} mySeat={mySeat} onTransmit={transmit} sending={chatTx.busy} />
            {chatTx.error && <div className="font-mono text-[11px] text-crimson-glow">{chatTx.error}</div>}
            <ConfidentialityVisualizer game={game} events={events} mySeat={mySeat} />
          </aside>
        </div>
      )}
    </div>
  );
}

function Investigation({ game, mission, intel, myAction }: { game: { outcomes: number[]; names: string[]; compromisedCount: number }; mission: number; intel?: boolean; myAction?: number }) {
  const o = game.outcomes[mission];
  const guarded = myAction !== undefined && myAction >= Action.PROTECT_BASE ? myAction - Action.PROTECT_BASE : undefined;
  return (
    <div className="panel corner p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="label">PHASE 06 · INVESTIGATION</div>
        <span className="font-mono text-[10px] text-faint">COMPROMISED {game.compromisedCount}/2 · MOLE NEEDS 2</span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-3">
        <span className="font-mono text-xs text-mute">{BRIEFINGS[mission].name}:</span>
        <span className={`font-display text-3xl font-black tracking-wide ${o === Outcome.Compromised ? "text-crimson" : "text-ice"}`}>{OUTCOME_LABEL[o]}</span>
      </div>
      {guarded !== undefined && intel !== undefined && (
        <div className={`mt-3 border p-3 font-mono text-xs ${intel ? "border-crimson bg-crimson/10 text-crimson" : "border-line text-mute"}`}>
          PRIVATE INTEL REPORT · decrypted for your eyes only
          <div className="mt-1 text-sm">
            {intel ? (
              <>Your guard caught <b>{game.names[guarded]}</b> sabotaging. They are the Mole. Convince the others.</>
            ) : (
              <>{game.names[guarded]} did not sabotage while you watched them.</>
            )}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-mute">
        Individual actions stay encrypted. Read the channel, weigh who guarded whom, and accuse on the record — every transmission is an on-chain event.
      </p>
    </div>
  );
}

function Notice({ title, body, spinner, inline }: { title: string; body: string; spinner?: boolean; inline?: boolean }) {
  const inner = (
    <div className="panel corner mx-auto max-w-lg p-8 text-center">
      {spinner && <Loader2 className="mx-auto mb-4 animate-spin text-ice" />}
      <div className="font-display text-4xl font-black tracking-wide">{title}</div>
      <p className="mt-2 text-sm text-mute">{body}</p>
      <Link href="/" className="btn mt-6">
        Back to base
      </Link>
    </div>
  );
  return inline ? inner : <div className="grid-bg flex min-h-[calc(100vh-3.5rem)] items-center px-4">{inner}</div>;
}
