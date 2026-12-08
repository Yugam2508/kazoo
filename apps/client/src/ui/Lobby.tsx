import { useState } from "react";
import { Kazoo } from "@kazoo/engine";
import type { GameClient } from "../net/client";
import { useSubscribe } from "../net/useSession";
import { Avatar, Segmented, Sheet, useToast } from "./bits";
import { HowTo } from "./HowTo";

export function Lobby({ client }: { client: GameClient }) {
  useSubscribe(client);
  const [toast, showToast] = useToast();
  const [help, setHelp] = useState(false);
  const room = client.room;
  const [rounds, setRounds] = useState(room?.config.rounds ?? 5);
  const [decks, setDecks] = useState(room?.config.decks ?? 1);
  if (!room) return null;

  const me = client.playerId;
  const isHost = room.hostId === me;
  const host = room.players.find((p) => p.id === room.hostId);
  const enough = room.players.length >= Kazoo.minPlayers;

  const invite = async () => {
    const url = `${location.origin}${location.pathname}?join=${room.code}`;
    const text = `Come play Kazoo with me! Tap the link, or enter code ${room.code}.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Kazoo", text, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      showToast("Invite link copied — paste it in WhatsApp");
    } catch {
      showToast(`Share this code: ${room.code}`);
    }
  };

  return (
    <div className="screen">
      <div className="topbar">
        <button className="round-btn" aria-label="Leave" onClick={() => void client.leave()}>
          ‹
        </button>
        <div className="title">Waiting room</div>
        <button className="round-btn" aria-label="How to play" onClick={() => setHelp(true)}>
          ?
        </button>
      </div>

      <div className="center-text" style={{ marginTop: 22 }}>
        <div className="label" style={{ margin: 0 }}>
          Game code
        </div>
        <div className="code-big">{room.code}</div>
        <button className="btn primary block" onClick={invite}>
          Invite friends
        </button>
      </div>

      <div className="panel" style={{ marginTop: 14 }}>
        <div className="label">
          Players · {room.players.length} of {Kazoo.maxPlayers}
        </div>
        <div className="player-list">
          {room.players.map((p) => (
            <div className="player-row" key={p.id}>
              <Avatar i={p.avatar} size={40} />
              <span className="grow">{p.id === me ? `${p.name} (you)` : p.name}</span>
              {p.id === room.hostId && <span className="pill plain">Host</span>}
            </div>
          ))}
        </div>
      </div>

      {isHost && (
        <div className="panel stack" style={{ marginTop: 10, gap: 14 }}>
          <div>
            <div className="label">Rounds</div>
            <Segmented options={[3, 5, 7, 10]} value={rounds} onChange={setRounds} />
          </div>
          <div>
            <div className="label">Cards</div>
            <Segmented
              options={[1, 2]}
              value={decks}
              onChange={setDecks}
              format={(n) => (n === 1 ? "1 deck" : "2 decks · big groups")}
            />
          </div>
        </div>
      )}

      <div className="spacer" style={{ minHeight: 18 }} />

      {isHost ? (
        <button className="btn primary block" disabled={!enough} onClick={() => client.start({ rounds, decks })}>
          {enough ? "Start game" : "Waiting for someone to join…"}
        </button>
      ) : (
        <p className="center-text muted" style={{ margin: "8px 0" }}>
          Waiting for {host?.name ?? "the host"} to start…
        </p>
      )}

      {help && (
        <Sheet onClose={() => setHelp(false)}>
          <HowTo />
        </Sheet>
      )}
      {toast}
    </div>
  );
}
