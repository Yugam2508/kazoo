/**
 * Supabase Edge Function entry point (Deno). Bundled by build.mjs into
 * supabase/functions/kazoo/index.ts, which is what gets deployed.
 *
 * Storage goes through SQL functions (see supabase/migrations) callable only with
 * the service key: kazoo_load, kazoo_room_create, kazoo_room_commit. Player
 * updates go out through the Realtime REST broadcast API.
 */
import { PROTOCOL_VERSION, type ApiRequest } from "@kazoo/engine";
import { handle, type Deps, type OutMessage, type Store } from "./handler.js";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    const first = keys.default ?? Object.values(keys)[0];
    if (first) return first;
  } catch {
    /* fall through */
  }
  throw new Error("No service key available");
}

function authHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`; // legacy JWT keys
  return headers;
}

function supabaseStore(url: string, key: string): Store {
  const headers = authHeaders(key);
  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
    if (!res.ok) throw new Error(`${fn} → ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
  return {
    async load(code) {
      const r = await rpc<{ data: never; version: number } | null>("kazoo_load", { p_code: code });
      return r ? { room: r.data, version: r.version } : null;
    },
    create: (room) => rpc<boolean>("kazoo_room_create", { p_code: room.code, p_data: room }),
    commit: (code, version, room) =>
      rpc<boolean>("kazoo_room_commit", { p_code: code, p_version: version, p_data: room }),
    async ping() {
      await rpc("kazoo_load", { p_code: "PING" });
    },
  };
}

function realtimeSender(url: string, key: string) {
  const headers = authHeaders(key);
  return async (messages: OutMessage[]) => {
    if (!messages.length) return;
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages: messages.map((m) => ({ ...m, private: false })) }),
    });
    if (!res.ok) throw new Error(`broadcast → ${res.status} ${await res.text()}`);
  };
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const KEY = serviceKey();

const deps: Deps = {
  store: supabaseStore(SUPABASE_URL, KEY),
  send: realtimeSender(SUPABASE_URL, KEY),
  now: () => Date.now(),
  later(ms, task) {
    const p = new Promise((r) => setTimeout(r, ms))
      .then(task)
      .catch((e) => console.error("timer failed", e));
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(p);
  },
  random: (n) => crypto.getRandomValues(new Uint8Array(n)),
  sha256Hex: async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return json({ ok: true, service: "kazoo", v: PROTOCOL_VERSION });
  let body: ApiRequest;
  try {
    body = (await req.json()) as ApiRequest;
  } catch {
    return json({ ok: false, v: PROTOCOL_VERSION, error: "Bad request" }, 400);
  }
  try {
    return json(await handle(body, deps));
  } catch (e) {
    console.error("request failed", (body as { op?: string })?.op, e);
    return json({ ok: false, v: PROTOCOL_VERSION, error: "Something went wrong — please try again" }, 500);
  }
});
