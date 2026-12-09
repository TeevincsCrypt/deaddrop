// Ghost Player decision logic. PURE: no I/O, no keys.
//
// Every function receives exactly one Ghost's private view (its own role, its own
// interception reports and its own past actions) plus public game information. A Ghost never
// sees another seat's role, action, intel or vote — the engine that calls this module only
// decrypts ciphertexts the on-chain ACL grants to that Ghost's own wallet.
import { Action, Outcome, protect, type GhostPersona } from "./game";

export type Rng = (tag: string) => number; // deterministic, uniform in [0, 1)

export type Statement = {
  seat: number;
  round: number; // 0 = briefing, 1..3 = after mission N, 4 = tribunal
  text: string;
  accuses?: number; // seat accused (if any)
  claimsIntercept?: boolean; // claims their guard caught the saboteur
  clears?: number; // seat vouched for
};

export type PublicState = {
  gameId: bigint;
  names: string[]; // codenames by seat
  humanSeats: number[]; // seats not controlled by Ghosts
  outcomes: number[]; // per mission, Outcome.Pending if not revealed
  compromisedCount: number;
  currentMission: number;
  /** Public, on-chain accusations made by humans via Transmission("ACCUSE:<seat>") */
  humanAccusations: { by: number; target: number; round: number }[];
};

export type GhostView = {
  seat: number;
  persona: GhostPersona;
  isMole: boolean;
  /** My own past actions (decrypted from my own ciphertexts), by mission */
  myActions: (number | undefined)[];
  /** My own interception reports, by mission (true = my guard caught the saboteur) */
  myIntel: (boolean | undefined)[];
  rng: Rng;
};

const PERSONA = {
  ANALYST: { protectP: 0.45, sabotageP: 0.45, noise: 0.6, followHuman: 0.8, followGhost: 1.0, defensive: 0.6 },
  OPPORTUNIST: { protectP: 0.65, sabotageP: 0.78, noise: 1.2, followHuman: 1.4, followGhost: 1.3, defensive: 1.6 },
  PHANTOM: { protectP: 0.5, sabotageP: 0.6, noise: 2.2, followHuman: 0.6, followGhost: 0.7, defensive: 1.0 },
} as const;

const others = (seat: number) => [0, 1, 2, 3].filter((s) => s !== seat);
const pick = <T,>(arr: readonly T[], r: number) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

/** Seat my guard caught (definitive knowledge of the Mole), if any. */
export function knownMole(view: GhostView): number | undefined {
  if (view.isMole) return undefined;
  for (let m = 0; m < view.myIntel.length; m++) {
    const a = view.myActions[m];
    if (view.myIntel[m] && a !== undefined && a >= Action.PROTECT_BASE) return a - Action.PROTECT_BASE;
  }
  return undefined;
}

/** Suspicion score per seat from this Ghost's private + public knowledge. */
export function suspicion(view: GhostView, pub: PublicState, statements: Statement[]): number[] {
  const p = PERSONA[view.persona];
  const score = [0, 0, 0, 0];
  for (const s of others(view.seat)) score[s] = (view.rng(`noise:${s}`) - 0.5) * p.noise;
  score[view.seat] = -Infinity;

  const mole = knownMole(view);
  if (mole !== undefined) score[mole] += 100;

  // I guarded X and the mission was still COMPROMISED → weak evidence X is clean
  // (it could also have been understaffed).
  if (!view.isMole) {
    view.myActions.forEach((a, m) => {
      if (a !== undefined && a >= Action.PROTECT_BASE && pub.outcomes[m] === Outcome.Compromised) {
        score[a - Action.PROTECT_BASE] -= 1.2;
      }
    });
  }

  for (const st of statements) {
    if (st.seat === view.seat) continue;
    if (st.accuses !== undefined && st.accuses !== view.seat) {
      score[st.accuses] += (st.claimsIntercept ? 3 : 1) * p.followGhost;
    }
    if (st.accuses === view.seat && !view.isMole) score[st.seat] += p.defensive; // you accuse me, I suspect you
    if (st.clears !== undefined && st.clears !== view.seat) score[st.clears] -= 0.5 * p.followGhost;
  }
  for (const acc of pub.humanAccusations) {
    if (acc.target === view.seat) {
      if (!view.isMole) score[acc.by] += p.defensive;
    } else {
      score[acc.target] += p.followHuman;
    }
  }
  return score;
}

const argmax = (xs: number[]) => xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);

/** Encrypted action code this Ghost submits for `mission`. */
export function decideAction(view: GhostView, pub: PublicState, statements: Statement[], mission: number): number {
  const p = PERSONA[view.persona];
  const r = view.rng(`action:${mission}`);
  if (view.isMole) {
    if (pub.compromisedCount >= 2) return Action.BLEND_IN; // already winning on missions
    // Burned? An interception happened and the table is naming me: go quiet for a mission.
    const intercepted = pub.outcomes.some((o) => o === Outcome.Intercepted);
    const heatOnMe =
      statements.filter((st) => st.accuses === view.seat && st.seat !== view.seat).length +
      pub.humanAccusations.filter((a) => a.target === view.seat).length;
    if (intercepted && heatOnMe > 0 && view.rng(`burned:${mission}`) < 0.75 / p.defensive + 0.15) return Action.BLEND_IN;
    const last = mission === 2;
    if (last && pub.compromisedCount === 1) return r < 0.85 ? Action.SABOTAGE : Action.BLEND_IN;
    if (last && pub.compromisedCount === 0) {
      // Cannot reach two compromises any more: lie low, unless reckless.
      return view.persona === "OPPORTUNIST" && r < 0.4 ? Action.SABOTAGE : Action.BLEND_IN;
    }
    return r < p.sabotageP ? Action.SABOTAGE : Action.BLEND_IN;
  }
  const s = suspicion(view, pub, statements);
  const target = argmax(s);
  if (knownMole(view) !== undefined) return protect(target); // keep the known Mole pinned
  return r < p.protectP ? protect(target) : Action.SUPPORT;
}

/** Encrypted vote (seat) this Ghost casts at the tribunal. */
export function decideVote(view: GhostView, pub: PublicState, statements: Statement[]): number {
  if (view.isMole) {
    // Pile onto whoever the table already suspects most (excluding myself).
    const heat = [0, 0, 0, 0];
    for (const st of statements) if (st.accuses !== undefined && st.seat !== view.seat) heat[st.accuses] += 1;
    for (const a of pub.humanAccusations) heat[a.target] += 1;
    heat[view.seat] = -Infinity;
    for (const s of others(view.seat)) heat[s] += view.rng(`vote-tiebreak:${s}`) * 0.5;
    if (view.persona === "OPPORTUNIST" && pub.humanSeats.length && view.rng("vote-human") < 0.6) {
      return pub.humanSeats[0];
    }
    return argmax(heat);
  }
  return argmax(suspicion(view, pub, statements));
}

// ── comms ─────────────────────────────────────────────────────────────────────

const OPENERS: Record<GhostPersona, string[]> = {
  ANALYST: [
    "Channel secure. I'll be logging every outcome. Patterns don't lie — people do.",
    "Reviewing the roster. Four of us, one compromised. Let the data decide.",
  ],
  OPPORTUNIST: [
    "Let's move fast. Whoever hesitates on comms is the one I'm watching.",
    "I've worked with traitors before. They always talk too much. Or too little.",
  ],
  PHANTOM: ["...", "Interesting roster. Someone here already knows how this ends."],
};

/** What this Ghost says after mission `m` is revealed (round = m + 1). */
export function missionStatement(
  view: GhostView,
  pub: PublicState,
  prior: Statement[],
  m: number,
): Statement {
  const round = m + 1;
  const name = (s: number) => pub.names[s] || `SEAT ${s + 1}`;
  const outcome = pub.outcomes[m];
  const r = view.rng(`say:${m}`);
  const p = view.persona;
  const base = { seat: view.seat, round };

  if (!view.isMole) {
    const caught = view.myIntel[m] && (view.myActions[m] ?? 0) >= Action.PROTECT_BASE ? (view.myActions[m]! - Action.PROTECT_BASE) : undefined;
    if (caught !== undefined) {
      const text = {
        ANALYST: `Confirmed by my own intel report: my guard on ${name(caught)} intercepted the sabotage. ${name(caught)} is the Mole.`,
        OPPORTUNIST: `Caught ${name(caught)} red-handed. My report decrypted TRUE. Vote ${name(caught)}.`,
        PHANTOM: `I was watching ${name(caught)}. The package never moved. Draw your own conclusions.`,
      }[p];
      return { ...base, text, accuses: caught, claimsIntercept: true };
    }
    const guarded = (view.myActions[m] ?? 0) >= Action.PROTECT_BASE ? view.myActions[m]! - Action.PROTECT_BASE : undefined;
    if (guarded !== undefined && outcome === Outcome.Compromised && p !== "PHANTOM") {
      return {
        ...base,
        text:
          p === "ANALYST"
            ? `I had eyes on ${name(guarded)} and we still lost it. Either ${name(guarded)} is clean or we were understaffed. Look elsewhere.`
            : `I guarded ${name(guarded)} — nothing. So it's one of the other two.`,
        clears: guarded,
      };
    }
    const s = suspicion(view, pub, prior);
    const top = argmax(s);
    if (outcome === Outcome.Success && r < 0.5) {
      return {
        ...base,
        text: { ANALYST: "Clean run. Too clean? The Mole may be waiting for a bigger mission.", OPPORTUNIST: "Package secured. Somebody got cold feet.", PHANTOM: "Quiet. I don't trust quiet." }[p],
      };
    }
    const text = {
      ANALYST: `Weighing everything on record, ${name(top)} is my primary suspect. Not certain yet.`,
      OPPORTUNIST: `${name(top)}. I don't like how ${name(top)} plays. That's my call.`,
      PHANTOM: r < 0.5 ? `Ask ${name(top)} where they were.` : `Everyone's lying. ${name(top)} is just lying worse.`,
    }[p];
    return { ...base, text, accuses: top };
  }

  // MOLE — deflect.
  const agents = others(view.seat);
  const heat = [0, 0, 0, 0];
  for (const st of prior) if (st.accuses !== undefined && st.accuses !== view.seat) heat[st.accuses] += 1;
  heat[view.seat] = -Infinity;
  agents.forEach((s) => (heat[s] += view.rng(`mole-target:${m}:${s}`)));
  if (p === "OPPORTUNIST" && pub.humanSeats.length && r < 0.5) heat[pub.humanSeats[0]] += 2;
  const scapegoat = argmax(heat);

  if (outcome === Outcome.Intercepted && (p === "PHANTOM" || p === "OPPORTUNIST") && r < 0.6) {
    return {
      ...base,
      text:
        p === "OPPORTUNIST"
          ? `That was my guard. ${name(scapegoat)} tried it and I shut it down. Vote ${name(scapegoat)}.`
          : `My report came back. ${name(scapegoat)}... you should have been more careful.`,
      accuses: scapegoat,
      claimsIntercept: true,
    };
  }
  if (outcome === Outcome.Compromised) {
    const text = {
      ANALYST: `I was on support the whole time. If we were understaffed, ask who chose to guard instead.`,
      OPPORTUNIST: `Compromised. Again. ${name(scapegoat)}, explain yourself.`,
      PHANTOM: `Someone sold us out. ${name(scapegoat)} went very quiet just now.`,
    }[p];
    return { ...base, text, accuses: p === "ANALYST" ? undefined : scapegoat };
  }
  const text = {
    ANALYST: `Supported, as planned. My current read: ${name(scapegoat)} is avoiding commitment.`,
    OPPORTUNIST: `I backed the mission. ${name(scapegoat)} is the one I'd watch.`,
    PHANTOM: r < 0.5 ? `...` : `${name(scapegoat)} knows more than they're saying.`,
  }[p];
  return { ...base, text, accuses: text === "..." ? undefined : scapegoat };
}

export function openingStatement(view: GhostView): Statement {
  return { seat: view.seat, round: 0, text: pick(OPENERS[view.persona], view.rng("opener")) };
}

export function tribunalStatement(view: GhostView, pub: PublicState, prior: Statement[]): Statement {
  const target = decideVote(view, pub, prior);
  const name = pub.names[target] || `SEAT ${target + 1}`;
  const text = {
    ANALYST: `Final assessment: ${name}. Casting my sealed ballot.`,
    OPPORTUNIST: `${name}. No hesitation. Ballot's in.`,
    PHANTOM: `My vote is sealed. You'll see what I knew when it's over.`,
  }[view.persona];
  return { seat: view.seat, round: 4, text, accuses: view.persona === "PHANTOM" ? undefined : target };
}
