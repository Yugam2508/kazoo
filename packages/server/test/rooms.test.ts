import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerMessage } from "@kazoo/engine";
import { RoomManager } from "../src/rooms.js";

const client = (rm: RoomManager, name: string) => {
  const inbox: ServerMessage[] = [];
  const s = rm.connect(name, (m) => inbox.push(m));
  const last = <T extends ServerMessage["t"]>(t: T) =>
    [...inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  return { s, inbox, last };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("RoomManager", () => {
  it("plays a round online: peek, turns, kazoo, last-call timer, scoring", () => {
    const rm = new RoomManager();
    const a = client(rm, "Ann");
    const b = client(rm, "Bob");
    rm.createRoom(a.s);
    const code = a.last("room")!.room!.code;
    rm.joinRoom(b.s, code.toLowerCase());
    expect(b.last("room")!.room!.players.map((p) => p.name)).toEqual(["Ann", "Bob"]);

    rm.startGame(b.s); // not host
    expect(b.last("error")!.message).toMatch(/host/);
    rm.startGame(a.s, { targetScore: 50, decks: 99 });
    expect(a.last("room")!.room!.config).toMatchObject({ targetScore: 50, decks: 1 });

    for (const c of [a, b]) rm.action(c.s, { type: "peekInitial", slots: [0, 1] });
    expect(a.last("state")!.view.reveal!.items).toHaveLength(2);
    expect(b.last("state")!.view.reveal!.items.every((i) => i.owner === b.s.playerId)).toBe(true);
    rm.action(a.s, { type: "ackReveal" });
    expect(a.last("state")!.view.reveal).toBeNull();

    rm.action(b.s, { type: "drawDeck" }); // not b's turn
    expect(b.last("error")!.message).toMatch(/turn/);
    rm.action(a.s, { type: "callKazoo" });
    rm.action(b.s, { type: "drawDeck" });
    expect(b.last("state")!.view.held).not.toBeNull();
    expect(a.last("state")!.view.held).toBeNull();
    rm.action(b.s, { type: "replace", slot: 0 });
    expect(a.last("state")!.view.phase).toBe("lastCall");

    vi.advanceTimersByTime(3000);
    const v = a.last("state")!.view;
    expect(v.phase).toBe("roundOver");
    expect(v.lastRound!.caller).toBe(a.s.playerId);
  });

  it("lets a player reconnect into a running game", () => {
    const rm = new RoomManager();
    const a = client(rm, "Ann");
    const b = client(rm, "Bob");
    rm.createRoom(a.s);
    rm.joinRoom(b.s, a.last("room")!.room!.code);
    rm.startGame(a.s);
    rm.disconnect(b.s);
    expect(a.last("room")!.room!.players[1]!.connected).toBe(false);

    const inbox: ServerMessage[] = [];
    rm.connect("Bob", (m) => inbox.push(m), b.s.resumeToken);
    expect(inbox.some((m) => m.t === "state")).toBe(true);
    expect(a.last("room")!.room!.players[1]!.connected).toBe(true);
  });
});
