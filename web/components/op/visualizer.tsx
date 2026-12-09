"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, ExternalLink, Lock, Unlock, X } from "lucide-react";
import { parseAbi, type Address, type Hex } from "viem";
import { publicClient, readHandle, type GameEvent } from "@/lib/chain";
import { ACL_ADDRESS, DEADDROP_ADDRESS, txUrl } from "@/lib/config";
import { Outcome, Phase, ZERO_HANDLE, type GameSnapshot } from "@/lib/game";

const aclAbi = parseAbi([
  "function isAllowed(bytes32 handle, address account) view returns (bool)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
]);

type AclRow = { handle: Hex; contract: boolean; seats: boolean[]; publicDecrypt: boolean };

async function acl(handle: Hex, players: Address[]): Promise<AclRow> {
  const c = publicClient();
  const [contract, publicDecrypt, ...seats] = await Promise.all([
    c.readContract({ address: ACL_ADDRESS, abi: aclAbi, functionName: "isAllowed", args: [handle, DEADDROP_ADDRESS] }),
    c.readContract({ address: ACL_ADDRESS, abi: aclAbi, functionName: "isAllowedForDecryption", args: [handle] }),
    ...players.map((p) => c.readContract({ address: ACL_ADDRESS, abi: aclAbi, functionName: "isAllowed", args: [handle, p] })),
  ]);
  return { handle, contract, publicDecrypt, seats };
}

const short = (h?: string) => (h ? `${h.slice(0, 8)}…${h.slice(-4)}` : "—");

/**
 * Live confidentiality register. Every row is read from the chain: ciphertext handles come
 * from DeadDrop, and permissions come straight from Zama's ACL contract.
 */
export function ConfidentialityVisualizer({ game, events, mySeat }: { game: GameSnapshot; events: GameEvent[]; mySeat: number }) {
  const started = game.phase !== Phase.Lobby && game.phase !== Phase.Cancelled;
  const lastAction = (() => {
    const m = game.phase >= Phase.Voting ? 2 : game.currentMission;
    return m;
  })();

  const { data } = useQuery({
    queryKey: ["acl", game.id.toString(), game.phase, game.currentMission, game.submittedMask],
    enabled: started,
    refetchInterval: 20_000,
    queryFn: async () => {
      const players = game.players as Address[];
      const mole = await readHandle("moleSeatHandle", [game.id]);
      const roles = await Promise.all([0, 1, 2, 3].map((s) => readHandle("roleHandle", [game.id, s])));
      const sampleSeat = mySeat >= 0 ? mySeat : 0;
      const action = await readHandle("actionHandle", [game.id, lastAction, sampleSeat]);
      const vote = await readHandle("voteHandle", [game.id, sampleSeat]);
      return {
        mole: await acl(mole, players),
        roles: await Promise.all(roles.map((r) => acl(r, players))),
        action: action !== ZERO_HANDLE ? await acl(action, players) : null,
        vote: vote !== ZERO_HANDLE ? await acl(vote, players) : null,
      };
    },
  });

  const actionsSealed = events.filter((e) => e.name === "ActionSubmitted").length;
  const votesSealed = events.filter((e) => e.name === "VoteCast").length;
  const resolved = events.filter((e) => e.name === "MissionResolved");
  const finished = events.find((e) => e.name === "GameFinished");

  return (
    <div className="panel corner p-4">
      <div className="flex items-center justify-between">
        <div className="label text-fog">CONFIDENTIALITY REGISTER</div>
        <span className="font-mono text-[9px] tracking-widest text-faint">LIVE · ZAMA ACL</span>
      </div>
      <p className="mt-1 font-mono text-[10px] text-faint">Handles from DeadDrop · permissions read from the Zama ACL contract.</p>

      <div className="mt-4 space-y-3">
        <Row
          title="MOLE'S SEAT"
          sealed={!data?.mole.publicDecrypt}
          detail={data ? `euint8 ${short(data.mole.handle)}` : started ? "loading…" : "drawn at start"}
          acl={data?.mole}
          mySeat={mySeat}
          revealedNote={finished ? "declassified after the tribunal" : undefined}
        />
        <div>
          <Row title="PLAYER ROLES ×4" sealed detail={data ? "ebool per seat" : started ? "loading…" : "assigned at start"} mySeat={mySeat} />
          {data && (
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {data.roles.map((r, s) => (
                <div key={s} className={`border px-1.5 py-1 font-mono text-[9px] ${s === mySeat ? "border-ice-dim" : "border-line"}`}>
                  <div className="text-faint">SEAT {s + 1}</div>
                  <div className="truncate text-mute">{short(r.handle)}</div>
                  <div className="mt-0.5 flex gap-0.5">
                    {r.seats.map((ok, i) => (
                      <span key={i} title={`seat ${i + 1} ${ok ? "can" : "cannot"} decrypt`} className={`h-1.5 flex-1 ${ok ? (i === s ? "bg-ice" : "bg-crimson") : "bg-line"}`} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <Row
          title="MISSION ACTIONS"
          sealed
          detail={`${actionsSealed} sealed ciphertext${actionsSealed === 1 ? "" : "s"} · never decrypted publicly`}
          acl={data?.action ?? undefined}
          mySeat={mySeat}
          aclLabel={mySeat >= 0 ? "your latest action" : "seat 1 latest action"}
        />
        <Row title="INTERCEPTION INTEL" sealed detail={`${resolved.length * 4} private reports · guard-only`} mySeat={mySeat} />
        <Row
          title="INDIVIDUAL VOTES"
          sealed
          detail={`${votesSealed} sealed ballot${votesSealed === 1 ? "" : "s"} · never decrypted publicly`}
          acl={data?.vote ?? undefined}
          mySeat={mySeat}
          aclLabel={mySeat >= 0 ? "your ballot" : "seat 1 ballot"}
        />
        <div className="border-t border-line pt-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] tracking-widest text-mute">MISSION RESULTS</span>
            <span className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-ice">
              <Unlock size={10} /> REVEALED
            </span>
          </div>
          <div className="mt-1.5 space-y-1">
            {[0, 1, 2].map((m) => {
              const ev = resolved.find((e) => Number(e.args.mission) === m);
              const o = game.outcomes[m];
              return (
                <div key={m} className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-faint">M{m + 1}</span>
                  <span className={o === Outcome.Compromised ? "text-crimson" : o === Outcome.Pending ? "text-faint" : "text-ice"}>
                    {o === Outcome.Pending ? "SEALED" : ["SUCCESS", "COMPROMISED", "INTERCEPTED"][o]}
                  </span>
                  {ev ? (
                    <a className="flex items-center gap-1 text-faint hover:text-fog" href={txUrl(ev.txHash)} target="_blank" rel="noreferrer">
                      KMS proof <ExternalLink size={9} />
                    </a>
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-line pt-3 font-mono text-[10px]">
          <span className="tracking-widest text-mute">FINAL IDENTITIES</span>
          {finished ? (
            <a className="flex items-center gap-1 text-ice hover:underline" href={txUrl(finished.txHash)} target="_blank" rel="noreferrer">
              <Unlock size={10} /> REVEALED <ExternalLink size={9} />
            </a>
          ) : game.phase === Phase.Finished ? (
            <span className="flex items-center gap-1 tracking-widest text-ice">
              <Unlock size={10} /> REVEALED
            </span>
          ) : (
            <span className="flex items-center gap-1 tracking-widest text-crimson">
              <Lock size={10} /> ENCRYPTED
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({
  title,
  sealed,
  detail,
  acl,
  mySeat,
  aclLabel,
  revealedNote,
}: {
  title: string;
  sealed: boolean;
  detail: string;
  acl?: AclRow;
  mySeat: number;
  aclLabel?: string;
  revealedNote?: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-widest text-mute">{title}</span>
        {sealed ? (
          <span className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-crimson">
            <Lock size={10} /> ENCRYPTED
          </span>
        ) : (
          <span className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-ice">
            <Unlock size={10} /> REVEALED
          </span>
        )}
      </div>
      <div className="font-mono text-[10px] text-faint">{revealedNote && !sealed ? revealedNote : detail}</div>
      {acl && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[9px] text-faint">
          {aclLabel && <span className="text-mute">{aclLabel}:</span>}
          <Perm ok={acl.contract} label="contract" />
          {acl.seats.map((ok, i) => (
            <Perm key={i} ok={ok} label={i === mySeat ? "you" : `s${i + 1}`} />
          ))}
          <Perm ok={acl.publicDecrypt} label="public" />
        </div>
      )}
    </div>
  );
}

function Perm({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`flex items-center gap-0.5 ${ok ? "text-moss" : "text-faint"}`}>
      {ok ? <Check size={9} /> : <X size={9} />}
      {label}
    </span>
  );
}
