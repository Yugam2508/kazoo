// Public connection settings. The key is Supabase's public "anon" key: it only
// allows calling the game function and listening on Realtime channels; game
// rooms themselves are locked away from it.
export const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "https://liqjkrczwcgziyleavpj.supabase.co";
export const SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_KEY as string | undefined) ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpcWprcmN6d2Nneml5bGVhdnBqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2MzU4MDQsImV4cCI6MjExMjIxMTgwNH0.O97Hv0fRnbgEqtbfDzGW2jK4mKpvqxWIfsFCpwtlOlE";

export const API_URL = `${SUPABASE_URL}/functions/v1/kazoo`;
export const REALTIME_URL = `${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1`;
