"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("./server.js");
const { createTestDatabase } = require("./test-utils/async-postgres-db.js");

function readCookies(response) {
  const lines = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookies = {};
  for (const line of lines) {
    const pair = line.split(";")[0];
    const index = pair.indexOf("=");
    if (index !== -1) cookies[pair.slice(0, index)] = decodeURIComponent(pair.slice(index + 1));
  }
  return cookies;
}

async function request(baseUrl, method, route, body, auth) {
  const headers = { Accept: "application/json" };
  if (auth && auth.cookie) headers.Cookie = auth.cookie;
  if (auth && auth.csrf) headers["X-CSRF-Token"] = auth.csrf;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(baseUrl + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return {
    status: response.status,
    ok: response.ok,
    data: await response.json().catch(() => ({})),
    cookies: readCookies(response)
  };
}

(async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "eco-stagec-"));
  const testDb = createTestDatabase();
  let app = createApp({ db: testDb, closeDatabaseOnClose: false, hostCode: "HOST-STAGEC-77" });
  let passed = 0;
  const check = (condition, message) => {
    assert.ok(condition, message);
    passed += 1;
  };

  async function startServer() {
    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${app.server.address().port}`;
  }

  try {
    let baseUrl = await startServer();

    const signedOut = await request(baseUrl, "GET", "/api/round2/session");
    check(signedOut.data.status === "no-team" && signedOut.data.saved === null, "signed-out session has no township state");

    const hostLogin = await request(baseUrl, "POST", "/api/host/signin", { code: "HOST-STAGEC-77" });
    const host = {
      cookie: `eco_session=${encodeURIComponent(hostLogin.cookies.eco_session)}`,
      csrf: hostLogin.data.csrfToken
    };
    check(hostLogin.ok && host.cookie.includes("eco_session="), "host authenticated for temporary fixture");
    await request(baseUrl, "POST", "/api/round1/teams", undefined, host);
    await request(baseUrl, "POST", "/api/round1/teams", undefined, host);
    await request(baseUrl, "POST", "/api/round1/teams/team-01/name", { name: "Alpha Team" }, host);
    await request(baseUrl, "POST", "/api/round1/teams/team-01/code", { code: "ECO-AAAA22" }, host);
    await request(baseUrl, "POST", "/api/round1/teams/team-02/name", { name: "Beta Team" }, host);
    await request(baseUrl, "POST", "/api/round1/teams/team-02/code", { code: "ECO-BBBB33" }, host);
    await request(baseUrl, "POST", "/api/round1/availability", { open: true }, host);

    for (const [boxId, teamId, amount] of [[1, "team-01", 100], [2, "team-02", 110]]) {
      await request(baseUrl, "POST", `/api/round1/boxes/${boxId}/base-price`, { amount }, host);
      await request(baseUrl, "POST", `/api/round1/boxes/${boxId}/show`, undefined, host);
      const sale = await request(baseUrl, "POST", `/api/round1/boxes/${boxId}/sale`, { teamId, amount }, host);
      check(sale.ok, `${teamId} received Box ${boxId}`);
    }

    const p1Login = await request(baseUrl, "POST", "/api/round1/signin", { teamId: "team-01", code: "ECO-AAAA22" });
    const p2Login = await request(baseUrl, "POST", "/api/round1/signin", { teamId: "team-02", code: "ECO-BBBB33" });
    const p1 = {
      cookie: `eco_session=${encodeURIComponent(p1Login.cookies.eco_session)}`,
      csrf: p1Login.data.csrfToken
    };
    const p2 = {
      cookie: `eco_session=${encodeURIComponent(p2Login.cookies.eco_session)}`,
      csrf: p2Login.data.csrfToken
    };
    check(p1Login.ok && p2Login.ok, "both teams signed in with independent sessions");

    const locked = await request(baseUrl, "GET", "/api/round2/session", undefined, p1);
    check(locked.data.status === "locked" && locked.data.saved === null, "awarded but unopened box is locked");
    const opened = await request(baseUrl, "POST", "/api/round1/open-box", { teamId: "team-02" }, p1);
    check(opened.ok && opened.data.boxes[0].award.opened, "opening ignores a spoofed team id and opens the signed-in team's box");
    const alphaUnlock = await request(baseUrl, "POST", "/api/host/round2/access", { teamId: "team-01", unlocked: true }, host);
    check(alphaUnlock.ok, "host explicitly unlocks Alpha's map");

    let state = await request(baseUrl, "GET", "/api/round2/session", undefined, p1);
    check(
      state.data.status === "ready" && state.data.team.id === "team-01" &&
      state.data.saved.gc === 0 && Object.keys(state.data.saved.inventory).length === 0 &&
      Object.keys(state.data.saved.buildings).length === 0 && state.data.saved.history.length > 0,
      "opened township loads with empty, non-invented starting state and persisted history"
    );
    check(!("leaderboard" in state.data), "player session omits the cross-team leaderboard");

    const p2Locked = await request(baseUrl, "GET", "/api/round2/session", undefined, p2);
    check(p2Locked.data.status === "locked", "the other team's unopened box remains locked");
    const invalidBuild = await request(
      baseUrl, "POST", "/api/round2/build", { kind: "h0", plotId: "1,1" }, p1
    );
    check(invalidBuild.status === 400, "server rejects a build on a road");

    const fixtureBuildings = { "2,2": "h0" };
    const fixtureHistory = ["Fixture: built House Tier 1 on 2,2"];
    await app.db.prepare("UPDATE townships SET gc = ?, inventory_json = ?, buildings_json = ?, history_json = ? WHERE team_id = ?")
      .run(100, JSON.stringify({ Bamboo: 3 }), JSON.stringify(fixtureBuildings), JSON.stringify(fixtureHistory), "team-01");
    const forgedBuild = await request(baseUrl, "POST", "/api/round2/build", {
      teamId: "team-02",
      kind: "h1",
      plotId: "3,3",
      gc: 999999,
      inventory: { Bamboo: 999 },
      buildings: { "4,4": "f" }
    }, p1);
    check(
      forgedBuild.status === 400 && /costs are not confirmed/i.test(forgedBuild.data.error),
      "server disables builds until organizers confirm costs"
    );
    const afterRejectedBuild = await request(baseUrl, "GET", "/api/round2/session", undefined, p1);
    check(
      afterRejectedBuild.data.saved.teamId === "team-01" &&
      afterRejectedBuild.data.saved.gc === 100 &&
      afterRejectedBuild.data.saved.inventory.Bamboo === 3 &&
      JSON.stringify(afterRejectedBuild.data.saved.buildings) === JSON.stringify(fixtureBuildings),
      "rejected build ignores client-supplied team and township state"
    );

    const arbitrarySave = await request(baseUrl, "POST", "/api/round2/state", {
      teamId: "team-02", gc: 999999, inventory: { Bamboo: 999 }
    }, p1);
    check(arbitrarySave.status === 404, "there is no arbitrary client-state save endpoint");

    const produced = await request(baseUrl, "POST", "/api/round2/produce", {}, p1);
    check(produced.status === 409, "production stays inactive until organizers confirm its rules");

    const listed = await request(baseUrl, "POST", "/api/round2/market/list", {
      teamId: "team-02", item: "Bamboo", qty: 1, price: 5
    }, p1);
    const listingId = listed.data.market && listed.data.market[0] && listed.data.market[0].id;
    check(
      listed.ok && listed.data.saved.teamId === "team-01" &&
      listed.data.saved.inventory.Bamboo === 2 && Number.isSafeInteger(listingId),
      "server persists a validated inventory action for the authenticated team"
    );
    const betaUnlock = await request(baseUrl, "POST", "/api/host/round2/access", { teamId: "team-02", unlocked: true }, host);
    check(betaUnlock.ok, "host unlocks Beta's map independently");
    const stolenCancel = await request(
      baseUrl, "POST", "/api/round2/market/cancel", { listingId }, p2
    );
    check(stolenCancel.status === 409, "another team cannot cancel the authenticated team's listing");

    const openedP2 = await request(baseUrl, "POST", "/api/round1/open-box", {}, p2);
    check(openedP2.ok, "team two opens its own awarded box");
    const p2State = await request(baseUrl, "GET", "/api/round2/session?teamId=team-01", undefined, p2);
    check(
      p2State.data.status === "ready" && p2State.data.team.id === "team-02" &&
      p2State.data.saved.gc === 0 && Object.keys(p2State.data.saved.buildings).length === 0,
      "query parameters cannot select or read another team's township"
    );

    await app.close();
    app = createApp({ db: testDb, closeDatabaseOnClose: false, hostCode: "HOST-STAGEC-77" });
    baseUrl = await startServer();
    const afterRestart = await request(baseUrl, "GET", "/api/round2/session", undefined, p1);
    check(
      afterRestart.data.status === "ready" && afterRestart.data.saved.gc === 100 &&
      afterRestart.data.saved.inventory.Bamboo === 2 &&
      afterRestart.data.saved.buildings["2,2"] === "h0" &&
      afterRestart.data.saved.history.some((entry) => entry.includes("Fixture: built House Tier 1")) &&
      afterRestart.data.saved.history.some((entry) => entry.includes("listed 1 Bamboo")),
      "synthetic township fixture, market state, and history persist across a server restart"
    );
    check(afterRestart.data.mapAccess.unlocked, "host map access remains unlocked after restart");

    const signOut = await request(baseUrl, "POST", "/api/round1/signout", {}, p1);
    check(signOut.ok, "player can sign out");
    const signedOutAgain = await request(baseUrl, "GET", "/api/round2/session", undefined, p1);
    check(signedOutAgain.data.status === "no-team" && signedOutAgain.data.saved === null, "signed-out session cannot load saved township");

    console.log("PASS", passed, "Stage C backend assertions");
  } finally {
    await app.close();
    await testDb.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error("FAIL:", error);
  process.exitCode = 1;
});
