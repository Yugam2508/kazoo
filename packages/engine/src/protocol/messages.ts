/**
 * Wire protocol between clients and the server (JSON over WebSocket).
 * Shared by both sides so they can never drift apart.
 */
import type { Outcome, PlayerId } from "../core/types.js";
import type { KazooAction, KazooConfig, KazooView } from "../kazoo/rules.js";

export const PROTOCOL_VERSION = 1;

export interface RoomPlayer {
  id: PlayerId;
  name: string;
  connected: boolean;
}

export interface RoomInfo {
  code: string;
  hostId: PlayerId;
  players: RoomPlayer[];
  started: boolean;
  config: KazooConfig;
}

export type ClientMessage =
  | { t: "hello"; v: number; name: string; resumeToken?: string }
  | { t: "createRoom" }
  | { t: "joinRoom"; code: string }
  | { t: "leaveRoom" }
  | { t: "startGame"; config?: Partial<KazooConfig> }
  | { t: "action"; action: KazooAction }
  | { t: "ping" };

export type ServerMessage =
  | { t: "welcome"; playerId: PlayerId; resumeToken: string }
  | { t: "room"; room: RoomInfo | null }
  | { t: "state"; view: KazooView; activePlayers: PlayerId[]; outcome: Outcome | null; seq: number }
  | { t: "error"; message: string }
  | { t: "pong" };
