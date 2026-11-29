import apiWorker from "./index.js";
import html from "../index.html?raw";
import css from "../public/app.css?raw";
import app from "./app.js?raw";
import printer from "./printer.js?raw";
import phase2 from "./phase2.js?raw";

const ASSETS = new Map([
  ["/", { body: html, type: "text/html; charset=utf-8" }],
  ["/index.html", { body: html, type: "text/html; charset=utf-8" }],
  ["/app.css", { body: css, type: "text/css; charset=utf-8" }],
  ["/src/app.js", { body: app, type: "text/javascript; charset=utf-8" }],
  ["/src/printer.js", { body: printer, type: "text/javascript; charset=utf-8" }],
  ["/src/phase2.js", { body: phase2, type: "text/javascript; charset=utf-8" }],
]);

function staticResponse(request, asset) {
  const headers = new Headers({
    "content-type": asset.type,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
    "cache-control": asset.type.startsWith("text/html") ? "no-store" : "public, max-age=300",
  });
  return request.method === "HEAD"
    ? new Response(null, { headers })
    : new Response(asset.body, { headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return apiWorker.fetch(request, env, ctx);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const asset = ASSETS.get(url.pathname);
    if (asset) return staticResponse(request, asset);
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
    });
  },
};
