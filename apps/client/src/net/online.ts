import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type KazooAction,
  type KazooConfig,
  type RoomInfo,
  type ServerMessage,
} from "@kazoo/engine";
import { Emitter, storage, type GameSnapshot } from "./session";

export const DEFAULT_SERVER_URL =
  (import.meta.env.VITE_SERVER_URL as string | undefined) ??
  `ws://${location.hostname || "localhost"}:8787`;

export type ConnStatus = "connecting" | "online" | "offline";

/**
 * One persistent connection to the game server. Auto-reconnects with backoff
 * and resumes the same seat via a resume token (survives app backgrounding
 * on mobile, flaky wifi, page reloads).
 */
export class OnlineClient {
  status: ConnStatus = "connecting";
  playerId: string | null = null;
  room: RoomInfo | null = null;
  private snap: GameSnapshot | null = null;
  private err: string | null = null;
  /** Timestamp of the last error, so the UI can show each one as a fresh toast. */
  errAt = 0;
  private ws: WebSocket | null = null;
  private emitter = new Emitter();
  private retry = 0;
  private closed = false;
  private queue: ClientMessage[] = [];

  constructor(
    private name: string,
    private url = DEFAULT_SERVER_URL,
  ) {
    this.open();
  }

  private open() {
    this.status = "connecting";
    this.emitter.emit();
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.raw({
        t: "hello",
        v: PROTOCOL_VERSION,
        name: this.name,
        resumeToken: storage.get("kazoo.resume") ?? undefined,
      });
    };
    ws.onmessage = (e) => this.handle(JSON.parse(e.data) as ServerMessage);
    ws.onclose = () => {
      this.status = "offline";
      this.emitter.emit();
      if (this.closed) return;
      const delay = Math.min(10_000, 500 * 2 ** this.retry++);
      setTimeout(() => !this.closed && this.open(), delay);
    };
  }

  private handle(m: ServerMessage) {
    switch (m.t) {
      case "welcome":
        this.playerId = m.playerId;
        this.status = "online";
        storage.set("kazoo.resume", m.resumeToken);
        for (const q of this.queue.splice(0)) this.raw(q);
        break;
      case "room":
        this.room = m.room;
        if (!m.room) this.snap = null;
        else if (this.snap) this.snap = { ...this.snap, names: this.names() };
        break;
      case "state":
        this.err = null;
        this.snap = {
          view: m.view,
          activePlayers: m.activePlayers,
          outcome: m.outcome,
          names: this.names(),
        };
        break;
      case "error":
        this.err = m.message;
        this.errAt = Date.now();
        break;
    }
    this.emitter.emit();
  }

  private names() {
    return Object.fromEntries((this.room?.players ?? []).map((p) => [p.id, p.name]));
  }

  private raw(m: ClientMessage) {
    this.ws?.send(JSON.stringify(m));
  }

  /** Sends now if connected, otherwise after the next successful (re)connect. */
  send(m: ClientMessage) {
    if (this.status === "online" && this.ws?.readyState === WebSocket.OPEN) this.raw(m);
    else this.queue.push(m);
  }

  createRoom() {
    this.send({ t: "createRoom" });
  }
  joinRoom(code: string) {
    this.send({ t: "joinRoom", code });
  }
  leaveRoom() {
    this.send({ t: "leaveRoom" });
  }
  startGame(config?: Partial<KazooConfig>) {
    this.send({ t: "startGame", config });
  }

  snapshot() {
    return this.snap;
  }
  subscribe(fn: () => void) {
    return this.emitter.on(fn);
  }
  lastError() {
    return this.err;
  }
  act(action: KazooAction) {
    this.send({ t: "action", action });
  }
  dispose() {
    this.closed = true;
    this.ws?.close();
  }
}
