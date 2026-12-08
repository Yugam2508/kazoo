/**
 * DEV ONLY (never in the production bundle): render any game situation offline,
 * driven by the real rules engine, for design review and screenshots.
 *   http://localhost:5173/?fixture=turn
 */
import { useState } from "react";
import {
  act as roomAct,
  createRoom,
  fireTimer,
  joinRoom,
  roomInfo,
  startMatch,
  stateFor,
  type Card,
  type KazooAction,
  type KazooConfig,
  type KazooState,
  type RoomState,
} from "@kazoo/engine";
import { KazooClient, type GameClient, type GameSnapshot } from "../net/client";
import { Home } from "../ui/Home";
import { Lobby } from "../ui/Lobby";
import { Table } from "../ui/Table";

const PEOPLE: [string, string][] = [
  ["me", "Yugam"],
  ["mum", "Mum"],
  ["dad", "Dad"],
  ["riya", "Riya"],
  ["nani", "Nani"],
  ["kabir", "Kabir"],
];

class FixtureClient implements GameClient {
  status = "online" as const;
  error: GameClient["error"] = null;
  r: RoomState;
  private fns = new Set<() => void>();

  constructor(
    n: number,
    readonly playerId = "me",
  ) {
    let r = createRoom("K7F2Q", { id: "me", name: "Yugam", topic: "t-me" });
    for (const [id, name] of PEOPLE.slice(1, n)) {
      const res = joinRoom(r, { id, name, topic: `t-${id}` });
      if (res.ok && res.room) r = res.room;
    }
    this.r = r;
  }
  get room() {
    return roomInfo(this.r);
  }
  snapshot(): GameSnapshot | null {
    const st = stateFor(this.r, this.playerId);
    if (!st) return null;
    return { ...st, players: Object.fromEntries(this.r.members.map((m) => [m.id, { id: m.id, name: m.name, avatar: m.avatar }])) };
  }
  subscribe(fn: () => void) {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }
  private emit() {
    for (const f of this.fns) f();
  }
  as(id: string, a: KazooAction) {
    const res = roomAct(this.r, id, a, Date.now());
    if (!res.ok) throw new Error(`${id} ${JSON.stringify(a)}: ${res.error}`);
    this.r = res.room!;
  }
  act(a: KazooAction) {
    const res = roomAct(this.r, this.playerId, a, Date.now());
    if (res.ok) this.r = res.room!;
    else this.error = { message: res.error, at: Date.now() };
    this.emit();
  }
  start(config?: Partial<KazooConfig>) {
    const res = startMatch(this.r, "me", "fixture-seed-3", Date.now(), config);
    if (!res.ok) throw new Error(res.error);
    this.r = res.room!;
    this.emit();
  }
  end() {}
  async leave() {}
  rig(f: (s: KazooState) => void) {
    f(this.r.match!.state);
  }
  timeUp() {
    const res = fireTimer(this.r, Date.now() + 60_000);
    if (!res.ok) throw new Error(res.error);
    this.r = res.room!;
  }
}

const card = (rank: number, suit: Card["suit"], id: number): Card => ({ id, rank, suit });

function build(name: string): { client: FixtureClient | null; screen: "home" | "lobby" | "table" } {
  if (name.startsWith("home")) return { client: null, screen: "home" };
  const n = name.includes("-2p") ? 2 : name.includes("-6p") ? 6 : 4;
  const c = new FixtureClient(n, name.startsWith("lobby-guest") ? "mum" : "me");
  if (name.startsWith("lobby")) return { client: c, screen: "lobby" };

  const ids = PEOPLE.slice(0, n).map(([id]) => id);
  const others = ids.filter((id) => id !== "me");
  const table = { client: c, screen: "table" as const };
  c.start({ rounds: name.startsWith("game-over") ? 1 : 5 });
  if (name.startsWith("peek")) return table;

  for (const id of others) c.as(id, { type: "peekInitial", slots: [0, 1] });
  c.as("me", { type: "peekInitial", slots: [0, 1] });
  if (name.startsWith("first-look")) return table;
  for (const id of ids) c.as(id, { type: "ackReveal" });
  if (name.startsWith("turn")) return table;

  const drawRigged = (cd: Card) => {
    c.rig((s) => s.deck.push(cd));
    c.as("me", { type: "drawDeck" });
  };
  if (name.startsWith("holding")) {
    drawRigged(card(12, "H", 900));
    return table;
  }
  if (name.startsWith("power-own")) {
    drawRigged(card(12, "H", 900));
    c.as("me", { type: "playDrawn" });
    return table;
  }
  if (name.startsWith("power-swap")) {
    drawRigged(card(11, "S", 900));
    c.as("me", { type: "playDrawn" });
    return table;
  }
  if (name.startsWith("power-look")) {
    drawRigged(card(7, "D", 900));
    c.as("me", { type: "playDrawn" });
    c.as("me", { type: "peekOwn", slot: 2 });
    return table;
  }
  // Me: draw and keep a card, so it's Mum's turn with matching open.
  drawRigged(card(3, "C", 900));
  c.as("me", { type: "replace", slot: 3 });
  if (name.startsWith("their-turn")) return table;
  if (name.startsWith("give")) {
    c.rig((s) => {
      s.discard.push(card(6, "H", 901));
      s.hands.dad![1] = card(6, "S", 902);
    });
    c.as("me", { type: "match", target: "dad", slot: 1 });
    return table;
  }
  if (name.startsWith("kazoo")) {
    c.as("mum", { type: "callKazoo" });
    return table;
  }
  // Finish the round: Mum calls Kazoo, everyone else takes a last turn.
  c.as("mum", { type: "callKazoo" });
  for (const id of ids.slice(2).concat("me")) {
    c.as(id, { type: "drawDeck" });
    c.as(id, { type: "replace", slot: 0 });
  }
  if (name.startsWith("last-call")) return table;
  c.timeUp();
  return table; // results / game-over
}

export function FixtureApp({ name }: { name: string }) {
  const [{ client, screen }] = useState(() => build(name));
  if (screen === "home") return <Home client={new KazooClient()} />;
  return screen === "lobby" ? <Lobby client={client!} /> : <Table client={client!} />;
}
