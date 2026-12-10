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
  "eco_arena_backend.js",
  "round1-theme.css",
  "round1-fx.js"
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
  if ((process.env.NETLIFY === "true" || process.env.VERCEL === "1") && url.protocol !== "https:") {
    throw new Error("Hosted production builds require an HTTPS ECO_ARENA_API_BASE_URL.");
  }
  return url.origin;
}

function getSupabaseConfig() {
  const urlValue = String(process.env.SUPABASE_URL || "").trim();
  const publishableKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  const required = process.env.VERCEL === "1";
  if (required && (!urlValue || !publishableKey)) {
    throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set in the Vercel build environment.");
  }
  if (!urlValue && !publishableKey) return { url: "", publishableKey: "" };
  if (!urlValue || !publishableKey) {
    throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured together.");
  }

  let url;
  try {
    url = new URL(urlValue);
  } catch {
    throw new Error("SUPABASE_URL must be an absolute HTTPS URL.");
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("SUPABASE_URL must contain only an HTTP(S) origin, without credentials or a path.");
  }
  if (required && url.protocol !== "https:") {
    throw new Error("Vercel builds require an HTTPS SUPABASE_URL.");
  }
  return { url: url.origin, publishableKey };
}

const apiBaseUrl = getApiBaseUrl();
const supabaseConfig = getSupabaseConfig();
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
frontendFiles.forEach((file) => {
  const sourcePath = path.join(root, file);
  const outputPath = path.join(outputDir, file);
  if (file.endsWith(".html")) {
    const source = fs.readFileSync(sourcePath, "utf8");
    const backendTag = /<script src=(["'])eco_arena_backend\.js\1><\/script>/;
    const output = source.replace(
      backendTag,
      '<script src="supabase.js"></script>\n  <script src="eco_arena_backend.js"></script>'
    );
    if (source.includes("eco_arena_backend.js") && output === source) {
      throw new Error(`Could not inject the Supabase client before eco_arena_backend.js in ${file}.`);
    }
    fs.writeFileSync(outputPath, output, "utf8");
  } else {
    fs.copyFileSync(sourcePath, outputPath);
  }
});
const supabaseBundle = path.join(path.dirname(require.resolve("@supabase/supabase-js")), "umd", "supabase.js");
fs.copyFileSync(supabaseBundle, path.join(outputDir, "supabase.js"));
fs.writeFileSync(
  path.join(outputDir, "eco_arena_config.js"),
  "(function (root) { \"use strict\"; root.ECOArenaConfig = Object.freeze({ apiBaseUrl: " +
    JSON.stringify(apiBaseUrl) +
    ", supabaseUrl: " +
    JSON.stringify(supabaseConfig.url) +
    ", supabasePublishableKey: " +
    JSON.stringify(supabaseConfig.publishableKey) +
    " }); })(window);\n",
  "utf8"
);
console.log("Built static frontend in dist/.");
