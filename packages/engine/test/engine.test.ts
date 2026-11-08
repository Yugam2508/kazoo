import { describe, expect, it } from "vitest";
import { Kazoo, Match, Rng } from "../src/index.js";

const playOut = (m: Match<any, any, any, any>) => {
  while (!m.outcome) {
    const p = m.activePlayers[0]!;
    const moves = Kazoo.legalActions!(m.state, p);
    const r = m.dispatch(p, moves[0]!);
    expect(r.ok).toBe(true);
  }
};

describe("Rng", () => {
  it("is deterministic per seed", () => {
    const a = Rng.fromSeed("abc");
    const b = Rng.fromSeed("abc");
    expect([a.next(), a.next(), a.int(1, 6)]).toEqual([b.next(), b.next(), b.int(1, 6)]);
    expect(Rng.fromSeed("abc").next()).not.toEqual(Rng.fromSeed("abd").next());
  });
});

describe("Match", () => {
  it("rejects out-of-turn and illegal moves", () => {
    const m = new Match(Kazoo, ["a", "b"], "seed");
    expect(m.dispatch("b", { type: "play", cardId: m.state.hands.b![0]!.id }).ok).toBe(false);
    expect(m.dispatch("a", { type: "play", cardId: -1 }).ok).toBe(false);
    expect(m.dispatch("z", { type: "play", cardId: 0 }).ok).toBe(false);
  });

  it("plays to completion and replays identically", () => {
    const m = new Match(Kazoo, ["a", "b", "c"], "seed-42");
    playOut(m);
    expect(m.outcome).not.toBeNull();
    const r = Match.replay(Kazoo, m.toRecord());
    expect(r.state).toEqual(m.state);
    expect(r.outcome).toEqual(m.outcome);
    expect(m.dispatch("a", { type: "play", cardId: 0 }).ok).toBe(false);
  });

  it("hides other players' hands in views", () => {
    const m = new Match(Kazoo, ["a", "b"], "seed");
    const v = m.viewFor("a");
    expect(v.yourHand).toEqual(m.state.hands.a);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(m.state.hands.b));
    expect(m.viewFor(null).yourHand).toEqual([]);
  });

  it("enforces player counts", () => {
    expect(() => new Match(Kazoo, ["solo"], "s")).toThrow();
  });
});
