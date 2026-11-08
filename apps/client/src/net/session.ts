import type { KazooAction, KazooView, Outcome, PlayerId } from "@kazoo/engine";

/** What the game screen needs, regardless of local vs online play. */
export interface GameSnapshot {
  view: KazooView;
  activePlayers: PlayerId[];
  outcome: Outcome | null;
  names: Record<PlayerId, string>;
}

/**
 * The UI talks only to this interface, so the same board works for
 * pass-and-play, online, and (later) vs-bot games.
 */
export interface GameSession {
  readonly mode: "local" | "online";
  snapshot(): GameSnapshot | null;
  subscribe(fn: () => void): () => void;
  act(action: KazooAction): void;
  /** Error from the last action, if any. */
  lastError(): string | null;
  dispose(): void;
}

export class Emitter {
  private fns = new Set<() => void>();
  on(fn: () => void) {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }
  emit() {
    for (const f of this.fns) f();
  }
}

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable (private mode etc.) — fine */
    }
  },
};
