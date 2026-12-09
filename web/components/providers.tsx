"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { connectorsForWallets, darkTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import {
  coinbaseWallet,
  injectedWallet,
  metaMaskWallet,
  rabbyWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { Chain } from "viem";
import { createConfig, http, WagmiProvider } from "wagmi";
import { CHAIN, RPC_URL, WC_PROJECT_ID } from "@/lib/config";

const connectors = connectorsForWallets(
  [
    {
      groupName: "Operative wallets",
      wallets: WC_PROJECT_ID
        ? [metaMaskWallet, rabbyWallet, coinbaseWallet, walletConnectWallet, injectedWallet]
        : [injectedWallet, rabbyWallet, coinbaseWallet],
    },
  ],
  { appName: "DEAD DROP", projectId: WC_PROJECT_ID || "deaddrop-injected-only" },
);

export const wagmiConfig = createConfig({
  chains: [CHAIN as Chain],
  connectors,
  transports: { [CHAIN.id]: http(RPC_URL) } as Record<number, ReturnType<typeof http>>,
  ssr: true,
});

const theme = darkTheme({
  accentColor: "#c8323c",
  accentColorForeground: "white",
  borderRadius: "none",
  fontStack: "system",
  overlayBlur: "small",
});
theme.colors.modalBackground = "#0e1013";
theme.colors.modalBorder = "#262b33";
theme.fonts.body = '"JetBrains Mono Variable", ui-monospace, monospace';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 2 } } }),
  );
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={theme} modalSize="compact" initialChain={CHAIN}>
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
