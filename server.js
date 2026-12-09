"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const Engine = require("./eco_arena_engine.js");

const DEFAULT_PORT = Number(process.env.PORT || 8792);
const DEFAULT_DB_PATH = process.env.ECO_DB_PATH || path.join(__dirname, "eco_arena.db");
const DEFAULT_TEAM_TARGET = 20;

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

function normalizeCode(code) {
  return String(code || "").trim().toUpperCase();
}

function teamIdFromNumber(num) {
  return "team-" + String(num).padStart(2, "0");
}

function parseCookies(header) {
  const out = Object.create(null);
  if (!header) return out;
  String(header).split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function initDatabase(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS round1_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER,
      next_team_number INTEGER NOT NULL DEFAULT 1,
      team_target_count INTEGER NOT NULL DEFAULT 20,
      current_box_id INTEGER,
      round1_open INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      team_number INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      code TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS round1_boxes (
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

    CREATE TABLE IF NOT EXISTS round1_history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      event_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'player',
      team_id TEXT NOT NULL DEFAULT '',
      csrf_token TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS townships (
      team_id TEXT PRIMARY KEY,
      box_id INTEGER NOT NULL,
      gc INTEGER NOT NULL,
      inventory_json TEXT NOT NULL,
      buildings_json TEXT NOT NULL,
      last_production_json TEXT,
      history_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_team_id TEXT NOT NULL,
      item TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_crises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT NOT NULL,
      crisis_id TEXT NOT NULL,
      triggered_at INTEGER NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_at INTEGER,
      resolution_note TEXT
    );

    CREATE TABLE IF NOT EXISTS round2_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const metaCols = db.prepare("PRAGMA table_info(round1_meta)").all().map((c) => c.name);
  if (!metaCols.includes("round1_open")) {
    db.exec("ALTER TABLE round1_meta ADD COLUMN round1_open INTEGER NOT NULL DEFAULT 0");
  }
  const sessionCols = db.prepare("PRAGMA table_info(sessions)").all().map((c) => c.name);
  if (!sessionCols.includes("role")) {
    db.exec("ALTER TABLE sessions ADD COLUMN role TEXT NOT NULL DEFAULT 'player'");
  }
  if (!sessionCols.includes("csrf_token")) {
    db.exec("ALTER TABLE sessions ADD COLUMN csrf_token TEXT NOT NULL DEFAULT ''");
  }

  const meta = db.prepare("SELECT id FROM round1_meta WHERE id = 1").get();
  if (!meta) {
    db.prepare(
      "INSERT INTO round1_meta (id, revision, updated_at, next_team_number, team_target_count, current_box_id) VALUES (1, 0, NULL, 1, ?, NULL)"
    ).run(DEFAULT_TEAM_TARGET);
  }

  const boxCount = db.prepare("SELECT COUNT(*) AS cnt FROM round1_boxes").get().cnt;
  if (boxCount === 0) {
    const insertBox = db.prepare("INSERT INTO round1_boxes (id, status) VALUES (?, 'available')");
    for (let i = 1; i <= Engine.BOXES.length; i += 1) {
      insertBox.run(i);
    }
  }

  return db;
}

function createApp(options = {}) {
  const dbPath = options.dbPath || DEFAULT_DB_PATH;
  const staticRoot = options.staticRoot || __dirname;
  const rawHostCode = options.hostCode !== undefined ? options.hostCode : process.env.ECO_HOST_CODE;
  const hostCode = rawHostCode && String(rawHostCode).trim() ? normalizeCode(rawHostCode) : "";
  const db = initDatabase(dbPath);
  const sseClients = new Set();

  let inTx = false;
  function withTx(fn) {
    if (inTx) return fn();
    inTx = true;
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch (_) {}
      throw err;
    } finally {
      inTx = false;
    }
  }

  function broadcast(type, extra = {}) {
    const payload = JSON.stringify({ type, at: Date.now(), ...extra });
    const frame = `event: sync\ndata: ${payload}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch (_) {
        sseClients.delete(res);
      }
    }
  }

  function bumpRound1Revision(ts) {
    db.prepare("UPDATE round1_meta SET revision = revision + 1, updated_at = ? WHERE id = 1").run(ts);
  }

  function addRound1Event(event) {
    db.prepare("INSERT INTO round1_history (event_json) VALUES (?)").run(JSON.stringify(event));
  }

  function addRound2Event(teamId, message, ts) {
    db.prepare("INSERT INTO round2_events (team_id, message, created_at) VALUES (?, ?, ?)").run(
      teamId || null,
      message,
      ts || Date.now()
    );
  }

  function readRound1State(isHost = false) {
    const meta = db.prepare("SELECT * FROM round1_meta WHERE id = 1").get();
    const teams = db.prepare("SELECT id, name, code FROM teams ORDER BY team_number ASC").all();
    const boxRows = db.prepare("SELECT * FROM round1_boxes ORDER BY id ASC").all();
    const historyRows = db.prepare("SELECT event_json FROM round1_history ORDER BY seq DESC LIMIT 200").all();

    const boxes = boxRows.map((row) => ({
      id: row.id,
      status: row.status,
      basePrice: row.base_price === null ? null : row.base_price,
      award: row.team_id
        ? {
            teamId: row.team_id,
            boxId: row.id,
            land: row.land,
            houseTiers: [1, 2, 3, 4, 5],
            factory: row.factory,
            resource: row.resource,
            saleAmount: row.sale_amount,
            currency: row.currency || Engine.CURRENCY,
            awardedAt: row.awarded_at,
            opened: row.opened === 1,
            openedAt: row.opened_at || null
          }
        : null
    }));

    return {
      version: 2,
      revision: meta.revision,
      updatedAt: meta.updated_at,
      round1Open: meta.round1_open === 1,
      teams: teams.map((t) => (isHost ? { id: t.id, name: t.name, code: t.code } : { id: t.id, name: t.name })),
      nextTeamNumber: meta.next_team_number,
      teamTargetCount: meta.team_target_count,
      boxes,
      currentBoxId: meta.current_box_id,
      history: historyRows.map((r) => JSON.parse(r.event_json))
    };
  }

  function requireTeam(teamId) {
    const team = db.prepare("SELECT * FROM teams WHERE id = ?").get(teamId);
    if (!team) throw new HttpError(404, "Choose a valid team from the roster.");
    return team;
  }

  function requireBox(boxId) {
    const id = Number(boxId);
    if (!Number.isInteger(id) || id < 1 || id > Engine.BOXES.length) {
      throw new HttpError(400, "Choose a valid package number from 1 to " + Engine.BOXES.length + ".");
    }
    return db.prepare("SELECT * FROM round1_boxes WHERE id = ?").get(id);
  }

  function validateAmount(amount, label) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new HttpError(400, label + " must be a non-negative whole number of GC.");
    }
  }

  function ensureTownship(teamId, awardRow) {
    let row = db.prepare("SELECT * FROM townships WHERE team_id = ?").get(teamId);
    if (row) return row;

    const inv = {};
    const buildings = {};
    const now = Date.now();
    const team = requireTeam(teamId);
    const hist = [
      `Township opened for ${team.name} with Box ${String(awardRow.id).padStart(2, "0")}`
    ];

    db.prepare(
      "INSERT INTO townships (team_id, box_id, gc, inventory_json, buildings_json, last_production_json, history_json, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)"
    ).run(teamId, awardRow.id, 0, JSON.stringify(inv), JSON.stringify(buildings), JSON.stringify(hist), now);

    return db.prepare("SELECT * FROM townships WHERE team_id = ?").get(teamId);
  }

  function hydrateTownship(row, team, boxRow) {
    const inventory = JSON.parse(row.inventory_json || "{}");
    const buildings = JSON.parse(row.buildings_json || "{}");
    const lastProduction = row.last_production_json ? JSON.parse(row.last_production_json) : null;
    const history = JSON.parse(row.history_json || "[]");
    const box = {
      boxId: boxRow.id,
      land: boxRow.land || "Land 1",
      houseTiers: [1, 2, 3, 4, 5],
      factory: boxRow.factory,
      resource: boxRow.resource,
      unlocked: boxRow.opened === 1
    };
    const activeCrises = db
      .prepare("SELECT * FROM team_crises WHERE team_id = ? AND resolved = 0 ORDER BY id DESC")
      .all(team.id)
      .map((c) => {
        const def = Engine.CRISES[c.crisis_id] || {};
        return {
          id: c.id,
          crisisId: c.crisis_id,
          title: def.title || c.crisis_id,
          description: def.description || "",
          scorePenalty: def.scorePenalty || 0,
          gcDrain: def.gcDrain || 0,
          mitigatedByFactory: def.mitigatedByFactory || null,
          recoveryOptions: def.recoveryOptions || [],
          triggeredAt: c.triggered_at,
          resolved: false
        };
      });

    const scoring = Engine.computePopulationAndScore(
      { gc: row.gc, inventory, buildings, box },
      activeCrises
    );

    return {
      teamId: team.id,
      name: team.name,
      box,
      gc: row.gc,
      inventory,
      buildings,
      lastProduction,
      history,
      activeCrises,
      scoring,
      updatedAt: row.updated_at
    };
  }

  function getOpenMarketListings() {
    return db
      .prepare(
        `SELECT m.id, m.seller_team_id, t.name AS seller_name, m.item, m.qty, m.price, m.created_at
         FROM market_listings m
         JOIN teams t ON t.id = m.seller_team_id
         WHERE m.status = 'open' AND m.qty > 0
         ORDER BY m.id DESC`
      )
      .all()
      .map((r) => ({
        id: r.id,
        sellerTeamId: r.seller_team_id,
        sellerName: r.seller_name,
        item: r.item,
        qty: r.qty,
        price: r.price,
        createdAt: r.created_at
      }));
  }

  function getLeaderboard() {
    const rows = db
      .prepare(
        `SELECT tw.*, t.name AS team_name, b.land, b.factory, b.resource, b.opened
         FROM townships tw
         JOIN teams t ON t.id = tw.team_id
         JOIN round1_boxes b ON b.id = tw.box_id`
      )
      .all();
    return rows
      .map((r) => {
        const hydrated = hydrateTownship(
          r,
          { id: r.team_id, name: r.team_name },
          { id: r.box_id, land: r.land, factory: r.factory, resource: r.resource, opened: r.opened }
        );
        return {
          teamId: hydrated.teamId,
          name: hydrated.name,
          boxId: hydrated.box.boxId,
          factory: hydrated.box.factory,
          gc: hydrated.gc,
          population: hydrated.scoring.currentPopulation,
          populationRange: hydrated.scoring.rangeText,
          score: hydrated.scoring.score,
          activeCrises: hydrated.activeCrises.length
        };
      })
      .sort((a, b) => b.score - a.score || b.population - a.population || a.name.localeCompare(b.name));
  }

  function getRawSessionCookie(req) {
    const cookies = parseCookies(req.headers.cookie);
    return cookies.eco_session || null;
  }

  function getSession(req) {
    const rawToken = getRawSessionCookie(req);
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const sess = db
      .prepare("SELECT token, role, team_id, csrf_token, created_at FROM sessions WHERE token = ?")
      .get(tokenHash);
    if (!sess) return null;
    const role = sess.role || "player";
    if (role === "host") {
      return {
        tokenHash: sess.token,
        role: "host",
        teamId: null,
        team: null,
        csrfToken: sess.csrf_token || ""
      };
    }
    const team = db.prepare("SELECT id, name, code FROM teams WHERE id = ?").get(sess.team_id);
    if (!team || !team.name.trim()) return null;
    return {
      tokenHash: sess.token,
      role: "player",
      teamId: team.id,
      team,
      csrfToken: sess.csrf_token || ""
    };
  }

  function requireHost(req) {
    const sess = getSession(req);
    if (!sess) throw new HttpError(401, "Host sign-in required.");
    if (sess.role !== "host") throw new HttpError(403, "Host role required.");
    return sess;
  }

  function requirePlayer(req) {
    const sess = getSession(req);
    if (!sess) throw new HttpError(401, "Sign in with your team code first.");
    if (sess.role !== "player" || !sess.team) throw new HttpError(403, "Player team session required.");
    return sess;
  }

  function requireCsrf(req, sess) {
    const origin = req.headers.origin;
    if (origin && req.headers.host) {
      let originHost = "";
      try {
        originHost = new URL(origin).host;
      } catch (_) {
        throw new HttpError(403, "Invalid request origin.");
      }
      if (originHost !== req.headers.host) {
        throw new HttpError(403, "Cross-origin request rejected.");
      }
    }
    const headerCsrf = req.headers["x-csrf-token"];
    if (!headerCsrf || typeof headerCsrf !== "string" || !sess.csrfToken || !safeEqual(headerCsrf.trim(), sess.csrfToken)) {
      throw new HttpError(403, "Invalid or missing CSRF token.");
    }
  }

  function isSecureRequest(req) {
    return Boolean((req.socket && req.socket.encrypted) || req.headers["x-forwarded-proto"] === "https");
  }

  function buildSessionCookies(rawToken, csrfToken, req) {
    const secure = isSecureRequest(req) ? "; Secure" : "";
    return [
      `eco_session=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax${secure}`,
      `eco_csrf=${encodeURIComponent(csrfToken)}; Path=/; SameSite=Lax${secure}`
    ];
  }

  function clearSessionCookies(req) {
    const secure = isSecureRequest(req) ? "; Secure" : "";
    return [
      `eco_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
      `eco_csrf=; Path=/; Max-Age=0; SameSite=Lax${secure}`
    ];
  }

  function createSessionRecord(role, teamId) {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const csrfToken = crypto.randomBytes(24).toString("hex");
    db.prepare(
      "INSERT INTO sessions (token, role, team_id, csrf_token, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(tokenHash, role, teamId || "", csrfToken, Date.now());
    return { rawToken, csrfToken };
  }

  function buildRound2Session(team) {
    if (!team) {
      return {
        status: "no-team",
        source: "backend-sqlite",
        team: null,
        box: null,
        saved: null,
        message: "No team is signed in."
      };
    }
    const awardRow = db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(team.id);
    if (!awardRow) {
      return {
        status: "no-box",
        source: "backend-sqlite",
        team: { id: team.id, name: team.name },
        box: null,
        saved: null,
        message: "This team has not been awarded a mystery box yet."
      };
    }
    const recipe = Engine.getRecipe(awardRow.factory);
    const tiers = [1, 2, 3, 4, 5];
    const items = tiers.map((t) => ({
      kind: "house",
      tier: t,
      label: "House Tier " + t,
      populationRange: Engine.HOUSE_TIERS[t - 1].range,
      rangeIsDisplayOnly: true
    }));
    items.push({ kind: "land", label: awardRow.land || "Land 1" });
    items.push({ kind: "factory", label: awardRow.factory, recipe });
    items.push({ kind: "resource", label: awardRow.resource, classification: "unconfirmed" });

    const box = {
      boxId: awardRow.id,
      land: awardRow.land || "Land 1",
      factory: awardRow.factory,
      resource: awardRow.resource,
      houseTiers: tiers,
      unlocked: awardRow.opened === 1,
      items
    };

    if (!box.unlocked) {
      return {
        status: "locked",
        source: "backend-sqlite",
        team: { id: team.id, name: team.name },
        box,
        saved: null,
        message: "The mystery box is awarded but not unlocked yet."
      };
    }

    const townshipRow = withTx(() => ensureTownship(team.id, awardRow));
    const saved = hydrateTownship(townshipRow, team, awardRow);

    return {
      status: "ready",
      source: "backend-sqlite",
      team: { id: team.id, name: team.name },
      box,
      saved,
      market: getOpenMarketListings(),
      message: "Round 2 is connected to the backend."
    };
  }

  function pushTownshipHistory(row, message) {
    const hist = JSON.parse(row.history_json || "[]");
    hist.unshift(message);
    return JSON.stringify(hist.slice(0, 50));
  }

  function resetSingleTownship(teamId) {
    const team = requireTeam(teamId);
    const awardRow = db.prepare("SELECT * FROM round1_boxes WHERE team_id = ? AND opened = 1").get(teamId);
    if (!awardRow) throw new HttpError(400, "Team does not have an opened box in Round 2.");

    // Reclaim/cancel any open market listings owned by this team before resetting
    const openListings = db
      .prepare("SELECT id FROM market_listings WHERE seller_team_id = ? AND status = 'open'")
      .all(teamId);
    if (openListings.length) {
      db.prepare("UPDATE market_listings SET status = 'cancelled', qty = 0 WHERE seller_team_id = ? AND status = 'open'").run(teamId);
    }
    db.prepare("DELETE FROM team_crises WHERE team_id = ?").run(teamId);
    db.prepare("DELETE FROM townships WHERE team_id = ?").run(teamId);
    const fresh = ensureTownship(teamId, awardRow);
    addRound2Event(teamId, `${team.name}'s township was reset to an empty state.`, Date.now());
    return hydrateTownship(fresh, team, awardRow);
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 1024 * 1024) {
          reject(new HttpError(413, "Request body too large."));
          req.destroy();
        }
      });
      req.on("end", () => {
        if (!body.trim()) return resolve({});
        try {
          resolve(JSON.parse(body));
        } catch (_) {
          reject(new HttpError(400, "Invalid JSON body."));
        }
      });
      req.on("error", reject);
    });
  }

  function sendJson(res, status, data, headers = {}) {
    const payload = JSON.stringify(data);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    });
    res.end(payload);
  }

  async function handleApi(req, res, pathname) {
    const method = req.method.toUpperCase();

    if (method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, db: "sqlite", clients: sseClients.size });
    }

    if (method === "GET" && pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive"
      });
      res.write(`event: sync\ndata: ${JSON.stringify({ type: "connected", at: Date.now() })}\n\n`);
      sseClients.add(res);
      const timer = setInterval(() => {
        try { res.write(": ping\n\n"); } catch (_) {}
      }, 20000);
      req.on("close", () => {
        clearInterval(timer);
        sseClients.delete(res);
      });
      return;
    }

    // ---------- Auth & Session API ----------
    if (method === "GET" && pathname === "/api/auth/session") {
      const sess = getSession(req);
      return sendJson(res, 200, {
        authenticated: Boolean(sess),
        role: sess ? sess.role : null,
        team: sess && sess.team ? { id: sess.team.id, name: sess.team.name } : null,
        csrfToken: sess ? sess.csrfToken : null
      });
    }

    if (method === "POST" && pathname === "/api/host/signin") {
      if (!hostCode) {
        throw new HttpError(503, "Host sign-in is disabled: ECO_HOST_CODE is not configured.");
      }
      const body = await readJsonBody(req);
      const code = normalizeCode(body.code || body.passcode);
      if (!code || !safeEqual(code, hostCode)) {
        throw new HttpError(401, "Invalid host passcode.");
      }
      const { rawToken, csrfToken } = withTx(() => createSessionRecord("host", ""));
      broadcast("auth");
      return sendJson(
        res,
        200,
        { ok: true, role: "host", csrfToken },
        { "Set-Cookie": buildSessionCookies(rawToken, csrfToken, req) }
      );
    }

    if (method === "POST" && pathname === "/api/host/signout") {
      const sess = getSession(req);
      if (sess) {
        requireCsrf(req, sess);
        withTx(() => db.prepare("DELETE FROM sessions WHERE token = ?").run(sess.tokenHash));
      }
      broadcast("auth");
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookies(req) });
    }

    // ---------- Round 1 API ----------
    if (method === "GET" && pathname === "/api/round1/state") {
      const sess = getSession(req);
      const isHost = Boolean(sess && sess.role === "host");
      return sendJson(res, 200, readRound1State(isHost));
    }

    if (method === "POST" && pathname === "/api/round1/availability") {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      if (typeof body.open !== "boolean") {
        throw new HttpError(400, "Availability 'open' must be a boolean.");
      }
      const openVal = body.open ? 1 : 0;
      const state = withTx(() => {
        const ts = Date.now();
        db.prepare("UPDATE round1_meta SET round1_open = ? WHERE id = 1").run(openVal);
        addRound1Event({ type: body.open ? "round1-opened" : "round1-closed", at: ts });
        bumpRound1Revision(ts);
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/teams") {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const state = withTx(() => {
        const meta = db.prepare("SELECT * FROM round1_meta WHERE id = 1").get();
        const id = teamIdFromNumber(meta.next_team_number);
        db.prepare("INSERT INTO teams (id, team_number, name, code) VALUES (?, ?, '', '')").run(
          id,
          meta.next_team_number
        );
        db.prepare("UPDATE round1_meta SET next_team_number = next_team_number + 1 WHERE id = 1").run();
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    let m = /^\/api\/round1\/teams\/([^/]+)\/cancel$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const state = withTx(() => {
        const team = requireTeam(id);
        const awarded = db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(id);
        if (team.name.trim() || team.code || awarded) {
          throw new HttpError(400, "Only a new, unsaved team row can be cancelled.");
        }
        db.prepare("DELETE FROM teams WHERE id = ?").run(id);
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const state = withTx(() => {
        requireTeam(id);
        const awarded = db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(id);
        if (awarded) throw new HttpError(400, "A team with an awarded box cannot be deleted.");
        db.prepare("DELETE FROM sessions WHERE team_id = ?").run(id);
        db.prepare("DELETE FROM teams WHERE id = ?").run(id);
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/target") {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const count = Number(body.count);
      if (!Number.isSafeInteger(count) || count < 1) {
        throw new HttpError(400, "The expected team count must be a positive whole number.");
      }
      const state = withTx(() => {
        db.prepare("UPDATE round1_meta SET team_target_count = ? WHERE id = 1").run(count);
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)\/name$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const body = await readJsonBody(req);
      const cleanName = String(body.name || "").trim();
      if (!cleanName) throw new HttpError(400, "Team name cannot be blank.");
      if (cleanName.length > 80) throw new HttpError(400, "Team names must be 80 characters or fewer.");
      const state = withTx(() => {
        requireTeam(id);
        db.prepare("UPDATE teams SET name = ? WHERE id = ?").run(cleanName, id);
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)\/code$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const body = await readJsonBody(req);
      const cleanCode = normalizeCode(body.code);
      if (!/^ECO-[A-HJ-NP-Z2-9]{6}$/.test(cleanCode)) {
        throw new HttpError(400, "Team code must use the generated ECO-XXXXXX format.");
      }
      const state = withTx(() => {
        const team = requireTeam(id);
        if (!team.name.trim()) throw new HttpError(400, "Save a team name before issuing its code.");
        const dup = db
          .prepare("SELECT id FROM teams WHERE id != ? AND UPPER(code) = ?")
          .get(id, cleanCode);
        if (dup) throw new HttpError(409, "That team code is already assigned. Generate a new code.");
        db.prepare("UPDATE teams SET code = ? WHERE id = ?").run(cleanCode, id);
        db.prepare("DELETE FROM sessions WHERE team_id = ?").run(id);
        bumpRound1Revision(Date.now());
        return readRound1State(true);
      });
      broadcast("round1");
      broadcast("round2", { teamId: id });
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/base-price$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const body = await readJsonBody(req);
      const amount = Number(body.amount);
      validateAmount(amount, "Base price");
      const state = withTx(() => {
        const box = requireBox(boxId);
        if (box.status === "sold") throw new HttpError(400, "A sold package cannot be repriced.");
        if (box.status === "shown") {
          throw new HttpError(400, "The displayed package cannot be repriced. Mark it unsold first if the price must change.");
        }
        const ts = Date.now();
        db.prepare("UPDATE round1_boxes SET base_price = ? WHERE id = ?").run(amount, boxId);
        addRound1Event({ type: "base-price-set", at: ts, boxId, amount, currency: Engine.CURRENCY });
        bumpRound1Revision(ts);
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/show$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const state = withTx(() => {
        const box = requireBox(boxId);
        if (box.status === "sold") throw new HttpError(400, "A sold package cannot be shown again.");
        if (box.base_price === null) throw new HttpError(400, "Set and save a base price before showing this package.");
        const meta = db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== null && meta.current_box_id !== boxId) {
          const cur = db.prepare("SELECT status FROM round1_boxes WHERE id = ?").get(meta.current_box_id);
          if (cur && cur.status === "shown") {
            throw new HttpError(400, "Record the current package as sold or unsold before showing another package.");
          }
        }
        const ts = Date.now();
        db.prepare("UPDATE round1_boxes SET status = 'shown' WHERE id = ?").run(boxId);
        db.prepare("UPDATE round1_meta SET current_box_id = ? WHERE id = 1").run(boxId);
        addRound1Event({ type: "package-shown", at: ts, boxId });
        bumpRound1Revision(ts);
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/unsold$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const state = withTx(() => {
        const box = requireBox(boxId);
        const meta = db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== boxId || box.status !== "shown") {
          throw new HttpError(400, "Only the currently displayed package can be marked unsold.");
        }
        const ts = Date.now();
        db.prepare("UPDATE round1_boxes SET status = 'unsold' WHERE id = ?").run(boxId);
        addRound1Event({ type: "package-unsold", at: ts, boxId });
        bumpRound1Revision(ts);
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/sale$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const body = await readJsonBody(req);
      const amount = Number(body.amount);
      const winnerId = String(body.teamId || "");
      validateAmount(amount, "Final sale amount");
      const state = withTx(() => {
        const box = requireBox(boxId);
        const team = requireTeam(winnerId);
        const meta = db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== boxId || box.status !== "shown") {
          throw new HttpError(400, "Only the currently displayed package can be awarded.");
        }
        if (box.team_id || box.status === "sold") {
          throw new HttpError(409, "This package has already been awarded.");
        }
        if (!team.name.trim() || !team.code) {
          throw new HttpError(400, "The winning team needs a saved name and an issued team code.");
        }
        const existingAward = db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(winnerId);
        if (existingAward) {
          throw new HttpError(409, "This prototype allows one awarded box per team. Choose an eligible team.");
        }
        const pkg = Engine.BOXES[boxId - 1];
        const ts = Date.now();
        db.prepare(
          `UPDATE round1_boxes
           SET status = 'sold', team_id = ?, land = ?, factory = ?, resource = ?, sale_amount = ?, currency = ?, awarded_at = ?, opened = 0, opened_at = NULL
           WHERE id = ?`
        ).run(winnerId, pkg.land, pkg.factory, pkg.resource, amount, Engine.CURRENCY, new Date(ts).toISOString(), boxId);
        addRound1Event({ type: "sale-recorded", at: ts, boxId, teamId: winnerId, amount, currency: Engine.CURRENCY });
        bumpRound1Revision(ts);
        return readRound1State(true);
      });
      broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/signin") {
      const body = await readJsonBody(req);
      const teamId = String(body.teamId || "");
      const code = normalizeCode(body.code);
      if (!teamId || !code) throw new HttpError(400, "Select a team and enter your team code.");
      const result = withTx(() => {
        const meta = db.prepare("SELECT round1_open FROM round1_meta WHERE id = 1").get();
        if (!meta || meta.round1_open !== 1) {
          throw new HttpError(403, "Round 1 is not open yet. Wait for the host to open Round 1.");
        }
        const team = requireTeam(teamId);
        if (!team.name.trim() || !team.code) {
          throw new HttpError(400, "This team is not ready for sign-in yet.");
        }
        if (!safeEqual(normalizeCode(team.code), code)) {
          throw new HttpError(401, "Team code does not match the selected team.");
        }
        const { rawToken, csrfToken } = createSessionRecord("player", team.id);
        return {
          rawToken,
          csrfToken,
          team: { id: team.id, name: team.name },
          state: readRound1State(false)
        };
      });
      broadcast("auth");
      return sendJson(
        res,
        200,
        { team: result.team, csrfToken: result.csrfToken, state: result.state },
        { "Set-Cookie": buildSessionCookies(result.rawToken, result.csrfToken, req) }
      );
    }

    if (method === "POST" && pathname === "/api/round1/signout") {
      const sess = getSession(req);
      if (sess) {
        requireCsrf(req, sess);
        withTx(() => db.prepare("DELETE FROM sessions WHERE token = ?").run(sess.tokenHash));
      }
      broadcast("auth");
      return sendJson(
        res,
        200,
        { ok: true },
        { "Set-Cookie": clearSessionCookies(req) }
      );
    }

    if (method === "POST" && pathname === "/api/round1/open-box") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const teamId = sess.team.id;
      const state = withTx(() => {
        const box = db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(teamId);
        if (!box) throw new HttpError(404, "No awarded package is recorded for this team yet.");
        if (box.opened === 1) throw new HttpError(409, "This awarded package has already been opened.");
        const ts = Date.now();
        db.prepare("UPDATE round1_boxes SET opened = 1, opened_at = ? WHERE id = ?").run(new Date(ts).toISOString(), box.id);
        ensureTownship(teamId, box);
        addRound1Event({ type: "box-opened", at: ts, boxId: box.id, teamId });
        bumpRound1Revision(ts);
        return readRound1State(false);
      });
      broadcast("round1");
      broadcast("round2", { teamId });
      return sendJson(res, 200, state);
    }

    // ---------- Round 2 API ----------
    if (method === "GET" && pathname === "/api/round2/session") {
      const sess = getSession(req);
      const team = sess && sess.role === "player" ? sess.team : null;
      return sendJson(res, 200, buildRound2Session(team));
    }

    if (method === "POST" && pathname === "/api/round2/build") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const body = await readJsonBody(req);
      const kind = String(body.kind || "");
      const plotId = String(body.plotId || "");
      const session = withTx(() => {
        const awardRow = db.prepare("SELECT * FROM round1_boxes WHERE team_id = ? AND opened = 1").get(team.id);
        if (!awardRow) throw new HttpError(403, "Open your awarded box first.");
        const row = ensureTownship(team.id, awardRow);
        const buildings = JSON.parse(row.buildings_json || "{}");
        const townshipObj = {
          gc: row.gc,
          buildings,
          box: {
            boxId: awardRow.id,
            houseTiers: [1, 2, 3, 4, 5],
            factory: awardRow.factory,
            resource: awardRow.resource
          }
        };
        const err = Engine.validateBuild(townshipObj, kind, plotId);
        if (err) throw new HttpError(400, err);
        const opt = Engine.getBuildOptionsForBox(townshipObj.box).filter((o) => o.k === kind)[0];
        const nextGc = row.gc - opt.gc;
        buildings[plotId] = kind;
        const msg = `${team.name} built ${opt.n} on ${plotId}`;
        const nextHist = pushTownshipHistory(row, msg);
        const ts = Date.now();
        db.prepare("UPDATE townships SET gc = ?, buildings_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          nextGc,
          JSON.stringify(buildings),
          nextHist,
          ts,
          team.id
        );
        addRound2Event(team.id, msg, ts);
        return buildRound2Session(team);
      });
      broadcast("round2", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/produce") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      throw new HttpError(409, "Production is disabled until organizers confirm recipes, amounts, and timing.");
    }

    if (method === "POST" && pathname === "/api/round2/market/list") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const body = await readJsonBody(req);
      const item = String(body.item || "").trim();
      const qty = Number(body.qty);
      const price = Number(body.price);
      if (!item) throw new HttpError(400, "Choose an item to list.");
      if (!Number.isSafeInteger(qty) || qty < 1 || !Number.isSafeInteger(price) || price < 1) {
        throw new HttpError(400, "Enter whole numbers for quantity and price.");
      }

      const session = withTx(() => {
        const awardRow = db.prepare("SELECT * FROM round1_boxes WHERE team_id = ? AND opened = 1").get(team.id);
        if (!awardRow) throw new HttpError(403, "Open your awarded box first.");
        const row = ensureTownship(team.id, awardRow);
        const inv = JSON.parse(row.inventory_json || "{}");
        if (!((inv[item] || 0) >= qty)) {
          throw new HttpError(400, "Not enough " + item + " in inventory.");
        }
        inv[item] -= qty;
        const ts = Date.now();
        db.prepare("INSERT INTO market_listings (seller_team_id, item, qty, price, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)").run(
          team.id,
          item,
          qty,
          price,
          ts
        );
        const msg = `${team.name} listed ${qty} ${item} @ ${price} GC`;
        const nextHist = pushTownshipHistory(row, msg);
        db.prepare("UPDATE townships SET inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          JSON.stringify(inv),
          nextHist,
          ts,
          team.id
        );
        addRound2Event(team.id, msg, ts);
        return buildRound2Session(team);
      });
      broadcast("market", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/market/buy") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const buyer = sess.team;
      const body = await readJsonBody(req);
      const listingId = Number(body.listingId);
      const qty = Number(body.qty);
      if (!Number.isSafeInteger(listingId) || listingId < 1) throw new HttpError(400, "Invalid listing.");
      if (!Number.isSafeInteger(qty) || qty < 1) throw new HttpError(400, "Enter a whole quantity.");

      const session = withTx(() => {
        const listing = db.prepare("SELECT * FROM market_listings WHERE id = ?").get(listingId);
        if (!listing || listing.status !== "open" || listing.qty < 1) {
          throw new HttpError(409, "Listing is closed.");
        }
        if (listing.seller_team_id === buyer.id) {
          throw new HttpError(400, "You can't buy your own listing.");
        }
        if (qty > listing.qty) {
          throw new HttpError(409, "Only " + listing.qty + " in stock.");
        }
        const totalCost = qty * listing.price;
        const buyerRow = db.prepare("SELECT * FROM townships WHERE team_id = ?").get(buyer.id);
        const sellerRow = db.prepare("SELECT * FROM townships WHERE team_id = ?").get(listing.seller_team_id);
        if (!buyerRow || !sellerRow) throw new HttpError(404, "Township state missing.");
        if (buyerRow.gc < totalCost) throw new HttpError(400, "Not enough GC.");

        const buyerInv = JSON.parse(buyerRow.inventory_json || "{}");
        buyerInv[listing.item] = (buyerInv[listing.item] || 0) + qty;
        const nextRemaining = listing.qty - qty;
        const nextStatus = nextRemaining === 0 ? "sold" : "open";
        const ts = Date.now();
        const sellerTeam = requireTeam(listing.seller_team_id);

        db.prepare("UPDATE market_listings SET qty = ?, status = ? WHERE id = ?").run(nextRemaining, nextStatus, listing.id);
        const buyerMsg = `${buyer.name} bought ${qty} ${listing.item} from ${sellerTeam.name} for ${totalCost} GC`;
        const sellerMsg = `${sellerTeam.name} sold ${qty} ${listing.item} to ${buyer.name} for ${totalCost} GC`;

        db.prepare("UPDATE townships SET gc = ?, inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          buyerRow.gc - totalCost,
          JSON.stringify(buyerInv),
          pushTownshipHistory(buyerRow, buyerMsg),
          ts,
          buyer.id
        );
        db.prepare("UPDATE townships SET gc = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          sellerRow.gc + totalCost,
          pushTownshipHistory(sellerRow, sellerMsg),
          ts,
          sellerTeam.id
        );
        addRound2Event(buyer.id, buyerMsg, ts);
        return buildRound2Session(buyer);
      });
      broadcast("market", { teamId: buyer.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/market/cancel") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const seller = sess.team;
      const body = await readJsonBody(req);
      const listingId = Number(body.listingId);
      if (!Number.isSafeInteger(listingId) || listingId < 1) throw new HttpError(400, "Invalid listing.");

      const session = withTx(() => {
        const listing = db.prepare("SELECT * FROM market_listings WHERE id = ?").get(listingId);
        if (!listing || listing.status !== "open" || listing.seller_team_id !== seller.id || listing.qty < 1) {
          throw new HttpError(409, "Listing is closed.");
        }
        const reclaimedQty = listing.qty;
        db.prepare("UPDATE market_listings SET status = 'cancelled', qty = 0 WHERE id = ? AND status = 'open'").run(listing.id);
        const sellerRow = db.prepare("SELECT * FROM townships WHERE team_id = ?").get(seller.id);
        const inv = JSON.parse(sellerRow.inventory_json || "{}");
        inv[listing.item] = (inv[listing.item] || 0) + reclaimedQty;
        const ts = Date.now();
        const msg = `${seller.name} cancelled a listing and reclaimed ${reclaimedQty} ${listing.item}`;
        db.prepare("UPDATE townships SET inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          JSON.stringify(inv),
          pushTownshipHistory(sellerRow, msg),
          ts,
          seller.id
        );
        addRound2Event(seller.id, msg, ts);
        return buildRound2Session(seller);
      });
      broadcast("market", { teamId: seller.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/crisis/resolve") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const body = await readJsonBody(req);
      const teamCrisisId = Number(body.teamCrisisId);
      const optionIndex = Number(body.optionIndex);

      const session = withTx(() => {
        const crisisRow = db
          .prepare("SELECT * FROM team_crises WHERE id = ? AND team_id = ? AND resolved = 0")
          .get(teamCrisisId, team.id);
        if (!crisisRow) throw new HttpError(404, "Active crisis not found.");
        const def = Engine.CRISES[crisisRow.crisis_id];
        const opt = def && def.recoveryOptions && def.recoveryOptions[optionIndex];
        if (!opt) throw new HttpError(400, "Invalid recovery option.");

        const row = db.prepare("SELECT * FROM townships WHERE team_id = ?").get(team.id);
        const inv = JSON.parse(row.inventory_json || "{}");
        let nextGc = row.gc;

        if (opt.type === "gc") {
          if (nextGc < opt.qty) throw new HttpError(400, "Not enough GC to pay recovery cost.");
          nextGc -= opt.qty;
        } else if (opt.type === "item") {
          if ((inv[opt.item] || 0) < opt.qty) {
            throw new HttpError(400, "Not enough " + opt.item + " in inventory.");
          }
          inv[opt.item] -= opt.qty;
        }

        const ts = Date.now();
        const note = `${team.name} resolved ${def.title} (${opt.label})`;
        db.prepare("UPDATE team_crises SET resolved = 1, resolved_at = ?, resolution_note = ? WHERE id = ?").run(
          ts,
          note,
          crisisRow.id
        );
        db.prepare("UPDATE townships SET gc = ?, inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          nextGc,
          JSON.stringify(inv),
          pushTownshipHistory(row, note),
          ts,
          team.id
        );
        addRound2Event(team.id, note, ts);
        return buildRound2Session(team);
      });
      broadcast("crisis", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/reset") {
      const sess = requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const session = withTx(() => {
        resetSingleTownship(team.id);
        return buildRound2Session(team);
      });
      broadcast("round2", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    // ---------- Host Console API ----------
    if (method === "GET" && pathname === "/api/host/overview") {
      requireHost(req);
      const rows = db
        .prepare(
          `SELECT tw.*, t.name AS team_name, b.land, b.factory, b.resource, b.opened
           FROM townships tw
           JOIN teams t ON t.id = tw.team_id
           JOIN round1_boxes b ON b.id = tw.box_id
           ORDER BY t.team_number ASC`
        )
        .all();
      const teams = rows.map((r) =>
        hydrateTownship(
          r,
          { id: r.team_id, name: r.team_name },
          { id: r.box_id, land: r.land, factory: r.factory, resource: r.resource, opened: r.opened }
        )
      );
      const recentEvents = db
        .prepare("SELECT team_id, message, created_at FROM round2_events ORDER BY seq DESC LIMIT 30")
        .all();

      return sendJson(res, 200, {
        version: 2,
        game: "eco-arena-map",
        updatedAt: Date.now(),
        teams,
        market: getOpenMarketListings(),
        leaderboard: getLeaderboard(),
        crisisCatalog: Object.values(Engine.CRISES),
        recentEvents
      });
    }

    if (method === "POST" && pathname === "/api/host/crisis/trigger") {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const crisisId = String(body.crisisId || "");
      const targetTeamId = body.teamId ? String(body.teamId) : "all";
      const def = Engine.CRISES[crisisId];
      if (!def) throw new HttpError(400, "Unknown crisis type.");

      const count = withTx(() => {
        const targets =
          targetTeamId === "all"
            ? db.prepare("SELECT * FROM townships").all()
            : db.prepare("SELECT * FROM townships WHERE team_id = ?").all(targetTeamId);
        if (targets.length === 0) {
          throw new HttpError(400, "No active Round 2 townships to target.");
        }
        const ts = Date.now();
        targets.forEach((row) => {
          const buildings = JSON.parse(row.buildings_json || "{}");
          const awardRow = db.prepare("SELECT factory FROM round1_boxes WHERE id = ?").get(row.box_id);
          const hasMitigator =
            def.mitigatedByFactory &&
            awardRow &&
            awardRow.factory === def.mitigatedByFactory &&
            Object.values(buildings).includes("f");
          const drain = hasMitigator ? Math.floor((def.gcDrain || 0) / 2) : (def.gcDrain || 0);
          const nextGc = Math.max(0, row.gc - drain);
          db.prepare("INSERT INTO team_crises (team_id, crisis_id, triggered_at, resolved) VALUES (?, ?, ?, 0)").run(
            row.team_id,
            crisisId,
            ts
          );
          const msg = `CRISIS: ${def.title} triggered!${drain > 0 ? ` (-${drain} GC)` : ""}`;
          db.prepare("UPDATE townships SET gc = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
            nextGc,
            pushTownshipHistory(row, msg),
            ts,
            row.team_id
          );
          addRound2Event(row.team_id, msg, ts);
        });
        return targets.length;
      });
      broadcast("crisis", { crisisId, targetTeamId });
      return sendJson(res, 200, { ok: true, affectedTeams: count });
    }

    if (method === "POST" && pathname === "/api/host/reset-team") {
      const sess = requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const targetTeamId = body.teamId ? String(body.teamId) : "all";
      const count = withTx(() => {
        const targets =
          targetTeamId === "all"
            ? db.prepare("SELECT team_id FROM townships").all()
            : [{ team_id: targetTeamId }];
        targets.forEach((t) => resetSingleTownship(t.team_id));
        return targets.length;
      });
      broadcast("round2", { targetTeamId });
      return sendJson(res, 200, { ok: true, resetCount: count });
    }

    throw new HttpError(404, "API endpoint not found.");
  }

  function serveStatic(req, res, pathname) {
    const cleanPath = pathname === "/" ? "/eco_arena_auction.html" : pathname;
    const resolved = path.resolve(staticRoot, "." + cleanPath);
    if (!resolved.startsWith(path.resolve(staticRoot))) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    fs.readFile(resolved, (err, data) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(urlObj.pathname);
    if (pathname.startsWith("/api/")) {
      try {
        await handleApi(req, res, pathname);
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 500;
        sendJson(res, status, { error: err.message || "Internal server error." });
      }
      return;
    }
    serveStatic(req, res, pathname);
  });

  function close() {
    for (const res of sseClients) {
      try { res.end(); } catch (_) {}
    }
    sseClients.clear();
    return new Promise((resolve) => {
      server.close(() => {
        try { db.close(); } catch (_) {}
        resolve();
      });
    });
  }

  return { server, db, close };
}

if (require.main === module) {
  if (!String(process.env.ECO_HOST_CODE || "").trim()) {
    console.error("FATAL: ECO_HOST_CODE environment variable must be set before starting the server.");
    process.exit(1);
  }
  const app = createApp();
  app.server.listen(DEFAULT_PORT, "0.0.0.0", () => {
    console.log(`ECO ARENA backend listening on http://127.0.0.1:${DEFAULT_PORT} (SQLite: ${DEFAULT_DB_PATH})`);
  });
}

module.exports = { createApp, initDatabase };
