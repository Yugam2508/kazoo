import { useEffect, useState, type ReactNode } from "react";

export const AVATARS = ["🦊", "🐼", "🐸", "🦁", "🐨", "🐯", "🐵", "🐰", "🐻", "🐧", "🦉", "🐙"];

export function Avatar({ i, size = 36, active = false }: { i: number; size?: number; active?: boolean }) {
  return (
    <div
      className={`avatar ${active ? "active" : ""}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.56) }}
      aria-hidden
    >
      {AVATARS[((i % AVATARS.length) + AVATARS.length) % AVATARS.length]}
    </div>
  );
}

export function Sheet({ onClose, children }: { onClose?: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {onClose && <div className="grabber" />}
        {children}
      </div>
    </div>
  );
}

export function Segmented<T extends number | string>(props: {
  options: T[];
  value: T;
  onChange: (v: T) => void;
  format?: (v: T) => string;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={String(o)}
          role="radio"
          aria-checked={o === props.value}
          className={o === props.value ? "on" : ""}
          onClick={() => props.onChange(o)}
        >
          {props.format ? props.format(o) : String(o)}
        </button>
      ))}
    </div>
  );
}

/** A short message at the top of the screen that fades away. */
export function useToast(): [ReactNode, (msg: string, tone?: "bad" | "plain") => void] {
  const [t, setT] = useState<{ msg: string; tone: string; at: number } | null>(null);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), 2600);
    return () => clearTimeout(h);
  }, [t]);
  const node = t ? (
    <div key={t.at} className={`toast ${t.tone}`} role="status">
      {t.msg}
    </div>
  ) : null;
  return [node, (msg, tone = "plain") => setT({ msg, tone, at: Date.now() })];
}

export const vibrate = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
};
