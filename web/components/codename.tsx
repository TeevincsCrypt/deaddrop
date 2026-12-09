"use client";

import { Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { decodeEventLog, type Hex } from "viem";
import { deadDropAbi } from "@/lib/abi";

const WORDS = ["VIPER", "KESTREL", "NIGHTJAR", "COBALT", "MERIDIAN", "LANTERN", "SPARROW", "OBSIDIAN", "HALCYON", "TALON", "RAVEN", "MONARCH", "SABLE", "WRAITH", "ECHO", "FALCON"];
const randomName = () => `${WORDS[Math.floor(Math.random() * WORDS.length)]}-${Math.floor(10 + Math.random() * 89)}`;

export function useCodename() {
  const [name, setName] = useState("");
  useEffect(() => {
    const saved = localStorage.getItem("deaddrop:codename");
    setName(saved || randomName());
  }, []);
  const update = (v: string) => {
    const clean = v.toUpperCase().replace(/[^A-Z0-9 _-]/g, "").slice(0, 24);
    setName(clean);
    localStorage.setItem("deaddrop:codename", clean);
  };
  return { name, setName: update, shuffle: () => update(randomName()) };
}

export function CodenameField({ value, onChange, onShuffle }: { value: string; onChange: (v: string) => void; onShuffle: () => void }) {
  return (
    <label className="block">
      <span className="label">YOUR CODENAME (PUBLIC)</span>
      <div className="mt-2 flex gap-2">
        <input className="input" value={value} onChange={(e) => onChange(e.target.value)} maxLength={24} placeholder="CODENAME" />
        <button type="button" onClick={onShuffle} className="btn px-3" title="Random codename">
          <Shuffle size={14} />
        </button>
      </div>
    </label>
  );
}

export function gameIdFromLogs(logs: readonly { topics: readonly Hex[]; data: Hex }[]): bigint | null {
  for (const log of logs) {
    try {
      const d = decodeEventLog({ abi: deadDropAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      if (d.eventName === "GameCreated") return d.args.gameId;
    } catch {
      /* other contract */
    }
  }
  return null;
}
