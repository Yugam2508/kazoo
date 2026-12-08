import { Rng } from "./rng.js";
import { SYSTEM } from "./types.js";
import type {
  DispatchResult,
  GameDefinition,
  LoggedAction,
  MatchRecord,
  MatchSnapshot,
  Outcome,
  PlayerId,
} from "./types.js";

/**
 * Runs one match of any GameDefinition. Used identically by the server
 * (authoritative), by the client for local/pass-and-play games, and by
 * tests/bots. Owns state, RNG state and the action log.
 */
export class Match<S, A, V, C> {
  private _state: S;
  private rngState: number;
  private readonly _log: LoggedAction<A>[] = [];
  private _outcome: Outcome | null = null;
  /** Number of actions applied since the match started (survives snapshots). */
  private _seq = 0;

  constructor(
    readonly game: GameDefinition<S, A, V, C>,
    readonly players: PlayerId[],
    readonly seed: string,
    readonly config: C = game.defaultConfig,
  ) {
    if (new Set(players).size !== players.length) throw new Error("Duplicate player ids");
    if (players.length < game.minPlayers || players.length > game.maxPlayers) {
      throw new Error(
        `${game.name} needs ${game.minPlayers}-${game.maxPlayers} players, got ${players.length}`,
      );
    }
    const rng = Rng.fromSeed(seed);
    this._state = game.setup({ players, config, rng });
    this.rngState = rng.state;
    this._outcome = game.outcome(this._state);
  }

  get state(): S {
    return this._state;
  }
  get outcome(): Outcome | null {
    return this._outcome;
  }
  /** Actions applied in this process (a restored match starts with an empty log). */
  get log(): readonly LoggedAction<A>[] {
    return this._log;
  }
  /** Total actions applied since the match started. */
  get seq(): number {
    return this._seq;
  }
  get activePlayers(): PlayerId[] {
    return this._outcome ? [] : this.game.activePlayers(this._state);
  }

  viewFor(player: PlayerId | null): V {
    return this.game.view(this._state, player);
  }

  /** Pending SYSTEM action the host should schedule, if any. */
  get timer(): { action: A; delayMs: number } | null {
    return this._outcome ? null : (this.game.timer?.(this._state) ?? null);
  }

  dispatchSystem(action: A): DispatchResult<S> {
    return this.dispatch(SYSTEM, action);
  }

  dispatch(player: PlayerId, action: A): DispatchResult<S> {
    if (this._outcome) return { ok: false, error: "Game is over" };
    if (player !== SYSTEM && !this.players.includes(player)) {
      return { ok: false, error: "Not in this match" };
    }
    const err = this.game.validate(this._state, player, action);
    if (err) return { ok: false, error: err };

    const rng = new Rng(this.rngState);
    this._state = this.game.apply(this._state, player, action, rng);
    this.rngState = rng.state;
    this._log.push({ seq: this._seq++, player, action });
    this._outcome = this.game.outcome(this._state);
    return { ok: true, state: this._state, outcome: this._outcome };
  }

  toRecord(): MatchRecord<A, C> {
    return {
      gameId: this.game.id,
      seed: this.seed,
      players: [...this.players],
      config: this.config,
      log: [...this._log],
    };
  }

  /** Everything needed to resume this match later (e.g. stored in a database row). */
  toSnapshot(): MatchSnapshot<S, C> {
    return {
      gameId: this.game.id,
      seed: this.seed,
      players: [...this.players],
      config: this.config,
      state: this._state,
      rngState: this.rngState,
      seq: this._seq,
      outcome: this._outcome,
    };
  }

  /** Resume a match from a snapshot without replaying its history. */
  static restore<S, A, V, C>(
    game: GameDefinition<S, A, V, C>,
    snap: MatchSnapshot<S, C>,
  ): Match<S, A, V, C> {
    if (snap.gameId !== game.id) throw new Error("Snapshot is for a different game");
    const m = Object.create(Match.prototype) as Match<S, A, V, C>;
    Object.assign(m, {
      game,
      players: [...snap.players],
      seed: snap.seed,
      config: snap.config,
      _state: snap.state,
      rngState: snap.rngState,
      _log: [],
      _outcome: snap.outcome,
      _seq: snap.seq,
    });
    return m;
  }

  /** Rebuild a match from a record (save games, reconnects, replays, cheat audits). */
  static replay<S, A, V, C>(
    game: GameDefinition<S, A, V, C>,
    record: MatchRecord<A, C>,
  ): Match<S, A, V, C> {
    if (record.gameId !== game.id) throw new Error("Record is for a different game");
    const m = new Match(game, record.players, record.seed, record.config);
    for (const entry of record.log) {
      const r = m.dispatch(entry.player, entry.action);
      if (!r.ok) throw new Error(`Replay failed at seq ${entry.seq}: ${r.error}`);
    }
    return m;
  }
}
