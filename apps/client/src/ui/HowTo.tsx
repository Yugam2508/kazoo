import type { Card } from "@kazoo/engine";
import { Back, Face } from "./Card";

const c = (rank: number, suit: Card["suit"]): Card => ({ id: rank * 10 + "SHDC".indexOf(suit), rank, suit });

function Cap({ card, caption }: { card: Card | null; caption: string }) {
  return (
    <div className="card-cap">
      {card ? <Face card={card} size="sm" /> : <Back size="sm" />}
      {caption}
    </div>
  );
}

export function HowTo() {
  return (
    <div className="howto">
      <h2>How to play</h2>
      <p className="muted" style={{ margin: "0 0 4px" }}>
        A game of memory and nerve. Two minutes to learn.
      </p>

      <section>
        <h3>1 · Lowest score wins</h3>
        <p>Cards count their number. Jack 11, Queen 12. A red King is worth nothing; a black King is 13.</p>
        <div className="cards">
          <Cap card={c(1, "S")} caption="1" />
          <Cap card={c(10, "C")} caption="10" />
          <Cap card={c(11, "D")} caption="11" />
          <Cap card={c(12, "S")} caption="12" />
          <Cap card={c(13, "H")} caption="0" />
          <Cap card={c(13, "S")} caption="13" />
        </div>
      </section>

      <section>
        <h3>2 · Remember your cards</h3>
        <p>You get 4 cards face down. At the start you may look at 2 of them, once. After that, it's all memory.</p>
        <div className="cards">
          <Cap card={c(4, "H")} caption="seen" />
          <Cap card={c(9, "C")} caption="seen" />
          <Cap card={null} caption="?" />
          <Cap card={null} caption="?" />
        </div>
      </section>

      <section>
        <h3>3 · On your turn</h3>
        <p>
          <b>Draw</b> a card: swap it for one of yours, or play it. Or <b>take the face-up card</b> and swap it for
          one of yours. Whatever you swap out goes face up.
        </p>
      </section>

      <section>
        <h3>4 · Powers</h3>
        <p>When you play a card you just drew:</p>
        <p style={{ marginTop: 8 }}>
          <b>7 or 8</b> — look at one of your cards
          <br />
          <b>9 or 10</b> — look at someone else's card
          <br />
          <b>Jack</b> — swap a card of yours with someone's, without looking
          <br />
          <b>Queen</b> — look at yours, look at theirs, then swap if you like
        </p>
      </section>

      <section>
        <h3>5 · Match, any time</h3>
        <p>
          Know a card that matches the face-up one? Tap <b>Match</b> and throw it on — even when it's not your turn,
          until the next player starts. Matched someone else's card? Give them one of yours (no peeking). Got it wrong?
          You take an extra card.
        </p>
      </section>

      <section>
        <h3>6 · Call Kazoo</h3>
        <p>
          Think you're lowest? Call <b>Kazoo</b> instead of taking your turn. Everyone else gets one more turn, then all
          cards are shown. Lowest wins the round. But if anyone ties or beats you, you take 25 points.
        </p>
      </section>
    </div>
  );
}
