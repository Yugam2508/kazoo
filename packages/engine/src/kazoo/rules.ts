/**
 * KAZOO RULES — PLACEHOLDER
 *
 * This is a stand-in so the whole pipeline (engine → server → every client)
 * runs end-to-end. It deliberately exercises the things real rules usually
 * need: a shuffled deck (randomness), private hands (hidden info), turns,
 * and a win condition. It will be replaced wholesale with the real rules.
 *
 * Placeholder game: deal N cards to each player; on your turn play one card
 * face-up; when all hands are empty, highest total wins.
 */
import type { GameDefinition, Outcome, PlayerId } from "../core/types.js";

export interface Card {
  id: number;
  value: number;
}

export interface KazooConfig {
  handSize: number;
}

export interface KazooState {
  players: PlayerId[];
  turn: number; // index into players
  hands: Record<PlayerId, Card[]>;
  played: Record<PlayerId, Card[]>;
  deck: Card[];
}

export type KazooAction = { type: "play"; cardId: number };

export interface KazooView {
  players: PlayerId[];
  currentPlayer: PlayerId | null;
  you: PlayerId | null;
  yourHand: Card[];
  handCounts: Record<PlayerId, number>;
  played: Record<PlayerId, Card[]>;
  scores: Record<PlayerId, number>;
  deckCount: number;
}

const score = (cards: Card[]) => cards.reduce((t, c) => t + c.value, 0);

export const Kazoo: GameDefinition<KazooState, KazooAction, KazooView, KazooConfig> = {
  id: "kazoo",
  name: "Kazoo",
  minPlayers: 2,
  maxPlayers: 6,
  defaultConfig: { handSize: 5 },

  setup({ players, config, rng }) {
    const fresh: Card[] = [];
    for (let i = 0; i < 60; i++) fresh.push({ id: i, value: (i % 10) + 1 });
    const deck = rng.shuffle(fresh);
    const hands: Record<PlayerId, Card[]> = {};
    const played: Record<PlayerId, Card[]> = {};
    for (const p of players) {
      hands[p] = deck.splice(0, config.handSize);
      played[p] = [];
    }
    return { players: [...players], turn: 0, hands, played, deck };
  },

  activePlayers(s) {
    return [s.players[s.turn]!];
  },

  validate(s, player, action) {
    if (action.type !== "play") return "Unknown action";
    if (!s.hands[player]?.some((c) => c.id === action.cardId)) return "You don't have that card";
    return null;
  },

  apply(s, player, action) {
    const hand = s.hands[player]!;
    const card = hand.find((c) => c.id === action.cardId)!;
    return {
      ...s,
      hands: { ...s.hands, [player]: hand.filter((c) => c.id !== card.id) },
      played: { ...s.played, [player]: [...s.played[player]!, card] },
      turn: (s.turn + 1) % s.players.length,
    };
  },

  outcome(s): Outcome | null {
    if (s.players.some((p) => s.hands[p]!.length > 0)) return null;
    const scores = s.players.map((p) => score(s.played[p]!));
    const best = Math.max(...scores);
    const winners = s.players.filter((_, i) => scores[i] === best);
    return winners.length === s.players.length
      ? { kind: "draw" }
      : { kind: "win", winners, reason: `Highest total (${best})` };
  },

  view(s, you) {
    const handCounts: Record<PlayerId, number> = {};
    const scores: Record<PlayerId, number> = {};
    for (const p of s.players) {
      handCounts[p] = s.hands[p]!.length;
      scores[p] = score(s.played[p]!);
    }
    const over = s.players.every((p) => s.hands[p]!.length === 0);
    return {
      players: s.players,
      currentPlayer: over ? null : s.players[s.turn]!,
      you,
      yourHand: you ? (s.hands[you] ?? []) : [],
      handCounts,
      played: s.played,
      scores,
      deckCount: s.deck.length,
    };
  },

  legalActions(s, player) {
    if (s.players[s.turn] !== player) return [];
    return s.hands[player]!.map((c) => ({ type: "play" as const, cardId: c.id }));
  },
};
