/**
 * The Kazoo game server, independent of where it runs. The Supabase Edge
 * Function (edge.ts) plugs in real storage, clock and timers; tests plug in
 * fakes. Every change is an optimistic-concurrency commit: load the room, apply
 * the change with the pure room functions, and commit only if nobody else
 * changed the room in between (otherwise retry on the fresh state). After a
 * commit, each player is sent their own private view. Every message carries the
 * full view plus a version number, so a lost message is healed by the next one.
 */
import {
  PROTOCOL_VERSION,
  SYNC_EVENT,
  act,
  createRoom,
  endMatch,
  fireTimer,
  isMember,
  joinRoom,
  leaveRoom,
  roomInfo,
  startMatch,
  stateFor,
  timerDelay,
  type ApiRequest,
  type ApiResponse,
  type PlayerId,
  type RoomResult,
  type RoomState,
  type SyncPayload,
} from "@kazoo/engine";

export interface StoredRoom {
  room: RoomState;
  version: number;
}

export interface OutMessage {
  topic: string;
  event: string;
  payload: SyncPayload;
}

export interface Store {
  load(code: string): Promise<StoredRoom | null>;
  /** Insert a new room (version 1). False if the code is taken. */
  create(room: RoomState): Promise<boolean>;
  /** Replace (or delete, if room is null) only if still at `version`. */
  commit(code: string, version: number, room: RoomState | null): Promise<boolean>;
  ping(): Promise<void>;
}

export interface Deps {
  store: Store;
  /** Deliver Realtime messages. Failures are logged, never fatal (clients resync). */
  send(messages: OutMessage[]): Promise<void>;
  now(): number;
  /** Run a task after a delay, keeping the process alive until it finishes. */
  later(ms: number, task: () => Promise<void>): void;
  random(bytes: number): Uint8Array;
  sha256Hex(s: string): Promise<string>;
}

class ApiError extends Error {}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, no 0/O/1/I
const CODE_LENGTH = 5;
const MAX_RETRIES = 8;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const normCode = (c: unknown) =>
  (typeof c === "string" ? c : "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);

async function identify(token: unknown, deps: Deps) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{24,128}$/.test(token)) {
    throw new ApiError("Your session is invalid — please reload the page");
  }
  const id = "p_" + (await deps.sha256Hex("kazoo-id:" + token)).slice(0, 16);
  const topic = "kz-" + (await deps.sha256Hex("kazoo-topic:" + token)).slice(0, 40);
  return { id, topic };
}

function syncFor(stored: StoredRoom | null, id: PlayerId): SyncPayload | null {
  if (!stored || !isMember(stored.room, id)) return null;
  return { version: stored.version, room: roomInfo(stored.room), state: stateFor(stored.room, id) };
}

function messagesFor(room: RoomState, version: number): OutMessage[] {
  return room.members.map((m) => ({
    topic: m.topic,
    event: SYNC_EVENT,
    payload: { version, room: roomInfo(room), state: stateFor(room, m.id) },
  }));
}

type Mutation = { ok: true; stored: StoredRoom | null } | { ok: false; error: string; stored: StoredRoom | null };

async function mutate(code: string, deps: Deps, change: (room: RoomState) => RoomResult): Promise<Mutation> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const cur = await deps.store.load(code);
    if (!cur) return { ok: false, error: "That game doesn't exist any more", stored: null };
    const r = change(cur.room);
    if (!r.ok) return { ok: false, error: r.error, stored: cur };
    if (r.room === cur.room) return { ok: true, stored: cur }; // nothing changed
    const version = cur.version + 1;
    if (await deps.store.commit(code, cur.version, r.room)) {
      const stored = r.room ? { room: r.room, version } : null;
      if (stored) {
        await deliver(stored, deps);
        scheduleTimer(code, stored, deps);
      }
      return { ok: true, stored };
    }
    // Someone else changed the room first: retry against the fresh state.
  }
  return { ok: false, error: "The table is busy — please try again", stored: null };
}

async function deliver(stored: StoredRoom, deps: Deps) {
  try {
    await deps.send(messagesFor(stored.room, stored.version));
  } catch (e) {
    console.error("delivery failed", e);
  }
}

function scheduleTimer(code: string, stored: StoredRoom, deps: Deps) {
  const delay = timerDelay(stored.room, deps.now());
  if (delay === null) return;
  deps.later(delay + 50, async () => {
    const cur = await deps.store.load(code);
    // If the room changed since, that change scheduled its own timer.
    if (!cur || cur.version !== stored.version) return;
    await mutate(code, deps, (room) => fireTimer(room, deps.now()));
  });
}

async function createWithFreshCode(deps: Deps, who: { id: string; topic: string }, name: string) {
  for (let i = 0; i < 10; i++) {
    const code = Array.from(deps.random(CODE_LENGTH), (b) => CODE_ALPHABET[b % 32]).join("");
    const room = createRoom(code, { id: who.id, name, topic: who.topic });
    if (await deps.store.create(room)) {
      const stored = { room, version: 1 };
      await deliver(stored, deps);
      return stored;
    }
  }
  throw new ApiError("Couldn't create a game — please try again");
}

export async function handle(req: ApiRequest, deps: Deps): Promise<ApiResponse> {
  const v = PROTOCOL_VERSION;
  try {
    if (!req || typeof req !== "object" || typeof (req as { op?: unknown }).op !== "string") {
      throw new ApiError("Bad request");
    }
    if (req.op === "ping") {
      await deps.store.ping();
      return { ok: true, v, playerId: null, topic: null, sync: null };
    }
    const who = await identify(req.token, deps);
    const done = (stored: StoredRoom | null): ApiResponse => ({
      ok: true,
      v,
      playerId: who.id,
      topic: who.topic,
      sync: syncFor(stored, who.id),
    });
    const result = (m: Mutation): ApiResponse =>
      m.ok ? done(m.stored) : { ok: false, v, error: m.error, sync: syncFor(m.stored, who.id) };
    const now = deps.now();

    switch (req.op) {
      case "hello": {
        const code = normCode(req.code);
        return done(code ? await deps.store.load(code) : null);
      }
      case "create":
        return done(await createWithFreshCode(deps, who, String(req.name ?? "")));
      case "join": {
        const code = normCode(req.code);
        if (code.length !== CODE_LENGTH) throw new ApiError("Game codes are 5 letters");
        return result(await mutate(code, deps, (room) => joinRoom(room, { ...who, name: String(req.name ?? "") })));
      }
      case "leave":
        return result(await mutate(normCode(req.code), deps, (room) => leaveRoom(room, who.id)));
    }

    // Everything below requires being in the room.
    const code = normCode(req.code);
    const member = (change: (room: RoomState) => RoomResult) => (room: RoomState): RoomResult =>
      isMember(room, who.id) ? change(room) : { ok: false, error: "You're not in this game" };
    const seed = () => hex(deps.random(16));

    switch (req.op) {
      case "start":
        return result(await mutate(code, deps, member((room) => startMatch(room, who.id, seed(), now, req.config))));
      case "end":
        return result(await mutate(code, deps, member((room) => endMatch(room, who.id))));
      case "act":
        return result(await mutate(code, deps, member((room) => act(room, who.id, req.action, deps.now()))));
      case "poke": {
        const m = await mutate(code, deps, member((room) => fireTimer(room, deps.now())));
        // "Not due" is fine: the client just gets the latest state.
        return m.ok || m.error === "Not due" ? done(m.stored) : result(m);
      }
      default:
        throw new ApiError("Unknown request");
    }
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, v, error: e.message };
    throw e;
  }
}
