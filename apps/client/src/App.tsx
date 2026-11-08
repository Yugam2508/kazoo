import { useEffect, useState } from "react";
import { OnlineClient } from "./net/online";
import { storage } from "./net/session";
import { useSubscribe } from "./net/useSession";
import { Lobby } from "./ui/Lobby";
import { Table } from "./ui/Table";

export function App() {
  const [client, setClient] = useState<OnlineClient | null>(null);
  const [name, setName] = useState(() => storage.get("kazoo.name") ?? "");
  const [code, setCode] = useState("");

  useEffect(() => storage.set("kazoo.name", name), [name]);

  const exit = () => {
    client?.leaveRoom();
    client?.dispose();
    setClient(null);
  };
  const connect = (then: (c: OnlineClient) => void) => {
    const c = new OnlineClient(name.trim() || "Player");
    then(c);
    setClient(c);
  };

  if (client) return <Online client={client} onExit={exit} />;

  return (
    <div className="panel">
      <h1 className="logo">KAZOO</h1>
      <label>
        Your name
        <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>
      <button onClick={() => connect((c) => c.createRoom())}>Create room</button>
      <div className="row">
        <input
          placeholder="ROOM CODE"
          value={code}
          maxLength={5}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button disabled={code.length < 5} onClick={() => connect((c) => c.joinRoom(code))}>
          Join
        </button>
      </div>
    </div>
  );
}

function Online({ client, onExit }: { client: OnlineClient; onExit: () => void }) {
  useSubscribe(client);
  return client.room?.started && client.snapshot() ? (
    <Table client={client} onExit={onExit} />
  ) : (
    <Lobby client={client} onExit={onExit} />
  );
}
