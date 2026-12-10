"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, "dist");
const frontendFiles = [
  "eco_arena.html",
  "eco_arena_auction.html",
  "eco_arena_auction_host.html",
  "eco_arena_host.html",
  "eco_arena_round1.js",
  "round2-handoff.js",
  "eco_arena_engine.js",
  "eco_arena_traffic.js",
  "eco_arena_backend.js"
];

function getApiBaseUrl() {
  const raw = String(process.env.ECO_ARENA_API_BASE_URL || "").trim();
  if (!raw) {
    if (process.env.NETLIFY === "true") {
      throw new Error("ECO_ARENA_API_BASE_URL must be set in the Netlify build environment.");
    }
    return "";
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("ECO_ARENA_API_BASE_URL must be an absolute backend origin.");
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("ECO_ARENA_API_BASE_URL must contain only an HTTP(S) origin, without credentials or a path.");
  }
  if (process.env.NETLIFY === "true" && url.protocol !== "https:") {
    throw new Error("Netlify builds require an HTTPS ECO_ARENA_API_BASE_URL.");
  }
  return url.origin;
}

const apiBaseUrl = getApiBaseUrl();
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
frontendFiles.forEach((file) => {
  fs.copyFileSync(path.join(root, file), path.join(outputDir, file));
});
fs.writeFileSync(
  path.join(outputDir, "eco_arena_config.js"),
  "(function (root) { \"use strict\"; root.ECOArenaConfig = Object.freeze({ apiBaseUrl: " +
    JSON.stringify(apiBaseUrl) +
    " }); })(window);\n",
  "utf8"
);
console.log("Built static frontend in dist/.");
