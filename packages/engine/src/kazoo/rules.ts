/**
 * KAZOO — rules engine. See RULES.md at the repo root for the plain-English spec.
 *
 * Pure: apply() deep-clones the state and never touches the input.
 */
import type { Rng } from "../core/rng.js";
import { SYSTEM, type GameDefinition, type Outcome, type PlayerId } from "../core/types.js";

// ───────────────────────────── Cards ─────────────────────────────

export type Suit = "S" | "H" | "D" | "C";
export interface Card {
  id: number;
  /** 1 = Ace … 11 = J, 12 = Q, 13 = K */
  rank: number;
  suit: Suit;
}

export const isRed = (c: Card) => c.suit === "H" || c.suit === "D";
export const cardPoints = (c: Card) => (c.rank === 13 ? (isRed(c) ? 0 : 13) : c.rank);

export type PowerStep = "peekOwn" | "peekOther" | "swap";
/** Powers trigger only when a card drawn from the deck is played directly. */
export const POWERS: Record<number, PowerStep[]> = {
  7: ["peekOwn"],
  8: ["peekOwn"],
  9: ["peekOther"],
  10: ["peekOther"],
  11: ["swap"],
  12: ["peekOwn", "peekOther", "swap"],
};

// ───────────────────────────── Types ─────────────────────────────

export interface KazooConfig {
  decks: number; // number of 52-card decks shuffled together
  handSize: number; // cards dealt per player
  peekCount: number; // cards you may look at before the first turn
  rounds: number; // game length in rounds; lowest total after the last round wins
  callerPenalty: number; // points the caller takes if matched or beaten
  lastCallMs: number; // grace window for final matches after the last turn
}

/** A slot in front of a player. null = empty (card was matched away / given). */
export type Slot = Card | null;

export type Stage =
  | { kind: "start" } // draw, take the face-up card, or call Kazoo
  | { kind: "holding"; card: Card } // drew from deck: replace or play it
  | { kind: "power"; card: Card; steps: PowerStep[] }; // steps[0] is current

export type Phase = "peek" | "play" | "lastCall" | "roundOver" | "gameOver";

export interface RevealItem {
  owner: PlayerId;
  slot: number;
  card: Card;
}
export interface Reveal {
  id: number;
  items: RevealItem[];
}

type Ev =
  | { k: "draw"; p: PlayerId }
  | { k: "takeDiscard"; p: PlayerId; slot: number; took: Card; discarded: Card }
  | { k: "replace"; p: PlayerId; slot: number; discarded: Card }
  | { k: "play"; p: PlayerId; card: Card }
  | { k: "peekOwn"; p: PlayerId; slot: number }
  | { k: "peekOther"; p: PlayerId; target: PlayerId; slot: number }
  | { k: "swap"; p: PlayerId; slot: number; target: PlayerId; targetSlot: number }
  | { k: "skip"; p: PlayerId; step: PowerStep }
  | { k: "match"; p: PlayerId; target: PlayerId; slot: number; card: Card; ok: boolean }
  | { k: "give"; p: PlayerId; to: PlayerId; slot: number; toSlot: number }
  | { k: "penalty"; p: PlayerId; slot: number }
  | { k: "kazoo"; p: PlayerId; auto: boolean }
  | { k: "reshuffle" }
  | { k: "roundEnd" };
export type GameEvent = Ev & { seq: number };

export interface RoundResult {
  round: number;
  caller: PlayerId;
  callerWon: boolean;
  hands: Record<PlayerId, Card[]>;
  handScores: Record<PlayerId, number>;
  points: Record<PlayerId, number>;
}

export interface KazooState {
  config: KazooConfig;
  players: PlayerId[];
  totals: Record<PlayerId, number>;
  round: number;
  phase: Phase;
  hands: Record<PlayerId, Slot[]>;
  deck: Card[]; // top = last
  discard: Card[]; // top = last
  turn: number;
  stage: Stage;
  caller: PlayerId | null;
  /**
   * Matching window: opens when a card lands on the face-up pile, closes when the
   * next player starts their turn (draws or calls Kazoo).
   */
  matchOpen: boolean;
  peeked: PlayerId[];
  reveals: Record<PlayerId, Reveal | null>;
  owesGive: Record<PlayerId, { to: PlayerId; toSlot: number } | null>;
  events: GameEvent[];
  seq: number;
  lastRound: RoundResult | null;
}

export type KazooAction =
  | { type: "peekInitial"; slots: number[] }
  | { type: "drawDeck" }
  | { type: "takeDiscard"; slot: number }
  | { type: "replace"; slot: number }
  | { type: "playDrawn" }
  | { type: "peekOwn"; slot: number }
  | { type: "peekOther"; target: PlayerId; slot: number }
  | { type: "swap"; slot: number; target: PlayerId; targetSlot: number }
  | { type: "skipPower" }
  | { type: "callKazoo" }
  | { type: "match"; target: PlayerId; slot: number }
  | { type: "give"; slot: number }
  | { type: "ackReveal" }
  | { type: "nextRound" }
  | { type: "endRound" }; // SYSTEM only

export interface KazooView {
  you: PlayerId | null;
  players: PlayerId[];
  config: KazooConfig;
  round: number;
  phase: Phase;
  totals: Record<PlayerId, number>;
  currentPlayer: PlayerId | null;
  /** Public info about the current player's turn. */
  stage: { kind: Stage["kind"]; powerRank?: number; step?: PowerStep };
  /** true = face-down card in that slot, false = empty slot. */
  hands: Record<PlayerId, boolean[]>;
  discardTop: Card | null;
  discardCount: number;
  deckCount: number;
  caller: PlayerId | null;
  matchOpen: boolean;
  peeked: PlayerId[];
  owing: PlayerId[];
  // ── private to `you` ──
  held: Card | null;
  reveal: Reveal | null;
  owesGive: { to: PlayerId; toSlot: number } | null;
  // ── public history ──
  events: GameEvent[];
  lastRound: RoundResult | null;
}

// ───────────────────────────── Helpers ─────────────────────────────

const SUITS: Suit[] = ["S", "H", "D", "C"];
const EVENT_KEEP = 40;

const current = (s: KazooState) => s.players[s.turn]!;
const cardCount = (s: KazooState, p: PlayerId) => s.hands[p]!.filter(Boolean).length;
const hasCard = (s: KazooState, p: PlayerId, slot: unknown) =>
  Number.isInteger(slot) && !!s.hands[p]?.[slot as number];

function emit(s: KazooState, e: Ev) {
  s.events.push({ ...e, seq: ++s.seq } as GameEvent);
  if (s.events.length > EVENT_KEEP) s.events.splice(0, s.events.length - EVENT_KEEP);
}

function reveal(s: KazooState, p: PlayerId, items: RevealItem[]) {
  s.reveals[p] = { id: ++s.seq, items };
}

/** Draw from the deck, reshuffling the used pile (minus its top card) if empty. */
function draw(s: KazooState, rng: Rng): Card | null {
  if (s.deck.length === 0 && s.discard.length > 1) {
    const top = s.discard.pop()!;
    s.deck = rng.shuffle(s.discard);
    s.discard = [top];
    emit(s, { k: "reshuffle" });
  }
  return s.deck.pop() ?? null;
}
const canDraw = (s: KazooState) => s.deck.length + Math.max(0, s.discard.length - 1) > 0;

function dealRound(s: KazooState, rng: Rng) {
  const cards: Card[] = [];
  let id = 0;
  for (let d = 0; d < s.config.decks; d++)
    for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) cards.push({ id: id++, rank, suit });
  s.deck = rng.shuffle(cards);
  s.hands = {};
  s.reveals = {};
  s.owesGive = {};
  for (const p of s.players) {
    s.hands[p] = s.deck.splice(-s.config.handSize);
    s.reveals[p] = null;
    s.owesGive[p] = null;
  }
  s.discard = [s.deck.pop()!];
  s.matchOpen = true;
  s.phase = "peek";
  s.peeked = [];
  s.caller = null;
  s.turn = (s.round - 1) % s.players.length;
  s.stage = { kind: "start" };
}

/** Begin the turn of s.turn, handling auto-Kazoo / skips / end of the call lap. */
function startTurn(s: KazooState) {
  for (let guard = 0; guard <= s.players.length; guard++) {
    const p = current(s);
    if (p === s.caller) {
      s.phase = "lastCall";
      s.stage = { kind: "start" };
      return;
    }
    if (cardCount(s, p) === 0) {
      // No cards when your turn comes = default Kazoo (or nothing left to do in the final lap).
      if (!s.caller) {
        s.caller = p;
        emit(s, { k: "kazoo", p, auto: true });
      }
      s.turn = (s.turn + 1) % s.players.length;
      continue;
    }
    s.stage = { kind: "start" };
    return;
  }
}

function endTurn(s: KazooState) {
  s.turn = (s.turn + 1) % s.players.length;
  startTurn(s);
}

function scoreRound(s: KazooState) {
  const caller = s.caller!;
  const hands: Record<PlayerId, Card[]> = {};
  const handScores: Record<PlayerId, number> = {};
  for (const p of s.players) {
    hands[p] = s.hands[p]!.filter((c): c is Card => !!c);
    handScores[p] = hands[p]!.reduce((t, c) => t + cardPoints(c), 0);
  }
  const c = handScores[caller]!;
  const callerWon = s.players.every((p) => p === caller || handScores[p]! > c);
  const points: Record<PlayerId, number> = {};
  for (const p of s.players) {
    points[p] = p === caller ? (callerWon ? 0 : s.config.callerPenalty) : handScores[p]! - c;
    s.totals[p]! += points[p]!;
  }
  s.lastRound = { round: s.round, caller, callerWon, hands, handScores, points };
  emit(s, { k: "roundEnd" });
  s.phase = s.round >= s.config.rounds ? "gameOver" : "roundOver";
}

// ───────────────────────────── Definition ─────────────────────────────

export const Kazoo: GameDefinition<KazooState, KazooAction, KazooView, KazooConfig> = {
  id: "kazoo",
  name: "Kazoo",
  minPlayers: 2,
  maxPlayers: 8,
  defaultConfig: {
    decks: 1,
    handSize: 4,
    peekCount: 2,
    rounds: 5,
    callerPenalty: 25,
    lastCallMs: 3000,
  },

  setup({ players, config, rng }) {
    const s: KazooState = {
      config: { ...config },
      players: [...players],
      totals: Object.fromEntries(players.map((p) => [p, 0])),
      round: 1,
      phase: "peek",
      hands: {},
      deck: [],
      discard: [],
      turn: 0,
      stage: { kind: "start" },
      caller: null,
      matchOpen: true,
      peeked: [],
      reveals: {},
      owesGive: {},
      events: [],
      seq: 0,
      lastRound: null,
    };
    dealRound(s, rng);
    return s;
  },

  activePlayers(s) {
    switch (s.phase) {
      case "peek":
        return s.players.filter((p) => !s.peeked.includes(p));
      case "play":
        return [current(s)];
      case "roundOver":
        return [...s.players];
      default:
        return [];
    }
  },

  timer(s) {
    return s.phase === "lastCall" ? { action: { type: "endRound" }, delayMs: s.config.lastCallMs } : null;
  },

  validate(s, p, a) {
    if (p === SYSTEM) {
      return a.type === "endRound" && s.phase === "lastCall" ? null : "Not allowed";
    }
    if (!s.players.includes(p)) return "Not in this game";
    if (a.type === "ackReveal") return null;
    if (a.type === "endRound") return "Not allowed";

    switch (s.phase) {
      case "gameOver":
        return "Game is over";
      case "roundOver":
        return a.type === "nextRound" ? null : "Round is over";
      case "peek": {
        if (a.type !== "peekInitial") return "Look at your starting cards first";
        if (s.peeked.includes(p)) return "Already looked";
        const need = Math.min(s.config.peekCount, cardCount(s, p));
        if (!Array.isArray(a.slots) || a.slots.length !== need) return `Pick ${need} cards`;
        if (new Set(a.slots).size !== need) return "Pick different cards";
        if (!a.slots.every((i) => hasCard(s, p, i))) return "Invalid card";
        return null;
      }
    }

    // phase is "play" or "lastCall"
    const owes = s.owesGive[p];
    if (owes) return a.type === "give" ? (hasCard(s, p, a.slot) ? null : "Invalid card") : "Give a card first";
    if (a.type === "give") return "You don't owe a card";

    if (a.type === "match") {
      if (!s.players.includes(a.target)) return "Unknown player";
      if (s.discard.length === 0) return "Nothing to match";
      if (!s.matchOpen) return "Too late — matching closed when the next turn started";
      if (!hasCard(s, a.target, a.slot)) return "No card there";
      return null;
    }

    if (s.phase !== "play") return "Round is ending";
    if (p !== current(s)) return "Not your turn";
    const st = s.stage;

    switch (st.kind) {
      case "start":
        if (a.type === "drawDeck") return canDraw(s) ? null : "Deck is empty";
        if (a.type === "takeDiscard") {
          if (s.discard.length === 0) return "No face-up card";
          return hasCard(s, p, a.slot) ? null : "Pick one of your cards to replace";
        }
        if (a.type === "callKazoo") return s.caller ? "Kazoo already called" : null;
        return "Draw, take the face-up card, or call Kazoo";
      case "holding":
        if (a.type === "playDrawn") return null;
        if (a.type === "replace") return hasCard(s, p, a.slot) ? null : "Pick one of your cards";
        return "Replace one of your cards or play the drawn card";
      case "power": {
        if (a.type === "skipPower") return null;
        const step = st.steps[0];
        if (step === "peekOwn" && a.type === "peekOwn") return hasCard(s, p, a.slot) ? null : "Pick one of your cards";
        if (step === "peekOther" && a.type === "peekOther") {
          if (a.target === p || !s.players.includes(a.target)) return "Pick an opponent's card";
          return hasCard(s, a.target, a.slot) ? null : "No card there";
        }
        if (step === "swap" && a.type === "swap") {
          if (a.target === p || !s.players.includes(a.target)) return "Pick an opponent's card";
          if (!hasCard(s, p, a.slot) || !hasCard(s, a.target, a.targetSlot)) return "Invalid cards";
          return null;
        }
        return `Use your power (${step}) or skip`;
      }
    }
  },

  apply(input, p, a, rng) {
    const s = structuredClone(input);

    switch (a.type) {
      case "ackReveal":
        s.reveals[p] = null;
        break;

      case "peekInitial":
        reveal(s, p, a.slots.map((slot) => ({ owner: p, slot, card: s.hands[p]![slot]! })));
        s.peeked.push(p);
        if (s.peeked.length === s.players.length) {
          s.phase = "play";
          startTurn(s);
        }
        break;

      case "drawDeck":
        s.matchOpen = false;
        s.stage = { kind: "holding", card: draw(s, rng)! };
        emit(s, { k: "draw", p });
        break;

      case "takeDiscard": {
        const took = s.discard.pop()!;
        const discarded = s.hands[p]![a.slot]!;
        s.hands[p]![a.slot] = took;
        s.discard.push(discarded);
        s.matchOpen = true;
        emit(s, { k: "takeDiscard", p, slot: a.slot, took, discarded });
        endTurn(s);
        break;
      }

      case "replace": {
        const held = (s.stage as Extract<Stage, { kind: "holding" }>).card;
        const discarded = s.hands[p]![a.slot]!;
        s.hands[p]![a.slot] = held;
        s.discard.push(discarded);
        s.matchOpen = true;
        emit(s, { k: "replace", p, slot: a.slot, discarded });
        endTurn(s);
        break;
      }

      case "playDrawn": {
        const card = (s.stage as Extract<Stage, { kind: "holding" }>).card;
        s.discard.push(card);
        s.matchOpen = true;
        emit(s, { k: "play", p, card });
        const steps = POWERS[card.rank];
        if (steps) s.stage = { kind: "power", card, steps: [...steps] };
        else endTurn(s);
        break;
      }

      case "peekOwn":
      case "peekOther":
      case "swap":
      case "skipPower": {
        const st = s.stage as Extract<Stage, { kind: "power" }>;
        const step = st.steps.shift()!;
        if (a.type === "peekOwn") {
          reveal(s, p, [{ owner: p, slot: a.slot, card: s.hands[p]![a.slot]! }]);
          emit(s, { k: "peekOwn", p, slot: a.slot });
        } else if (a.type === "peekOther") {
          reveal(s, p, [{ owner: a.target, slot: a.slot, card: s.hands[a.target]![a.slot]! }]);
          emit(s, { k: "peekOther", p, target: a.target, slot: a.slot });
        } else if (a.type === "swap") {
          const mine = s.hands[p]![a.slot]!;
          s.hands[p]![a.slot] = s.hands[a.target]![a.targetSlot]!;
          s.hands[a.target]![a.targetSlot] = mine;
          emit(s, { k: "swap", p, slot: a.slot, target: a.target, targetSlot: a.targetSlot });
        } else {
          emit(s, { k: "skip", p, step });
        }
        if (st.steps.length === 0) endTurn(s);
        break;
      }

      case "callKazoo":
        s.caller = p;
        s.matchOpen = false;
        emit(s, { k: "kazoo", p, auto: false });
        endTurn(s);
        break;

      case "match": {
        const top = s.discard[s.discard.length - 1]!;
        const card = s.hands[a.target]![a.slot]!;
        const ok = card.rank === top.rank;
        emit(s, { k: "match", p, target: a.target, slot: a.slot, card, ok });
        if (ok) {
          s.hands[a.target]![a.slot] = null;
          s.discard.push(card);
          if (a.target !== p && cardCount(s, p) > 0) s.owesGive[p] = { to: a.target, toSlot: a.slot };
        } else {
          const penalty = draw(s, rng);
          if (penalty) {
            s.hands[p]!.push(penalty);
            emit(s, { k: "penalty", p, slot: s.hands[p]!.length - 1 });
          }
        }
        break;
      }

      case "give": {
        const { to, toSlot } = s.owesGive[p]!;
        const card = s.hands[p]![a.slot]!;
        s.hands[p]![a.slot] = null;
        let dest = toSlot;
        if (s.hands[to]![toSlot]) dest = s.hands[to]!.push(card) - 1;
        else s.hands[to]![toSlot] = card;
        s.owesGive[p] = null;
        emit(s, { k: "give", p, to, slot: a.slot, toSlot: dest });
        break;
      }

      case "endRound":
        scoreRound(s);
        break;

      case "nextRound":
        s.round += 1;
        dealRound(s, rng);
        break;
    }
    return s;
  },

  outcome(s): Outcome | null {
    if (s.phase !== "gameOver") return null;
    const best = Math.min(...s.players.map((p) => s.totals[p]!));
    return {
      kind: "win",
      winners: s.players.filter((p) => s.totals[p] === best),
      reason: `Lowest total (${best})`,
    };
  },

  view(s, you) {
    const st = s.stage;
    const mine = you && s.players.includes(you) ? you : null;
    const isCurrent = mine !== null && s.phase === "play" && current(s) === mine;
    return {
      you: mine,
      players: s.players,
      config: s.config,
      round: s.round,
      phase: s.phase,
      totals: s.totals,
      currentPlayer: s.phase === "play" ? current(s) : null,
      stage:
        st.kind === "power"
          ? { kind: "power", powerRank: st.card.rank, step: st.steps[0] }
          : { kind: st.kind },
      hands: Object.fromEntries(s.players.map((p) => [p, s.hands[p]!.map(Boolean)])),
      discardTop: s.discard[s.discard.length - 1] ?? null,
      discardCount: s.discard.length,
      deckCount: s.deck.length,
      caller: s.caller,
      matchOpen: s.matchOpen,
      peeked: s.peeked,
      owing: s.players.filter((p) => s.owesGive[p]),
      held: isCurrent && st.kind === "holding" ? st.card : null,
      reveal: mine ? (s.reveals[mine] ?? null) : null,
      owesGive: mine ? (s.owesGive[mine] ?? null) : null,
      events: s.events,
      lastRound: s.phase === "roundOver" || s.phase === "gameOver" ? s.lastRound : null,
    };
  },

  /** Every legal action for `player` (used by bots and the fuzz test). Excludes ackReveal. */
  legalActions(s, p) {
    const out: KazooAction[] = [];
    const slotsOf = (q: PlayerId) => s.hands[q]!.flatMap((c, i) => (c ? [i] : []));
    const ok = (a: KazooAction) => Kazoo.validate(s, p, a) === null && out.push(a);
    const others = s.players.filter((q) => q !== p);

    if (s.phase === "peek") {
      ok({ type: "peekInitial", slots: slotsOf(p).slice(0, s.config.peekCount) });
      return out;
    }
    ok({ type: "nextRound" });
    for (const i of slotsOf(p)) {
      ok({ type: "give", slot: i });
      ok({ type: "takeDiscard", slot: i });
      ok({ type: "replace", slot: i });
      ok({ type: "peekOwn", slot: i });
      for (const q of others) for (const j of slotsOf(q)) ok({ type: "swap", slot: i, target: q, targetSlot: j });
    }
    for (const q of others) for (const j of slotsOf(q)) ok({ type: "peekOther", target: q, slot: j });
    for (const q of s.players) for (const j of slotsOf(q)) ok({ type: "match", target: q, slot: j });
    for (const t of ["drawDeck", "playDrawn", "skipPower", "callKazoo"] as const) ok({ type: t });
    return out;
  },
};
