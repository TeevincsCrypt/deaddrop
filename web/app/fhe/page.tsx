import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { addressUrl, DEADDROP_ADDRESS, IS_CONFIGURED } from "@/lib/config";

export const metadata = { title: "FHE Architecture — DEAD DROP" };

const FLOW = [
  {
    t: "1 · Encrypted Mole draw",
    code: `euint8 moleSeat = FHE.randEuint8(4);   // uniform in [0,4)
FHE.allowThis(moleSeat);                 // contract-only
for (uint8 i = 0; i < 4; i++) {
  ebool isMole = FHE.eq(moleSeat, i);    // exactly one true
  FHE.allowThis(isMole);
  FHE.allow(isMole, players[i]);         // only seat i can decrypt
}`,
    d: "The coprocessor generates the random seat obliviously: the plaintext exists nowhere. Each operative gets an ebool only their wallet may decrypt.",
  },
  {
    t: "2 · Sealed actions with input proofs",
    code: `function submitAction(uint256 gameId, externalEuint8 enc, bytes calldata proof) {
  euint8 action = FHE.fromExternal(enc, proof); // ZK proof bound to (contract, msg.sender)
  FHE.allowThis(action);
  FHE.allow(action, msg.sender);                // author can review their own action
  ...
}`,
    d: "Actions are encrypted in the browser (or by a Ghost's server wallet) with a zero-knowledge proof of plaintext knowledge. Copying someone else's ciphertext fails: the proof is bound to the sender.",
  },
  {
    t: "3 · Role-aware evaluation on ciphertexts",
    code: `ebool sabotages = FHE.and(isMole, FHE.eq(action, SABOTAGE));
ebool staffs    = FHE.or(FHE.and(isMole, FHE.not(wantsSabotage)),
                         FHE.and(isAgent, FHE.not(FHE.ge(action, 4))));
ebool guardHit  = FHE.and(isAgent, FHE.eq(action, FHE.add(moleSeat, 4)));
...
euint8 outcome = FHE.select(intercepted, 2, FHE.select(compromised, 1, 0));
FHE.makePubliclyDecryptable(outcome);    // the ONLY value revealed`,
    d: "The contract never branches on secret data. An Agent's 'sabotage' is silently a support; a Mole's 'protect' is silently a blend-in. Comparing a guard's target with the encrypted Mole seat is encrypted-vs-encrypted.",
  },
  {
    t: "4 · Private intel",
    code: `ebool report = FHE.and(guardHit[i], sabotage);
FHE.allow(report, players[i]);           // guard-only`,
    d: "A guard who catches the saboteur gets a private, encrypted report. The table sees only 'INTERCEPTED'. A mechanic that cannot exist on a transparent chain.",
  },
  {
    t: "5 · Sealed tribunal",
    code: `for (uint8 i = 0; i < 4; i++)
  votesOnMole = FHE.add(votesOnMole, FHE.asEuint8(FHE.eq(votes[i], moleSeat)));
FHE.makePubliclyDecryptable(votesOnMole);
FHE.makePubliclyDecryptable(moleSeat);   // declassified only now`,
    d: "Only the number of ballots that landed on the Mole is revealed. No per-candidate tally, no individual ballot — ever.",
  },
  {
    t: "6 · Verified public decryption",
    code: `function revealMission(uint256 gameId, bytes calldata cleartexts, bytes calldata proof) {
  bytes32[] memory handles = new bytes32[](1);
  handles[0] = FHE.toBytes32(_pendingReveal[gameId]);
  FHE.checkSignatures(handles, cleartexts, proof);  // KMS threshold signatures
  ...
}`,
    d: "Anyone can relay the KMS-signed plaintext (our keeper does it automatically; any player can too). The contract only accepts it if Zama's KMS signers attest to it, so outcomes cannot be forged.",
  },
];

export default function FhePage() {
  return (
    <div className="grid-bg">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="label">FHE TECHNOLOGY</div>
        <h1 className="mt-2 font-display text-6xl font-black tracking-wide">How DEAD DROP keeps secrets on a public chain</h1>
        <p className="mt-4 max-w-3xl text-mute">
          DEAD DROP uses Zama&apos;s FHEVM (<span className="font-mono text-fog">@fhevm/solidity 0.11</span>) on Sepolia. Secrets live on-chain as
          ciphertext handles; the FHE coprocessor computes on them; the threshold KMS decrypts only what the contract explicitly
          releases; and the ACL contract decides who may decrypt what.
          {IS_CONFIGURED && (
            <>
              {" "}
              Contract:{" "}
              <a href={addressUrl(DEADDROP_ADDRESS)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-ice hover:underline">
                {DEADDROP_ADDRESS} <ExternalLink size={12} />
              </a>
            </>
          )}
        </p>

        {/* architecture */}
        <div className="panel corner mt-12 p-6">
          <div className="label mb-4">ARCHITECTURE</div>
          <pre className="scroll-thin overflow-x-auto font-mono text-[11px] leading-relaxed text-mute">{`
   ┌──────────────────────┐   encrypt + ZK proof    ┌───────────────────────────┐
   │  Player browser      │ ──────────────────────▶ │  DeadDrop.sol  (Sepolia)  │
   │  relayer-sdk (WASM)  │   submitAction/castVote │  ebool roles · euint8 acts │
   │  wallet (wagmi)      │ ◀── user-decrypt ────── │  FHE.* ops on ciphertexts  │
   └──────────────────────┘   own role/intel only   └─────────────┬─────────────┘
              ▲                                                  │ FHE ops / ACL
              │ EIP-712 authorised re-encryption                 ▼
   ┌──────────┴───────────┐                         ┌───────────────────────────┐
   │ Zama relayer + KMS   │ ◀── publicDecrypt ───── │ Zama coprocessor + ACL    │
   │ (threshold signers)  │ ── signed cleartext ──▶ │ (Sepolia host contracts)  │
   └──────────┬───────────┘                         └───────────────────────────┘
              │ KMS-signed proof (permissionless relay)
              ▼
   ┌──────────────────────┐  same contract calls, own wallets, own-view only
   │ Next.js server       │  ── Ghost Players: joinGame / submitAction / castVote
   │ Ghost engine+keeper  │  ── keeper: revealMission / revealVerdict
   └──────────────────────┘
`}</pre>
        </div>

        <div className="mt-12 space-y-6">
          {FLOW.map((f) => (
            <div key={f.t} className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
              <div>
                <div className="font-display text-3xl font-extrabold tracking-wide">{f.t}</div>
                <p className="mt-2 text-sm text-mute">{f.d}</p>
              </div>
              <pre className="panel scroll-thin overflow-x-auto p-4 font-mono text-[11.5px] leading-relaxed text-fog/90">{f.code}</pre>
            </div>
          ))}
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-2">
          <div className="panel corner p-6">
            <div className="label text-fog">FAIRNESS &amp; RANDOMNESS — WHAT WE CLAIM</div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-mute">
              <li>The Mole is drawn by <span className="font-mono text-fog">FHE.randEuint8(4)</span> inside the contract call that starts the game — no player, host, deployer or server chooses it.</li>
              <li>The FHEVM executor derives a public seed from chain data and a counter; the coprocessor turns it into an <i>encrypted</i> value under the network key. Knowing the seed does not reveal the value without the KMS key shares.</li>
              <li>Exactly one Mole is guaranteed by construction (<span className="font-mono">eq(moleSeat, i)</span> for i = 0..3).</li>
              <li>Outcomes are accepted only with valid KMS threshold signatures (<span className="font-mono">FHE.checkSignatures</span>).</li>
            </ul>
          </div>
          <div className="panel corner p-6">
            <div className="label text-fog">TRUST ASSUMPTIONS — WHAT WE DON&apos;T CLAIM</div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-mute">
              <li>Randomness is not a player-verifiable VRF: you trust the Zama coprocessor to execute the documented PRNG honestly and the KMS threshold not to collude.</li>
              <li>The host chooses <i>when</i> to start (which block), but cannot see or predict the encrypted result.</li>
              <li>Solo: the three Ghost wallets are operated by one server. Each Ghost decides from its own decrypted view only, but the operator holding all three keys could infer the human&apos;s role by elimination. Multiplayer has no such party.</li>
              <li>Metadata is public: who joined, who has submitted (not what), and when.</li>
            </ul>
          </div>
        </div>

        <div className="mt-12">
          <Link href="/" className="btn">Back to base</Link>
        </div>
      </div>
    </div>
  );
}
