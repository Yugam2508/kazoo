import { describe, expect, it } from "vitest";
import {
  Kazoo,
  Match,
  Rng,
  cardPoints,
  type Card,
  type KazooAction,
  type KazooState,
  type KazooView,
  type KazooConfig,
} from "../src/index.js";

type M = Match<KazooState, KazooAction, KazooView, KazooConfig>;

const c = (rank: number, suit: Card["suit"] = "S", id = rank * 10 + "SHDC".indexOf(suit)): Card => ({
  id: 1000 + id,
  rank,
  suit,
});

/** New 3-player match, past the peek phase. */
function started(players = ["a", "b", "c"], config?: Partial<KazooConfig>): M {
  const m = new Match(Kazoo, players, "seed", { ...Kazoo.defaultConfig, ...config });
  for (const p of players) ok(m, p, { type: "peekInitial", slots: [0, 1] });
  for (const p of players) ok(m, p, { type: "ackReveal" });
  return m;
}
function ok(m: M, p: string, a: KazooAction) {
  const r = m.dispatch(p, a);
  if (!r.ok) throw new Error(`${p} ${JSON.stringify(a)}: ${r.error}`);
}
function bad(m: M, p: string, a: KazooAction) {
  expect(m.dispatch(p, a).ok).toBe(false);
}
/** Overwrite hidden state for a precise scenario (tests only). */
function rig(m: M, f: (s: KazooState) => void) {
  f(m.state as KazooState);
}
const totalCards = (s: KazooState) =>
  s.deck.length +
  s.discard.length +
  Object.values(s.hands).reduce((t, h) => t + h.filter(Boolean).length, 0) +
  (s.stage.kind === "holding" ? 1 : 0);

describe("cards", () => {
  it("scores ranks, red kings 0, black kings 13", () => {
    expect(cardPoints(c(1))).toBe(1);
    expect(cardPoints(c(11))).toBe(11);
    expect(cardPoints(c(12))).toBe(12);
    expect(cardPoints(c(13, "H"))).toBe(0);
    expect(cardPoints(c(13, "D"))).toBe(0);
    expect(cardPoints(c(13, "S"))).toBe(13);
    expect(cardPoints(c(13, "C"))).toBe(13);
  });
  it("Rng is deterministic", () => {
    expect(Rng.fromSeed("x").next()).toBe(Rng.fromSeed("x").next());
  });
});

describe("setup & peek", () => {
  it("deals 4 each, 1 face up, and only reveals chosen cards to their owner", () => {
    const m = new Match(Kazoo, ["a", "b"], "s");
    expect(m.state.hands.a).toHaveLength(4);
    expect(m.state.discard).toHaveLength(1);
    expect(m.state.deck).toHaveLength(52 - 8 - 1);
    bad(m, "a", { type: "drawDeck" });
    bad(m, "a", { type: "peekInitial", slots: [0, 0] });
    bad(m, "a", { type: "peekInitial", slots: [0] });
    ok(m, "a", { type: "peekInitial", slots: [1, 3] });
    bad(m, "a", { type: "peekInitial", slots: [0, 2] });
    const v = m.viewFor("a");
    expect(v.reveal!.items.map((i) => i.slot)).toEqual([1, 3]);
    expect(m.viewFor("b").reveal).toBeNull();
    expect(m.state.phase).toBe("peek");
    ok(m, "b", { type: "peekInitial", slots: [0, 1] });
    expect(m.state.phase).toBe("play");
    ok(m, "a", { type: "ackReveal" });
    expect(m.viewFor("a").reveal).toBeNull();
  });

  it("never leaks hidden cards in views", () => {
    const m = started();
    const json = JSON.stringify(m.viewFor("b"));
    for (const card of m.state.hands.a!) expect(json).not.toContain(`"id":${card!.id},`);
  });

  it("uses multiple decks when configured", () => {
    const m = new Match(Kazoo, ["a", "b"], "s", { ...Kazoo.defaultConfig, decks: 2 });
    expect(totalCards(m.state)).toBe(104);
  });
});

describe("turn actions", () => {
  it("draw then replace: old card goes face up, turn passes", () => {
    const m = started();
    bad(m, "b", { type: "drawDeck" });
    const topDeck = m.state.deck.at(-1)!;
    ok(m, "a", { type: "drawDeck" });
    expect(m.viewFor("a").held).toEqual(topDeck);
    expect(m.viewFor("b").held).toBeNull();
    const old = m.state.hands.a![2]!;
    ok(m, "a", { type: "replace", slot: 2 });
    expect(m.state.hands.a![2]).toEqual(topDeck);
    expect(m.state.discard.at(-1)).toEqual(old);
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });

  it("take the face-up card into a slot", () => {
    const m = started();
    const up = m.state.discard.at(-1)!;
    const old = m.state.hands.a![0]!;
    ok(m, "a", { type: "takeDiscard", slot: 0 });
    expect(m.state.hands.a![0]).toEqual(up);
    expect(m.state.discard.at(-1)).toEqual(old);
  });

  it("playing a non-power card ends the turn", () => {
    const m = started();
    rig(m, (s) => s.deck.push(c(5)));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" });
    expect(m.state.discard.at(-1)!.rank).toBe(5);
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });

  it.each([7, 8])("%i lets you look at one of your own cards", (rank) => {
    const m = started();
    rig(m, (s) => s.deck.push(c(rank)));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" });
    bad(m, "a", { type: "peekOther", target: "b", slot: 0 });
    ok(m, "a", { type: "peekOwn", slot: 3 });
    expect(m.viewFor("a").reveal!.items[0]).toMatchObject({ owner: "a", slot: 3, card: m.state.hands.a![3] });
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });

  it.each([9, 10])("%i lets you look at an opponent's card", (rank) => {
    const m = started();
    rig(m, (s) => s.deck.push(c(rank)));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" });
    bad(m, "a", { type: "peekOther", target: "a", slot: 0 });
    ok(m, "a", { type: "peekOther", target: "c", slot: 1 });
    expect(m.viewFor("a").reveal!.items[0]!.card).toEqual(m.state.hands.c![1]);
    expect(m.viewFor("c").reveal).not.toEqual(m.viewFor("a").reveal);
  });

  it("jack swaps blind, and is optional", () => {
    const m = started();
    rig(m, (s) => s.deck.push(c(11), c(11, "H")));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" });
    const [mine, theirs] = [m.state.hands.a![0], m.state.hands.b![2]];
    ok(m, "a", { type: "swap", slot: 0, target: "b", targetSlot: 2 });
    expect(m.state.hands.a![0]).toEqual(theirs);
    expect(m.state.hands.b![2]).toEqual(mine);
    expect(m.viewFor("a").reveal).toBeNull(); // nobody sees the swapped cards
    ok(m, "b", { type: "drawDeck" });
    ok(m, "b", { type: "playDrawn" });
    ok(m, "b", { type: "skipPower" });
    expect(m.viewFor("a").currentPlayer).toBe("c");
  });

  it("queen = look own, look opponent, then swap any cards (each skippable)", () => {
    const m = started();
    rig(m, (s) => s.deck.push(c(12)));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" });
    expect(m.viewFor("b").stage).toEqual({ kind: "power", powerRank: 12, step: "peekOwn" });
    ok(m, "a", { type: "peekOwn", slot: 0 });
    ok(m, "a", { type: "skipPower" }); // skip looking at an opponent
    bad(m, "a", { type: "peekOwn", slot: 1 });
    ok(m, "a", { type: "swap", slot: 3, target: "c", targetSlot: 1 });
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });

  it("powers do NOT trigger when a power card is replaced out or taken", () => {
    const m = started();
    rig(m, (s) => (s.hands.a![0] = c(11)));
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "replace", slot: 0 });
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });
});

describe("matching", () => {
  it("match your own card: it leaves your hand, out of turn is fine", () => {
    const m = started();
    rig(m, (s) => {
      s.discard.push(c(6, "H"));
      s.hands.c![1] = c(6, "S");
    });
    ok(m, "c", { type: "match", target: "c", slot: 1 });
    expect(m.state.hands.c![1]).toBeNull();
    expect(m.state.discard.at(-1)).toEqual(c(6, "S"));
    expect(m.viewFor("a").hands.c).toEqual([true, false, true, true]);
  });

  it("several cards of the same rank can be stacked, from several players", () => {
    const m = started();
    rig(m, (s) => {
      s.discard.push(c(6, "H"));
      s.hands.b![0] = c(6, "S");
      s.hands.b![3] = c(6, "C");
      s.hands.c![2] = c(6, "D");
    });
    ok(m, "b", { type: "match", target: "b", slot: 0 });
    ok(m, "b", { type: "match", target: "b", slot: 3 });
    ok(m, "a", { type: "match", target: "c", slot: 2 }); // a knows c's card
    expect(m.state.discard.slice(-4).map((x) => x.rank)).toEqual([6, 6, 6, 6]);
  });

  it("red and black kings match each other", () => {
    const m = started();
    rig(m, (s) => {
      s.discard.push(c(13, "S"));
      s.hands.b![0] = c(13, "H");
    });
    ok(m, "b", { type: "match", target: "b", slot: 0 });
  });

  it("matching an opponent's card: you must give them one of yours, blind", () => {
    const m = started();
    rig(m, (s) => {
      s.discard.push(c(4, "H"));
      s.hands.b![1] = c(4, "S");
    });
    ok(m, "a", { type: "match", target: "b", slot: 1 });
    expect(m.viewFor("a").owesGive).toEqual({ to: "b", toSlot: 1 });
    expect(m.viewFor("c").owing).toEqual(["a"]);
    bad(m, "a", { type: "drawDeck" }); // must give first
    const given = m.state.hands.a![3];
    ok(m, "a", { type: "give", slot: 3 });
    expect(m.state.hands.b![1]).toEqual(given);
    expect(m.state.hands.a![3]).toBeNull();
    expect(m.viewFor("b").reveal).toBeNull();
  });

  it("wrong match: card stays, matcher draws a penalty card face down", () => {
    const m = started();
    rig(m, (s) => {
      s.discard.push(c(4, "H"));
      s.hands.b![1] = c(9, "S");
    });
    const before = m.state.hands.c!.length;
    ok(m, "c", { type: "match", target: "b", slot: 1 });
    expect(m.state.hands.b![1]).toEqual(c(9, "S"));
    expect(m.state.hands.c).toHaveLength(before + 1);
    expect(m.viewFor("c").reveal).toBeNull(); // penalty card is not looked at
    const ev = m.state.events.filter((e) => e.k === "match").at(-1)!;
    expect(ev).toMatchObject({ ok: false, card: c(9, "S") }); // everyone saw it
  });
});

describe("Kazoo & scoring", () => {
  function setHands(m: M, hands: Record<string, Card[]>) {
    rig(m, (s) => {
      for (const [p, h] of Object.entries(hands)) s.hands[p] = h;
    });
  }

  it("caller wins: caller 0, others get the difference", () => {
    const m = started();
    setHands(m, { a: [c(1), c(13, "H")], b: [c(5), c(5, "H")], c: [c(12), c(1, "H")] });
    ok(m, "a", { type: "callKazoo" });
    bad(m, "a", { type: "drawDeck" });
    for (const p of ["b", "c"]) {
      ok(m, p, { type: "drawDeck" });
      ok(m, p, { type: "playDrawn" });
      if (m.state.stage.kind === "power") ok(m, p, { type: "skipPower" });
    }
    expect(m.state.phase).toBe("lastCall");
    expect(m.timer).toEqual({ action: { type: "endRound" }, delayMs: 3000 });
    bad(m, "a", { type: "endRound" });
    ok(m, "__system__", { type: "endRound" });
    expect(m.state.lastRound).toMatchObject({ callerWon: true, points: { a: 0, b: 9, c: 12 } });
    expect(m.state.totals).toEqual({ a: 0, b: 9, c: 12 });
    expect(m.state.phase).toBe("roundOver");
  });

  it("caller tied or beaten: caller +25, others still get the difference (can be negative)", () => {
    const m = started();
    setHands(m, { a: [c(3)], b: [c(1)], c: [c(3, "H")] });
    ok(m, "a", { type: "callKazoo" });
    rig(m, (s) => s.deck.push(c(2), c(2, "D")));
    for (const p of ["b", "c"]) {
      ok(m, p, { type: "drawDeck" });
      ok(m, p, { type: "playDrawn" });
    }
    ok(m, "__system__", { type: "endRound" });
    expect(m.state.lastRound).toMatchObject({ callerWon: false, points: { a: 25, b: -2, c: 0 } });
  });

  it("caller's cards are NOT locked: caller can still match, others can match and swap them", () => {
    const m = started();
    rig(m, (s) => {
      s.hands.a![0] = c(4, "S");
      s.hands.a![1] = c(4, "C");
    });
    ok(m, "a", { type: "callKazoo" });
    rig(m, (s) => s.deck.push(c(4, "D")));
    ok(m, "b", { type: "drawDeck" });
    ok(m, "b", { type: "playDrawn" }); // 4 on the pile
    ok(m, "a", { type: "match", target: "a", slot: 0 }); // caller matches own
    ok(m, "b", { type: "match", target: "a", slot: 1 }); // opponent matches caller's
    ok(m, "b", { type: "give", slot: 0 });
    rig(m, (s) => s.deck.push(c(11)));
    ok(m, "c", { type: "drawDeck" });
    ok(m, "c", { type: "playDrawn" });
    ok(m, "c", { type: "swap", slot: 1, target: "a", targetSlot: 2 }); // swap with caller
  });

  it("matching stays open until the next player starts their turn", () => {
    const m = started();
    rig(m, (s) => {
      s.deck.push(c(5, "D"));
      s.hands.c![0] = c(5, "S");
      s.hands.c![1] = c(5, "C");
    });
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "playDrawn" }); // 5 played, b's turn now
    expect(m.viewFor("c").matchOpen).toBe(true);
    ok(m, "c", { type: "match", target: "c", slot: 0 }); // still open during b's turn, before b acts
    ok(m, "b", { type: "drawDeck" }); // b starts their turn → closed
    expect(m.viewFor("c").matchOpen).toBe(false);
    bad(m, "c", { type: "match", target: "c", slot: 1 });
    ok(m, "b", { type: "replace", slot: 0 }); // new card on the pile → open again
    expect(m.viewFor("c").matchOpen).toBe(true);
  });

  it("taking the face-up card reopens matching on the card thrown out", () => {
    const m = started();
    rig(m, (s) => (s.hands.a![0] = c(9, "S")));
    ok(m, "a", { type: "takeDiscard", slot: 0 });
    expect(m.state.discard.at(-1)).toEqual(c(9, "S"));
    expect(m.state.matchOpen).toBe(true);
  });

  it("calling Kazoo closes the current matching window", () => {
    const m = started();
    ok(m, "a", { type: "callKazoo" });
    bad(m, "b", { type: "match", target: "b", slot: 0 });
  });

  it("no cards when your turn comes = automatic Kazoo", () => {
    const m = started();
    setHands(m, { b: [null as unknown as Card] });
    ok(m, "a", { type: "drawDeck" });
    ok(m, "a", { type: "replace", slot: 0 });
    expect(m.state.caller).toBe("b");
    expect(m.state.events.at(-1)).toMatchObject({ k: "kazoo", p: "b", auto: true });
    expect(m.viewFor("a").currentPlayer).toBe("c");
  });

  it("matches still allowed in the last-call window", () => {
    const m = started(["a", "b"]);
    ok(m, "a", { type: "callKazoo" });
    rig(m, (s) => s.deck.push(c(8)));
    ok(m, "b", { type: "drawDeck" });
    ok(m, "b", { type: "playDrawn" });
    ok(m, "b", { type: "skipPower" });
    rig(m, (s) => (s.hands.b![0] = c(8, "H")));
    ok(m, "b", { type: "match", target: "b", slot: 0 });
  });

  it("game ends after the chosen number of rounds; lowest total wins", () => {
    const m = started(["a", "b"], { rounds: 1 });
    setHands(m, { a: [c(1)], b: [c(12)] });
    ok(m, "a", { type: "callKazoo" });
    ok(m, "b", { type: "drawDeck" });
    ok(m, "b", { type: "replace", slot: 0 });
    rig(m, (s) => (s.hands.b = [c(12)]));
    ok(m, "__system__", { type: "endRound" });
    expect(m.state.phase).toBe("gameOver");
    expect(m.outcome).toMatchObject({ kind: "win", winners: ["a"] });
  });

  it("next round deals fresh cards and rotates the starting player", () => {
    const m = started(["a", "b"]);
    ok(m, "a", { type: "callKazoo" });
    ok(m, "b", { type: "drawDeck" });
    ok(m, "b", { type: "replace", slot: 0 });
    ok(m, "__system__", { type: "endRound" });
    ok(m, "b", { type: "nextRound" });
    expect(m.state.round).toBe(2);
    expect(m.state.phase).toBe("peek");
    expect(totalCards(m.state)).toBe(52);
    ok(m, "a", { type: "peekInitial", slots: [0, 1] });
    ok(m, "b", { type: "peekInitial", slots: [0, 1] });
    expect(m.viewFor("a").currentPlayer).toBe("b");
  });
});

describe("deck", () => {
  it("reshuffles the used pile, leaving its top card, when the deck runs out", () => {
    const m = started(["a", "b"]);
    rig(m, (s) => {
      s.discard.push(...s.deck.splice(0));
    });
    const top = m.state.discard.at(-1);
    ok(m, "a", { type: "drawDeck" });
    expect(m.state.discard).toEqual([top]);
    expect(m.state.events.some((e) => e.k === "reshuffle")).toBe(true);
    expect(totalCards(m.state)).toBe(52);
  });
});

describe("snapshots", () => {
  it("a match saved to JSON and restored every move plays out identically", () => {
    for (let g = 0; g < 10; g++) {
      const rng = Rng.fromSeed(`snap-${g}`);
      const players = ["a", "b", "c"];
      const cfg = { ...Kazoo.defaultConfig, rounds: 2 };
      const live = new Match(Kazoo, players, `s${g}`, cfg);
      let saved = JSON.stringify(live.toSnapshot());
      for (let step = 0; step < 4000 && !live.outcome; step++) {
        const restored = Match.restore(Kazoo, JSON.parse(saved));
        if (live.timer && rng.next() < 0.3) {
          expect(live.dispatchSystem(live.timer.action).ok).toBe(true);
          expect(restored.dispatchSystem(restored.timer!.action).ok).toBe(true);
        } else {
          const p = rng.pick(players);
          const acts = Kazoo.legalActions!(live.state, p);
          if (!acts.length) continue;
          const a = rng.pick(acts);
          expect(live.dispatch(p, a).ok).toBe(true);
          expect(restored.dispatch(p, a).ok).toBe(true);
        }
        expect(restored.state).toEqual(live.state);
        expect(restored.seq).toBe(live.seq);
        saved = JSON.stringify(restored.toSnapshot());
      }
    }
  });
});

describe("fuzz: random full games", () => {
  it("conserves cards, never crashes, always terminates, and replays exactly", () => {
    for (let g = 0; g < 60; g++) {
      const rng = Rng.fromSeed(`fuzz-${g}`);
      const n = rng.int(2, 6);
      const players = Array.from({ length: n }, (_, i) => `p${i}`);
      const decks = rng.int(1, 2);
      const m = new Match(Kazoo, players, `g${g}`, { ...Kazoo.defaultConfig, decks, rounds: rng.int(1, 4) });
      let steps = 0;
      while (!m.outcome) {
        if (++steps > 20_000) throw new Error(`game ${g} did not finish`);
        if (m.timer && rng.next() < 0.3) {
          ok(m, "__system__", m.timer.action);
          continue;
        }
        const p = rng.pick(players);
        const acts = Kazoo.legalActions!(m.state, p);
        if (!acts.length) continue;
        // Bias toward ending rounds so games finish; matches are random guesses.
        const kazoo = acts.find((a) => a.type === "callKazoo");
        const a = kazoo && rng.next() < 0.05 ? kazoo : rng.pick(acts);
        ok(m, p, a);
        expect(totalCards(m.state)).toBe(52 * decks);
      }
      const r = Match.replay(Kazoo, m.toRecord());
      expect(r.state).toEqual(m.state);
    }
  });
});
