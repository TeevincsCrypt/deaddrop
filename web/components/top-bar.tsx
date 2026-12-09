"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Radio, Wallet } from "lucide-react";
import Link from "next/link";
import { useBlockNumber } from "wagmi";
import { CHAIN, IS_CONFIGURED, NETWORK_NAME } from "@/lib/config";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-black tracking-[0.08em] ${className}`}>
      DEAD<span className="text-crimson">/</span>DROP
    </span>
  );
}

export function NetworkStatus({ compact = false }: { compact?: boolean }) {
  const { data: block, isError } = useBlockNumber({ watch: true, chainId: CHAIN.id, query: { refetchInterval: 12_000 } });
  const live = !!block && !isError;
  return (
    <div className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-mute">
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-moss animate-flicker" : "bg-crimson"}`} />
      {compact ? null : <span>{NETWORK_NAME}</span>}
      <span className="text-faint">{live ? `#${block.toString()}` : "NO SIGNAL"}</span>
      {!IS_CONFIGURED && <span className="text-amber">· CONTRACT NOT SET</span>}
    </div>
  );
}

export function WalletButton({ big = false }: { big?: boolean }) {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted }) => {
        if (!mounted) return <span className="btn opacity-0">…</span>;
        if (!account)
          return (
            <button onClick={openConnectModal} className={`btn ${big ? "btn-crimson" : "btn-ice"} py-2`}>
              <Wallet size={14} /> Connect wallet
            </button>
          );
        if (chain?.unsupported)
          return (
            <button onClick={openChainModal} className="btn btn-crimson py-2">
              Switch network
            </button>
          );
        return (
          <button onClick={openAccountModal} className="btn py-2">
            <span className="h-1.5 w-1.5 rounded-full bg-moss" />
            {account.displayName}
          </button>
        );
      }}
    </ConnectButton.Custom>
  );
}

export function TopBar() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="text-xl">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-5 font-mono text-[11px] tracking-[0.18em] text-mute md:flex">
            <Link href="/solo" className="hover:text-fog">SOLO</Link>
            <Link href="/multiplayer" className="hover:text-fog">MULTIPLAYER</Link>
            <Link href="/#how" className="hover:text-fog">HOW IT WORKS</Link>
            <Link href="/fhe" className="hover:text-fog">FHE TECH</Link>
            <Link href="/#history" className="hover:text-fog">HISTORY</Link>
          </nav>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden sm:block">
            <NetworkStatus />
          </div>
          <Radio size={14} className="hidden text-faint sm:block" />
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
