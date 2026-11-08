import { isRed, type Card } from "@kazoo/engine";

const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" } as const;

export const cardLabel = (c: Card) => `${RANKS[c.rank]}${SUIT_SYMBOL[c.suit]}`;

type Size = "sm" | "md" | "lg";

export function CardFace({ card, size = "md", glow }: { card: Card; size?: Size; glow?: boolean }) {
  return (
    <div className={`card face ${size} ${isRed(card) ? "red" : ""} ${glow ? "glow" : ""}`}>
      <span className="rank">{RANKS[card.rank]}</span>
      <span className="suit">{SUIT_SYMBOL[card.suit]}</span>
    </div>
  );
}

export function CardBack({ size = "md", label }: { size?: Size; label?: string }) {
  return (
    <div className={`card back ${size}`}>
      {label && <span className="back-label">{label}</span>}
    </div>
  );
}
