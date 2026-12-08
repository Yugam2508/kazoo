import type { GameEvent, PowerStep } from "@kazoo/engine";
import { cardLabel } from "./Card";

const STEP: Record<PowerStep, string> = {
  peekOwn: "looking",
  peekOther: "looking",
  swap: "swapping",
};

/** One friendly line for the table's activity feed. Card positions are 1-based. */
export function describe(e: GameEvent, name: (id: string) => string): string {
  const n = (i: number) => `card ${i + 1}`;
  // "your" when it's you, "their" for someone's own card, otherwise "Dad's".
  const their = (p: string, target: string) =>
    name(target) === "You" ? "your" : target === p ? "their" : `${name(target)}'s`;
  switch (e.k) {
    case "draw":
      return `${name(e.p)} drew a card`;
    case "takeDiscard":
      return `${name(e.p)} took the ${cardLabel(e.took)} and threw a ${cardLabel(e.discarded)}`;
    case "replace":
      return `${name(e.p)} kept the card and threw a ${cardLabel(e.discarded)}`;
    case "play":
      return `${name(e.p)} played a ${cardLabel(e.card)}`;
    case "peekOwn":
      return `${name(e.p)} looked at ${their(e.p, e.p)} ${n(e.slot)}`;
    case "peekOther":
      return `${name(e.p)} looked at ${their(e.p, e.target)} ${n(e.slot)}`;
    case "swap":
      return `${name(e.p)} swapped ${their(e.p, e.p)} ${n(e.slot)} with ${their(e.p, e.target)} ${n(e.targetSlot)}`;
    case "skip":
      return `${name(e.p)} skipped ${STEP[e.step]}`;
    case "match":
      return e.ok
        ? `${name(e.p)} matched ${their(e.p, e.target)} ${cardLabel(e.card)}!`
        : `${name(e.p)} guessed wrong — it was a ${cardLabel(e.card)}`;
    case "give":
      return `${name(e.p)} gave ${name(e.to)} a card`;
    case "penalty":
      return `${name(e.p)} took a penalty card`;
    case "kazoo":
      return e.auto ? `${name(e.p)} ran out of cards — Kazoo!` : `${name(e.p)} called Kazoo!`;
    case "reshuffle":
      return "The deck ran out and was reshuffled";
    case "roundEnd":
      return "Round over";
  }
}
