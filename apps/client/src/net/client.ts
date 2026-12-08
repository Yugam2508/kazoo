import { RealtimeClient, type RealtimeChannel } from "@supabase/realtime-js";
import {
  SYNC_EVENT,
  type ApiRequest,
  type ApiResponse,
  type KazooAction,
  type KazooConfig,
  type KazooView,
  type Outcome,
  type PlayerId,
  type PlayerInfo,
  type RoomInfo,
  type SyncPayload,
} from "@kazoo/engine";
import { API_URL, REALTIME_URL, SUPABASE_KEY } from "../config";
import { deviceToken, storage } from "./storage";

export type ConnStatus = "connecting" | "online" | "offline";

export interface GameSnapshot {
  view: KazooView;
  activePlayers: PlayerId[];
  outcome: Outcome | null;
  players: Record<PlayerId, PlayerInfo>;
}

/** What the screens need from a game connection (the dev fixtures implement it too). */
export interface GameClient {
  readonly status: ConnStatus;
  readonly playerId: PlayerId | null;
  readonly room: RoomInfo | null;
  readonly error: { message: string; at: number } | null;
  snapshot(): GameSnapshot | null;
  subscribe(fn: () => void): () => void;
  act(action: KazooAction): void;
  start(config?: Partial<KazooConfig>): void;
  end(): void;
  leave(): Promise<void>;
}

type Req = ApiRequest extends infer R ? (R extends { token: string } ? Omit<R, "token"> : R) : never;

const RESYNC_MS = 20_000;

/**
 * Talks to the Kazoo server: requests go to the Supabase Edge Function; updates
 * arrive on this player's private Realtime channel. Every update carries the full
 * view and a version number, so stale or missed messages fix themselves.
 */
export class KazooClient implements GameClient {
  status: ConnStatus = "online";
  playerId: PlayerId | null = null;
  error: { message: string; at: number } | null = null;
  name = storage.get("name") ?? "";

  private sync: SyncPayload | null = null;
  private topic: string | null = null;
  private rt: RealtimeClient | null = null;
  private channel: RealtimeChannel | null = null;
  private fns = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private pokeTimer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval>;
  private snap: GameSnapshot | null = null;
  /** Rooms we've left: ignore late messages for them. */
  private left = new Set<string>();
  private channelOk = false;

  constructor() {
    document.addEventListener("visibilitychange", this.onWake);
    window.addEventListener("online", this.onWake);
    this.interval = setInterval(() => {
      if (document.visibilityState === "visible") void this.refresh();
    }, RESYNC_MS);
  }

  get room(): RoomInfo | null {
    return this.sync?.room ?? null;
  }

  snapshot(): GameSnapshot | null {
    return this.snap;
  }

  subscribe(fn: () => void) {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }

  private emit() {
    for (const f of this.fns) f();
  }

  // ── requests ──────────────────────────────────────────────

  private async call(req: Req): Promise<ApiResponse | null> {
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        body: JSON.stringify(req.op === "ping" ? req : { ...req, token: deviceToken() }),
      });
      const data = (await res.json()) as ApiResponse;
      if (this.status === "offline") this.setStatus(!this.channel || this.channelOk ? "online" : "connecting");
      if (data.ok) {
        this.identify(data.playerId, data.topic);
        if (data.sync) this.apply(data.sync);
      } else {
        this.fail(data.error);
        if (data.sync) this.apply(data.sync);
      }
      return data;
    } catch {
      this.setStatus("offline");
      this.fail("Can't reach the game — check your internet connection");
      return null;
    }
  }

  /** Run requests one at a time, in order (taps never overtake each other). */
  private enqueue(req: Req) {
    const next = this.queue.then(() => this.call(req));
    this.queue = next.catch(() => null);
    return next;
  }

  private fail(message: string) {
    this.error = { message, at: Date.now() };
    this.emit();
  }

  async create(name: string) {
    this.setName(name);
    const r = await this.enqueue({ op: "create", name: this.name });
    if (r?.ok && r.sync) storage.set("room", r.sync.room.code);
    return !!(r?.ok && r.sync);
  }

  async join(code: string, name: string) {
    this.setName(name);
    this.left.delete(code.toUpperCase());
    const r = await this.enqueue({ op: "join", code, name: this.name });
    if (r?.ok && r.sync) storage.set("room", r.sync.room.code);
    return !!(r?.ok && r.sync);
  }

  /** Re-enter the room this device was last in (after a reload, app restart, etc.). */
  async resume(): Promise<boolean> {
    const code = storage.get("room");
    if (!code) return false;
    const r = await this.enqueue({ op: "hello", code });
    if (r?.ok && r.sync) return true;
    if (r?.ok) storage.remove("room"); // room gone or we're no longer in it
    return false;
  }

  act(action: KazooAction) {
    const code = this.room?.code;
    if (code) void this.enqueue({ op: "act", code, action });
  }

  start(config?: Partial<KazooConfig>) {
    const code = this.room?.code;
    if (code) void this.enqueue({ op: "start", code, config });
  }

  end() {
    const code = this.room?.code;
    if (code) void this.enqueue({ op: "end", code });
  }

  async leave() {
    const code = this.room?.code;
    if (code) this.left.add(code);
    storage.remove("room");
    this.clear();
    if (code) await this.enqueue({ op: "leave", code });
  }

  private clear() {
    this.sync = null;
    this.snap = null;
    this.schedulePoke();
    this.emit();
  }

  setName(name: string) {
    this.name = name.replace(/\s+/g, " ").trim().slice(0, 20);
    storage.set("name", this.name);
  }

  // ── state ────────────────────────────────────────────────

  private apply(s: SyncPayload) {
    if (this.left.has(s.room.code)) return; // late message for a room we left
    const cur = this.sync;
    if (cur && s.room.code === cur.room.code && s.version <= cur.version) return;
    this.sync = s;
    this.snap = s.state
      ? {
          view: s.state.view,
          activePlayers: s.state.activePlayers,
          outcome: s.state.outcome,
          players: Object.fromEntries(s.room.players.map((p) => [p.id, p])),
        }
      : null;
    this.schedulePoke();
    this.emit();
  }

  private setStatus(status: ConnStatus) {
    if (this.status === status) return;
    this.status = status;
    this.emit();
  }

  /** If the end-of-round window seems stuck (e.g. the server's timer was lost), nudge it. */
  private schedulePoke() {
    if (this.pokeTimer) clearTimeout(this.pokeTimer);
    this.pokeTimer = null;
    const v = this.snap?.view;
    const code = this.room?.code;
    if (!v || !code || v.phase !== "lastCall") return;
    const version = this.sync!.version;
    this.pokeTimer = setTimeout(() => {
      if (this.sync?.version === version) void this.enqueue({ op: "poke", code });
    }, v.config.lastCallMs + 2500);
  }

  private onWake = () => {
    if (document.visibilityState === "visible") void this.refresh();
  };

  private async refresh() {
    const code = this.room?.code ?? storage.get("room");
    if (!code) return;
    const r = await this.call({ op: "hello", code });
    if (r?.ok && !r.sync && this.room?.code === code) {
      // The room is gone (or we were removed): go home.
      storage.remove("room");
      this.clear();
    }
  }

  // ── realtime ─────────────────────────────────────────────

  private identify(playerId: PlayerId | null, topic: string | null) {
    if (playerId) this.playerId = playerId;
    if (!topic || this.topic === topic) return;
    this.topic = topic;
    this.rt ??= new RealtimeClient(REALTIME_URL, { params: { apikey: SUPABASE_KEY } });
    this.channel = this.rt
      .channel(topic, { config: { broadcast: { self: false }, private: false } })
      .on("broadcast", { event: SYNC_EVENT }, (msg) => this.apply(msg.payload as SyncPayload))
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          const wasDown = !this.channelOk;
          this.channelOk = true;
          this.setStatus("online");
          if (wasDown) void this.refresh(); // catch up on anything missed while away
        } else {
          this.channelOk = false;
          this.setStatus(navigator.onLine ? "connecting" : "offline");
        }
      });
  }

  dispose() {
    clearInterval(this.interval);
    if (this.pokeTimer) clearTimeout(this.pokeTimer);
    document.removeEventListener("visibilitychange", this.onWake);
    window.removeEventListener("online", this.onWake);
    void this.rt?.removeAllChannels();
    this.rt?.disconnect();
  }
}
