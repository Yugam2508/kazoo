import { useEffect, useState, type ReactNode } from "react";
import { POWERS, type PlayerId, type PowerStep, type Reveal } from "@kazoo/engine";
import type { GameClient } from "../net/client";
import { useSubscribe } from "../net/useSession";
import { Back, CardName, Face, Slot, cardLabel, rankName, type CardSize, type SlotMode } from "./Card";
import { Avatar, Sheet, useToast, vibrate } from "./bits";
import { describe } from "./events";
import { HowTo } from "./HowTo";
import { Results } from "./Results";

/** How long a peeked card stays face up before it's hidden for good. */
const REVEAL_MS = 3500;
const FIRST_LOOK_MS = 5000;

const POWER_USE: Record<number, string> = {
  7: "look at one of your cards",
  8: "look at one of your cards",
  9: "look at someone else's card",
  10: "look at someone else's card",
  11: "swap a card with someone",
  12: "look, look, then swap",
};
const POWER_DOING: Record<PowerStep, string> = {
  peekOwn: "Looking at one of their own cards…",
  peekOther: "Looking at someone's card…",
  swap: "Deciding whether to swap…",
};

/** Opponent layout: 1 → one wide panel, 2 → side by side, 3–4 → a row each, 5+ → compact 3-column grid. */
const seatLayout = (n: number): { cls: string; size: CardSize } =>
  n === 1
    ? { cls: "solo", size: "md" }
    : n === 2
      ? { cls: "cols", size: "sm" }
      : n <= 4
        ? { cls: "rows", size: "sm" }
        : { cls: "grid3", size: "xs" };

export function Table({ client }: { client: GameClient }) {
  useSubscribe(client);
  const snap = client.snapshot();
  const room = client.room;
  const v = snap?.view;
  const me = v?.you ?? null;

  const [armed, setArmed] = useState(false); // next card tap = match attempt
  const [peekSel, setPeekSel] = useState<number[]>([]);
  const [takeMode, setTakeMode] = useState(false);
  const [swapMine, setSwapMine] = useState<number | null>(null);
  const [shown, setShown] = useState<Reveal | null>(null);
  const [sheet, setSheet] = useState<null | "menu" | "help" | "kazoo">(null);
  const [toast, showToast] = useToast();

  // Reset half-finished selections whenever the game moves on.
  const stageKey = v ? `${v.phase}|${v.round}|${v.currentPlayer}|${v.stage.kind}|${v.stage.step}` : "";
  useEffect(() => {
    setTakeMode(false);
    setSwapMine(null);
    setPeekSel([]);
  }, [stageKey]);
  useEffect(() => {
    if (!v?.matchOpen) setArmed(false);
  }, [v?.matchOpen]);

  // Show each private peek once, then tell the server it's been seen.
  useEffect(() => {
    const r = v?.reveal;
    if (!r) return;
    setShown(r);
    vibrate(15);
    const t = setTimeout(
      () => {
        setShown(null);
        client.act({ type: "ackReveal" });
      },
      r.items.length > 1 ? FIRST_LOOK_MS : REVEAL_MS,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.reveal?.id]);

  // Starting look: send as soon as two cards are picked.
  const needPeek = !!v && !!me && v.phase === "peek" && !v.peeked.includes(me);
  const peekNeed = v && me ? Math.min(v.config.peekCount, v.hands[me]!.filter(Boolean).length) : 2;
  useEffect(() => {
    if (!needPeek || peekSel.length !== peekNeed) return;
    const t = setTimeout(() => client.act({ type: "peekInitial", slots: peekSel }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needPeek, peekSel.join(",")]);

  const myTurn = !!v && v.phase === "play" && v.currentPlayer === me && !v.owesGive;
  useEffect(() => {
    if (myTurn) vibrate(30);
  }, [myTurn]);

  const lastEvent = v?.events[v.events.length - 1];
  useEffect(() => {
    if (!lastEvent || lastEvent.k !== "match" || lastEvent.p !== me) return;
    if (lastEvent.ok) showToast("Matched!");
    else showToast(`Not a match — it was a ${cardLabel(lastEvent.card)}. You take a penalty card.`, "bad");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastEvent?.seq]);

  if (!snap || !v || !me || !room) return <div className="splash">Loading…</div>;

  const players = snap.players;
  const name = (id: PlayerId) => (id === me ? "You" : (players[id]?.name ?? "Player"));
  const isHost = room.hostId === me;
  const top = v.discardTop;
  const canMatch = (v.phase === "play" || v.phase === "lastCall") && !!top && v.matchOpen && !v.owesGive;
  const results = (v.phase === "roundOver" || v.phase === "gameOver") && !!v.lastRound;

  /** What tapping a card does right now (null = nothing). */
  const slotAction = (owner: PlayerId, slot: number): (() => void) | null => {
    if (!v.hands[owner]![slot]) return null;
    if (armed) {
      return () => {
        setArmed(false);
        client.act({ type: "match", target: owner, slot });
      };
    }
    if (v.owesGive) return owner === me ? () => client.act({ type: "give", slot }) : null;
    if (needPeek && owner === me) {
      return () =>
        setPeekSel((sel) =>
          sel.includes(slot) ? sel.filter((s) => s !== slot) : sel.length < peekNeed ? [...sel, slot] : sel,
        );
    }
    if (!myTurn) return null;
    const st = v.stage;
    if (st.kind === "start" && takeMode && owner === me) return () => client.act({ type: "takeDiscard", slot });
    if (st.kind === "holding" && owner === me) return () => client.act({ type: "replace", slot });
    if (st.kind === "power") {
      if (st.step === "peekOwn" && owner === me) return () => client.act({ type: "peekOwn", slot });
      if (st.step === "peekOther" && owner !== me) return () => client.act({ type: "peekOther", target: owner, slot });
      if (st.step === "swap") {
        if (owner === me) return () => setSwapMine(slot === swapMine ? null : slot);
        if (swapMine !== null) return () => client.act({ type: "swap", slot: swapMine, target: owner, targetSlot: slot });
      }
    }
    return null;
  };

  const slots = (owner: PlayerId, size: CardSize) =>
    v.hands[owner]!.map((has, i) => {
      const onTap = slotAction(owner, i);
      const selected = owner === me && (peekSel.includes(i) || swapMine === i);
      const mode: SlotMode = selected ? "selected" : onTap ? (armed ? "armed" : "target") : null;
      const revealed = shown?.items.find((it) => it.owner === owner && it.slot === i)?.card ?? null;
      return (
        <Slot
          key={i}
          has={has}
          revealed={revealed}
          size={size}
          mode={mode}
          onTap={onTap}
          label={`${name(owner)} card ${i + 1}`}
        />
      );
    });

  const prompt = (): { title: ReactNode; sub?: string } => {
    const topName = top ? rankName(top.rank) : "";
    if (armed) return { title: "Tap the matching card", sub: `Any ${topName} — yours or anyone's. A wrong guess costs a card.` };
    if (v.owesGive) return { title: `Give ${name(v.owesGive.to)} a card`, sub: "Tap one of yours. You won't see which one it is." };
    if (v.phase === "peek") {
      if (needPeek) return { title: `Look at ${peekNeed} of your cards`, sub: "Tap two cards. Remember them — you won't see them again!" };
      const waiting = v.players.filter((p) => !v.peeked.includes(p)).map(name);
      return { title: "Remember them!", sub: waiting.length ? `Waiting for ${waiting.join(", ")}…` : undefined };
    }
    if (v.phase === "lastCall") return { title: "Last chance to match", sub: "Cards are revealed in a moment" };
    if (results) return { title: "Round over" };
    const cur = v.currentPlayer!;
    if (cur !== me) {
      const who = name(cur);
      if (v.stage.kind === "power") return { title: `${who} played a ${rankName(v.stage.powerRank!)}`, sub: POWER_DOING[v.stage.step!] };
      if (v.stage.kind === "holding") return { title: `${who}'s turn`, sub: "Deciding what to do with a card…" };
      return {
        title: `${who}'s turn`,
        sub: v.caller ? "Final turns — then all cards are shown" : canMatch ? `Know where a ${topName} is? You can still match it.` : undefined,
      };
    }
    switch (v.stage.kind) {
      case "start":
        return takeMode
          ? { title: <>Take the <CardName card={top!} /></>, sub: "Tap the card of yours it should replace" }
          : {
              title: "Your turn",
              sub: v.caller ? "Your last turn: draw, or take the face-up card." : "Draw a card, take the face-up card, or call Kazoo.",
            };
      case "holding":
        return {
          title: <>You drew a <CardName card={v.held!} /></>,
          sub: POWERS[v.held!.rank]
            ? `Tap a card of yours to swap it in — or play it to ${POWER_USE[v.held!.rank]}.`
            : "Tap a card of yours to swap it in — or play it.",
        };
      case "power":
        switch (v.stage.step) {
          case "peekOwn":
            return { title: "Look at one of your cards", sub: "Tap the card you want to see" };
          case "peekOther":
            return { title: "Look at someone's card", sub: "Tap any card in front of another player" };
          default:
            return swapMine === null
              ? { title: "Swap a card?", sub: "Tap one of yours, then one of theirs — or skip" }
              : { title: "Now pick their card", sub: "Tap the card you want in exchange" };
        }
    }
    return { title: "" };
  };

  // Buttons for what you can do right now.
  const buttons: ReactNode[] = [];
  const draw = () => client.act({ type: "drawDeck" });
  if (armed) {
    buttons.push(
      <button key="cancel" className="btn secondary" onClick={() => setArmed(false)}>
        Cancel
      </button>,
    );
  } else {
    if (myTurn && v.stage.kind === "start") {
      if (takeMode) {
        buttons.push(
          <button key="untake" className="btn secondary" onClick={() => setTakeMode(false)}>
            Cancel
          </button>,
        );
      } else {
        buttons.push(
          <button key="draw" className="btn primary" onClick={draw}>
            Draw
          </button>,
        );
        if (top)
          buttons.push(
            <button key="take" className="btn secondary" onClick={() => setTakeMode(true)}>
              Take <CardName card={top} />
            </button>,
          );
        if (!v.caller)
          buttons.push(
            <button key="kazoo" className="btn accent" onClick={() => setSheet("kazoo")}>
              Kazoo!
            </button>,
          );
      }
    }
    if (myTurn && v.stage.kind === "holding" && v.held)
      buttons.push(
        <button key="play" className="btn primary" onClick={() => client.act({ type: "playDrawn" })}>
          {POWERS[v.held.rank] ? "Play it · use power" : <>Play the <CardName card={v.held} /></>}
        </button>,
      );
    if (myTurn && v.stage.kind === "power")
      buttons.push(
        <button key="skip" className="btn secondary" onClick={() => client.act({ type: "skipPower" })}>
          Skip
        </button>,
      );
    if (canMatch && !takeMode)
      buttons.push(
        <button key="match" className="btn secondary" onClick={() => setArmed(true)}>
          Match {top && <CardName card={top} />}
        </button>,
      );
  }

  const idx = v.players.indexOf(me);
  const opponents = [...v.players.slice(idx + 1), ...v.players.slice(0, idx)];
  const layout = seatLayout(opponents.length);
  const canDraw = myTurn && v.stage.kind === "start" && !armed && !takeMode;
  const canTake = myTurn && v.stage.kind === "start" && !armed && !!top;
  const p = prompt();

  return (
    <div className="screen table">
      <div className="topbar">
        <button className="round-btn" aria-label="Menu" onClick={() => setSheet("menu")}>
          ‹
        </button>
        <div className="title">
          {client.status === "online" ? `Round ${v.round} of ${v.config.rounds}` : "Reconnecting…"}
        </div>
        <button className="round-btn" aria-label="How to play" onClick={() => setSheet("help")}>
          ?
        </button>
      </div>

      <section className={`opponents ${layout.cls}`}>
        {opponents.map((o) => (
          <div key={o} className={`seat ${v.currentPlayer === o ? "active" : ""}`}>
            <div className="seat-id">
              <Avatar i={players[o]?.avatar ?? 0} size={32} active={v.currentPlayer === o} />
              <div className="seat-text">
                <span className="seat-name">{name(o)}</span>
                <span className="seat-score">
                  {v.caller === o ? (
                    <span className="pill">Kazoo</span>
                  ) : v.owing.includes(o) ? (
                    "giving a card…"
                  ) : v.phase === "peek" && !v.peeked.includes(o) ? (
                    "looking…"
                  ) : (
                    `${v.totals[o]} pts`
                  )}
                </span>
              </div>
            </div>
            <div className="seat-cards">{slots(o, layout.size)}</div>
          </div>
        ))}
      </section>

      <section className="middle">
        {v.caller && !results && (
          <span className="pill">
            {v.caller === me ? "You called Kazoo" : `${name(v.caller)} called Kazoo`} · final turns
          </span>
        )}
        <div className="piles">
          <button className={`pile ${canDraw ? "can" : ""}`} disabled={!canDraw} onClick={draw} aria-label="Draw a card">
            <Back size="lg" />
            <span className="pile-label">Deck</span>
          </button>
          <button
            className={`pile ${takeMode ? "selected" : canTake ? "can" : ""}`}
            disabled={!canTake}
            onClick={() => setTakeMode((t) => !t)}
            aria-label="Take the face-up card"
          >
            {top ? <Face key={top.id} card={top} size="lg" className="deal-in" /> : <div className="pc lg empty" />}
            <span className="pile-label">Face up</span>
          </button>
          {v.held && (
            <div className="pile drawn">
              <Face key={v.held.id} card={v.held} size="lg" className="deal-in" />
              <span className="pile-label">You drew</span>
            </div>
          )}
        </div>
        {v.phase === "lastCall" && (
          <div className="countdown">
            <div style={{ animationDuration: `${v.config.lastCallMs}ms` }} />
          </div>
        )}
        <div className="log-line" key={lastEvent?.seq ?? 0}>
          {lastEvent ? describe(lastEvent, name) : ""}
        </div>
      </section>

      <div className="prompt">
        <h2>{p.title}</h2>
        {p.sub && <p>{p.sub}</p>}
      </div>

      <section className="hand">{slots(me, "lg")}</section>

      <div className="actions">{buttons}</div>

      {sheet === "help" && (
        <Sheet onClose={() => setSheet(null)}>
          <HowTo />
        </Sheet>
      )}
      {sheet === "kazoo" && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>Call Kazoo?</h2>
          <p className="muted" style={{ lineHeight: 1.45 }}>
            Everyone else gets one more turn, then all cards are shown. If you have the lowest total you score 0 — but if
            anyone ties or beats you, you take {v.config.callerPenalty} points.
          </p>
          <div className="stack" style={{ marginTop: 18 }}>
            <button
              className="btn primary block"
              onClick={() => {
                setSheet(null);
                client.act({ type: "callKazoo" });
              }}
            >
              Call Kazoo
            </button>
            <button className="btn secondary block" onClick={() => setSheet(null)}>
              Not yet
            </button>
          </div>
        </Sheet>
      )}
      {sheet === "menu" && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>Leave the table?</h2>
          <p className="muted" style={{ lineHeight: 1.45 }}>
            Your seat is kept. To come back, join game <b style={{ color: "var(--text)" }}>{room.code}</b> again. While
            you're away, the others will wait on your turns.
          </p>
          <div className="stack" style={{ marginTop: 18 }}>
            <button className="btn secondary block" onClick={() => setSheet(null)}>
              Keep playing
            </button>
            <button className="btn danger block" onClick={() => void client.leave()}>
              Leave
            </button>
            {isHost && (
              <button
                className="btn ghost"
                onClick={() => {
                  setSheet(null);
                  client.end();
                }}
              >
                End the game for everyone
              </button>
            )}
          </div>
        </Sheet>
      )}
      {results && (
        <Results
          view={v}
          players={players}
          me={me}
          isHost={isHost}
          onNext={() => client.act({ type: "nextRound" })}
          onPlayAgain={() => client.start({ rounds: v.config.rounds, decks: v.config.decks })}
          onLeave={() => void client.leave()}
        />
      )}
      {toast}
    </div>
  );
}
