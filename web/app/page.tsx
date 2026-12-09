"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Ghost, Lock, ShieldCheck, Unlock, Users } from "lucide-react";
import Link from "next/link";
import { NetworkStatus } from "@/components/top-bar";
import { isSoloGame, useGhostRoster } from "@/hooks/use-game";
import { readGame, readGameCount } from "@/lib/chain";
import { addressUrl, DEADDROP_ADDRESS, IS_CONFIGURED, NETWORK_NAME } from "@/lib/config";
import { Outcome, Phase, PHASE_LABEL, shortAddr } from "@/lib/game";

const STEPS = [
  ["01", "RECRUITMENT", "Four operatives join an operation room — on-chain."],
  ["02", "CLASSIFIED ROLES", "The contract draws one Mole with encrypted randomness. Each operative can decrypt only their own role."],
  ["03", "BRIEFING", "Three missions. Agents SUPPORT or PROTECT a suspect. The Mole SABOTAGES or BLENDS IN."],
  ["04", "SEALED ACTIONS", "Actions are encrypted in your browser with a zero-knowledge proof and submitted on-chain."],
  ["05", "BLIND RESOLUTION", "The contract evaluates every action on ciphertexts. Only the aggregate outcome is decrypted."],
  ["06", "INVESTIGATION", "Read the outcomes. Check your private intel report. Accuse on the record."],
  ["07", "SEALED TRIBUNAL", "Encrypted ballots. The contract counts only the votes that landed on the Mole."],
  ["08", "DECLASSIFIED", "The Mole is revealed. Individual actions and ballots stay sealed forever."],
] as const;

const DATA = [
  ["Mole's seat", "euint8 · contract-only", false],
  ["Each operative's role", "ebool · owner-only ACL", false],
  ["Mission actions", "euint8 · author-only ACL", false],
  ["Interception intel", "ebool · guard-only ACL", false],
  ["Individual votes", "euint8 · author-only ACL", false],
  ["Mission outcomes", "KMS-signed public decryption", true],
  ["Votes on the Mole + final identity", "KMS-signed public decryption", true],
] as const;

export default function Home() {
  const { data: roster } = useGhostRoster();

  return (
    <div className="grid-bg">
      {/* ─────────── HERO */}
      <section className="relative mx-auto max-w-7xl px-4 pb-20 pt-16 sm:px-6 sm:pt-24">
        <div className="label mb-6 flex items-center gap-3">
          <span className="inline-block h-px w-10 bg-crimson" />
          ZAMA FHEVM · SEPOLIA · CLEARANCE: EYES ONLY
        </div>
        <motion.h1
          initial={{ opacity: 0, letterSpacing: "0.3em" }}
          animate={{ opacity: 1, letterSpacing: "0.02em" }}
          transition={{ duration: 1.1, ease: "easeOut" }}
          className="font-display text-[22vw] font-black leading-[0.82] sm:text-[11rem]"
        >
          DEAD<span className="text-crimson animate-flicker">/</span>DROP
        </motion.h1>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.7 }}
          className="mt-10 font-mono text-sm tracking-[0.42em] text-fog sm:mt-12 sm:text-base"
        >
          TRUST NOBODY. REVEAL NOTHING.
        </motion.p>
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.9 }}
          className="mt-6 max-w-xl text-lg text-mute"
        >
          An encrypted espionage game where identities remain secret, decisions remain hidden, and trust is your most
          dangerous weapon.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.1 }}
          className="mt-12 grid gap-4 md:grid-cols-2"
        >
          <ModeCard
            href="/solo"
            icon={<Ghost size={22} />}
            title="SOLO OPERATION"
            line="Enter a classified operation alone. Trust nobody."
            detail="You + three Ghost Players — the Analyst, the Opportunist and the Phantom. They play through the same encrypted contract with their own wallets."
            accent="crimson"
            disabled={roster && !roster.soloEnabled}
            disabledNote="Ghost server offline"
          />
          <ModeCard
            href="/multiplayer"
            icon={<Users size={22} />}
            title="MULTIPLAYER OPERATION"
            line="Four players. One Mole. Nobody is safe."
            detail="Open a room, share the operation ID, and play with three other wallets. Every role, action and vote is sealed on-chain."
            accent="ice"
          />
        </motion.div>
      </section>

      {/* ─────────── HOW IT WORKS */}
      <section id="how" className="border-t border-line bg-coal/60">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <SectionTitle kicker="FIELD MANUAL" title="How an operation runs" />
          <div className="mt-10 grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([n, t, d]) => (
              <div key={n} className="bg-coal p-6">
                <div className="font-mono text-xs text-crimson">{n}</div>
                <div className="mt-2 font-display text-2xl font-extrabold tracking-wide">{t}</div>
                <p className="mt-2 text-sm text-mute">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 grid gap-4 text-sm text-mute md:grid-cols-3">
            <Rule title="AGENTS WIN">Hold at least two of three missions <b className="text-fog">and</b> unmask the Mole with ≥2 sealed votes.</Rule>
            <Rule title="THE MOLE WINS">By compromising two missions, <b className="text-fog">or</b> by surviving the tribunal.</Rule>
            <Rule title="THE TWIST">A guard who intercepts sabotage gets a private, encrypted intel report. Nobody else can read it — so who do you believe?</Rule>
          </div>
        </div>
      </section>

      {/* ─────────── FHE */}
      <section id="fhe" className="border-t border-line">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <SectionTitle kicker="WHY THIS GAME COULDN'T EXIST BEFORE" title="A public ledger can't keep a secret. FHE can." />
            <p className="mt-6 text-mute">
              On a transparent chain, a hidden-role game is impossible: anyone can read the Mole straight out of contract
              storage, and every sealed action is just calldata. DEAD DROP stores roles, actions and votes as{" "}
              <span className="text-fog">Zama FHEVM ciphertexts</span>. The contract computes mission outcomes and vote
              tallies <span className="text-fog">without ever decrypting the inputs</span>, and the threshold KMS only
              reveals the aggregates the rules require — with signatures the contract verifies.
            </p>
            <Link href="/fhe" className="btn btn-ice mt-8">
              Inspect the FHE architecture <ArrowRight size={14} />
            </Link>
          </div>
          <div className="panel corner p-6">
            <div className="label mb-4">CLASSIFIED DATA REGISTER</div>
            <ul className="divide-y divide-line">
              {DATA.map(([name, how, pub]) => (
                <li key={name} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-sm">{name}</div>
                    <div className="font-mono text-[11px] text-faint">{how}</div>
                  </div>
                  <span
                    className={`flex items-center gap-1.5 font-mono text-[11px] tracking-widest ${pub ? "text-ice" : "text-crimson"}`}
                  >
                    {pub ? <Unlock size={12} /> : <Lock size={12} />}
                    {pub ? "REVEALED" : "ENCRYPTED"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ─────────── STATUS + HISTORY */}
      <section id="history" className="border-t border-line bg-coal/60">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-3">
          <div>
            <SectionTitle kicker="NETWORK STATUS" title="Station" />
            <div className="panel mt-6 space-y-4 p-5 font-mono text-xs">
              <StatusRow label="CHAIN"><NetworkStatus compact /></StatusRow>
              <StatusRow label="NETWORK"><span className="text-mute">{NETWORK_NAME}</span></StatusRow>
              <StatusRow label="CONTRACT">
                {IS_CONFIGURED ? (
                  <a className="text-ice hover:underline" href={addressUrl(DEADDROP_ADDRESS)} target="_blank" rel="noreferrer">
                    {shortAddr(DEADDROP_ADDRESS)}
                  </a>
                ) : (
                  <span className="text-amber">NOT DEPLOYED</span>
                )}
              </StatusRow>
              <StatusRow label="FHE">
                <span className="text-mute">Zama relayer · Sepolia KMS</span>
              </StatusRow>
              <StatusRow label="GHOSTS">
                {roster?.soloEnabled ? <span className="text-moss">ONLINE · 3 WALLETS</span> : <span className="text-amber">OFFLINE</span>}
              </StatusRow>
              <StatusRow label="KEEPER">
                {roster?.keeperEnabled ? <span className="text-moss">RELAYING PROOFS</span> : <span className="text-amber">MANUAL</span>}
              </StatusRow>
            </div>
          </div>
          <div className="lg:col-span-2">
            <SectionTitle kicker="ARCHIVE" title="Recent operations" />
            <History roster={roster} />
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 font-mono text-[11px] tracking-widest text-faint sm:px-6">
          <span>DEAD DROP · ZAMA DEVELOPER PROGRAM · SEASON 5 — CONFIDENTIAL GAMING</span>
          <span className="flex items-center gap-2">
            <ShieldCheck size={12} /> CONFIDENTIALITY ENFORCED BY FHE, NOT BY THIS WEBSITE
          </span>
        </div>
      </footer>
    </div>
  );
}

function ModeCard(props: {
  href: string;
  icon: React.ReactNode;
  title: string;
  line: string;
  detail: string;
  accent: "crimson" | "ice";
  disabled?: boolean;
  disabledNote?: string;
}) {
  const c = props.accent === "crimson" ? "group-hover:border-crimson text-crimson" : "group-hover:border-ice text-ice";
  const body = (
    <div className={`panel corner group relative h-full p-7 transition ${props.disabled ? "opacity-50" : "hover:-translate-y-0.5"}`}>
      <div className={`flex items-center justify-between ${c.split(" ")[1]}`}>
        {props.icon}
        <ArrowRight size={18} className="transition group-hover:translate-x-1" />
      </div>
      <div className="mt-6 font-display text-4xl font-black tracking-wide">{props.title}</div>
      <div className="mt-2 font-mono text-xs tracking-widest text-fog">{props.line}</div>
      <p className="mt-4 text-sm text-mute">{props.detail}</p>
      {props.disabled && <div className="mt-4 font-mono text-[11px] text-amber">{props.disabledNote}</div>}
      <div className={`absolute inset-x-0 bottom-0 h-px bg-current opacity-0 transition group-hover:opacity-100 ${c.split(" ")[1]}`} />
    </div>
  );
  return props.disabled ? body : <Link href={props.href}>{body}</Link>;
}

function SectionTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div>
      <div className="label">{kicker}</div>
      <h2 className="mt-2 font-display text-4xl font-extrabold tracking-wide sm:text-5xl">{title}</h2>
    </div>
  );
}

function Rule({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-l-2 border-crimson-dim pl-4">
      <div className="font-mono text-[11px] tracking-widest text-fog">{title}</div>
      <p className="mt-1">{children}</p>
    </div>
  );
}

function StatusRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="tracking-widest text-faint">{label}</span>
      {children}
    </div>
  );
}

function History({ roster }: { roster: ReturnType<typeof useGhostRoster>["data"] }) {
  const { data, isLoading } = useQuery({
    queryKey: ["history"],
    enabled: IS_CONFIGURED,
    refetchInterval: 30_000,
    queryFn: async () => {
      const count = await readGameCount();
      const ids: bigint[] = [];
      for (let i = count; i > 0n && ids.length < 8; i--) ids.push(i);
      return Promise.all(ids.map((id) => readGame(id)));
    },
  });
  if (!IS_CONFIGURED) return <Empty text="Deploy the contract to start the archive." />;
  if (isLoading) return <Empty text="Querying the chain…" />;
  if (!data?.length) return <Empty text="No operations yet. Be the first." />;
  return (
    <div className="mt-6 divide-y divide-line border border-line">
      {data.map((g) => {
        const solo = isSoloGame(g, roster);
        const done = g.phase === Phase.Finished;
        return (
          <Link
            key={g.id.toString()}
            href={`/op/${g.id}`}
            className="grid grid-cols-[auto_1fr_auto] items-center gap-4 bg-coal/40 px-4 py-3 hover:bg-steel/40"
          >
            <span className="font-mono text-xs text-faint">OP-{g.id.toString().padStart(4, "0")}</span>
            <div className="flex min-w-0 items-center gap-3">
              <span className={`font-mono text-[10px] tracking-widest ${solo ? "text-crimson" : "text-ice"}`}>
                {solo ? "SOLO" : "MULTI"}
              </span>
              <span className="truncate text-sm">{g.names.filter(Boolean).join(" · ")}</span>
              <span className="hidden gap-1 sm:flex">
                {g.outcomes.map((o, i) => (
                  <span
                    key={i}
                    className={`h-2 w-2 ${o === Outcome.Pending ? "bg-line-strong" : o === Outcome.Compromised ? "bg-crimson" : "bg-ice"}`}
                  />
                ))}
              </span>
            </div>
            <span className="flex items-center gap-2 font-mono text-[11px] tracking-widest">
              {done ? (
                <>
                  {g.agentsWin ? <Eye size={12} className="text-ice" /> : <EyeOff size={12} className="text-crimson" />}
                  <span className={g.agentsWin ? "text-ice" : "text-crimson"}>{g.agentsWin ? "AGENTS WON" : "MOLE WON"}</span>
                </>
              ) : (
                <span className="text-mute">{PHASE_LABEL[g.phase]}</span>
              )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="mt-6 border border-dashed border-line p-8 text-center font-mono text-xs text-faint">{text}</div>;
}
