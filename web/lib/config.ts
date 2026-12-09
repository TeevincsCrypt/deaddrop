import { defineChain, type Address } from "viem";
import { sepolia } from "viem/chains";

/**
 * NEXT_PUBLIC_CHAIN_ID=31337 runs the whole app against a local `hardhat node` with Zama's
 * official FHEVM mock (development / automated E2E). Anything else targets Sepolia.
 */
export const IS_LOCAL = process.env.NEXT_PUBLIC_CHAIN_ID === "31337";

export const RPC_URL =
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || (IS_LOCAL ? "http://127.0.0.1:8545" : "https://ethereum-sepolia-rpc.publicnode.com");

const localChain = defineChain({
  id: 31337,
  name: "FHEVM Local (mock)",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const CHAIN = IS_LOCAL ? localChain : sepolia;
export const DEADDROP_ADDRESS = (process.env.NEXT_PUBLIC_DEADDROP_ADDRESS ||
  "0x0000000000000000000000000000000000000000") as Address;
/** Zama ACL contract (Sepolia default from ZamaConfig / SepoliaConfig). */
export const ACL_ADDRESS = (process.env.NEXT_PUBLIC_ACL_ADDRESS || "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D") as Address;
export const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "";
export const EXPLORER = IS_LOCAL ? "" : "https://sepolia.etherscan.io";
export const IS_CONFIGURED = DEADDROP_ADDRESS !== "0x0000000000000000000000000000000000000000";
export const NETWORK_NAME = IS_LOCAL ? "LOCAL FHEVM" : "SEPOLIA";

export const txUrl = (hash: string) => (EXPLORER ? `${EXPLORER}/tx/${hash}` : `#tx-${hash}`);
export const addressUrl = (addr: string) => (EXPLORER ? `${EXPLORER}/address/${addr}` : `#addr-${addr}`);
