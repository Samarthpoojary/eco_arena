"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const vercelConfig = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
assert.deepEqual(vercelConfig.regions, ["hnd1"]);
assert.equal(vercelConfig.buildCommand, "npm run build");
assert.equal(vercelConfig.outputDirectory, "dist");

const requests = [];
const realtimeChannels = [];
let registeredProvider = null;
let realtimeClientOptions = null;
let syncEvent = null;
let subscriptionStatus = "";
const window = {
  ECOArenaConfig: {
    apiBaseUrl: "https://api.example.test",
    supabaseUrl: "https://project.supabase.co",
    supabasePublishableKey: "sb_publishable_test"
  },
  ECOArenaRound2Handoff: { setProvider(provider) { registeredProvider = provider; } },
  location: { origin: "https://arena.example.test", protocol: "https:" },
  fetch(url, options) {
    requests.push({ url, options });
    const data = url.endsWith("/api/auth/session")
      ? { authenticated: true, csrfToken: "csrf-test-token" }
      : url.endsWith("/api/round2/session")
        ? { status: "locked", team: { id: "team-01", name: "Alpha" }, box: null, saved: null, mapAccess: { unlocked: false } }
        : { ok: true };
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data)
    });
  },
  supabase: {
    createClient(url, key, options) {
      realtimeClientOptions = { url, key, options };
      return {
        channel(name) {
          const channel = {
            name,
            filter: null,
            callback: null,
            on(event, filter, callback) {
              this.filter = { channelEvent: event, ...filter };
              this.callback = callback;
              return this;
            },
            subscribe(callback) {
              callback("SUBSCRIBED");
              return this;
            }
          };
          realtimeChannels.push(channel);
          return channel;
        },
        removeChannel(channel) {
          assert.equal(channel, realtimeChannels[0]);
          return Promise.resolve("ok");
        }
      };
    }
  }
};

vm.runInNewContext(fs.readFileSync("eco_arena_backend.js", "utf8"), {
  window,
  document: { cookie: "" }
});

async function run() {
  const backend = window.ECOArenaBackend;
  assert.equal(backend.getApiBaseUrl(), "https://api.example.test");

  await backend.fetchRound1State();
  assert.equal(requests[0].url, "https://api.example.test/api/round1/state");
  assert.equal(requests[0].options.credentials, "include");

  await backend.fetchAuthSession();
  await backend.setRound1Availability(true);
  assert.equal(requests[2].options.headers["X-CSRF-Token"], "csrf-test-token");
  assert.equal(requests[2].options.credentials, "include");

  await backend.fetchRound2Session();
  assert.equal(requests[3].url, "https://api.example.test/api/auth/session");
  assert.equal(requests[4].url, "https://api.example.test/api/round2/session");
  assert.equal((await registeredProvider.getMapAccess()).unlocked, false);

  const statuses = [];
  const unsubscribe = backend.subscribeEvents((event) => { syncEvent = event; }, (status) => {
    statuses.push(status);
    subscriptionStatus = status;
  });
  assert.equal(realtimeClientOptions.url, "https://project.supabase.co");
  assert.equal(realtimeClientOptions.key, "sb_publishable_test");
  assert.equal(realtimeClientOptions.options.auth.persistSession, false);
  assert.equal(realtimeChannels[0].name, "eco-arena-public-state");
  assert.deepEqual(realtimeChannels[0].filter, {
    channelEvent: "postgres_changes",
    event: "UPDATE",
    schema: "public",
    table: "public_state"
  });
  realtimeChannels[0].callback({ new: { snapshot: { round1Open: true } } });
  assert.equal(subscriptionStatus, "connected");
  assert.equal(syncEvent.type, "round1");
  assert.deepEqual(statuses, ["connected", "connected"]);
  unsubscribe();

  await backend.setRound2Access("team-01", true);
  assert.equal(requests[5].url, "https://api.example.test/api/host/round2/access");
  assert.equal(requests[5].options.headers["X-CSRF-Token"], "csrf-test-token");
  assert.equal(JSON.parse(requests[5].options.body).unlocked, true);

  await backend.chooseCrisisOption(3, "emergency-tanker-supply");
  assert.equal(requests[6].url, "https://api.example.test/api/round2/crisis/choose");
  assert.equal(JSON.parse(requests[6].options.body).optionId, "emergency-tanker-supply");

  console.log("PASS Supabase Realtime deployment client assertions");
}

run().catch((error) => {
  console.error("FAIL:", error);
  process.exitCode = 1;
});
