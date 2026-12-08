import type { KazooView, PlayerId, PlayerInfo } from "@kazoo/engine";
import { Face } from "./Card";
import { Avatar, Sheet } from "./bits";

export function Results(props: {
  view: KazooView;
  players: Record<PlayerId, PlayerInfo>;
  me: PlayerId;
  isHost: boolean;
  onNext: () => void;
  onPlayAgain: () => void;
  onLeave: () => void;
}) {
  const { view: v, players, me } = props;
  const r = v.lastRound!;
  const over = v.phase === "gameOver";
  const name = (id: PlayerId) => (id === me ? "You" : (players[id]?.name ?? "Player"));
  const ranked = [...v.players].sort((a, b) => v.totals[a]! - v.totals[b]!);
  const best = v.totals[ranked[0]!]!;
  const winners = ranked.filter((p) => v.totals[p] === best).map(name);
  const caller = name(r.caller);
  const beaten = !r.callerWon && v.players.some((p) => p !== r.caller && r.handScores[p]! < r.handScores[r.caller]!);
  const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

  return (
    <Sheet>
      <div className="label" style={{ margin: 0 }}>
        {over ? "Final scores" : `Round ${r.round} of ${v.config.rounds}`}
      </div>
      <h2>
        {over
          ? winners.length === 1
            ? winners[0] === "You"
              ? "You win! 🏆"
              : `${winners[0]} wins! 🏆`
            : `${winners.join(" & ")} share the win`
          : r.callerWon
            ? `${caller} called it right`
            : `${caller} got caught out`}
      </h2>
      <p className="muted" style={{ margin: 0 }}>
        {r.callerWon
          ? `${caller} called Kazoo with the lowest hand.`
          : `${caller} called Kazoo but ${caller === "You" ? "were" : "was"} ${beaten ? "beaten" : "matched"} — that's +${v.config.callerPenalty}.`}
      </p>

      <div className="results-list">
        {ranked.map((p) => {
          const pts = r.points[p]!;
          return (
            <div className="result-row" key={p}>
              <Avatar i={players[p]?.avatar ?? 0} size={40} />
              <div className="who">
                <div style={{ fontWeight: 600 }}>
                  {name(p)}
                  {p === r.caller && <span className="pill" style={{ marginLeft: 8 }}>Kazoo</span>}
                </div>
                <div className="mini">
                  {r.hands[p]!.length ? (
                    r.hands[p]!.map((c) => <Face key={c.id} card={c} size="xs" />)
                  ) : (
                    <span className="muted" style={{ fontSize: 13 }}>
                      No cards
                    </span>
                  )}
                </div>
              </div>
              <div className={`pts ${pts < 0 || (p === r.caller && pts === 0) ? "good" : pts > 0 ? "bad" : ""}`}>
                {sign(pts)}
              </div>
              <div className="total">{v.totals[p]}</div>
            </div>
          );
        })}
      </div>

      {over ? (
        <div className="stack">
          {props.isHost ? (
            <button className="btn primary block" onClick={props.onPlayAgain}>
              Play again
            </button>
          ) : (
            <p className="center-text muted">The host can start a new game.</p>
          )}
          <button className="btn secondary block" onClick={props.onLeave}>
            Leave
          </button>
        </div>
      ) : (
        <button className="btn primary block" onClick={props.onNext}>
          Next round
        </button>
      )}
    </Sheet>
  );
}
