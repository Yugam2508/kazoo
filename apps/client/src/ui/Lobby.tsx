import type { OnlineClient } from "../net/online";
import { useSubscribe } from "../net/useSession";

export function Lobby({ client, onExit }: { client: OnlineClient; onExit: () => void }) {
  useSubscribe(client);
  const room = client.room;
  const isHost = room?.hostId === client.playerId;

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
            <button onClick={() => client.startGame()} disabled={room.players.length < 2}>
              {room.players.length < 2 ? "Need 2+ players" : "Start game"}
            </button>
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
