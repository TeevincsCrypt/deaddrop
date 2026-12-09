import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { DeadDrop, DeadDrop__factory } from "../types";

// Action codes (mirror the contract constants)
const SUPPORT = 0;
const SABOTAGE = 1;
const BLEND_IN = 2;
const PROTECT = (seat: number) => 4 + seat;

const OUTCOME = { SUCCESS: 0n, COMPROMISED: 1n, INTERCEPTED: 2n };
const PHASE = { Lobby: 0n, Mission: 1n, MissionReveal: 2n, Voting: 3n, VoteReveal: 4n, Finished: 5n, Cancelled: 6n };
const NO_INVITES: [string, string, string] = [ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress];

describe("DeadDrop", function () {
  let signers: HardhatEthersSigner[];
  let players: HardhatEthersSigner[];
  let outsider: HardhatEthersSigner;
  let dd: DeadDrop;
  let ddAddress: string;

  before(async function () {
    signers = await ethers.getSigners();
    players = signers.slice(0, 4);
    outsider = signers[5];
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This hardhat test suite runs against the FHEVM mock only");
      this.skip();
    }
    const factory = (await ethers.getContractFactory("DeadDrop")) as DeadDrop__factory;
    dd = (await factory.deploy()) as DeadDrop;
    ddAddress = await dd.getAddress();
  });

  // ───────────────────────────────────────────── helpers

  async function createFullGame(invitees = NO_INVITES): Promise<bigint> {
    await (await dd.connect(players[0]).createGame("VIPER", invitees)).wait();
    const gameId = await dd.gameCount();
    const names = ["", "ORACLE", "MAGPIE", "WRAITH"];
    for (let i = 1; i < 4; i++) {
      await (await dd.connect(players[i]).joinGame(gameId, names[i])).wait();
    }
    return gameId;
  }

  async function startedGame(): Promise<{ gameId: bigint; moleSeat: number }> {
    const gameId = await createFullGame();
    await (await dd.connect(players[0]).startGame(gameId)).wait();
    // Each player privately decrypts ONLY their own role. The test harness aggregates them
    // to know the ground truth — no single player can do this.
    let moleSeat = -1;
    for (let i = 0; i < 4; i++) {
      const isMole = await fhevm.userDecryptEbool(await dd.roleHandle(gameId, i), ddAddress, players[i]);
      if (isMole) {
        expect(moleSeat, "more than one mole").to.eq(-1);
        moleSeat = i;
      }
    }
    expect(moleSeat, "no mole").to.not.eq(-1);
    return { gameId, moleSeat };
  }

  async function encryptU8(signer: HardhatEthersSigner, value: number) {
    return fhevm.createEncryptedInput(ddAddress, signer.address).add8(value).encrypt();
  }

  async function act(gameId: bigint, seat: number, action: number) {
    const enc = await encryptU8(players[seat], action);
    await (await dd.connect(players[seat]).submitAction(gameId, enc.handles[0], enc.inputProof)).wait();
  }

  async function vote(gameId: bigint, seat: number, target: number) {
    const enc = await encryptU8(players[seat], target);
    await (await dd.connect(players[seat]).castVote(gameId, enc.handles[0], enc.inputProof)).wait();
  }

  /** Relayer flow: publicDecrypt the pending handles, then submit the KMS-signed proof. */
  async function revealMission(gameId: bigint): Promise<bigint> {
    const handles = await dd.pendingRevealHandles(gameId);
    expect(handles.length).to.eq(1);
    const res = await fhevm.publicDecrypt([...handles]);
    await (await dd.connect(outsider).revealMission(gameId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    const outcomes = await dd.getOutcomes(gameId);
    const g = await dd.getGame(gameId);
    // the mission index that was just revealed
    const idx = g.phase === PHASE.Voting ? 2 : Number(g.currentMission) - 1;
    return outcomes[idx];
  }

  async function revealVerdict(gameId: bigint) {
    const handles = await dd.pendingRevealHandles(gameId);
    expect(handles.length).to.eq(2);
    const res = await fhevm.publicDecrypt([...handles]);
    await (await dd.connect(outsider).revealVerdict(gameId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    return dd.getGame(gameId);
  }

  /** Plays a mission where actions[seat] is the code each seat submits. */
  async function playMission(gameId: bigint, actions: number[]): Promise<bigint> {
    for (let i = 0; i < 4; i++) await act(gameId, i, actions[i]);
    return revealMission(gameId);
  }

  const agentsOf = (mole: number) => [0, 1, 2, 3].filter((s) => s !== mole);

  /** Build an action vector: mole plays `moleAction`; agents in `protectors` guard given targets; others support. */
  function actions(mole: number, moleAction: number, guards: Record<number, number> = {}): number[] {
    return [0, 1, 2, 3].map((s) => (s === mole ? moleAction : guards[s] !== undefined ? PROTECT(guards[s]) : SUPPORT));
  }

  // ───────────────────────────────────────────── lobby

  describe("lobby", function () {
    it("creates a game, seats the host, and accepts three joiners", async function () {
      const gameId = await createFullGame();
      const g = await dd.getGame(gameId);
      expect(g.host).to.eq(players[0].address);
      expect(g.playerCount).to.eq(4);
      expect(g.phase).to.eq(PHASE.Lobby);
      const [addrs, names] = await dd.getPlayers(gameId);
      expect(addrs).to.deep.eq(players.map((p) => p.address));
      expect(names).to.deep.eq(["VIPER", "ORACLE", "MAGPIE", "WRAITH"]);
      expect(await dd.seatOf(gameId, players[2].address)).to.eq(2);
      expect(await dd.seatOf(gameId, outsider.address)).to.eq(255);
    });

    it("rejects double joins, a fifth player, and bad names", async function () {
      await (await dd.connect(players[0]).createGame("VIPER", NO_INVITES)).wait();
      await expect(dd.connect(players[0]).joinGame(1, "AGAIN")).to.be.revertedWithCustomError(dd, "AlreadyJoined");
      await expect(dd.connect(players[1]).joinGame(1, "")).to.be.revertedWithCustomError(dd, "InvalidName");
      await expect(dd.connect(players[1]).joinGame(1, "X".repeat(25))).to.be.revertedWithCustomError(dd, "InvalidName");
      for (let i = 1; i < 4; i++) await (await dd.connect(players[i]).joinGame(1, `P${i}`)).wait();
      await expect(dd.connect(outsider).joinGame(1, "LATE")).to.be.revertedWithCustomError(dd, "GameFull");
      await expect(dd.connect(outsider).joinGame(99, "NOPE")).to.be.revertedWithCustomError(dd, "GameNotFound");
    });

    it("invite-only rooms admit only the invited addresses (Solo ghost seats)", async function () {
      const invitees: [string, string, string] = [players[1].address, players[2].address, players[3].address];
      await (await dd.connect(players[0]).createGame("HUMAN", invitees)).wait();
      await expect(dd.connect(outsider).joinGame(1, "SNIPER")).to.be.revertedWithCustomError(dd, "NotInvited");
      for (let i = 1; i < 4; i++) await (await dd.connect(players[i]).joinGame(1, `GHOST${i}`)).wait();
      expect((await dd.getGame(1)).inviteOnly).to.eq(true);
      expect(await dd.getInvitees(1)).to.deep.eq(invitees);
    });

    it("rejects malformed invite lists", async function () {
      const dup: [string, string, string] = [players[1].address, players[1].address, players[2].address];
      const self: [string, string, string] = [players[0].address, players[1].address, players[2].address];
      const partial: [string, string, string] = [players[1].address, ethers.ZeroAddress, ethers.ZeroAddress];
      for (const inv of [dup, self, partial]) {
        await expect(dd.connect(players[0]).createGame("H", inv)).to.be.revertedWithCustomError(dd, "InvalidInvitees");
      }
    });

    it("only the host can start, and only with four players", async function () {
      await (await dd.connect(players[0]).createGame("VIPER", NO_INVITES)).wait();
      await expect(dd.connect(players[0]).startGame(1)).to.be.revertedWithCustomError(dd, "NotEnoughPlayers");
      for (let i = 1; i < 4; i++) await (await dd.connect(players[i]).joinGame(1, `P${i}`)).wait();
      await expect(dd.connect(players[1]).startGame(1)).to.be.revertedWithCustomError(dd, "NotHost");
      await (await dd.connect(players[0]).startGame(1)).wait();
      expect((await dd.getGame(1)).phase).to.eq(PHASE.Mission);
      await expect(dd.connect(players[0]).startGame(1)).to.be.revertedWithCustomError(dd, "WrongPhase");
    });

    it("host can cancel a lobby; nobody else can", async function () {
      await (await dd.connect(players[0]).createGame("VIPER", NO_INVITES)).wait();
      await expect(dd.connect(players[1]).cancelGame(1)).to.be.revertedWithCustomError(dd, "NotHost");
      await (await dd.connect(players[0]).cancelGame(1)).wait();
      expect((await dd.getGame(1)).phase).to.eq(PHASE.Cancelled);
      await expect(dd.connect(players[1]).joinGame(1, "LATE")).to.be.revertedWithCustomError(dd, "WrongPhase");
    });
  });

  // ───────────────────────────────────────────── roles

  describe("encrypted role assignment", function () {
    it("assigns exactly one Mole; each player can decrypt only their own role", async function () {
      const { gameId, moleSeat } = await startedGame();
      expect(moleSeat).to.be.within(0, 3);

      // A player cannot decrypt someone else's role (ACL denies).
      const other = (moleSeat + 1) % 4;
      const handle = await dd.roleHandle(gameId, moleSeat);
      await expect(fhevm.userDecryptEbool(handle, ddAddress, players[other])).to.be.rejected;
      // An outsider cannot either.
      await expect(fhevm.userDecryptEbool(handle, ddAddress, outsider)).to.be.rejected;
      // And the Mole's seat is not publicly decryptable while the game runs.
      await expect(fhevm.publicDecrypt([await dd.moleSeatHandle(gameId)])).to.be.rejected;
    });

    it("the Mole seat varies across games (encrypted randomness)", async function () {
      const seen = new Set<number>();
      for (let i = 0; i < 8 && seen.size < 2; i++) {
        const { moleSeat } = await startedGame();
        seen.add(moleSeat);
      }
      expect(seen.size).to.be.greaterThan(1);
    });

    it("does not emit roles in events", async function () {
      const gameId = await createFullGame();
      const receipt = await (await dd.connect(players[0]).startGame(gameId)).wait();
      const parsed = receipt!.logs
        .filter((l) => l.address === ddAddress)
        .map((l) => dd.interface.parseLog(l)!.name);
      expect(parsed).to.deep.eq(["GameStarted"]);
    });
  });

  // ───────────────────────────────────────────── missions

  describe("encrypted missions", function () {
    it("SUCCESS when the Mole blends in and the mission is staffed", async function () {
      const { gameId, moleSeat } = await startedGame();
      expect(await playMission(gameId, actions(moleSeat, BLEND_IN))).to.eq(OUTCOME.SUCCESS);
    });

    it("COMPROMISED when the Mole sabotages unguarded", async function () {
      const { gameId, moleSeat } = await startedGame();
      expect(await playMission(gameId, actions(moleSeat, SABOTAGE))).to.eq(OUTCOME.COMPROMISED);
      expect((await dd.getGame(gameId)).compromisedCount).to.eq(1);
    });

    it("INTERCEPTED when an Agent guards the saboteur, and only that guard learns it", async function () {
      const { gameId, moleSeat } = await startedGame();
      const [guard, otherGuard] = agentsOf(moleSeat);
      const wrongTarget = agentsOf(moleSeat).find((s) => s !== otherGuard)!;
      const acts = actions(moleSeat, SABOTAGE, { [guard]: moleSeat, [otherGuard]: wrongTarget });
      expect(await playMission(gameId, acts)).to.eq(OUTCOME.INTERCEPTED);

      // Private intel: the successful guard decrypts `true`; everyone else `false`.
      for (let s = 0; s < 4; s++) {
        const intel = await fhevm.userDecryptEbool(await dd.intelHandle(gameId, 0, s), ddAddress, players[s]);
        expect(intel).to.eq(s === guard);
      }
      // Nobody can read another player's intel report.
      await expect(
        fhevm.userDecryptEbool(await dd.intelHandle(gameId, 0, guard), ddAddress, players[otherGuard]),
      ).to.be.rejected;
    });

    it("guarding the Mole when they blend in yields SUCCESS and no intel", async function () {
      const { gameId, moleSeat } = await startedGame();
      const [guard] = agentsOf(moleSeat);
      expect(await playMission(gameId, actions(moleSeat, BLEND_IN, { [guard]: moleSeat }))).to.eq(OUTCOME.SUCCESS);
      const intel = await fhevm.userDecryptEbool(await dd.intelHandle(gameId, 0, guard), ddAddress, players[guard]);
      expect(intel).to.eq(false);
    });

    it("COMPROMISED when understaffed (too many Agents on guard duty)", async function () {
      const { gameId, moleSeat } = await startedGame();
      const [a, b, c] = agentsOf(moleSeat);
      // All three agents guard each other (not the mole): support = only the Mole's blend-in = 1 < 2
      const acts = actions(moleSeat, BLEND_IN, { [a]: b, [b]: c, [c]: a });
      expect(await playMission(gameId, acts)).to.eq(OUTCOME.COMPROMISED);
    });

    it("an Agent cannot sabotage: SABOTAGE from an Agent counts as SUPPORT", async function () {
      const { gameId, moleSeat } = await startedGame();
      const acts = actions(moleSeat, BLEND_IN);
      for (const s of agentsOf(moleSeat)) acts[s] = SABOTAGE;
      expect(await playMission(gameId, acts)).to.eq(OUTCOME.SUCCESS);
    });

    it("a Mole cannot guard: PROTECT from the Mole counts as BLEND_IN", async function () {
      const { gameId, moleSeat } = await startedGame();
      const [a, b] = agentsOf(moleSeat);
      // Two agents guard (support from agents = 1). The Mole's "PROTECT" must count as support → 2 → SUCCESS.
      const acts = actions(moleSeat, PROTECT(a), { [a]: b, [b]: a });
      expect(await playMission(gameId, acts)).to.eq(OUTCOME.SUCCESS);
    });

    it("advances missions and lets each author decrypt only their own action", async function () {
      const { gameId, moleSeat } = await startedGame();
      const acts = actions(moleSeat, BLEND_IN);
      await playMission(gameId, acts);
      const g = await dd.getGame(gameId);
      expect(g.currentMission).to.eq(1);
      expect(g.phase).to.eq(PHASE.Mission);
      expect(g.submittedMask).to.eq(0);

      const mine = await fhevm.userDecryptEuint(
        FhevmType.euint8,
        await dd.actionHandle(gameId, 0, moleSeat),
        ddAddress,
        players[moleSeat],
      );
      expect(mine).to.eq(BigInt(BLEND_IN));
      const other = (moleSeat + 1) % 4;
      await expect(
        fhevm.userDecryptEuint(FhevmType.euint8, await dd.actionHandle(gameId, 0, moleSeat), ddAddress, players[other]),
      ).to.be.rejected;
      // Individual actions are never publicly decryptable.
      await expect(fhevm.publicDecrypt([await dd.actionHandle(gameId, 0, moleSeat)])).to.be.rejected;
    });

    it("emits no plaintext action data", async function () {
      const { gameId } = await startedGame();
      const enc = await encryptU8(players[0], SABOTAGE);
      const receipt = await (await dd.connect(players[0]).submitAction(gameId, enc.handles[0], enc.inputProof)).wait();
      const logs = receipt!.logs.filter((l) => l.address === ddAddress).map((l) => dd.interface.parseLog(l)!);
      expect(logs.map((l) => l.name)).to.deep.eq(["ActionSubmitted"]);
      expect(logs[0].args.toObject()).to.have.keys(["gameId", "mission", "seat"]);
    });
  });

  // ───────────────────────────────────────────── security

  describe("security", function () {
    it("non-players cannot act, vote, or transmit", async function () {
      const { gameId } = await startedGame();
      const enc = await encryptU8(outsider, SUPPORT);
      await expect(dd.connect(outsider).submitAction(gameId, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
        dd,
        "NotPlayer",
      );
      await expect(dd.connect(outsider).transmit(gameId, "hello")).to.be.revertedWithCustomError(dd, "NotPlayer");
    });

    it("players cannot submit twice or change a submitted action", async function () {
      const { gameId } = await startedGame();
      await act(gameId, 0, SUPPORT);
      const enc = await encryptU8(players[0], SABOTAGE);
      await expect(dd.connect(players[0]).submitAction(gameId, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
        dd,
        "AlreadySubmitted",
      );
    });

    it("a player cannot replay another player's ciphertext (input proof is sender-bound)", async function () {
      const { gameId } = await startedGame();
      const encForP1 = await encryptU8(players[1], SABOTAGE);
      await expect(dd.connect(players[2]).submitAction(gameId, encForP1.handles[0], encForP1.inputProof)).to.be.reverted;
    });

    it("cannot act before start, vote before voting, or reveal without a pending ciphertext", async function () {
      const gameId = await createFullGame();
      const enc = await encryptU8(players[0], SUPPORT);
      await expect(dd.connect(players[0]).submitAction(gameId, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
        dd,
        "WrongPhase",
      );
      await (await dd.connect(players[0]).startGame(gameId)).wait();
      const v = await encryptU8(players[0], 1);
      await expect(dd.connect(players[0]).castVote(gameId, v.handles[0], v.inputProof)).to.be.revertedWithCustomError(
        dd,
        "WrongPhase",
      );
      await expect(dd.revealMission(gameId, "0x", "0x")).to.be.revertedWithCustomError(dd, "WrongPhase");
    });

    it("rejects a forged mission outcome (KMS signatures checked)", async function () {
      const { gameId, moleSeat } = await startedGame();
      for (let i = 0; i < 4; i++) await act(gameId, i, i === moleSeat ? SABOTAGE : SUPPORT);
      const handles = await dd.pendingRevealHandles(gameId);
      const real = await fhevm.publicDecrypt([...handles]);
      expect(real.clearValues[handles[0]]).to.eq(OUTCOME.COMPROMISED);
      // Try to claim SUCCESS with the real proof.
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [OUTCOME.SUCCESS]);
      await expect(dd.revealMission(gameId, forged, real.decryptionProof)).to.be.reverted;
      // The honest reveal goes through.
      await (await dd.revealMission(gameId, real.abiEncodedClearValues, real.decryptionProof)).wait();
      expect((await dd.getOutcomes(gameId))[0]).to.eq(Number(OUTCOME.COMPROMISED));
    });

    it("players cannot vote twice", async function () {
      const { gameId, moleSeat } = await startedGame();
      for (let m = 0; m < 3; m++) await playMission(gameId, actions(moleSeat, BLEND_IN));
      await vote(gameId, 0, 1);
      const enc = await encryptU8(players[0], 2);
      await expect(dd.connect(players[0]).castVote(gameId, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
        dd,
        "AlreadySubmitted",
      );
    });
  });

  // ───────────────────────────────────────────── full games

  describe("full operation", function () {
    it("Agents win: missions held, Mole unmasked by encrypted vote", async function () {
      const { gameId, moleSeat } = await startedGame();
      const [a] = agentsOf(moleSeat);
      expect(await playMission(gameId, actions(moleSeat, SABOTAGE))).to.eq(OUTCOME.COMPROMISED);
      expect(await playMission(gameId, actions(moleSeat, SABOTAGE, { [a]: moleSeat }))).to.eq(OUTCOME.INTERCEPTED);
      expect(await playMission(gameId, actions(moleSeat, BLEND_IN))).to.eq(OUTCOME.SUCCESS);
      expect((await dd.getGame(gameId)).phase).to.eq(PHASE.Voting);

      // Three agents accuse the mole; the mole accuses an agent.
      for (let s = 0; s < 4; s++) await vote(gameId, s, s === moleSeat ? a : moleSeat);
      expect((await dd.getGame(gameId)).phase).to.eq(PHASE.VoteReveal);

      // Individual ballots stay sealed — even after the tally is published.
      await expect(fhevm.publicDecrypt([await dd.voteHandle(gameId, 0)])).to.be.rejected;

      const g = await revealVerdict(gameId);
      expect(g.phase).to.eq(PHASE.Finished);
      expect(g.moleSeat).to.eq(moleSeat);
      expect(g.moleVotes).to.eq(3);
      expect(g.compromisedCount).to.eq(1);
      expect(g.agentsWin).to.eq(true);

      // Ballots remain private after the game too; each voter can still read their own.
      await expect(fhevm.publicDecrypt([await dd.voteHandle(gameId, 1)])).to.be.rejected;
      const own = await fhevm.userDecryptEuint(FhevmType.euint8, await dd.voteHandle(gameId, 1), ddAddress, players[1]);
      expect(own).to.eq(BigInt(1 === moleSeat ? a : moleSeat));
    });

    it("Mole wins by compromising two missions even if unmasked", async function () {
      const { gameId, moleSeat } = await startedGame();
      await playMission(gameId, actions(moleSeat, SABOTAGE));
      await playMission(gameId, actions(moleSeat, SABOTAGE));
      await playMission(gameId, actions(moleSeat, BLEND_IN));
      for (let s = 0; s < 4; s++) await vote(gameId, s, moleSeat);
      const g = await revealVerdict(gameId);
      expect(g.compromisedCount).to.eq(2);
      expect(g.moleVotes).to.eq(4);
      expect(g.agentsWin).to.eq(false);
    });

    it("Mole wins by evading the vote", async function () {
      const { gameId, moleSeat } = await startedGame();
      for (let m = 0; m < 3; m++) await playMission(gameId, actions(moleSeat, BLEND_IN));
      const scapegoat = agentsOf(moleSeat)[0];
      // Everyone but the scapegoat votes the scapegoat; the scapegoat votes the mole → 1 vote on mole.
      for (let s = 0; s < 4; s++) await vote(gameId, s, s === scapegoat ? moleSeat : scapegoat);
      const g = await revealVerdict(gameId);
      expect(g.moleVotes).to.eq(1);
      expect(g.agentsWin).to.eq(false);
      expect(g.moleSeat).to.eq(moleSeat);
    });

    it("emits on-the-record transmissions from players", async function () {
      const { gameId } = await startedGame();
      await expect(dd.connect(players[2]).transmit(gameId, "I was on support. Watch WRAITH."))
        .to.emit(dd, "Transmission")
        .withArgs(gameId, 2, "I was on support. Watch WRAITH.");
      await expect(dd.connect(players[2]).transmit(gameId, "")).to.be.revertedWithCustomError(dd, "InvalidMessage");
    });
  });
});
