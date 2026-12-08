import { useEffect, useMemo, useState } from "react";
import { KazooClient } from "./net/client";
import { useSubscribe } from "./net/useSession";
import { useToast } from "./ui/bits";
import { Home, inviteCodeFromUrl } from "./ui/Home";
import { Lobby } from "./ui/Lobby";
import { Table } from "./ui/Table";

export function App() {
  // One connection for the app's lifetime (never disposed: survives StrictMode re-mounts).
  const client = useMemo(() => new KazooClient(), []);
  useSubscribe(client);
  const [booting, setBooting] = useState(true);
  const [toast, showToast] = useToast();

  useEffect(() => {
    // Back into the game this device was in (unless following an invite to a different one).
    const invite = inviteCodeFromUrl();
    const resume = invite ? Promise.resolve(false) : client.resume();
    void resume.finally(() => setBooting(false));
  }, [client]);

  useEffect(() => {
    if (client.error) showToast(client.error.message, "bad");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.error?.at]);

  let screen;
  if (booting) screen = <div className="splash">Kazoo</div>;
  else if (client.room?.started && client.snapshot()) screen = <Table client={client} />;
  else if (client.room) screen = <Lobby client={client} />;
  else screen = <Home client={client} />;

  return (
    <>
      {screen}
      {toast}
    </>
  );
}
