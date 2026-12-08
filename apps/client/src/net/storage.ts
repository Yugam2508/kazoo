// Small localStorage wrapper. `?seat=NAME` in the URL gives a separate identity
// per tab, so one person can test several players in one browser.
const seat = new URLSearchParams(location.search).get("seat");
const ns = seat ? `kazoo.${seat}.` : "kazoo.";

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(ns + key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(ns + key, value);
    } catch {
      /* private mode etc. */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(ns + key);
    } catch {
      /* ignore */
    }
  },
};

/** This device's secret identity. Never shown; the server derives a public id from it. */
export function deviceToken(): string {
  const existing = storage.get("token");
  if (existing && /^[A-Za-z0-9_-]{24,128}$/.test(existing)) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  storage.set("token", token);
  return token;
}
