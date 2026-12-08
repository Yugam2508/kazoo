import { useMemo, useState } from "react";
import type { KazooClient } from "../net/client";
import { Back, Face } from "./Card";
import { Sheet } from "./bits";
import { HowTo } from "./HowTo";

const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);

export function inviteCodeFromUrl(): string {
  return cleanCode(new URLSearchParams(location.search).get("join") ?? "");
}

export function clearInviteFromUrl() {
  const url = new URL(location.href);
  if (!url.searchParams.has("join")) return;
  url.searchParams.delete("join");
  history.replaceState(null, "", url.pathname + (url.search ? url.search : "") + url.hash);
}

export function Home({ client }: { client: KazooClient }) {
  const invited = useMemo(inviteCodeFromUrl, []);
  const [name, setName] = useState(client.name);
  const [joining, setJoining] = useState(!!invited);
  const [code, setCode] = useState(invited);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const nameOk = name.trim().length > 0;

  const run = async (f: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await f();
    setBusy(false);
    if (ok) clearInviteFromUrl();
  };

  return (
    <div className="screen">
      <h1 className="wordmark">Kazoo</h1>
      <p className="tagline">
        A card game of memory and nerve.
        <br />
        Lowest score wins.
      </p>

      <div className="hero-fan" aria-hidden>
        <Face card={{ id: 1, rank: 1, suit: "S" }} size="xl" />
        <Face card={{ id: 2, rank: 7, suit: "D" }} size="xl" />
        <Face card={{ id: 3, rank: 13, suit: "H" }} size="xl" />
        <Back size="xl" />
      </div>

      <div className="spacer" />

      <div className="stack">
        {invited && <p className="center-text" style={{ margin: "0 0 6px" }}>You've been invited to a game.</p>}
        <label className="label" htmlFor="name">
          Your name
        </label>
        <input
          id="name"
          className="field"
          value={name}
          maxLength={20}
          placeholder="e.g. Mum"
          autoComplete="given-name"
          enterKeyHint="done"
          onChange={(e) => setName(e.target.value)}
        />
        <div style={{ height: 6 }} />
        {!joining ? (
          <>
            <button className="btn primary block" disabled={!nameOk || busy} onClick={() => run(() => client.create(name))}>
              {busy ? "Creating…" : "New game"}
            </button>
            <button className="btn secondary block" onClick={() => setJoining(true)}>
              Join a game
            </button>
          </>
        ) : (
          <>
            {!invited && (
              <input
                className="field code"
                value={code}
                placeholder="CODE"
                maxLength={5}
                autoCapitalize="characters"
                autoComplete="off"
                onChange={(e) => setCode(cleanCode(e.target.value))}
              />
            )}
            <button
              className="btn primary block"
              disabled={!nameOk || code.length < 5 || busy}
              onClick={() => run(() => client.join(code, name))}
            >
              {busy ? "Joining…" : invited ? `Join game ${code}` : "Join"}
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setJoining(false);
                clearInviteFromUrl();
              }}
            >
              {invited ? "Start my own game instead" : "Back"}
            </button>
          </>
        )}
        <button className="btn ghost" onClick={() => setHelp(true)}>
          How to play
        </button>
      </div>

      {help && (
        <Sheet onClose={() => setHelp(false)}>
          <HowTo />
          <button className="btn primary block" style={{ marginTop: 8 }} onClick={() => setHelp(false)}>
            Got it
          </button>
        </Sheet>
      )}
    </div>
  );
}
