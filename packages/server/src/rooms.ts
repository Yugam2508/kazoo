import { randomBytes, randomUUID } from "node:crypto";
import {
  Kazoo,
  Match,
  type KazooAction,
  type KazooConfig,
  type KazooState,
  type KazooView,
  type PlayerId,
  type RoomInfo,
  type ServerMessage,
} from "@kazoo/engine";

type KazooMatch = Match<KazooState, KazooAction, KazooView, KazooConfig>;

export interface Session {
  playerId: PlayerId;
  resumeToken: string;
  name: string;
  roomCode: string | null;
  send: ((msg: ServerMessage) => void) | null; // null while disconnected
}

interface Room {
  code: string;
  hostId: PlayerId;
  members: PlayerId[];
  config: KazooConfig;
  match: KazooMatch | null;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** All lobby + match state. Transport-agnostic so it can be unit-tested. */
export class RoomManager {
  private sessions = new Map<PlayerId, Session>();
  private byToken = new Map<string, PlayerId>();
  private rooms = new Map<string, Room>();

  connect(name: string, send: (m: ServerMessage) => void, resumeToken?: string): Session {
    const existingId = resumeToken ? this.byToken.get(resumeToken) : undefined;
    if (existingId) {
      const s = this.sessions.get(existingId)!;
      s.send = send;
      s.name = name || s.name;
      send({ t: "welcome", playerId: s.playerId, resumeToken: s.resumeToken });
      if (s.roomCode) this.broadcastRoom(s.roomCode);
      return s;
    }
    const s: Session = {
      playerId: randomUUID(),
      resumeToken: randomBytes(24).toString("base64url"),
      name: name.slice(0, 24) || "Player",
      roomCode: null,
      send,
    };
    this.sessions.set(s.playerId, s);
    this.byToken.set(s.resumeToken, s.playerId);
    send({ t: "welcome", playerId: s.playerId, resumeToken: s.resumeToken });
    return s;
  }

  disconnect(s: Session) {
    s.send = null;
    if (s.roomCode) {
      const room = this.rooms.get(s.roomCode);
      // Leave lobbies on disconnect; stay seated in running games so they can reconnect.
      if (room && !room.match) this.leave(s);
      else this.broadcastRoom(s.roomCode);
    }
  }

  createRoom(s: Session) {
    if (s.roomCode) this.leave(s);
    let code: string;
    do {
      code = Array.from(randomBytes(5), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    } while (this.rooms.has(code));
    this.rooms.set(code, {
      code,
      hostId: s.playerId,
      members: [s.playerId],
      config: { ...Kazoo.defaultConfig },
      match: null,
    });
    s.roomCode = code;
    this.broadcastRoom(code);
  }

  joinRoom(s: Session, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return this.error(s, "Room not found");
    if (room.members.includes(s.playerId)) return this.broadcastRoom(code);
    if (room.match) return this.error(s, "Game already started");
    if (room.members.length >= Kazoo.maxPlayers) return this.error(s, "Room is full");
    if (s.roomCode) this.leave(s);
    room.members.push(s.playerId);
    s.roomCode = code;
    this.broadcastRoom(code);
  }

  leave(s: Session) {
    const code = s.roomCode;
    if (!code) return;
    s.roomCode = null;
    s.send?.({ t: "room", room: null });
    const room = this.rooms.get(code);
    if (!room) return;
    room.members = room.members.filter((id) => id !== s.playerId);
    if (room.members.length === 0) {
      this.rooms.delete(code);
      return;
    }
    if (room.hostId === s.playerId) room.hostId = room.members[0]!;
    this.broadcastRoom(code);
  }

  startGame(s: Session, config?: Partial<KazooConfig>) {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room) return this.error(s, "Not in a room");
    if (room.hostId !== s.playerId) return this.error(s, "Only the host can start");
    if (room.match && !room.match.outcome) return this.error(s, "Game already running");
    room.config = { ...room.config, ...sanitizeConfig(config) };
    try {
      room.match = new Match(Kazoo, [...room.members], randomUUID(), room.config);
    } catch (e) {
      return this.error(s, (e as Error).message);
    }
    this.broadcastRoom(room.code);
    this.broadcastState(room);
  }

  action(s: Session, action: KazooAction) {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room?.match) return this.error(s, "No game in progress");
    const r = room.match.dispatch(s.playerId, action);
    if (!r.ok) return this.error(s, r.error);
    this.broadcastState(room);
  }

  private broadcastRoom(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    const info: RoomInfo = {
      code,
      hostId: room.hostId,
      started: !!room.match,
      config: room.config,
      players: room.members.map((id) => {
        const s = this.sessions.get(id)!;
        return { id, name: s.name, connected: !!s.send };
      }),
    };
    for (const id of room.members) this.sessions.get(id)?.send?.({ t: "room", room: info });
    if (room.match) this.broadcastState(room); // resync reconnecting players
  }

  private broadcastState(room: Room) {
    const m = room.match!;
    for (const id of room.members) {
      this.sessions.get(id)?.send?.({
        t: "state",
        view: m.viewFor(id), // each player only gets their own redacted view
        activePlayers: m.activePlayers,
        outcome: m.outcome,
        seq: m.log.length,
      });
    }
  }

  private error(s: Session, message: string) {
    s.send?.({ t: "error", message });
  }
}

function sanitizeConfig(c?: Partial<KazooConfig>): Partial<KazooConfig> {
  const out: Partial<KazooConfig> = {};
  if (c && Number.isInteger(c.handSize) && c.handSize! >= 1 && c.handSize! <= 10) {
    out.handSize = c.handSize;
  }
  return out;
}
