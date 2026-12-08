import { useEffect, useState } from "react";
import { isRed, type Card } from "@kazoo/engine";

export const RANK = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
// U+FE0E forces the plain text glyph (otherwise some phones draw an emoji heart).
export const SUIT = { S: "♠\uFE0E", H: "♥\uFE0E", D: "♦\uFE0E", C: "♣\uFE0E" } as const;
export const cardLabel = (c: Card) => `${RANK[c.rank]}${SUIT[c.suit]}`;
const NAMES: Record<number, string> = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };
export const rankName = (rank: number) => NAMES[rank] ?? String(rank);

/** Inline "Q♥" with a red suit for hearts and diamonds. */
export function CardName({ card }: { card: Card }) {
  return (
    <span className="cardname">
      {RANK[card.rank]}
      <span className={isRed(card) ? "suit red" : "suit"}>{SUIT[card.suit]}</span>
    </span>
  );
}

export type CardSize = "xs" | "sm" | "md" | "lg" | "xl";

export function Face({ card, size = "lg", className = "" }: { card: Card; size?: CardSize; className?: string }) {
  return (
    <div className={`pc ${size} face ${isRed(card) ? "red" : ""} ${className}`} aria-label={cardLabel(card)}>
      <span className="r">{RANK[card.rank]}</span>
      <span className="s">{SUIT[card.suit]}</span>
      <span className="big">{SUIT[card.suit]}</span>
    </div>
  );
}

export function Back({ size = "lg", className = "" }: { size?: CardSize; className?: string }) {
  return <div className={`pc ${size} back ${className}`} />;
}

export type SlotMode = "target" | "armed" | "selected" | null;

/**
 * One card position in front of a player. Face down unless `revealed` (a peek),
 * in which case it flips over; it flips back (and forgets the card) afterwards.
 */
export function Slot(props: {
  has: boolean;
  revealed: Card | null;
  size: CardSize;
  mode?: SlotMode;
  onTap?: (() => void) | null;
  label: string;
}) {
  const { has, revealed, size, mode, onTap, label } = props;
  const [face, setFace] = useState<Card | null>(revealed);
  useEffect(() => {
    if (revealed) return setFace(revealed);
    const t = setTimeout(() => setFace(null), 600); // after the flip-back finishes
    return () => clearTimeout(t);
  }, [revealed]);

  return (
    <button className={`slot ${mode ?? ""}`} disabled={!onTap} onClick={onTap ?? undefined} aria-label={label}>
      {!has ? (
        <div className={`pc ${size} empty`} />
      ) : (
        <div className={`flipper ${revealed ? "flipped" : ""}`}>
          <Back size={size} />
          <div className="flip-face">{face && <Face card={face} size={size} />}</div>
        </div>
      )}
    </button>
  );
}
