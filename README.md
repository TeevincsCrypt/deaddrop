# DEAD DROP

**TRUST NOBODY. REVEAL NOTHING.**

DEAD DROP is a four-player espionage game where identities stay secret, decisions stay hidden, and trust is your most dangerous weapon. Three Agents run missions. One Mole works against them. Every role, mission action and vote is encrypted on-chain with [Zama FHEVM](https://docs.zama.org/protocol). The contract computes the results over ciphertexts. The only things ever decrypted publicly are each mission's outcome and the final verdict.

Built for the **Zama Developer Program, Mainnet Season 5: Confidential Gaming**.

**Play:** https://deaddrop-pink.vercel.app · **Contract (Sepolia):** [`0x73aa8cEC…883108A`](https://sepolia.etherscan.io/address/0x73aa8cEC762cB3f114159301817249B90883108A)

![DEAD DROP home](docs/screenshots/page-home.png)

---

## Contents

1. [Project overview](#1-project-overview)
2. [Problem statement](#2-problem-statement)
3. [Why confidentiality matters](#3-why-confidentiality-matters)
4. [Gameplay instructions](#4-gameplay-instructions)
5. [Solo mode](#5-solo-mode)
6. [Multiplayer mode](#6-multiplayer-mode)
7. [Technical architecture](#7-technical-architecture)
8. [FHE implementation](#8-fhe-implementation)
9. [Encrypted data design](#9-encrypted-data-design)
10. [Access control](#10-access-control)
11. [Fairness and randomness](#11-fairness-and-randomness)
12. [Smart contract addresses](#12-smart-contract-addresses)
13. [Sepolia deployment instructions](#13-sepolia-deployment-instructions)
14. [Frontend setup](#14-frontend-setup)
15. [Environment variables](#15-environment-variables)
16. [Testing instructions](#16-testing-instructions)
17. [Known limitations](#17-known-limitations)
18. [Future improvements](#18-future-improvements)

---

## 1. Project overview

| | |
|---|---|
| **Players** | 4: three Agents and one Mole |
| **Modes** | **Solo**: you plus three Ghost Players, each with its own wallet. **Multiplayer**: four real wallets. |
| **Length** | 3 missions, then a sealed tribunal vote (about 5 to 10 minutes) |
| **Chain** | Ethereum Sepolia with the Zama FHEVM coprocessor, KMS and relayer |
| **Contract** | [`contracts/contracts/DeadDrop.sol`](contracts/contracts/DeadDrop.sol). One contract runs both modes under the same rules. |
| **Frontend** | Next.js 15, TypeScript, Tailwind 4, Framer Motion, wagmi/viem and RainbowKit, with `@zama-fhe/relayer-sdk` |
| **Ghost server** | Next.js route handlers that sign with three server-side demo wallets |

The repository has two packages:

```
contracts/   Hardhat + @fhevm/solidity: DeadDrop.sol, deploy script, 28 tests, tasks
web/         Next.js app: game UI, Ghost Player server, keeper, Playwright E2E
docs/        Screenshots
```

## 2. Problem statement

Social deduction games (Mafia, Werewolf, The Resistance) depend on hidden information. On a public blockchain nothing is hidden. Every role, every vote and every storage slot is readable by anyone with an RPC endpoint. On-chain versions of these games usually fall back to one of these:

- **A trusted server** that knows every secret. The chain only records what the server says.
- **Commit-reveal.** Everything is revealed eventually, so individual choices become public. It also can't compute over hidden values. It can't answer "did *anyone* sabotage?" without revealing *who*.
- **Client-side tricks** (local encryption, obfuscation), which the contract cannot verify.

None of these gives a game where the rules engine sees nothing and nobody learns more than the outcome.

## 3. Why confidentiality matters

In DEAD DROP the secrets *are* the game:

- **Roles.** If anyone can read the Mole's seat, there is no game. In DEAD DROP the Mole is drawn by encrypted randomness, and each player can decrypt only their own role.
- **Mission actions.** A sabotage must affect the outcome without revealing who sabotaged. The contract combines all four encrypted actions homomorphically and publishes only `SUCCESS`, `COMPROMISED` or `INTERCEPTED`.
- **Guard intel.** When an Agent guards the saboteur, only that Agent gets an encrypted intel report. They can tell the table, but they can't *prove* it. That's what drives the bluffing.
- **Votes.** Ballots are compared with the encrypted Mole seat under FHE. The only number revealed is how many ballots named the Mole. Nobody ever learns who voted for whom.

FHE lets the contract enforce the rules over data that nobody, including the contract, the RPC operator or other players, can read.

## 4. Gameplay instructions

1. **Assemble.** Four operatives take seats. The host starts the operation.
2. **Encrypted role draw.** The contract draws the Mole's seat with `FHE.randEuint8(4)`. Each player decrypts only their own role (Agent or Mole) through a signed EIP-712 user-decryption request.
3. **Missions (×3).** Every player secretly picks an action. It is encrypted in the browser and submitted with a zero-knowledge input proof.

   | Role | Choices |
   |---|---|
   | **Agent** | **SUPPORT**: staff the mission.<br>**PROTECT seat *n***: shadow one operative. If they sabotage, the sabotage is intercepted and you get private intel. A guard does *not* count as support. |
   | **Mole** | **SABOTAGE**: compromise the mission.<br>**BLEND IN**: act like an Agent (counts as support). |

   Once all four actions are sealed, the contract computes:
   - **SABOTAGE INTERCEPTED** if the Mole sabotaged and an Agent was guarding the Mole.
   - **MISSION COMPROMISED** if the Mole sabotaged unguarded, **or** fewer than 2 operatives supported.
   - **MISSION SUCCESS** otherwise.

   Only that outcome is decrypted, by the Zama KMS, with a verifiable proof.
4. **Investigation.** Read the outcomes and talk on the secure channel. Transmissions are public, on-chain messages. Accuse whoever you like. Guards may share, or invent, their intel.
5. **Tribunal.** Everyone casts an encrypted ballot naming a seat. The contract counts the ballots that match the encrypted Mole seat. Only that count and the Mole's seat are revealed.
6. **Verdict.** **Agents win** if at least 2 ballots named the Mole **and** fewer than 2 missions were compromised. Otherwise the **Mole wins**, either by compromising 2 missions or by evading the vote.

## 5. Solo mode

Solo is you against or alongside three Ghost Players: **THE ANALYST** (methodical, follows evidence), **THE OPPORTUNIST** (aggressive, follows the crowd, lashes back when accused) and **THE PHANTOM** (quiet and unpredictable).

![Solo tribunal](docs/screenshots/solo-04-tribunal.png)

How it works, with nothing faked:

- `/solo` creates an **invite-only** game whose three reserved seats are the Ghost wallets' addresses. The contract enforces the invite list.
- The browser polls `POST /api/tick`. The server reads on-chain state and, after a short deliberation delay that depends on the persona, has each Ghost:
  - call `joinGame` from its own wallet;
  - **user-decrypt its own role** (and later its own intel and actions) through the relayer/KMS, using an EIP-712 signature from its own key. The ACL only permits that Ghost's own handles;
  - choose an action or vote with [`lib/ghost-brain.ts`](web/lib/ghost-brain.ts), using **only its own decrypted view plus public state** (outcomes, on-chain accusations, the other Ghosts' public statements);
  - encrypt the choice with the relayer SDK, bound to its own address, and send `submitAction` or `castVote` **from its own wallet**.
- Ghosts "talk" on the channel. Their statements are generated from their own view. A Mole Ghost lies, and an Agent Ghost that intercepted a sabotage may reveal what its intel says.
- The API never returns a Ghost's role, action or vote, only transaction hashes. Ghost keys exist only in server environment variables.

The **Ghost wallet activity** panel in the game room links every Ghost transaction. The Solo E2E test (below) checks on-chain that all 3 `joinGame`, all 9 `submitAction` and all 3 `castVote` transactions came from the three Ghost addresses.

## 6. Multiplayer mode

![Four-wallet lobby](docs/screenshots/mp-01-lobby-full.png)

- `/multiplayer` lets you **create** a room or **join** one by operation ID. Each room gets a shareable link (`/op/<id>`).
- The waiting room shows seats filling in real time from on-chain `PlayerJoined` events (*n*/4 operatives ready). Only the host can start, and only when the room has exactly 4 players.
- All four players use their own wallets. Each one encrypts their own inputs, decrypts only their own secrets, and sees the same public outcomes.
- The Multiplayer E2E test plays a full game with four separate browser contexts and four separate wallets. It covers every outcome type, private intel, the sealed tribunal and the final reveal.

| Private intel (guard only) | Final reveal |
|---|---|
| ![intel](docs/screenshots/mp-04-private-intel.png) | ![final](docs/screenshots/solo-05-final-full.png) |

## 7. Technical architecture

```mermaid
flowchart LR
  subgraph Browser["Player browser (×1 in Solo, ×4 in Multiplayer)"]
    UI["Next.js UI<br/>wagmi · RainbowKit"]
    SDK["@zama-fhe/relayer-sdk (WASM)<br/>encrypt input · user-decrypt own data"]
  end
  subgraph Server["Next.js server (Vercel)"]
    TICK["/api/tick<br/>Ghost Players + keeper"]
    COMMS["/api/comms<br/>Ghost statements"]
    NSDK["relayer-sdk (node)"]
    KEYS[("GHOST_PRIVATE_KEYS<br/>KEEPER_PRIVATE_KEY<br/>env only")]
  end
  subgraph Sepolia["Ethereum Sepolia"]
    DD["DeadDrop.sol<br/>euint8 / ebool state"]
    ACL["Zama ACL"]
    COP["FHEVM coprocessor<br/>executes FHE ops"]
  end
  REL["Zama relayer + KMS<br/>(threshold decryption)"]

  UI -- "createGame / joinGame / startGame<br/>submitAction(ext, proof) / castVote" --> DD
  SDK -- "encrypt + ZK proof" --> REL
  SDK -- "userDecrypt (EIP-712)" --> REL
  TICK -- "Ghost txs from Ghost wallets" --> DD
  TICK -- "revealMission / revealVerdict<br/>(KMS-signed cleartext + proof)" --> DD
  NSDK -- "publicDecrypt · ghost userDecrypt" --> REL
  DD -- "allow / allowThis / makePubliclyDecryptable" --> ACL
  DD -- "FHE ops (symbolic)" --> COP
  REL -- "checks ACL" --> ACL
```

**Game loop on-chain:** `Lobby → Mission → MissionReveal → (×3) → Voting → VoteReveal → Finished`.

- **Reveals are self-relayed.** When a mission or the vote resolves, the contract marks the outcome ciphertext with `FHE.makePubliclyDecryptable` and enters a `*Reveal` phase. Anyone can fetch the KMS-signed cleartext from the relayer (`publicDecrypt`) and submit it. `revealMission` / `revealVerdict` verify it with `FHE.checkSignatures`, so a forged outcome is rejected. The server's **keeper** wallet does this automatically. The UI also offers a *relay it yourself* button, so a game never depends on the server.
- **Reads** use plain `eth_call` and `eth_getLogs`. The UI polls the game struct every ~3.5s and reads the per-game event log from its `createdBlock`.

Key files:

| Path | Role |
|---|---|
| `contracts/contracts/DeadDrop.sol` | Game state machine, all FHE logic, ACL grants |
| `web/lib/fhe-client.ts` | Browser SDK loader (self-hosted UMD + WASM), `encryptU8`, cached user-decrypt sessions |
| `web/lib/server/fhe-node.ts` | Node SDK instance for Ghosts and the keeper |
| `web/lib/server/ghost-runner.ts` | Turns on-chain state into Ghost transactions (join, act, vote, reveal) |
| `web/lib/ghost-brain.ts` | Pure decision and dialogue logic over one Ghost's private view |
| `web/components/op/visualizer.tsx` | Live confidentiality register: real handles plus `ACL.isAllowed` / `isAllowedForDecryption` |
| `web/app/op/[id]/page.tsx` | Operation room (lobby → missions → investigation → tribunal → reveal) |

## 8. FHE implementation

Library: **`@fhevm/solidity` 0.11.1**. The contract inherits `ZamaEthereumConfig`, which carries the Sepolia ACL, coprocessor and KMS-verifier addresses. Every call below exists in that library. Nothing is emulated in JavaScript.

| Step | Zama API |
|---|---|
| Role draw | `FHE.randEuint8(4)` → encrypted Mole seat in `[0,4)`. For each seat, `FHE.eq(moleSeat, i)` → `ebool isMole`. |
| Encrypted inputs | `externalEuint8` + `bytes inputProof` → `FHE.fromExternal`. The proof binds the ciphertext to the contract **and** to `msg.sender`, so it can't be replayed by another player (tested). |
| Mission resolution | `FHE.eq`, `FHE.ge`, `FHE.and`, `FHE.or`, `FHE.not`, `FHE.add`, `FHE.asEuint8`, `FHE.lt`, `FHE.select` over the four encrypted actions and roles |
| Intel | `FHE.and(guardHit_i, sabotage)` → `ebool`, granted **only** to seat *i* |
| Tally | `Σ FHE.asEuint8(FHE.eq(vote_i, moleSeat))` |
| ACL | `FHE.allowThis`, `FHE.allow(handle, player)`, `FHE.makePubliclyDecryptable` |
| Reveal verification | `FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof)` |

Client side (`@zama-fhe/relayer-sdk` 0.4.1): `createInstance(SepoliaConfig)`, `createEncryptedInput(contract, user).add8(v).encrypt()`, `generateKeypair` + `createEIP712` + `userDecrypt` for private reads, and `publicDecrypt` for reveals.

**Mission resolution in pseudocode.** All operations are encrypted. Action codes: `0` SUPPORT, `1` SABOTAGE, `2` BLEND_IN, `4+j` PROTECT seat *j*.

```
for each seat i:
  sabotage_i = isMole_i AND a_i == 1
  staffs_i   = (isMole_i AND NOT sabotage_i) OR (NOT isMole_i AND a_i < 4)   // agent "sabotage" = support
  guardHit_i = NOT isMole_i AND a_i == moleSeat + 4                         // mole cannot guard
sabotage    = OR(sabotage_i)
intercepted = sabotage AND OR(guardHit_i)
support     = Σ staffs_i
outcome     = select(intercepted, 2, select(sabotage OR support < 2, 1, 0))
intel_i     = guardHit_i AND sabotage            → allow(player_i) only
makePubliclyDecryptable(outcome)
```

Resolution runs inside the 4th `submitAction` and fits well within the FHEVM HCU limits.

**Measured gas on Sepolia** (5 complete live games, 126 transactions): `createGame` 0.71–1.14M · `joinGame` ≈ 0.38M · `startGame` ≈ 1.76M · `submitAction` ≈ 0.59M (≈ 3.48M for the 4th, which resolves the mission under FHE) · `castVote` ≈ 0.59M (≈ 1.19M for the 4th, which tallies) · `revealMission` ≈ 0.40M · `revealVerdict` ≈ 0.39M. Every write is sent with a 30% gas margin over the estimate.

## 9. Encrypted data design

| Data | Type | Stored as | Who can decrypt | Ever public? |
|---|---|---|---|---|
| Mole seat | `euint8` | `_moleSeat[game]` | contract only | **Yes, after the tribunal** (final reveal) |
| Role per seat | `ebool` | `_isMole[game][seat]` | that seat's player | Never (implied by the final reveal) |
| Mission action | `euint8` | `_actions[game][m][seat]` | its author | **Never** |
| Guard intel | `ebool` | `_intel[game][m][seat]` | that guard | **Never** |
| Mission outcome | `euint8` | `_pendingReveal` → `_outcomes` | public, after KMS proof | Yes (only aggregate) |
| Ballot | `euint8` | `_votes[game][seat]` | its author | **Never** |
| Votes on the Mole | `euint8` | tally | public, after KMS proof | Yes (only the count) |

Plaintext state is limited to public facts: host, phase, seats and codenames, who has submitted this round (a bitmask, which is needed for turn order), revealed outcomes and the final verdict. **No event carries a role, action, target or vote.** `ActionSubmitted(gameId, mission, seat)` only says *that* a seat acted. Tests assert this.

![Confidentiality register](docs/screenshots/mp-05-final-full.png)

The in-game **Confidentiality Register** reads the real handles from the contract and the real permissions from the Zama ACL (`isAllowed`, `isAllowedForDecryption`), so you can watch what is sealed, who may decrypt it, and what got declassified.

## 10. Access control

**On-chain rules (custom errors, all tested):**
- Only seated players can `submitAction`, `castVote` or `transmit`. Each acts once per round. A submitted action can't be changed.
- Only the host can `startGame` (with exactly 4 players) or `cancelGame` (in the lobby only).
- Invite-only rooms (Solo) admit only the listed addresses.
- Every function is phase-gated. Reveals need a pending ciphertext **and** a valid KMS signature.

**Zama ACL:**
- `allowThis` on every stored ciphertext, so the contract can compute over it later.
- `allow(handle, player)` only for that player's own role, action, intel and ballot.
- `makePubliclyDecryptable` only for mission outcomes, the vote count and, at the end, the Mole's seat.
- User decryption needs an EIP-712 signature from the allowed wallet. The relayer/KMS refuses any handle the ACL hasn't granted to that address (tested: other players' roles can't be decrypted).

**Keys:**
- Human players' keys never leave their wallet. The app only asks for transaction and typed-data signatures.
- Ghost and keeper keys live only in server environment variables (`server-only` modules). They are never sent to the browser and never committed.

## 11. Fairness and randomness

What the implementation actually guarantees:

- **The Mole is drawn by `FHE.randEuint8(4)`.** The random value is generated by the FHEVM coprocessor under the network's FHE key and stored only as a ciphertext. No player, including the host, and not the contract or the Ghost server, can see or choose it. Tests check that exactly one Mole is assigned and that the seat varies across games.
- **Outcomes are computed by the contract** from the encrypted inputs and decrypted by the Zama KMS threshold network. `FHE.checkSignatures` rejects any outcome that wasn't signed by the KMS, so the keeper (or anyone else) can relay but can't lie.
- **No hardcoded winner.** Victory is derived purely from the revealed outcomes and the encrypted tally.

Trust assumptions, stated plainly:

- FHEVM randomness is **not a VRF**. Its unpredictability relies on the honest operation of the Zama coprocessor and on the KMS threshold not colluding. That is the same trust model as all FHEVM confidentiality. We don't claim it is "provably fair" in a stronger sense.
- In **Solo**, whoever operates the Ghost server holds the three Ghost keys, so they *could* decrypt the Ghosts' secrets, and from those deduce the human's role by elimination. The game code never does this. Each Ghost only ever reads its own ACL-granted data, and the API never returns any of it. The human player can't see any of it either. In **Multiplayer** there is no such operator.

## 12. Smart contract addresses

| Contract | Network | Address |
|---|---|---|
| `DeadDrop` | Sepolia (11155111) | [`0x73aa8cEC762cB3f114159301817249B90883108A`](https://sepolia.etherscan.io/address/0x73aa8cEC762cB3f114159301817249B90883108A) |
| Zama ACL | Sepolia | `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D` |
| Zama FHEVM coprocessor | Sepolia | `0x92C920834Ec8941d2C77D188936E1f7A6f49c127` |
| Zama KMS verifier | Sepolia | `0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A` |

Relayer: `https://relayer.testnet.zama.org`.

- Deployment tx: [`0xee3e4205…1546a3`](https://sepolia.etherscan.io/tx/0xee3e42050d13580f13e953260e2145b160f0205694228ad9ae2bfb03e91546a3) (block 12304953). The full record, with ABI and solc input, is in [`contracts/deployments/sepolia/DeadDrop.json`](contracts/deployments/sepolia/DeadDrop.json).
- Ghost wallets: ANALYST `0x33a48e164c8ae50c630C2f205CeA7ed513ac8248`, OPPORTUNIST `0xd4Cb9B31C19Cef9245114E5D425b68037ceB23E8`, PHANTOM `0x3d2117506aE0781e5324af4f10c88E8fd5d8a389`. Keeper `0xb15f79657a71573BCFd53136493A42287c8FF7c9`.
- Frontend: **https://deaddrop-pink.vercel.app**

## 13. Sepolia deployment instructions

```bash
cd contracts
npm ci
npx hardhat vars set DEPLOYER_PRIVATE_KEY   # a funded Sepolia key (never commit)
npx hardhat vars set SEPOLIA_RPC_URL        # e.g. an Infura/Alchemy/publicnode Sepolia URL
npm run compile
npm test                                    # 28 tests on the FHEVM mock — deploy only if green
npm run deploy:sepolia                      # hardhat-deploy → deployments/sepolia/DeadDrop.json
npx hardhat deaddrop:address --network sepolia
# optional: npx hardhat verify --network sepolia <address>
```

Then sync the ABI and point the frontend at the address:

```bash
cd ../web
npm run sync:abi                            # regenerates lib/abi.ts from contracts/artifacts
# set NEXT_PUBLIC_DEADDROP_ADDRESS (see §15)
```

**Ghost and keeper wallets.** Run `npm run wallets` in `web/`. It prints three fresh Ghost keys, a keeper key and a `GHOST_SEED` to the terminal only. Fund the four printed addresses with Sepolia ETH (see the measured gas above) and set the values as server environment variables.

> If your network can't download the Solidity compiler, use `npm run compile:offline` / `npm run test:offline`. They compile with the bundled `solc` 0.8.27 (solcjs).

**Vercel.** Import the repository with **Root Directory = `web`**. Set the variables from §15 (the `GHOST_*`/`KEEPER_*` ones as *server* variables) and deploy. `next.config.ts` already bundles the node FHE WASM packages for the API routes.

## 14. Frontend setup

```bash
cd web
npm ci
cp .env.example .env.local     # fill in values (§15)
npm run dev                    # http://localhost:3000
```

`predev`/`prebuild` copy the relayer SDK's UMD bundle and WASM files (`tfhe_bg.wasm`, `kms_lib_bg.wasm`) into `public/`, so the browser loads them from your own origin. They are gitignored build artefacts.

Wallets: injected (MetaMask, Rabby and others) and Coinbase work out of the box. Set `NEXT_PUBLIC_WC_PROJECT_ID` to enable WalletConnect and mobile wallets.

## 15. Environment variables

`web/.env.local` (locally) or Vercel project settings:

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_DEADDROP_ADDRESS` | public | Deployed `DeadDrop` address |
| `NEXT_PUBLIC_SEPOLIA_RPC_URL` | public | Sepolia RPC for reads and the browser SDK (must allow CORS) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | public | Optional WalletConnect Cloud project ID |
| `SEPOLIA_RPC_URL` | server | RPC for the Ghost server and keeper (falls back to the public one) |
| `GHOST_PRIVATE_KEYS` | **server secret** | Three comma-separated keys for ANALYST, OPPORTUNIST and PHANTOM |
| `KEEPER_PRIVATE_KEY` | **server secret** | Relays KMS-signed reveals (defaults to Ghost #1) |
| `GHOST_SEED` | **server secret** | HMAC salt for Ghost decision randomness, so a player can't precompute Ghost behaviour |
| `ZAMA_FHEVM_API_KEY` | server secret | Optional relayer API key |
| `NEXT_PUBLIC_CHAIN_ID` | public | `31337` switches to **local FHEVM mode** (see §16) |
| `NEXT_PUBLIC_ACL_ADDRESS` | public | ACL address override (local mode) |

Contracts (`npx hardhat vars set …`): `DEPLOYER_PRIVATE_KEY`, `SEPOLIA_RPC_URL` (or `MNEMONIC` / `INFURA_API_KEY` as in the Zama template).

## 16. Testing instructions

### Contract tests: 28 tests on the FHEVM mock

```bash
cd contracts && npm test        # or npm run test:offline
```

The tests cover:
- the lobby and invite-only rooms;
- exactly one Mole, with each player able to decrypt only their own role (the ACL denies the others);
- randomness varying across games, and no roles in events;
- every mission outcome (success, compromised, understaffed, intercepted) and guard-only intel;
- an Agent can't sabotage and the Mole can't guard;
- actions are never public;
- non-players are rejected, as are double submits and votes;
- **sender-bound input proofs can't be replayed**;
- phase gating and **forged-outcome rejection**;
- three complete games: Agents win, the Mole wins on missions, and the Mole wins by evasion.

### End-to-end: real UI, real wallets, local FHEVM

These run the production build against a Hardhat node with the Zama FHEVM plugin, which provides the mock coprocessor, KMS and relayer. Playwright drives separate browser contexts, each with its own injected wallet.

```bash
# terminal 1 — local FHEVM chain (deploys DeadDrop at 0x5FbDB2…0aa3)
cd contracts && npx hardhat node
# terminal 2 — web in local mode (.env.local: see the "Local FHEVM mode" block in .env.example)
cd web && npm run build && npx next start -p 3100
# terminal 3
cd web && npm run e2e:multiplayer
cd web && E2E_CONTRACT=0x5FbDB2315678afecb367f032d93F642f64180aa3 npm run e2e:solo
```

Latest results on the local FHEVM mock:

```
MULTIPLAYER  4 wallets · M1 COMPROMISED · M2 INTERCEPTED (intel visible only to the guard)
             · M3 SUCCESS · sealed tribunal · AGENTS WIN          PASSED in 50s, 0 console errors
SOLO         1 human + 3 Ghosts · 3 ghost joinGame + 9 ghost submitAction + 3 ghost castVote
             txs verified on-chain as sent from the Ghost wallets   PASSED in 130s, 0 console errors
```

### End-to-end: live Sepolia + the deployed site

The same suites run against the **production deployment** (https://deaddrop-pink.vercel.app), the **live Sepolia contract**, and **Zama's testnet relayer and KMS**. Each test wallet signs in the Node test process with its own Sepolia key, and the page only sees an EIP-1193 provider. Keys come from a gitignored file and never enter the page.

```bash
cd web
E2E_BASE=https://deaddrop-pink.vercel.app E2E_NETWORK=sepolia \
  E2E_RPC=<sepolia rpc> E2E_KEYS=<4 funded test keys, comma-separated> npm run e2e:multiplayer
E2E_BASE=https://deaddrop-pink.vercel.app E2E_NETWORK=sepolia E2E_RPC=<sepolia rpc> \
  E2E_KEYS=<key> E2E_CONTRACT=0x73aa8cEC762cB3f114159301817249B90883108A npm run e2e:solo
```

Latest live results:

```
MULTIPLAYER (op #6)  4 Sepolia wallets · roles decrypted via Zama KMS (exactly one Mole)
                     · M1 COMPROMISED · M2 SABOTAGE INTERCEPTED (guard alone decrypts "caught ALPHA")
                     · M3 SUCCESS · 4 sealed ballots · KMS-verified verdict: AGENTS WIN
                                                                  PASSED in 559s, 0 console errors
SOLO (op #5)         1 human + 3 Ghosts run by the Vercel server · 3 joinGame + 9 submitAction
                     + 3 castVote verified on-chain from the Ghost wallets · THE MOLE WINS
                                                                  PASSED in 372s, 0 console errors
```

Earlier live runs (ops #1–#4, including two against a local build pointed at Sepolia) also passed. They surfaced two real issues, both now fixed: an exact gas estimate that ran out of gas on Sepolia, and load-balanced RPC lag. Live games take a few minutes because of Sepolia block times and relayer round-trips.

### Manual security checklist

- Open the same game from a non-player wallet. It shows "You are observing this operation.": no action, ballot or channel controls are rendered, there is no dossier to decrypt, and direct contract calls revert with `NotPlayer` (covered by the contract tests).
- Inspect `/api/tick` and `/api/comms` responses. They contain transaction hashes and public statements only.
- Grep `web/.next/static` for the Ghost or keeper key values. They never appear, because keys are only read in `server-only` modules (the variable *name* appears only in a help message).

## 17. Known limitations

- **No AFK timeout.** If a player stops responding, the round waits forever. The host can only cancel in the lobby.
- **Public metadata.** *Whether* and *when* a seat acted is public (the submission bitmask and events). So is everything posted on the channel. Only the *content* of actions and votes is encrypted.
- **Solo operator trust.** See §11. The Ghost server operator could, in principle, decrypt the Ghosts' secrets.
- **Randomness** depends on Zama's coprocessor and KMS trust model. It is not a VRF.
- **Fixed size:** exactly 4 players and 3 missions.
- **Ghost cadence.** Ghosts act when a client polls `/api/tick`, so a Solo game advances only while its page is open.

## 18. Future improvements

- Turn timers with on-chain timeouts, so an AFK player auto-blends or auto-supports.
- 5–7 player rooms with two Moles, and mission sizes that vary by round.
- Encrypted, private messages between players: DMs sealed to one recipient using `FHE.allow`.
- Ghost behaviour run by a decentralised agent network instead of one server.
- On-chain leaderboard and season stats, with encrypted personal histories.

---

Built for the Zama Developer Program Mainnet Season 5. FHE by [Zama](https://zama.ai).
