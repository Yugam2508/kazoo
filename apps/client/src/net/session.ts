import type { KazooView, Outcome, PlayerId } from "@kazoo/engine";

/** What the table screen needs. */
export interface GameSnapshot {
  view: KazooView;
  activePlayers: PlayerId[];
  outcome: Outcome | null;
  names: Record<PlayerId, string>;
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
