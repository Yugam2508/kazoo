import type { KazooView } from "@kazoo/engine";
import { CardFace } from "./cards";

const winnerLine = (names: string[]) =>
  `${names.join(" & ")} ${names.length === 1 && names[0] !== "You" ? "wins" : "win"}!`;

export function RoundResults(props: {
  view: KazooView;
  name: (id: string) => string;
  isHost: boolean;
  onNext: () => void;
  onPlayAgain: () => void;
  onExit: () => void;
}) {
  const { view: v, name } = props;
  const r = v.lastRound!;
  const over = v.phase === "gameOver";
  const ranked = [...v.players].sort((a, b) => v.totals[a]! - v.totals[b]!);
  const best = v.totals[ranked[0]!]!;
  const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

  return (
    <div className="overlay">
      <div className="results">
        <h2>
          {over ? winnerLine(ranked.filter((p) => v.totals[p] === best).map(name)) : `Round ${r.round} of ${v.config.rounds}`}
        </h2>
        <p className="hint">
          {name(r.caller)} called Kazoo{" "}
          {r.callerWon ? "and won the round" : `but was matched or beaten (+${v.config.callerPenalty})`}
        </p>
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Cards</th>
              <th>Hand</th>
              <th>Round</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((p) => (
              <tr key={p} className={p === r.caller ? "caller" : ""}>
                <td>{name(p)}</td>
                <td className="mini-cards">
                  {r.hands[p]!.map((c) => (
                    <CardFace key={c.id} card={c} size="sm" />
                  ))}
                </td>
                <td>{r.handScores[p]}</td>
                <td>{sign(r.points[p]!)}</td>
                <td>
                  <b>{v.totals[p]}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          {over ? "Final standings." : `Round ${r.round} of ${v.config.rounds}. Lowest total after the last round wins.`}
        </p>
        {over ? (
          <div className="row">
            {props.isHost && <button onClick={props.onPlayAgain}>Play again</button>}
            <button className="alt" onClick={props.onExit}>
              Leave
            </button>
          </div>
        ) : (
          <button onClick={props.onNext}>Next round</button>
        )}
      </div>
    </div>
  );
}
