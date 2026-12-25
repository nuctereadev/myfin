import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ir.myfin.app",
  appName: "MyFin",
  webDir: "mobile/out",
  android: {
    allowMixedContent: false,
  },
};

export default config;
