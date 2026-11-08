import { useState } from "react";
import { Kazoo } from "@kazoo/engine";
import type { OnlineClient } from "../net/online";
import { useSubscribe } from "../net/useSession";

export function Lobby({ client, onExit }: { client: OnlineClient; onExit: () => void }) {
  useSubscribe(client);
  const room = client.room;
  const isHost = room?.hostId === client.playerId;
  const [decks, setDecks] = useState(1);
  const [rounds, setRounds] = useState(Kazoo.defaultConfig.rounds);

  return (
    <div className="panel">
      <div className="status">Server: {client.status}</div>
      {room ? (
        <>
          <h2>
            Room <span className="code">{room.code}</span>
          </h2>
          <p className="hint">Share this code with friends.</p>
          <ul className="players">
            {room.players.map((p) => (
              <li key={p.id}>
                {p.name}
                {p.id === room.hostId ? " ★" : ""}
                {!p.connected ? " (offline)" : ""}
              </li>
            ))}
          </ul>
          {isHost ? (
            <>
              <h3>Settings</h3>
              <label>
                Decks
                <select value={decks} onChange={(e) => setDecks(Number(e.target.value))}>
                  <option value={1}>1 deck (52 cards)</option>
                  <option value={2}>2 decks (104 cards)</option>
                  <option value={3}>3 decks (156 cards)</option>
                </select>
              </label>
              <label>
                Number of rounds
                <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                  {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? "round" : "rounds"}
                    </option>
                  ))}
                </select>
              </label>
              <button
                onClick={() => client.startGame({ decks, rounds })}
                disabled={room.players.length < Kazoo.minPlayers}
              >
                {room.players.length < Kazoo.minPlayers ? "Need 2+ players" : "Start game"}
              </button>
            </>
          ) : (
            <p className="hint">Waiting for host to start…</p>
          )}
          <button
            className="ghost"
            onClick={() => {
              client.leaveRoom();
              onExit();
            }}
          >
            Leave room
          </button>
        </>
      ) : (
        <p className="hint">Joining…</p>
      )}
      {client.lastError() && <div className="error">{client.lastError()}</div>}
    </div>
  );
}
