import { useEffect, useState } from "react";
import { Kazoo } from "@kazoo/engine";
import { LocalGame } from "./net/local";
import { OnlineClient } from "./net/online";
import { storage, type GameSession } from "./net/session";
import { useSubscribe } from "./net/useSession";
import { Board } from "./ui/Board";
import { Lobby } from "./ui/Lobby";

type Screen =
  | { kind: "home" }
  | { kind: "local"; game: LocalGame }
  | { kind: "online"; client: OnlineClient };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [name, setName] = useState(() => storage.get("kazoo.name") ?? "");
  const [localCount, setLocalCount] = useState(2);
  const [code, setCode] = useState("");

  useEffect(() => storage.set("kazoo.name", name), [name]);

  const exit = () => {
    if (screen.kind !== "home") (screen.kind === "local" ? screen.game : screen.client).dispose();
    setScreen({ kind: "home" });
  };

  const goOnline = (then: (c: OnlineClient) => void) => {
    const c = new OnlineClient(name || "Player");
    then(c);
    setScreen({ kind: "online", client: c });
  };

  if (screen.kind === "local") return <Board session={screen.game} onExit={exit} />;
  if (screen.kind === "online") return <OnlineScreen client={screen.client} onExit={exit} />;

  return (
    <div className="panel">
      <h1 className="logo">KAZOO</h1>
      <label>
        Your name
        <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>

      <h3>Pass &amp; play</h3>
      <div className="row">
        <select value={localCount} onChange={(e) => setLocalCount(Number(e.target.value))}>
          {Array.from({ length: Kazoo.maxPlayers - Kazoo.minPlayers + 1 }, (_, i) => {
            const n = i + Kazoo.minPlayers;
            return (
              <option key={n} value={n}>
                {n} players
              </option>
            );
          })}
        </select>
        <button
          onClick={() =>
            setScreen({
              kind: "local",
              game: new LocalGame(
                Array.from({ length: localCount }, (_, i) =>
                  i === 0 && name ? name : `Player ${i + 1}`,
                ),
              ),
            })
          }
        >
          Start
        </button>
      </div>

      <h3>Online</h3>
      <button onClick={() => goOnline((c) => c.createRoom())}>Create room</button>
      <div className="row">
        <input
          placeholder="ROOM CODE"
          value={code}
          maxLength={5}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button disabled={code.length < 5} onClick={() => goOnline((c) => c.joinRoom(code))}>
          Join
        </button>
      </div>
    </div>
  );
}

function OnlineScreen({ client, onExit }: { client: OnlineClient; onExit: () => void }) {
  useSubscribe(client);
  const session: GameSession = client;
  return client.room?.started && session.snapshot() ? (
    <Board
      session={session}
      onExit={() => {
        client.leaveRoom();
        onExit();
      }}
    />
  ) : (
    <Lobby client={client} onExit={onExit} />
  );
}
