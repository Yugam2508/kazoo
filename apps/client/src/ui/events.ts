import type { GameEvent, PowerStep } from "@kazoo/engine";
import { cardLabel } from "./cards";

const STEP_NAME: Record<PowerStep, string> = {
  peekOwn: "look at own card",
  peekOther: "look at an opponent's card",
  swap: "swap",
};

/** Human-readable line for the public game log. Slots shown 1-based. */
export function describe(e: GameEvent, name: (id: string) => string): string {
  const n = (i: number) => `#${i + 1}`;
  switch (e.k) {
    case "draw":
      return `${name(e.p)} drew from the deck`;
    case "takeDiscard":
      return `${name(e.p)} took ${cardLabel(e.took)} into ${n(e.slot)}, threw ${cardLabel(e.discarded)}`;
    case "replace":
      return `${name(e.p)} replaced ${n(e.slot)}, threw ${cardLabel(e.discarded)}`;
    case "play":
      return `${name(e.p)} played ${cardLabel(e.card)}`;
    case "peekOwn":
      return `${name(e.p)} looked at their ${n(e.slot)}`;
    case "peekOther":
      return `${name(e.p)} looked at ${name(e.target)}'s ${n(e.slot)}`;
    case "swap":
      return `${name(e.p)} swapped their ${n(e.slot)} with ${name(e.target)}'s ${n(e.targetSlot)}`;
    case "skip":
      return `${name(e.p)} skipped (${STEP_NAME[e.step]})`;
    case "match": {
      const whose = e.target === e.p ? "their own" : `${name(e.target)}'s`;
      return e.ok
        ? `${name(e.p)} matched ${whose} ${n(e.slot)} — ${cardLabel(e.card)}`
        : `${name(e.p)} tried ${whose} ${n(e.slot)} — it was ${cardLabel(e.card)}! Penalty`;
    }
    case "give":
      return `${name(e.p)} gave their ${n(e.slot)} to ${name(e.to)} (now ${n(e.toSlot)})`;
    case "penalty":
      return `${name(e.p)} took a penalty card (${n(e.slot)})`;
    case "kazoo":
      return e.auto ? `${name(e.p)} has no cards — automatic KAZOO!` : `${name(e.p)} called KAZOO!`;
    case "reshuffle":
      return "Deck ran out — used pile reshuffled";
    case "roundEnd":
      return "Round over";
  }
}
