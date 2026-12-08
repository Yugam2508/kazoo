import type { Rng } from "./rng.js";

export type PlayerId = string;

/** Pseudo-player used for actions the server triggers itself (timers). */
export const SYSTEM: PlayerId = "__system__";

export interface SetupContext<Config> {
  /** Seat order. players[0] is seat 0. */
  players: readonly PlayerId[];
  config: Config;
  rng: Rng;
}

export type Outcome =
  | { kind: "win"; winners: PlayerId[]; reason?: string }
  | { kind: "draw"; reason?: string };

/**
 * Everything that defines a game's rules. Implementations must be PURE:
 * no I/O, no Date.now(), no Math.random() — use the provided Rng.
 * `apply` must not mutate `state`; return a new state object.
 *
 * S = full authoritative state (server-side truth, may contain secrets)
 * A = action a player can submit
 * V = what a specific player is allowed to see
 * C = match config (variants, house rules, target score, ...)
 */
export interface GameDefinition<S, A, V, C = Record<string, never>> {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  defaultConfig: C;

  setup(ctx: SetupContext<C>): S;

  /**
   * Players whose turn it is / who the game is waiting on (for UI).
   * NOT an access check: games with out-of-turn actions (e.g. matching)
   * enforce who may do what in `validate`.
   */
  activePlayers(state: S): PlayerId[];

  /** Return an error message if the action is illegal, else null. `player` may be SYSTEM. */
  validate(state: S, player: PlayerId, action: A): string | null;

  /**
   * Optional: an action the host should dispatch as SYSTEM after a delay
   * (grace windows, turn timers). Re-evaluated after every action.
   */
  timer?(state: S): { action: A; delayMs: number } | null;

  /** Apply a validated action. */
  apply(state: S, player: PlayerId, action: A, rng: Rng): S;

  /** Game over? */
  outcome(state: S): Outcome | null;

  /** Redact hidden information for one player. `null` = spectator. */
  view(state: S, player: PlayerId | null): V;

  /** Optional: enumerate legal moves (used by bots, hints, UI highlighting). */
  legalActions?(state: S, player: PlayerId): A[];
}

export interface LoggedAction<A> {
  seq: number;
  player: PlayerId;
  action: A;
}

/** Everything needed to reproduce a match exactly. */
export interface MatchRecord<A, C> {
  gameId: string;
  seed: string;
  players: PlayerId[];
  config: C;
  log: LoggedAction<A>[];
}

/** A resumable point-in-time copy of a match (JSON-serialisable). */
export interface MatchSnapshot<S, C> {
  gameId: string;
  seed: string;
  players: PlayerId[];
  config: C;
  state: S;
  rngState: number;
  seq: number;
  outcome: Outcome | null;
}

export type DispatchResult<S> =
  | { ok: true; state: S; outcome: Outcome | null }
  | { ok: false; error: string };
