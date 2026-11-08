import { describe, expect, it } from "vitest";
import type { ServerMessage } from "@kazoo/engine";
import { RoomManager } from "../src/rooms.js";

const client = (rm: RoomManager, name: string) => {
  const inbox: ServerMessage[] = [];
  const s = rm.connect(name, (m) => inbox.push(m));
  const last = <T extends ServerMessage["t"]>(t: T) =>
    [...inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  return { s, inbox, last };
};

describe("RoomManager", () => {
  it("runs a full online game with per-player hidden views", () => {
    const rm = new RoomManager();
    const a = client(rm, "Ann");
    const b = client(rm, "Bob");
    rm.createRoom(a.s);
    const code = a.last("room")!.room!.code;
    rm.joinRoom(b.s, code.toLowerCase());
    expect(b.last("room")!.room!.players.map((p) => p.name)).toEqual(["Ann", "Bob"]);

    rm.startGame(b.s); // not host
    expect(b.last("error")!.message).toMatch(/host/);
    rm.startGame(a.s, { handSize: 2 });

    for (let i = 0; i < 4; i++) {
      const view = a.last("state")!.view;
      const mover = view.currentPlayer === a.s.playerId ? a : b;
      const card = mover.last("state")!.view.yourHand[0]!;
      rm.action(mover.s, { type: "play", cardId: card.id });
    }
    const final = a.last("state")!;
    expect(final.outcome).not.toBeNull();
    expect(final.seq).toBe(4);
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
