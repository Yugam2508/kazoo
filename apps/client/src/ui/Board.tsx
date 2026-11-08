import type { GameSession } from "../net/session";
import { useSubscribe } from "../net/useSession";

/**
 * PLACEHOLDER board for the placeholder rules. Gets rebuilt once the real
 * Kazoo rules are in — the session plumbing around it stays the same.
 */
export function Board({ session, onExit }: { session: GameSession; onExit: () => void }) {
  useSubscribe(session);
  const snap = session.snapshot();
  if (!snap) return <div className="center">Waiting for game…</div>;
  const { view, outcome, names, activePlayers } = snap;
  const myTurn = !!view.you && activePlayers.includes(view.you);
  const name = (id: string) => names[id] ?? id.slice(0, 6);
  const error = session.lastError();

  return (
    <div className="board">
      <header className="bar">
        <button className="ghost" onClick={onExit}>
          ← Leave
        </button>
        <span>
          {outcome
            ? outcome.kind === "draw"
              ? "Draw!"
              : `${outcome.winners.map(name).join(" & ")} wins!`
            : view.currentPlayer
              ? myTurn
                ? session.mode === "local"
                  ? `${name(view.currentPlayer)}'s turn`
                  : "Your turn"
                : `Waiting for ${name(view.currentPlayer)}`
              : ""}
        </span>
        <span />
      </header>

      <section className="seats">
        {view.players.map((p) => (
          <div key={p} className={`seat ${view.currentPlayer === p ? "active" : ""}`}>
            <div className="seat-name">
              {name(p)}
              {p === view.you && session.mode === "online" ? " (you)" : ""}
            </div>
            <div className="seat-meta">
              {view.handCounts[p]} in hand · {view.scores[p]} pts
            </div>
            <div className="pile">
              {view.played[p]!.map((c) => (
                <span key={c.id} className="card small">
                  {c.value}
                </span>
              ))}
            </div>
          </div>
        ))}
      </section>

      {error && <div className="error">{error}</div>}

      <section className="hand">
        {view.yourHand.map((c) => (
          <button
            key={c.id}
            className="card"
            disabled={!myTurn || !!outcome}
            onClick={() => session.act({ type: "play", cardId: c.id })}
          >
            {c.value}
          </button>
        ))}
      </section>
    </div>
  );
}
