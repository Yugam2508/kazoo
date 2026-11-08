import { useEffect, useState } from "react";
import { POWERS, type KazooAction, type KazooView, type Reveal } from "@kazoo/engine";
import type { OnlineClient } from "../net/online";
import { useSubscribe } from "../net/useSession";
import { CardBack, CardFace, cardLabel } from "./cards";
import { describe } from "./events";
import { RoundResults } from "./RoundResults";

/** How long a peeked card stays face-up before it's hidden for good. */
const REVEAL_MS = 3500;

type SlotHandler = (() => void) | null;

export function Table({ client, onExit }: { client: OnlineClient; onExit: () => void }) {
  useSubscribe(client);
  const snap = client.snapshot();

  // Local UI modes
  const [armed, setArmed] = useState(false); // next card tap = match attempt
  const [peekSel, setPeekSel] = useState<number[]>([]);
  const [takeMode, setTakeMode] = useState(false);
  const [swapMine, setSwapMine] = useState<number | null>(null);
  const [shown, setShown] = useState<Reveal | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const v = snap?.view;
  const stageKey = v ? `${v.phase}|${v.currentPlayer}|${v.stage.kind}|${v.stage.step}|${v.round}` : "";
  useEffect(() => {
    setTakeMode(false);
    setSwapMine(null);
    setPeekSel([]);
  }, [stageKey]);

  // Disarm Match when the matching window closes.
  useEffect(() => {
    if (v && !v.matchOpen) setArmed(false);
  }, [v?.matchOpen]);

  // Show each private reveal once, then tell the server we've seen it.
  useEffect(() => {
    if (!v?.reveal) return;
    setShown(v.reveal);
    const t = setTimeout(() => {
      setShown(null);
      client.act({ type: "ackReveal" });
    }, REVEAL_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.reveal?.id]);

  useEffect(() => {
    const e = client.lastError();
    if (!e || !client.errAt) return;
    setToast(e);
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [client.errAt]);

  if (!snap || !v || !v.you) return <div className="center">Waiting for game…</div>;
  const me = v.you;
  const name = (id: string) => (id === me ? "You" : (snap.names[id] ?? "?"));
  const act = (a: KazooAction) => client.act(a);

  const myTurn = v.phase === "play" && v.currentPlayer === me && !v.owesGive;
  const needPeek = v.phase === "peek" && !v.peeked.includes(me);
  const peekNeed = Math.min(v.config.peekCount, v.hands[me]!.filter(Boolean).length);
  const canMatch =
    (v.phase === "play" || v.phase === "lastCall") && !!v.discardTop && v.matchOpen && !v.owesGive;

  /** What tapping a given card does right now (null = nothing). */
  const slotAction = (owner: string, slot: number): SlotHandler => {
    if (!v.hands[owner]![slot]) return null;
    if (armed) {
      return () => {
        setArmed(false);
        act({ type: "match", target: owner, slot });
      };
    }
    if (v.owesGive) return owner === me ? () => act({ type: "give", slot }) : null;
    if (needPeek && owner === me) {
      return () =>
        setPeekSel((sel) =>
          sel.includes(slot) ? sel.filter((s) => s !== slot) : sel.length < peekNeed ? [...sel, slot] : sel,
        );
    }
    if (!myTurn) return null;
    const st = v.stage;
    if (st.kind === "start" && takeMode && owner === me) return () => act({ type: "takeDiscard", slot });
    if (st.kind === "holding" && owner === me) return () => act({ type: "replace", slot });
    if (st.kind === "power") {
      if (st.step === "peekOwn" && owner === me) return () => act({ type: "peekOwn", slot });
      if (st.step === "peekOther" && owner !== me) return () => act({ type: "peekOther", target: owner, slot });
      if (st.step === "swap") {
        if (owner === me) return () => setSwapMine(slot === swapMine ? null : slot);
        if (swapMine !== null)
          return () => act({ type: "swap", slot: swapMine, target: owner, targetSlot: slot });
      }
    }
    return null;
  };

  const revealed = (owner: string, slot: number) =>
    shown?.items.find((i) => i.owner === owner && i.slot === slot)?.card ?? null;

  const slots = (owner: string, size: "sm" | "lg") => (
    <div className="slots">
      {v.hands[owner]!.map((has, i) => {
        const handler = slotAction(owner, i);
        const card = revealed(owner, i);
        const selected = (owner === me && (peekSel.includes(i) || swapMine === i)) || false;
        return (
          <button
            key={i}
            className={`slot ${handler ? "tappable" : ""} ${selected ? "selected" : ""} ${armed && handler ? "armed" : ""}`}
            disabled={!handler}
            onClick={handler ?? undefined}
            aria-label={`${name(owner)} card ${i + 1}`}
          >
            {!has ? (
              <div className={`card empty ${size === "lg" ? "lg" : "sm"}`} />
            ) : card ? (
              <CardFace card={card} size={size === "lg" ? "lg" : "sm"} glow />
            ) : (
              <CardBack size={size === "lg" ? "lg" : "sm"} label={size === "lg" ? String(i + 1) : undefined} />
            )}
          </button>
        );
      })}
    </div>
  );

  // Seat opponents in turn order starting after me.
  const myIdx = v.players.indexOf(me);
  const opponents = [...v.players.slice(myIdx + 1), ...v.players.slice(0, myIdx)];

  const results = v.phase === "roundOver" || v.phase === "gameOver";

  return (
    <div className="table">
      <header className="bar">
        <button className="ghost" onClick={onExit}>
          ← Leave
        </button>
        <span className="round">Round {v.round} of {v.config.rounds}</span>
        <span className={`conn ${client.status}`}>{client.status === "online" ? "" : client.status}</span>
      </header>

      <section className="opponents">
        {opponents.map((p) => (
          <div key={p} className={`seat ${v.currentPlayer === p ? "active" : ""}`}>
            <div className="seat-head">
              <span className="seat-name">{name(p)}</span>
              <span className="seat-total">{v.totals[p]}</span>
            </div>
            <div className="badges">
              {v.caller === p && <span className="badge kazoo">KAZOO</span>}
              {v.owing.includes(p) && <span className="badge">giving a card</span>}
              {v.phase === "peek" && !v.peeked.includes(p) && <span className="badge">peeking…</span>}
            </div>
            {slots(p, "sm")}
          </div>
        ))}
      </section>

      <section className="center-piles">
        <div className="pile">
          <CardBack size="lg" />
          <span className="pile-label">Deck · {v.deckCount}</span>
        </div>
        <div className={`pile ${takeMode ? "selected" : ""}`}>
          {v.discardTop ? <CardFace card={v.discardTop} size="lg" /> : <div className="card empty lg" />}
          <span className="pile-label">Face up</span>
        </div>
        {v.held && (
          <div className="pile held">
            <CardFace card={v.held} size="lg" glow />
            <span className="pile-label">You drew</span>
          </div>
        )}
      </section>

      <section className="log" aria-live="polite">
        {v.events
          .slice(-4)
          .reverse()
          .map((e) => (
            <div key={e.seq}>{describe(e, name)}</div>
          ))}
      </section>

      <section className={`me seat ${v.currentPlayer === me ? "active" : ""}`}>
        <div className="seat-head">
          <span className="seat-name">
            You {v.caller === me && <span className="badge kazoo">KAZOO</span>}
          </span>
          <span className="seat-total">{v.totals[me]} pts</span>
        </div>
        {slots(me, "lg")}
      </section>

      <footer className="actions">
        <div className="prompt">{prompt(v, me, name, { takeMode, swapMine, armed, peekSel, peekNeed })}</div>
        <div className="buttons">
          {needPeek && (
            <button
              disabled={peekSel.length !== peekNeed}
              onClick={() => act({ type: "peekInitial", slots: peekSel })}
            >
              Look ({peekSel.length}/{peekNeed})
            </button>
          )}
          {myTurn && v.stage.kind === "start" && (
            <>
              <button onClick={() => act({ type: "drawDeck" })}>Draw</button>
              <button className={takeMode ? "on" : "alt"} onClick={() => setTakeMode((t) => !t)}>
                Take {v.discardTop ? cardLabel(v.discardTop) : ""}
              </button>
              {!v.caller && (
                <button className="kazoo-btn" onClick={() => act({ type: "callKazoo" })}>
                  Kazoo!
                </button>
              )}
            </>
          )}
          {myTurn && v.stage.kind === "holding" && v.held && (
            <button onClick={() => act({ type: "playDrawn" })}>
              Play it{POWERS[v.held.rank] ? " (power)" : ""}
            </button>
          )}
          {myTurn && v.stage.kind === "power" && (
            <button className="alt" onClick={() => act({ type: "skipPower" })}>
              Skip
            </button>
          )}
          {canMatch && (
            <button className={`match-btn ${armed ? "on" : ""}`} onClick={() => setArmed((a) => !a)}>
              {armed ? "Cancel" : `Match ${v.discardTop ? cardLabel(v.discardTop) : ""}`}
            </button>
          )}
        </div>
      </footer>

      {toast && <div className="toast">{toast}</div>}
      {results && v.lastRound && (
        <RoundResults
          view={v}
          name={name}
          isHost={client.room?.hostId === me}
          onNext={() => act({ type: "nextRound" })}
          onPlayAgain={() => client.startGame(v.config)}
          onExit={onExit}
        />
      )}
    </div>
  );
}

function prompt(
  v: KazooView,
  me: string,
  name: (id: string) => string,
  ui: { takeMode: boolean; swapMine: number | null; armed: boolean; peekSel: number[]; peekNeed: number },
): string {
  if (ui.armed) return "Tap the card you think matches the face-up card";
  if (v.owesGive) return `Give one of your cards to ${name(v.owesGive.to)} — tap it`;
  if (v.phase === "peek") {
    return v.peeked.includes(me)
      ? "Waiting for others to look at their cards…"
      : `Pick ${ui.peekNeed} of your cards to look at — remember them!`;
  }
  if (v.phase === "lastCall") return "Last chance to match…";
  if (v.phase !== "play") return "";
  if (v.currentPlayer !== me) {
    const who = name(v.currentPlayer!);
    if (v.stage.kind === "power") return `${who} is using a power (${v.stage.step})`;
    return `${who}'s turn${v.caller ? " — final lap" : ""}`;
  }
  switch (v.stage.kind) {
    case "start":
      return ui.takeMode
        ? "Tap one of your cards to swap with the face-up card"
        : v.caller
          ? "Your final turn: draw or take the face-up card"
          : "Draw, take the face-up card, or call Kazoo";
    case "holding":
      return "Tap one of your cards to replace it, or play the drawn card";
    case "power":
      switch (v.stage.step) {
        case "peekOwn":
          return "Power: tap one of your cards to look at it";
        case "peekOther":
          return "Power: tap an opponent's card to look at it";
        case "swap":
          return ui.swapMine === null
            ? "Power: tap one of your cards to swap (or skip)"
            : "Now tap an opponent's card to swap with";
      }
  }
  return "";
}
