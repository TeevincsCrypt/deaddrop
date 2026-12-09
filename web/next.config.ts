import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  // The Node build of the relayer SDK ships native-style WASM packages; keep them out of the bundle.
  serverExternalPackages: ["@zama-fhe/relayer-sdk", "node-tfhe", "node-tkms"],
  // Make sure the Node FHE packages' WASM files ship with the API functions.
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/node-tfhe/**",
      "./node_modules/node-tkms/**",
      "./node_modules/@zama-fhe/relayer-sdk/lib/**",
    ],
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      // Local-mode only: Zama's FHEVM mock imports the relayer SDK's Node entry; in the browser
      // use the equivalent web entry (same exports, no fs/WASM-from-disk).
      config.resolve.alias = { ...config.resolve.alias, "@zama-fhe/relayer-sdk/node": "@zama-fhe/relayer-sdk/web" };
    }
    config.externals.push("pino-pretty", "lokijs", "encoding");
    // Optional payment modules pulled in by a wallet connector dependency; unused by this app.
    config.resolve.alias = {
      ...config.resolve.alias,
      ...Object.fromEntries(
        ["@x402/core", "@x402/evm", "@x402/svm", "@x402/express", "@x402/extensions", "@x402/fetch"].map((m) => [m, false]),
      ),
    };
    return config;
  },
};

export default nextConfig;
