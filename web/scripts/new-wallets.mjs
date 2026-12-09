// Prints fresh keys for the Ghost Players and the keeper, for YOUR local .env.local / Vercel env only.
// Nothing is written to disk. Never commit these keys; fund the printed addresses with Sepolia ETH.
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const keys = Array.from({ length: 4 }, () => generatePrivateKey());
const [g1, g2, g3, keeper] = keys;
console.log("# Fund these addresses with Sepolia ETH (see README for measured gas per call):");
["ANALYST", "OPPORTUNIST", "PHANTOM", "KEEPER"].forEach((n, i) => console.log(`#   ${n.padEnd(12)} ${privateKeyToAccount(keys[i]).address}`));
console.log(`GHOST_PRIVATE_KEYS=${g1},${g2},${g3}`);
console.log(`KEEPER_PRIVATE_KEY=${keeper}`);
console.log(`GHOST_SEED=${generatePrivateKey()}`);
