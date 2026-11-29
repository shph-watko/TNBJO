import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/cloudflare-entry.js" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "tnbjo",
    entrypoint,
    compatibilityDate: "2026-11-29",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      traces: { enabled: true, headSamplingRate: 0.1 },
      logs: { enabled: true, headSamplingRate: 1 },
    },
    env: {
      DB: bindings.d1({ name: "tnbjo-db" }),
      DOCS: bindings.r2({ name: "tnbjo-documents" }),
      ASSETS: bindings.assets(),
      SETUP_SECRET: bindings.secret(),
    },
  },
});
