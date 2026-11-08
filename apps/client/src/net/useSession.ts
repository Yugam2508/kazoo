import { useEffect, useReducer } from "react";

/** Re-render whenever a session (local or online) emits a change. */
export function useSubscribe(source: { subscribe(fn: () => void): () => void } | null) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => source?.subscribe(bump), [source]);
}
