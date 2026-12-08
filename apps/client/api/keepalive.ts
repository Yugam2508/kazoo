// Daily Vercel cron (see vercel.json): pings the game server so the free
// Supabase project never counts as inactive and gets paused.
const PING_URL = "https://liqjkrczwcgziyleavpj.supabase.co/functions/v1/kazoo";

export async function GET(): Promise<Response> {
  try {
    const res = await fetch(PING_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "ping" }),
    });
    const body = await res.text();
    return new Response(JSON.stringify({ ok: res.ok, status: res.status, body }), {
      status: res.ok ? 200 : 502,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
}
