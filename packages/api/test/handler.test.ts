import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ApiRequest, ApiResponse, KazooState, RoomState, SyncPayload } from "@kazoo/engine";
import { handle, type Deps, type OutMessage, type Store } from "../src/handler.js";

/** In-memory stand-in for the SQL functions, with the same version semantics. */
class MemStore implements Store {
  rows = new Map<string, { data: string; version: number }>();
  sent: OutMessage[] = [];
  private tick = () => new Promise((r) => setTimeout(r, 0));
  async load(code: string) {
    await this.tick();
    const r = this.rows.get(code);
    return r ? { room: JSON.parse(r.data) as RoomState, version: r.version } : null;
  }
  async create(room: RoomState) {
    await this.tick();
    if (this.rows.has(room.code)) return false;
    this.rows.set(room.code, { data: JSON.stringify(room), version: 1 });
    return true;
  }
  async commit(code: string, version: number, room: RoomState | null) {
    await this.tick();
    const r = this.rows.get(code);
    if (!r || r.version !== version) return false;
    if (room) this.rows.set(code, { data: JSON.stringify(room), version: version + 1 });
    else this.rows.delete(code);
    return true;
  }
  async ping() {}
  /** Edit stored state directly (test rigging). */
  rig(code: string, f: (s: KazooState) => void) {
    const r = this.rows.get(code)!;
    const room = JSON.parse(r.data) as RoomState;
    f(room.match!.state);
    r.data = JSON.stringify(room);
  }
}

function setup() {
  const store = new MemStore();
  let clock = 1_000_000;
  const timers: { at: number; task: () => Promise<void> }[] = [];
  const deps: Deps = {
    store,
    send: async (messages) => void store.sent.push(...JSON.parse(JSON.stringify(messages))),
    now: () => clock,
    later: (ms, task) => void timers.push({ at: clock + ms, task }),
    random: (n) => new Uint8Array(randomBytes(n)),
    sha256Hex: async (s) => createHash("sha256").update(s).digest("hex"),
  };
  const call = (req: ApiRequest) => handle(req, deps);
  const advance = async (ms: number) => {
    clock += ms;
    const due = timers.filter((t) => t.at <= clock);
    for (const t of due) timers.splice(timers.indexOf(t), 1);
    for (const t of due) await t.task();
  };
  return { store, deps, call, advance, timers };
}

const token = () => randomBytes(32).toString("base64url");
const okSync = (r: ApiResponse): SyncPayload => {
  if (!r.ok) throw new Error(r.error);
  return r.sync!;
};

async function lobby(t: ReturnType<typeof setup>, names: string[]) {
  const players = names.map((name) => ({ name, token: token(), id: "", topic: "" }));
  const created = await t.call({ op: "create", token: players[0]!.token, name: names[0]! });
  if (!created.ok) throw new Error(created.error);
  const code = created.sync!.room.code;
  for (const p of players) {
    const r = await t.call({ op: "join", token: p.token, name: p.name, code: code.toLowerCase() });
    if (!r.ok) throw new Error(r.error);
    p.id = r.playerId!;
    p.topic = r.topic!;
  }
  return { code, players };
}

describe("API handler", () => {
  it("rejects bad tokens and unknown rooms", async () => {
    const t = setup();
    expect(await t.call({ op: "hello", token: "short" })).toMatchObject({ ok: false });
    const r = await t.call({ op: "join", token: token(), name: "X", code: "ZZZZZ" });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/exist/) });
  });

  it("creates a room with a 5-letter code and assigns distinct avatars", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Mum", "Dad", "Yugam"]);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    const sync = okSync(await t.call({ op: "hello", token: players[0]!.token, code }));
    expect(sync.room.players.map((p) => p.name)).toEqual(["Mum", "Dad", "Yugam"]);
    expect(new Set(sync.room.players.map((p) => p.avatar)).size).toBe(3);
    expect(JSON.stringify(sync.room)).not.toContain("kz-"); // topics stay private
  });

  it("plays a full one-round game end to end, with the last-call timer", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob"]);
    const [a, b] = players as [(typeof players)[0], (typeof players)[0]];

    expect(await t.call({ op: "start", token: b.token, code })).toMatchObject({ ok: false, error: /host/ });
    okSync(await t.call({ op: "start", token: a.token, code, config: { rounds: 1, decks: 9 } }));
    expect(t.store.rows.get(code) && JSON.parse(t.store.rows.get(code)!.data).config).toMatchObject({
      rounds: 1,
      decks: 1,
    });

    for (const p of players) okSync(await t.call({ op: "act", token: p.token, code, action: { type: "peekInitial", slots: [0, 1] } }));
    const view = okSync(await t.call({ op: "act", token: a.token, code, action: { type: "ackReveal" } })).state!.view;
    expect(view.phase).toBe("play");

    // Who starts depends on the round; whoever it is calls Kazoo, the other takes a final turn.
    const first = view.currentPlayer === a.id ? a : b;
    const second = first === a ? b : a;
    okSync(await t.call({ op: "act", token: first.token, code, action: { type: "callKazoo" } }));
    const bad = await t.call({ op: "act", token: first.token, code, action: { type: "drawDeck" } });
    expect(bad.ok).toBe(false);
    okSync(await t.call({ op: "act", token: second.token, code, action: { type: "drawDeck" } }));
    const s = okSync(await t.call({ op: "act", token: second.token, code, action: { type: "replace", slot: 0 } }));
    expect(s.state!.view.phase).toBe("lastCall");
    expect(t.timers).toHaveLength(1);

    await t.advance(2000);
    expect(okSync(await t.call({ op: "hello", token: a.token, code })).state!.view.phase).toBe("lastCall");
    await t.advance(1100);
    const end = okSync(await t.call({ op: "hello", token: a.token, code }));
    expect(end.state!.view.phase).toBe("gameOver");
    expect(end.state!.outcome).toMatchObject({ kind: "win" });
  });

  it("sends each player only their own private view", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob"]);
    const [a, b] = players as [(typeof players)[0], (typeof players)[0]];
    await t.call({ op: "start", token: a.token, code });
    await t.call({ op: "act", token: a.token, code, action: { type: "peekInitial", slots: [0, 1] } });

    const state = JSON.parse(t.store.rows.get(code)!.data).match.state as KazooState;
    const aCards = state.hands[a.id]!.map((c) => c!.id);
    const toB = t.store.sent.filter((m) => m.topic === b.topic);
    const toA = t.store.sent.filter((m) => m.topic === a.topic);
    expect(toB.length).toBeGreaterThan(0);
    // Ann's peeked cards reach Ann, and never Bob.
    expect(toA.at(-1)!.payload.state!.view.reveal!.items.map((i) => i.card.id)).toEqual(aCards.slice(0, 2));
    for (const m of toB) {
      expect(m.payload.state?.view.reveal ?? null).toBeNull();
      expect(m.payload.state?.view.hands[a.id]).toEqual(m.payload.state ? [true, true, true, true] : undefined);
    }
  });

  it("settles simultaneous matches on the same card: exactly one wins", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob", "Cat"]);
    const [a, b, c] = players as [(typeof players)[0], (typeof players)[0], (typeof players)[0]];
    await t.call({ op: "start", token: a.token, code });
    for (const p of players) await t.call({ op: "act", token: p.token, code, action: { type: "peekInitial", slots: [0, 1] } });
    t.store.rig(code, (s) => {
      s.discard.push({ id: 900, rank: 6, suit: "H" });
      s.hands[c.id]![2] = { id: 901, rank: 6, suit: "S" };
    });
    const [ra, rb] = await Promise.all([
      t.call({ op: "act", token: a.token, code, action: { type: "match", target: c.id, slot: 2 } }),
      t.call({ op: "act", token: b.token, code, action: { type: "match", target: c.id, slot: 2 } }),
    ]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    const loser = ra.ok ? rb : ra;
    expect(loser).toMatchObject({ ok: false, error: "No card there" });
    const st = JSON.parse(t.store.rows.get(code)!.data).match.state as KazooState;
    expect(st.discard.filter((x) => x.rank === 6)).toHaveLength(2);
  });

  it("poke fires an overdue timer even if the scheduled one was lost", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob"]);
    const [a] = players;
    await t.call({ op: "start", token: a!.token, code, config: { rounds: 2 } });
    for (const p of players) await t.call({ op: "act", token: p.token, code, action: { type: "peekInitial", slots: [0, 1] } });
    const first = okSync(await t.call({ op: "hello", token: a!.token, code })).state!.view.currentPlayer;
    const p1 = players.find((p) => p.id === first)!;
    const p2 = players.find((p) => p.id !== first)!;
    await t.call({ op: "act", token: p1.token, code, action: { type: "callKazoo" } });
    await t.call({ op: "act", token: p2.token, code, action: { type: "drawDeck" } });
    await t.call({ op: "act", token: p2.token, code, action: { type: "playDrawn" } });
    const ph = okSync(await t.call({ op: "hello", token: a!.token, code })).state!.view;
    if (ph.stage.kind === "power") await t.call({ op: "act", token: p2.token, code, action: { type: "skipPower" } });
    t.timers.length = 0; // simulate the function being shut down before its timer ran

    const early = okSync(await t.call({ op: "poke", token: a!.token, code }));
    expect(early.state!.view.phase).toBe("lastCall");
    await t.advance(3500);
    const late = okSync(await t.call({ op: "poke", token: a!.token, code }));
    expect(late.state!.view.phase).toBe("roundOver");
    okSync(await t.call({ op: "act", token: p2.token, code, action: { type: "nextRound" } }));
  });

  it("rejoins after a reload with the same token; others can't see the room", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob"]);
    await t.call({ op: "start", token: players[0]!.token, code });
    const again = okSync(await t.call({ op: "hello", token: players[1]!.token, code }));
    expect(again.state!.view.you).toBe(players[1]!.id);
    const stranger = await t.call({ op: "hello", token: token(), code });
    expect(stranger).toMatchObject({ ok: true, sync: null });
    const late = await t.call({ op: "join", token: token(), name: "Late", code });
    expect(late).toMatchObject({ ok: false, error: /already started/ });
  });

  it("leaving: host passes on, last one out deletes the room; seats are kept mid-game", async () => {
    const t = setup();
    const { code, players } = await lobby(t, ["Ann", "Bob", "Cat"]);
    const [a, b, c] = players as [(typeof players)[0], (typeof players)[0], (typeof players)[0]];
    await t.call({ op: "leave", token: a.token, code });
    let sync = okSync(await t.call({ op: "hello", token: b.token, code }));
    expect(sync.room.hostId).toBe(b.id);
    expect(sync.room.players).toHaveLength(2);

    await t.call({ op: "start", token: b.token, code });
    await t.call({ op: "leave", token: c.token, code });
    sync = okSync(await t.call({ op: "hello", token: b.token, code }));
    expect(sync.room.players).toHaveLength(2); // still seated
    await t.call({ op: "end", token: b.token, code });
    await t.call({ op: "leave", token: c.token, code });
    await t.call({ op: "leave", token: b.token, code });
    expect(t.store.rows.has(code)).toBe(false);
  });

  it("ping works without a token", async () => {
    const t = setup();
    expect(await t.call({ op: "ping" })).toMatchObject({ ok: true });
  });
});
