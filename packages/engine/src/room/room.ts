/**
 * Room lifecycle (lobby → match → results → next match), as pure functions over
 * a JSON-serialisable RoomState. The server stores RoomState in the database;
 * these functions never do I/O.
 */
import { Match } from "../core/match.js";
import type { MatchSnapshot, PlayerId } from "../core/types.js";
import { Kazoo, type KazooAction, type KazooConfig, type KazooState, type KazooView } from "../kazoo/rules.js";
import type { PlayerInfo, RoomInfo, StatePayload } from "../protocol/messages.js";

export const AVATAR_COUNT = 12;

export interface RoomMember extends PlayerInfo {
  /** Private Realtime topic for this player. Never sent to other clients. */
  topic: string;
}

export interface RoomState {
  code: string;
  hostId: PlayerId;
  members: RoomMember[];
  config: KazooConfig;
  match: MatchSnapshot<KazooState, KazooConfig> | null;
  /** When the pending SYSTEM timer is due (epoch ms), or null. */
  timerDueAt: number | null;
}

type KazooMatch = Match<KazooState, KazooAction, KazooView, KazooConfig>;
export type RoomResult = { ok: true; room: RoomState | null } | { ok: false; error: string };

const restore = (snap: MatchSnapshot<KazooState, KazooConfig>): KazooMatch => Match.restore(Kazoo, snap);
const fail = (error: string): RoomResult => ({ ok: false, error });

export const isMember = (room: RoomState, id: PlayerId) => room.members.some((m) => m.id === id);
export const matchRunning = (room: RoomState) => !!room.match && !room.match.outcome;

export function cleanName(name: unknown): string {
  const s = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  return s.slice(0, 20) || "Player";
}

function freeAvatar(members: RoomMember[]): number {
  const used = new Set(members.map((m) => m.avatar));
  for (let i = 0; i < AVATAR_COUNT; i++) if (!used.has(i)) return i;
  return members.length % AVATAR_COUNT;
}

/** Host-adjustable settings, clamped to sane ranges. */
const LIMITS: Partial<Record<keyof KazooConfig, [number, number]>> = {
  decks: [1, 3],
  rounds: [1, 20],
};
export function sanitizeConfig(c?: Partial<KazooConfig>): Partial<KazooConfig> {
  const out: Partial<KazooConfig> = {};
  for (const [k, [lo, hi]] of Object.entries(LIMITS) as [keyof KazooConfig, [number, number]][]) {
    const v = c?.[k];
    if (Number.isInteger(v) && v! >= lo && v! <= hi) out[k] = v;
  }
  return out;
}

export function createRoom(code: string, host: { id: PlayerId; name: string; topic: string }): RoomState {
  return {
    code,
    hostId: host.id,
    members: [{ id: host.id, name: cleanName(host.name), avatar: 0, topic: host.topic }],
    config: { ...Kazoo.defaultConfig },
    match: null,
    timerDueAt: null,
  };
}

export function joinRoom(room: RoomState, who: { id: PlayerId; name: string; topic: string }): RoomResult {
  const existing = room.members.find((m) => m.id === who.id);
  if (existing) {
    const members = room.members.map((m) =>
      m.id === who.id ? { ...m, name: cleanName(who.name), topic: who.topic } : m,
    );
    return { ok: true, room: { ...room, members } };
  }
  if (matchRunning(room)) return fail("This game has already started");
  if (room.members.length >= Kazoo.maxPlayers) return fail(`This room is full (${Kazoo.maxPlayers} players)`);
  const member: RoomMember = {
    id: who.id,
    name: cleanName(who.name),
    avatar: freeAvatar(room.members),
    topic: who.topic,
  };
  return { ok: true, room: { ...room, members: [...room.members, member] } };
}

/** Leave a room between games. Players stay seated in a running game (they can come back). */
export function leaveRoom(room: RoomState, id: PlayerId): RoomResult {
  if (!isMember(room, id)) return { ok: true, room };
  if (matchRunning(room) && room.match!.players.includes(id)) return { ok: true, room };
  const members = room.members.filter((m) => m.id !== id);
  if (members.length === 0) return { ok: true, room: null }; // delete the room
  const hostId = room.hostId === id ? members[0]!.id : room.hostId;
  return { ok: true, room: { ...room, members, hostId } };
}

export function startMatch(
  room: RoomState,
  id: PlayerId,
  seed: string,
  now: number,
  config?: Partial<KazooConfig>,
): RoomResult {
  if (room.hostId !== id) return fail("Only the host can start the game");
  if (matchRunning(room)) return fail("A game is already running");
  if (room.members.length < Kazoo.minPlayers) return fail("You need at least 2 players");
  const cfg = { ...room.config, ...sanitizeConfig(config) };
  try {
    const m = new Match(Kazoo, room.members.map((p) => p.id), seed, cfg);
    return withTimer({ ...room, config: cfg, match: m.toSnapshot() }, m, now);
  } catch (e) {
    return fail((e as Error).message);
  }
}

/** Host abandons the current game; everyone returns to the lobby. */
export function endMatch(room: RoomState, id: PlayerId): RoomResult {
  if (room.hostId !== id) return fail("Only the host can end the game");
  return { ok: true, room: { ...room, match: null, timerDueAt: null } };
}

export function act(room: RoomState, id: PlayerId, action: KazooAction, now: number): RoomResult {
  if (!room.match) return fail("No game in progress");
  if (!action || typeof action !== "object" || typeof action.type !== "string") return fail("Bad action");
  if (action.type === "endRound") return fail("Not allowed");
  const m = restore(room.match);
  const r = m.dispatch(id, action);
  if (!r.ok) return fail(r.error);
  return withTimer({ ...room, match: m.toSnapshot() }, m, now);
}

/** Fire the pending SYSTEM timer if it is due. Returns ok:false if nothing to do. */
export function fireTimer(room: RoomState, now: number): RoomResult {
  if (!room.match || room.timerDueAt === null || now < room.timerDueAt) return fail("Not due");
  const m = restore(room.match);
  const t = m.timer;
  if (!t) return { ok: true, room: { ...room, timerDueAt: null } };
  const r = m.dispatchSystem(t.action);
  if (!r.ok) return fail(r.error);
  return withTimer({ ...room, match: m.toSnapshot() }, m, now);
}

function withTimer(room: RoomState, m: KazooMatch, now: number): RoomResult {
  const t = m.timer;
  return { ok: true, room: { ...room, timerDueAt: t ? now + t.delayMs : null } };
}

export function roomInfo(room: RoomState): RoomInfo {
  return {
    code: room.code,
    hostId: room.hostId,
    players: room.members.map(({ id, name, avatar }) => ({ id, name, avatar })),
    started: !!room.match,
    config: room.config,
  };
}

/** The private state one player is allowed to see (null if no match or not seated). */
export function stateFor(room: RoomState, id: PlayerId): StatePayload | null {
  if (!room.match || !room.match.players.includes(id)) return null;
  const m = restore(room.match);
  return { view: m.viewFor(id), activePlayers: m.activePlayers, outcome: m.outcome, seq: m.seq };
}

/** Delay until the pending timer should fire (for scheduling), or null. */
export function timerDelay(room: RoomState, now: number): number | null {
  return room.timerDueAt === null ? null : Math.max(0, room.timerDueAt - now);
}
