import { Kazoo, Match, type KazooAction, type KazooConfig } from "@kazoo/engine";
import { Emitter, type GameSession, type GameSnapshot } from "./session";

/** Pass-and-play on one device: the full engine runs in the client. */
export class LocalGame implements GameSession {
  readonly mode = "local" as const;
  private match;
  private names: Record<string, string> = {};
  private err: string | null = null;
  private emitter = new Emitter();
  private snap: GameSnapshot | null = null;

  constructor(playerNames: string[], config?: Partial<KazooConfig>) {
    const ids = playerNames.map((_, i) => `p${i + 1}`);
    ids.forEach((id, i) => (this.names[id] = playerNames[i] || `Player ${i + 1}`));
    this.match = new Match(Kazoo, ids, crypto.randomUUID(), { ...Kazoo.defaultConfig, ...config });
    this.refresh();
  }

  private refresh() {
    const m = this.match;
    // Show the board from the perspective of whoever is to act.
    const viewer = m.activePlayers[0] ?? null;
    this.snap = {
      view: m.viewFor(viewer),
      activePlayers: m.activePlayers,
      outcome: m.outcome,
      names: this.names,
    };
    this.emitter.emit();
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
    const player = this.match.activePlayers[0];
    if (!player) return;
    const r = this.match.dispatch(player, action);
    this.err = r.ok ? null : r.error;
    this.refresh();
  }

  dispose() {}
}
