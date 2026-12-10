"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { createApp } = require("./server.js");

function parseSetCookies(res) {
  const raw = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
  const jar = {};
  for (const line of raw) {
    const first = line.split(";")[0];
    const idx = first.indexOf("=");
    if (idx === -1) continue;
    const name = first.slice(0, idx).trim();
    const val = decodeURIComponent(first.slice(idx + 1).trim());
    jar[name] = { value: val, raw: line };
  }
  return jar;
}

async function req(baseUrl, method, pathname, body, opts = {}) {
  const headers = { Accept: "application/json", ...(opts.headers || {}) };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.csrf) headers["X-CSRF-Token"] = opts.csrf;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(baseUrl + pathname, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  const cookies = parseSetCookies(res);
  return { status: res.status, ok: res.ok, data, cookies, headers: res.headers };
}

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eco-stageb-test-"));
  let passed = 0;

  function check(cond, msg) {
    assert.ok(cond, msg);
    passed += 1;
  }

  // 0. CLI startup must fail when ECO_HOST_CODE is missing
  {
    const cleanEnv = { ...process.env };
    delete cleanEnv.ECO_HOST_CODE;
    let failed = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, "server.js")], {
        env: cleanEnv,
        stdio: "pipe"
      });
    } catch (err) {
      failed = err.status === 1 && /ECO_HOST_CODE/.test(String(err.stderr || ""));
    }
    check(failed, "server.js CLI fails fast with exit 1 when ECO_HOST_CODE is unset");
  }
  {
    const cleanEnv = {
      ...process.env,
      ECO_HOST_CODE: "HOST-TEST-99",
      NODE_ENV: "production"
    };
    delete cleanEnv.ECO_ALLOWED_ORIGINS;
    delete cleanEnv.ECO_DB_PATH;
    let originFailure = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, "server.js")], {
        env: cleanEnv,
        stdio: "pipe"
      });
    } catch (err) {
      originFailure = err.status === 1 && /ECO_ALLOWED_ORIGINS/.test(String(err.stderr || ""));
    }
    check(originFailure, "production startup fails fast when ECO_ALLOWED_ORIGINS is unset");

    cleanEnv.ECO_ALLOWED_ORIGINS = "https://arena.example.com";
    let dbFailure = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, "server.js")], {
        env: cleanEnv,
        stdio: "pipe"
      });
    } catch (err) {
      dbFailure = err.status === 1 && /ECO_DB_PATH/.test(String(err.stderr || ""));
    }
    check(dbFailure, "production startup fails fast when ECO_DB_PATH is unset");

    cleanEnv.ECO_DB_PATH = "eco_arena.db";
    let relativeDbFailure = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, "server.js")], {
        env: cleanEnv,
        stdio: "pipe"
      });
    } catch (err) {
      relativeDbFailure = err.status === 1 && /absolute path/.test(String(err.stderr || ""));
    }
    check(relativeDbFailure, "production startup rejects a relative database path");
  }
  {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const productionApp = createApp({
      dbPath: path.join(tmpDir, "production-api.db"),
      hostCode: "HOST-TEST-99",
      allowedOrigins: ["https://arena.example.com"]
    });
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    await new Promise((resolve) => productionApp.server.listen(0, "127.0.0.1", resolve));
    try {
      const sourceFile = await req(
        `http://127.0.0.1:${productionApp.server.address().port}`,
        "GET",
        "/server.js"
      );
      check(sourceFile.status === 404, "production API does not expose backend source files");
    } finally {
      await productionApp.close();
    }
  }

  // 1. Missing hostCode disables host sign-in via HTTP (503)
  {
    const prevHostCode = process.env.ECO_HOST_CODE;
    delete process.env.ECO_HOST_CODE;
    const noHostDb = path.join(tmpDir, "no-host.db");
    const appNoHost = createApp({ dbPath: noHostDb });
    await new Promise((resolve) => appNoHost.server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${appNoHost.server.address().port}`;
    try {
      const res = await req(url, "POST", "/api/host/signin", { code: "ECO-HOST-2026" });
      check(res.status === 503, "host sign-in disabled (503) when ECO_HOST_CODE is not configured");
    } finally {
      await appNoHost.close();
      if (prevHostCode !== undefined) process.env.ECO_HOST_CODE = prevHostCode;
    }
  }

  // 2. Existing pre-Stage-B database migration over HTTP
  {
    const migDbPath = path.join(tmpDir, "legacy.db");
    const legacyDb = new DatabaseSync(migDbPath);
    legacyDb.exec(`
      CREATE TABLE round1_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER,
        next_team_number INTEGER NOT NULL DEFAULT 1,
        team_target_count INTEGER NOT NULL DEFAULT 20,
        current_box_id INTEGER
      );
      CREATE TABLE teams (
        id TEXT PRIMARY KEY,
        team_number INTEGER NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        code TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE round1_boxes (
        id INTEGER PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'available',
        base_price INTEGER,
        team_id TEXT,
        land TEXT,
        factory TEXT,
        resource TEXT,
        sale_amount INTEGER,
        currency TEXT,
        awarded_at TEXT,
        opened INTEGER NOT NULL DEFAULT 0,
        opened_at TEXT
      );
      CREATE TABLE round1_history (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_json TEXT NOT NULL);
      CREATE TABLE sessions (token TEXT PRIMARY KEY, team_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      INSERT INTO round1_meta (id, revision, next_team_number, team_target_count) VALUES (1, 3, 2, 20);
      INSERT INTO teams (id, team_number, name, code) VALUES ('team-01', 1, 'Legacy Eco', 'ECO-LEG234');
      INSERT INTO round1_boxes (id, status) VALUES (1, 'available');
      INSERT INTO sessions (token, team_id, created_at) VALUES ('legacy-plaintext-token', 'team-01', 1000);
    `);
    legacyDb.close();

    const appMig = createApp({ dbPath: migDbPath, hostCode: "MIGRATE-HOST-77" });
    await new Promise((resolve) => appMig.server.listen(0, "127.0.0.1", resolve));
    const migUrl = `http://127.0.0.1:${appMig.server.address().port}`;
    try {
      const st = await req(migUrl, "GET", "/api/round1/state");
      check(st.ok && st.data.round1Open === false && st.data.teams.length === 1, "migrated DB defaults round1Open=false and preserves teams");

      const legacySess = await req(migUrl, "GET", "/api/auth/session", undefined, {
        cookie: "eco_session=legacy-plaintext-token"
      });
      check(legacySess.ok && legacySess.data.authenticated === false, "legacy plaintext session token is rejected after migration");

      const hostIn = await req(migUrl, "POST", "/api/host/signin", { code: "MIGRATE-HOST-77" });
      check(hostIn.ok && hostIn.data.role === "host", "host sign-in works on migrated DB");
    } finally {
      await appMig.close();
    }
  }

  // 3. Full HTTP integration tests against a fresh temporary SQLite DB
  const dbPath = path.join(tmpDir, "test.db");
  const app = createApp({
    dbPath,
    hostCode: "HOST-TEST-99",
    allowedOrigins: ["https://arena.example.com"]
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    const preflight = await req(baseUrl, "OPTIONS", "/api/host/signin", undefined, {
      headers: {
        Origin: "https://arena.example.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-csrf-token"
      }
    });
    check(
      preflight.status === 204 &&
      preflight.headers.get("access-control-allow-origin") === "https://arena.example.com" &&
      preflight.headers.get("access-control-allow-credentials") === "true",
      "CORS preflight allows the configured HTTPS frontend with credentials"
    );
    const deniedPreflight = await req(baseUrl, "OPTIONS", "/api/host/signin", undefined, {
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type"
      }
    });
    check(deniedPreflight.status === 403, "CORS preflight rejects an origin outside the allowlist");

    // Round 1 closed by default & unauthenticated host routes blocked
    const initState = await req(baseUrl, "GET", "/api/round1/state");
    check(initState.ok && initState.data.round1Open === false, "Round 1 starts closed");

    const unauthTeam = await req(baseUrl, "POST", "/api/round1/teams");
    check(unauthTeam.status === 401, "unauthenticated host mutation returns 401");

    const unauthAvail = await req(baseUrl, "POST", "/api/round1/availability", { open: true });
    check(unauthAvail.status === 401, "unauthenticated availability toggle returns 401");

    const unauthOverview = await req(baseUrl, "GET", "/api/host/overview");
    check(unauthOverview.status === 401, "unauthenticated host overview returns 401");

    // Host sign-in: HttpOnly cookie + CSRF token, no raw token in JSON
    const badHost = await req(baseUrl, "POST", "/api/host/signin", { code: "WRONG" });
    check(badHost.status === 401, "wrong host passcode rejected");

    const hostLogin = await req(baseUrl, "POST", "/api/host/signin", { code: "HOST-TEST-99" }, {
      headers: { Origin: "https://arena.example.com", "X-Forwarded-Proto": "https" }
    });
    check(hostLogin.ok && hostLogin.data.role === "host", "host signed in");
    check(!("token" in hostLogin.data), "raw session token is not returned in JSON");
    check(hostLogin.cookies.eco_session && /HttpOnly/i.test(hostLogin.cookies.eco_session.raw), "eco_session cookie is HttpOnly");
    check(/Secure/i.test(hostLogin.cookies.eco_session.raw), "HTTPS-proxied host session cookie is Secure");
    check(hostLogin.cookies.eco_csrf && hostLogin.cookies.eco_csrf.value === hostLogin.data.csrfToken, "eco_csrf cookie matches csrfToken");
    check(
      hostLogin.headers.get("access-control-allow-origin") === "https://arena.example.com" &&
      hostLogin.headers.get("access-control-allow-credentials") === "true",
      "configured frontend receives credentialed CORS response"
    );

    const hostCookie = `eco_session=${encodeURIComponent(hostLogin.cookies.eco_session.value)}`;
    const hostCsrf = hostLogin.data.csrfToken;

    // CSRF and Origin checks on state-changing requests
    const noCsrf = await req(baseUrl, "POST", "/api/round1/teams", undefined, { cookie: hostCookie });
    check(noCsrf.status === 403, "missing CSRF token rejected with 403");

    const badCsrf = await req(baseUrl, "POST", "/api/round1/teams", undefined, { cookie: hostCookie, csrf: "bad-token" });
    check(badCsrf.status === 403, "wrong CSRF token rejected with 403");

    const badOrigin = await req(baseUrl, "POST", "/api/round1/teams", undefined, {
      cookie: hostCookie,
      csrf: hostCsrf,
      headers: { Origin: "https://evil.example" }
    });
    check(badOrigin.status === 403, "cross-origin request rejected with 403");

    // Host creates 2 teams, sets names/codes, awards Box 1 to team-01 & Box 11 to team-02
    await req(baseUrl, "POST", "/api/round1/teams", undefined, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/teams", undefined, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/teams/team-01/name", { name: "Alpha Eco" }, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/teams/team-01/code", { code: "ECO-AAAA22" }, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/teams/team-02/name", { name: "Beta Green" }, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/teams/team-02/code", { code: "ECO-BBBB33" }, { cookie: hostCookie, csrf: hostCsrf });

    await req(baseUrl, "POST", "/api/round1/boxes/1/base-price", { amount: 100 }, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/boxes/1/show", undefined, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/boxes/1/sale", { teamId: "team-01", amount: 120 }, { cookie: hostCookie, csrf: hostCsrf });

    await req(baseUrl, "POST", "/api/round1/boxes/11/base-price", { amount: 90 }, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/boxes/11/show", undefined, { cookie: hostCookie, csrf: hostCsrf });
    await req(baseUrl, "POST", "/api/round1/boxes/11/sale", { teamId: "team-02", amount: 110 }, { cookie: hostCookie, csrf: hostCsrf });

    // Host state includes codes; public state omits codes
    const hostState = await req(baseUrl, "GET", "/api/round1/state", undefined, { cookie: hostCookie });
    const pubState = await req(baseUrl, "GET", "/api/round1/state");
    check(hostState.data.teams[0].code === "ECO-AAAA22", "host state includes team code");
    check(!("code" in pubState.data.teams[0]) && !("code" in pubState.data.teams[1]), "public state omits all team codes");

    // Player sign-in blocked while Round 1 is closed
    const closedSignin = await req(baseUrl, "POST", "/api/round1/signin", { teamId: "team-01", code: "ECO-AAAA22" });
    check(closedSignin.status === 403, "player sign-in blocked when Round 1 is closed");

    // Host opens Round 1
    const opened = await req(baseUrl, "POST", "/api/round1/availability", { open: true }, {
      cookie: hostCookie,
      csrf: hostCsrf,
      headers: { Origin: "https://arena.example.com" }
    });
    check(opened.ok && opened.data.round1Open === true, "host opened Round 1");

    // Both players sign in
    const p1Login = await req(baseUrl, "POST", "/api/round1/signin", { teamId: "team-01", code: "ECO-AAAA22" });
    const p2Login = await req(baseUrl, "POST", "/api/round1/signin", { teamId: "team-02", code: "ECO-BBBB33" });
    check(p1Login.ok && p1Login.data.team.id === "team-01", "team-01 signed in once Round 1 opened");
    check(p2Login.ok && p2Login.data.team.id === "team-02", "team-02 signed in once Round 1 opened");
    check(!("token" in p1Login.data), "player signin does not expose raw session token in JSON");
    check(p1Login.cookies.eco_session && /HttpOnly/i.test(p1Login.cookies.eco_session.raw), "player eco_session cookie is HttpOnly");

    const p1Cookie = `eco_session=${encodeURIComponent(p1Login.cookies.eco_session.value)}`;
    const p1Csrf = p1Login.data.csrfToken;
    const p2Cookie = `eco_session=${encodeURIComponent(p2Login.cookies.eco_session.value)}`;
    const p2Csrf = p2Login.data.csrfToken;

    // Player blocked from host routes & other teams' data
    const pHostOverview = await req(baseUrl, "GET", "/api/host/overview", undefined, { cookie: p1Cookie });
    check(pHostOverview.status === 403, "player blocked from /api/host/overview");

    const pHostAvail = await req(baseUrl, "POST", "/api/round1/availability", { open: false }, { cookie: p1Cookie, csrf: p1Csrf });
    check(pHostAvail.status === 403, "player blocked from /api/round1/availability");

    const pHostTeam = await req(baseUrl, "POST", "/api/round1/teams", undefined, { cookie: p1Cookie, csrf: p1Csrf });
    check(pHostTeam.status === 403, "player blocked from /api/round1/teams");

    const pState = await req(baseUrl, "GET", "/api/round1/state", undefined, { cookie: p1Cookie });
    check(!("code" in pState.data.teams[1]), "signed-in player cannot see other team's code");

    const hOpenBox = await req(baseUrl, "POST", "/api/round1/open-box", { teamId: "team-01" }, { cookie: hostCookie, csrf: hostCsrf });
    check(hOpenBox.status === 403, "host blocked from /api/round1/open-box");

    const unauthOpenBox = await req(baseUrl, "POST", "/api/round1/open-box", { teamId: "team-01" });
    check(unauthOpenBox.status === 401, "unauthenticated open-box rejected even with body.teamId");

    // Player CSRF check on open-box, then valid open-box for both teams
    const pOpenNoCsrf = await req(baseUrl, "POST", "/api/round1/open-box", {}, { cookie: p1Cookie });
    check(pOpenNoCsrf.status === 403, "player open-box without CSRF rejected");

    const p1Open = await req(baseUrl, "POST", "/api/round1/open-box", { teamId: "team-02" }, { cookie: p1Cookie, csrf: p1Csrf });
    check(p1Open.ok && p1Open.data.boxes[0].award.opened === true && p1Open.data.boxes[10].award.opened === false, "player open-box only opens own team's box (ignores spoofed body.teamId)");

    const p2Open = await req(baseUrl, "POST", "/api/round1/open-box", {}, { cookie: p2Cookie, csrf: p2Csrf });
    check(p2Open.ok && p2Open.data.boxes[10].award.opened === true, "team-02 opened its own box");

    const lockedBeforeHostAccess = await req(baseUrl, "GET", "/api/round2/session", undefined, { cookie: p1Cookie });
    check(lockedBeforeHostAccess.data.status === "locked", "opening a box does not bypass host-controlled map access");
    const unlockAlpha = await req(baseUrl, "POST", "/api/host/round2/access", { teamId: "team-01", unlocked: true }, { cookie: hostCookie, csrf: hostCsrf });
    const unlockBeta = await req(baseUrl, "POST", "/api/host/round2/access", { teamId: "team-02", unlocked: true }, { cookie: hostCookie, csrf: hostCsrf });
    check(unlockAlpha.ok && unlockBeta.ok, "host explicitly unlocks each team's Round 2 map");

    // Team isolation on Round 2 session & market cancel
    const r2p1 = await req(baseUrl, "GET", "/api/round2/session", undefined, { cookie: p1Cookie });
    const r2p2 = await req(baseUrl, "GET", "/api/round2/session", undefined, { cookie: p2Cookie });
    check(r2p1.data.team.id === "team-01" && r2p2.data.team.id === "team-02", "Round 2 sessions isolated per team");

    const p2List = await req(baseUrl, "POST", "/api/round2/market/list", { item: r2p2.data.box.resource, qty: 1, price: 10 }, { cookie: p2Cookie, csrf: p2Csrf });
    check(p2List.status === 400, "empty starting inventory prevents unearned market listings");

    // Unconfirmed production and crisis content remain inactive.
    await req(baseUrl, "POST", "/api/round2/build", { kind: "f", plotId: "2,3" }, { cookie: p1Cookie, csrf: p1Csrf });
    const prod = await req(baseUrl, "POST", "/api/round2/produce", {}, { cookie: p1Cookie, csrf: p1Csrf });
    check(prod.status === 409, "production stays disabled until organizers confirm its rules");

    const hostOv = await req(baseUrl, "GET", "/api/host/overview", undefined, { cookie: hostCookie });
    check(
      hostOv.ok && Array.isArray(hostOv.data.crisisCatalog) && hostOv.data.crisisCatalog.length === 0 &&
      hostOv.data.rulesStatus.automaticCrisisEffects === false &&
      hostOv.data.rulesStatus.crisisCardsConfigured === false,
      "unconfirmed crisis cards remain unavailable and automatic effects stay inactive"
    );

    // Code rotation invalidates existing player sessions
    await req(baseUrl, "POST", "/api/round1/teams/team-01/code", { code: "ECO-CCCC44" }, { cookie: hostCookie, csrf: hostCsrf });
    const afterRotate = await req(baseUrl, "GET", "/api/auth/session", undefined, { cookie: p1Cookie });
    check(afterRotate.data.authenticated === false, "team code rotation invalidated old player session");

    // Host closes Round 1 -> new sign-in blocked
    const closedAgain = await req(baseUrl, "POST", "/api/round1/availability", { open: false }, { cookie: hostCookie, csrf: hostCsrf });
    check(closedAgain.ok && closedAgain.data.round1Open === false, "host closed Round 1");
    const blockedNewSignin = await req(baseUrl, "POST", "/api/round1/signin", { teamId: "team-01", code: "ECO-CCCC44" });
    check(blockedNewSignin.status === 403, "player sign-in blocked again after host closes Round 1");

    console.log("PASS", passed, "Stage B HTTP integration assertions");
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
