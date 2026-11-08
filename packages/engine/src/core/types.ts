import type { Rng } from "./rng.js";

export type PlayerId = string;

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

  /** Players allowed to act right now (supports simultaneous turns). */
  activePlayers(state: S): PlayerId[];

  /** Return an error message if the action is illegal, else null. */
  validate(state: S, player: PlayerId, action: A): string | null;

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

export type DispatchResult<S> =
  | { ok: true; state: S; outcome: Outcome | null }
  | { ok: false; error: string };
