/**
 * Client ⇄ server protocol (HTTP requests in, Realtime broadcasts out).
 * Shared by the Supabase function and the app so they can never drift apart.
 */
import type { Outcome, PlayerId } from "../core/types.js";
import type { KazooAction, KazooConfig, KazooView } from "../kazoo/rules.js";

export const PROTOCOL_VERSION = 2;

export interface PlayerInfo {
  id: PlayerId;
  name: string;
  /** Index into the app's avatar list. */
  avatar: number;
}

export interface RoomInfo {
  code: string;
  hostId: PlayerId;
  players: PlayerInfo[];
  started: boolean;
  config: KazooConfig;
}

/** One player's private view of a running match. */
export interface StatePayload {
  view: KazooView;
  activePlayers: PlayerId[];
  outcome: Outcome | null;
  seq: number;
}

/** Everything a client needs to render; sent after every change (newest `version` wins). */
export interface SyncPayload {
  version: number;
  room: RoomInfo;
  state: StatePayload | null;
}

export type ApiRequest =
  | { op: "ping" }
  | { op: "hello"; token: string; name?: string; code?: string }
  | { op: "create"; token: string; name: string }
  | { op: "join"; token: string; name: string; code: string }
  | { op: "leave"; token: string; code: string }
  | { op: "start"; token: string; code: string; config?: Partial<KazooConfig> }
  | { op: "end"; token: string; code: string }
  | { op: "act"; token: string; code: string; action: KazooAction }
  | { op: "poke"; token: string; code: string };

export type ApiResponse =
  | {
      ok: true;
      v: number;
      playerId: PlayerId | null;
      /** Private Realtime topic this player listens on. */
      topic: string | null;
      sync: SyncPayload | null;
    }
  | { ok: false; v: number; error: string; sync?: SyncPayload | null };

/** Realtime broadcast event name for SyncPayload messages. */
export const SYNC_EVENT = "sync";
