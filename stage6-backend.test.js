"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const Engine = require("./eco_arena_engine.js");
const { createApp } = require("./server.js");

function getSetCookies(response) {
  if (typeof response.headers.getSetCookie === "function") {
    return response.headers.getSetCookie();
  }
  const cookie = response.headers.get("set-cookie");
  return cookie ? [cookie] : [];
}

function listenForSseEvent(baseUrl, eventType) {
  let resolveConnected;
  let rejectConnected;
  let resolveEvent;
  let rejectEvent;
  let connectedSeen = false;
  let eventSeen = false;
  let request;
  let settled = false;
  const connected = new Promise((resolve, reject) => {
    resolveConnected = resolve;
    rejectConnected = reject;
  });
  const received = new Promise((resolve, reject) => {
    resolveEvent = resolve;
    rejectEvent = reject;
  });
  const timer = setTimeout(() => finish(new Error("SSE timeout waiting for " + eventType)), 4000);

  function finish(error) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (request) request.destroy();
    if (error) {
      if (!connectedSeen) rejectConnected(error);
      if (!eventSeen) rejectEvent(error);
    }
  }

  request = http.get(baseUrl + "/api/events", (response) => {
    response.on("data", (chunk) => {
      const data = chunk.toString("utf8");
      if (!connectedSeen && data.includes('"type":"connected"')) {
        connectedSeen = true;
        resolveConnected();
      }
      if (!eventSeen && data.includes('"type":"' + eventType + '"')) {
        eventSeen = true;
        resolveEvent();
      }
      if (connectedSeen && eventSeen) finish();
    });
  });
  request.on("error", (error) => {
    if (!settled) finish(error);
  });
  return { connected, received };
}

class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    this.csrfToken = "";
  }

  cookieValue(name) {
    const value = this.cookies.get(name);
    return value ? decodeURIComponent(value) : "";
  }

  async request(method, pathname, body, options = {}) {
    const headers = { Accept: "application/json" };
    if (this.cookies.size > 0) {
      headers.Cookie = Array.from(this.cookies.entries())
        .map(([name, value]) => name + "=" + value)
        .join("; ");
    }
    if (options.origin !== false) {
      headers.Origin = options.origin || this.baseUrl;
    }
    if (options.csrf !== false && !["GET", "HEAD"].includes(method.toUpperCase()) && this.csrfToken) {
      headers["X-CSRF-Token"] = this.csrfToken;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";

    let response;
    try {
      response = await fetch(this.baseUrl + pathname, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (error) {
      error.message = method + " " + pathname + ": " + error.message;
      throw error;
    }
    const data = await response.json().catch(() => ({}));

    for (const line of getSetCookies(response)) {
      const pair = line.split(";")[0];
      const separator = pair.indexOf("=");
      if (separator < 0) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      if (/;\s*max-age=0(?:;|$)/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    if (typeof data.csrfToken === "string") this.csrfToken = data.csrfToken;

    return {
      status: response.status,
      ok: response.ok,
      data,
      setCookies: getSetCookies(response)
    };
  }
}

(async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "eco-stage-d-"));
  const dbPath = path.join(tempDir, "stage-d.db");
  let app = null;
  let baseUrl = "";
  let passed = 0;

  function check(condition, message) {
    assert.ok(condition, message);
    passed += 1;
  }

  async function startServer() {
    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    baseUrl = "http://127.0.0.1:" + app.server.address().port;
  }

  try {
    app = createApp({ dbPath, hostCode: "HOST-STAGED-77" });
    await startServer();

    const host = new ApiClient(baseUrl);
    const alpha = new ApiClient(baseUrl);
    const beta = new ApiClient(baseUrl);
    const blockedPlayer = new ApiClient(baseUrl);

    const health = await host.request("GET", "/api/health");
    check(health.ok && health.data.ok === true, "health endpoint is available");

    const initialState = await host.request("GET", "/api/round1/state");
    check(initialState.ok && initialState.data.round1Open === false, "Round 1 is closed by default");

    check(Object.keys(Engine.RECIPES).length === 0, "unconfirmed recipes are inactive in the shared engine");
    check(Object.keys(Engine.CRISES).length === 0, "unconfirmed crisis effects are inactive in the shared engine");

    const deniedClosedSignin = await blockedPlayer.request("POST", "/api/round1/signin", {
      teamId: "team-01",
      code: "ECO-AAAA22"
    });
    check(deniedClosedSignin.status === 403, "player sign-in is rejected while Round 1 is closed");
    check(!blockedPlayer.cookieValue("eco_session"), "rejected sign-in does not establish a session cookie");

    const unauthenticatedHostRoute = await host.request("GET", "/api/host/overview");
    check(unauthenticatedHostRoute.status === 401, "host overview requires host authentication");

    const invalidHost = await host.request("POST", "/api/host/signin", { code: "WRONG" });
    check(invalidHost.status === 401, "invalid host passcode is rejected");

    const hostLogin = await host.request("POST", "/api/host/signin", { code: "HOST-STAGED-77" });
    const hostSessionCookie = hostLogin.setCookies.find((line) => /^eco_session=/.test(line));
    const hostCsrfCookie = hostLogin.setCookies.find((line) => /^eco_csrf=/.test(line));
    check(hostLogin.ok && hostLogin.data.role === "host", "host sign-in succeeds");
    check(!("token" in hostLogin.data), "host sign-in does not expose a raw session token");
    check(hostSessionCookie && /;\s*httponly(?:;|$)/i.test(hostSessionCookie), "host session cookie is HttpOnly");
    check(hostCsrfCookie && host.cookieValue("eco_csrf") === hostLogin.data.csrfToken, "host CSRF cookie matches the response token");

    const missingCsrf = await host.request("POST", "/api/round1/teams", undefined, { csrf: false });
    check(missingCsrf.status === 403, "host mutation without CSRF token is rejected");

    const crossOrigin = await host.request("POST", "/api/round1/teams", undefined, {
      origin: "https://attacker.example"
    });
    check(crossOrigin.status === 403, "cross-origin host mutation is rejected");

    const sseMutation = listenForSseEvent(baseUrl, "round1");
    await sseMutation.connected;
    const firstTeam = await host.request("POST", "/api/round1/teams");
    await sseMutation.received;
    check(firstTeam.ok && firstTeam.data.teams.some((team) => team.id === "team-01"), "host can create a team and the Round 1 SSE event is broadcast");

    const secondTeam = await host.request("POST", "/api/round1/teams");
    check(secondTeam.ok && secondTeam.data.teams.some((team) => team.id === "team-02"), "host can create a second team");
    check((await host.request("POST", "/api/round1/teams/team-01/name", { name: "Alpha Team" })).ok, "host sets Alpha team name");
    check((await host.request("POST", "/api/round1/teams/team-01/code", { code: "ECO-AAAA22" })).ok, "host sets Alpha team code");
    check((await host.request("POST", "/api/round1/teams/team-02/name", { name: "Beta Team" })).ok, "host sets Beta team name");
    check((await host.request("POST", "/api/round1/teams/team-02/code", { code: "ECO-BBBB33" })).ok, "host sets Beta team code");

    const openedGate = await host.request("POST", "/api/round1/availability", { open: true });
    check(openedGate.ok && openedGate.data.round1Open === true, "host can open Round 1");

    for (const [boxId, teamId, amount] of [[1, "team-01", 100], [2, "team-02", 110]]) {
      const basePrice = await host.request("POST", "/api/round1/boxes/" + boxId + "/base-price", { amount });
      const shown = await host.request("POST", "/api/round1/boxes/" + boxId + "/show");
      const sale = await host.request("POST", "/api/round1/boxes/" + boxId + "/sale", { teamId, amount });
      check(basePrice.ok && shown.ok && sale.ok, "host records box " + boxId + " award to " + teamId);
    }

    const closedGate = await host.request("POST", "/api/round1/availability", { open: false });
    check(closedGate.ok && closedGate.data.round1Open === false, "host can close Round 1");
    const closedPlayerSignin = await blockedPlayer.request("POST", "/api/round1/signin", {
      teamId: "team-01",
      code: "ECO-AAAA22"
    });
    check(closedPlayerSignin.status === 403, "closing Round 1 blocks new player sign-ins");

    const reopenedGate = await host.request("POST", "/api/round1/availability", { open: true });
    check(reopenedGate.ok && reopenedGate.data.round1Open === true, "host can reopen Round 1");

    const wrongTeamCode = await alpha.request("POST", "/api/round1/signin", {
      teamId: "team-01",
      code: "ECO-BBBB33"
    });
    check(wrongTeamCode.status === 401, "a code for another team cannot sign in as Alpha");

    const alphaLogin = await alpha.request("POST", "/api/round1/signin", {
      teamId: "team-01",
      code: "ECO-AAAA22"
    });
    const betaLogin = await beta.request("POST", "/api/round1/signin", {
      teamId: "team-02",
      code: "ECO-BBBB33"
    });
    check(alphaLogin.ok && alphaLogin.data.team.id === "team-01", "Alpha signs in after Round 1 opens");
    check(betaLogin.ok && betaLogin.data.team.id === "team-02", "Beta signs in after Round 1 opens");
    check(!("token" in alphaLogin.data) && !("token" in betaLogin.data), "player sign-in does not expose raw session tokens");
    check(/;\s*httponly(?:;|$)/i.test(alphaLogin.setCookies.find((line) => /^eco_session=/.test(line)) || ""), "player session cookie is HttpOnly");
    check(alpha.cookieValue("eco_session") !== beta.cookieValue("eco_session"), "teams receive distinct session cookies");

    const playerHostOverview = await alpha.request("GET", "/api/host/overview");
    const playerAvailability = await alpha.request("POST", "/api/round1/availability", { open: false });
    const playerTeamCreation = await alpha.request("POST", "/api/round1/teams");
    const hostOpenBox = await host.request("POST", "/api/round1/open-box", { teamId: "team-01" });
    const hostBuild = await host.request("POST", "/api/round2/build", { kind: "h0", plotId: "2,2" });
    check(playerHostOverview.status === 403, "player cannot read host overview");
    check(playerAvailability.status === 403 && playerTeamCreation.status === 403, "player cannot change host-controlled Round 1 state");
    check(hostOpenBox.status === 403 && hostBuild.status === 403, "host session cannot use player-only actions");

    const hostRound2 = await host.request("GET", "/api/round2/session");
    check(hostRound2.ok && hostRound2.data.status === "no-team" && hostRound2.data.saved === null, "host session cannot load a player township");

    const alphaLocked = await alpha.request("GET", "/api/round2/session");
    const betaLocked = await beta.request("GET", "/api/round2/session");
    check(alphaLocked.data.status === "locked" && alphaLocked.data.saved === null, "Alpha's awarded box remains locked until opened");
    check(betaLocked.data.status === "locked" && betaLocked.data.saved === null, "Beta's awarded box remains locked until opened");

    const missingPlayerCsrf = await alpha.request("POST", "/api/round1/open-box", {}, { csrf: false });
    check(missingPlayerCsrf.status === 403, "player box opening without CSRF is rejected");

    const alphaOpen = await alpha.request("POST", "/api/round1/open-box", { teamId: "team-02" });
    check(
      alphaOpen.ok && alphaOpen.data.boxes[0].award.opened === true && alphaOpen.data.boxes[1].award.opened === false,
      "Alpha opens only its own box despite a forged teamId"
    );

    const betaStillLocked = await beta.request("GET", "/api/round2/session");
    check(betaStillLocked.data.status === "locked", "Alpha cannot unlock Beta's box");

    const betaOpen = await beta.request("POST", "/api/round1/open-box");
    check(betaOpen.ok && betaOpen.data.boxes[1].award.opened === true, "Beta opens its own box");

    const alphaState = await alpha.request("GET", "/api/round2/session");
    const betaState = await beta.request("GET", "/api/round2/session?teamId=team-01");
    check(alphaState.data.status === "ready" && alphaState.data.team.id === "team-01", "Alpha loads only its authenticated township");
    check(betaState.data.status === "ready" && betaState.data.team.id === "team-02", "query parameters cannot switch Beta into Alpha's township");
    check(
      alphaState.data.saved.gc === 0 &&
      Object.keys(alphaState.data.saved.inventory).length === 0 &&
      Object.keys(alphaState.data.saved.buildings).length === 0,
      "new townships remain empty without invented starting resources"
    );

    const produced = await alpha.request("POST", "/api/round2/produce", {});
    const afterProductionAttempt = await alpha.request("GET", "/api/round2/session");
    check(produced.status === 409, "production endpoint remains disabled");
    check(
      afterProductionAttempt.data.saved.gc === alphaState.data.saved.gc &&
      JSON.stringify(afterProductionAttempt.data.saved.inventory) === JSON.stringify(alphaState.data.saved.inventory) &&
      JSON.stringify(afterProductionAttempt.data.saved.buildings) === JSON.stringify(alphaState.data.saved.buildings),
      "disabled production does not change township state"
    );

    const hostOverview = await host.request("GET", "/api/host/overview");
    check(
      hostOverview.ok &&
      Array.isArray(hostOverview.data.crisisCatalog) &&
      hostOverview.data.crisisCatalog.length === 0 &&
      hostOverview.data.teams.every((team) => team.activeCrises.length === 0),
      "host overview contains no active crisis definitions or effects"
    );
    const crisisTrigger = await host.request("POST", "/api/host/crisis/trigger", {
      crisisId: "unconfirmed-test-crisis",
      teamId: "all"
    });
    const afterCrisisAttempt = await alpha.request("GET", "/api/round2/session");
    check(crisisTrigger.status === 400, "unknown/unconfirmed crisis cannot be triggered");
    check(
      afterCrisisAttempt.data.saved.activeCrises.length === 0 &&
      afterCrisisAttempt.data.saved.gc === alphaState.data.saved.gc,
      "rejected crisis trigger has no effect on township state"
    );

    // Test-only DB fixture values exercise durable fields without adding any game rule or public grant API.
    const fixture = {
      gc: 37,
      inventory: { "test fixture item": 2 },
      buildings: { "2,3": "h0" },
      history: ["test fixture: persisted-state round trip"]
    };
    app.db.prepare(
      "UPDATE townships SET gc = ?, inventory_json = ?, buildings_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?"
    ).run(
      fixture.gc,
      JSON.stringify(fixture.inventory),
      JSON.stringify(fixture.buildings),
      JSON.stringify(fixture.history),
      Date.now(),
      "team-01"
    );

    const seededAlpha = await alpha.request("GET", "/api/round2/session");
    check(
      seededAlpha.data.saved.gc === fixture.gc &&
      JSON.stringify(seededAlpha.data.saved.inventory) === JSON.stringify(fixture.inventory) &&
      JSON.stringify(seededAlpha.data.saved.buildings) === JSON.stringify(fixture.buildings) &&
      JSON.stringify(seededAlpha.data.saved.history) === JSON.stringify(fixture.history),
      "Round 2 API hydrates all fixture state fields from SQLite"
    );

    const betaForgedReset = await beta.request("POST", "/api/round2/reset", { teamId: "team-01" });
    const alphaAfterBetaReset = await alpha.request("GET", "/api/round2/session");
    const betaAfterReset = await beta.request("GET", "/api/round2/session");
    check(
      betaForgedReset.ok &&
      alphaAfterBetaReset.data.saved.gc === fixture.gc &&
      JSON.stringify(alphaAfterBetaReset.data.saved.inventory) === JSON.stringify(fixture.inventory) &&
      JSON.stringify(alphaAfterBetaReset.data.saved.buildings) === JSON.stringify(fixture.buildings),
      "Beta cannot reset or modify Alpha's township by forging a teamId"
    );
    check(
      betaAfterReset.data.saved.teamId === "team-02" &&
      betaAfterReset.data.saved.gc === 0 &&
      Object.keys(betaAfterReset.data.saved.inventory).length === 0,
      "a player reset is scoped to the authenticated team"
    );

    await app.close();
    app = createApp({ dbPath, hostCode: "HOST-STAGED-77" });
    await startServer();
    for (const client of [host, alpha, beta, blockedPlayer]) client.baseUrl = baseUrl;

    const alphaAuthAfterRestart = await alpha.request("GET", "/api/auth/session");
    const alphaAfterRestart = await alpha.request("GET", "/api/round2/session");
    const betaAfterRestart = await beta.request("GET", "/api/round2/session");
    check(
      alphaAuthAfterRestart.data.authenticated === true &&
      alphaAuthAfterRestart.data.role === "player" &&
      alphaAuthAfterRestart.data.team.id === "team-01",
      "hashed session and team identity survive server restart"
    );
    check(
      alphaAfterRestart.data.status === "ready" &&
      alphaAfterRestart.data.saved.gc === fixture.gc &&
      JSON.stringify(alphaAfterRestart.data.saved.inventory) === JSON.stringify(fixture.inventory) &&
      JSON.stringify(alphaAfterRestart.data.saved.buildings) === JSON.stringify(fixture.buildings) &&
      JSON.stringify(alphaAfterRestart.data.saved.history) === JSON.stringify(fixture.history),
      "Alpha's Round 2 state fields persist after server restart"
    );
    check(
      betaAfterRestart.data.status === "ready" &&
      betaAfterRestart.data.saved.teamId === "team-02" &&
      betaAfterRestart.data.saved.gc === 0 &&
      Object.keys(betaAfterRestart.data.saved.buildings).length === 0,
      "Beta's state remains isolated after server restart"
    );

    const signOut = await alpha.request("POST", "/api/round1/signout", {});
    const afterSignOut = await alpha.request("GET", "/api/auth/session");
    check(signOut.ok && afterSignOut.data.authenticated === false, "CSRF-protected sign-out clears the session");

    console.log("PASS", passed, "Stage D backend integration assertions");
  } finally {
    if (app) await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error("FAIL:", error.stack || error);
  process.exitCode = 1;
});
