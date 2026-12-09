"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { useAccount, useSignTypedData } from "wagmi";
import { readHandle } from "@/lib/chain";
import { hasDecryptSession, userDecrypt } from "@/lib/fhe-client";
import { hasSubmitted, Outcome, Phase, ZERO_HANDLE, type GameSnapshot } from "@/lib/game";

export type PrivateDossier = {
  isMole?: boolean;
  actions: (number | undefined)[];
  intel: (boolean | undefined)[];
  vote?: number;
  handles: { role?: Hex; actions: (Hex | undefined)[]; intel: (Hex | undefined)[]; vote?: Hex };
};

const empty = (): PrivateDossier => ({ actions: [], intel: [], handles: { actions: [], intel: [] } });

/**
 * Everything the connected player is allowed to read about themselves, decrypted locally via
 * the Zama KMS (user decryption). The ACL guarantees these are the only ciphertexts this wallet
 * can open; nothing here is ever sent to a server.
 */
export function usePrivateDossier(game: GameSnapshot | undefined, seat: number) {
  const { address } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const [dossier, setDossier] = useState<PrivateDossier>(empty);
  const [status, setStatus] = useState<"locked" | "decrypting" | "ready" | "error">("locked");
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef(false);

  const started = !!game && game.phase !== Phase.Lobby && game.phase !== Phase.Cancelled;
  const key = game ? `${game.id}:${game.phase}:${game.currentMission}:${game.submittedMask}:${game.outcomes.join(",")}` : "";

  const decrypt = useCallback(async () => {
    if (!game || seat < 0 || !address || !started || inflight.current) return;
    inflight.current = true;
    setStatus("decrypting");
    setError(null);
    try {
      const id = game.id;
      const role = await readHandle("roleHandle", [id, seat]);
      const actions: (Hex | undefined)[] = [];
      const intel: (Hex | undefined)[] = [];
      for (let m = 0; m < 3; m++) {
        const cur = game.currentMission;
        const acted =
          m < cur ||
          (m === cur && game.phase >= Phase.MissionReveal) ||
          (m === cur && game.phase === Phase.Mission && hasSubmitted(game, seat));
        if (acted) actions[m] = await readHandle("actionHandle", [id, m, seat]);
        if (game.outcomes[m] !== Outcome.Pending) intel[m] = await readHandle("intelHandle", [id, m, seat]);
      }
      const voted = game.phase >= Phase.VoteReveal || (game.phase === Phase.Voting && hasSubmitted(game, seat));
      const vote = voted ? await readHandle("voteHandle", [id, seat]) : undefined;

      const all = [role, ...actions, ...intel, vote].filter((h): h is Hex => !!h && h !== ZERO_HANDLE);
      const clear = await userDecrypt(all, address, (args) => signTypedDataAsync(args as never));
      setDossier({
        isMole: clear[role] === true,
        actions: actions.map((h) => (h && clear[h] !== undefined ? Number(clear[h]) : undefined)),
        intel: intel.map((h) => (h && clear[h] !== undefined ? clear[h] === true : undefined)),
        vote: vote && clear[vote] !== undefined ? Number(clear[vote]) : undefined,
        handles: { role, actions, intel, vote },
      });
      setStatus("ready");
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      setError(/rejected|denied/i.test(msg) ? "Signature declined — your dossier stays sealed." : msg.slice(0, 200));
      setStatus("error");
    } finally {
      inflight.current = false;
    }
  }, [game, seat, address, started, signTypedDataAsync]);

  // Once the player has authorised decryption this session, keep their dossier fresh silently.
  useEffect(() => {
    if (started && seat >= 0 && address && hasDecryptSession(address)) void decrypt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, seat, address, started]);

  useEffect(() => {
    setDossier(empty());
    setStatus("locked");
  }, [address, game?.id]);

  return { dossier, status, error, decrypt };
}
