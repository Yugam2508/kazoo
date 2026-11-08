import type { CapacitorConfig } from "@capacitor/cli";

// iOS + Android wrapper. Change appId to your own reverse-domain id before
// publishing — it can't be changed after the first store release.
const config: CapacitorConfig = {
  appId: "com.kazoo.game",
  appName: "Kazoo",
  webDir: "dist",
};

export default config;
