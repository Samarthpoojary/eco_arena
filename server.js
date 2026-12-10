"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { db: defaultDb } = require("./api/_lib/db.js");
const Engine = require("./eco_arena_engine.js");
const DEFAULT_PORT = Number(process.env.PORT || 8792);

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

function parseAllowedOrigins(value) {
  const entries = Array.isArray(value) ? value : String(value || "").split(",");
  const origins = new Set();
  for (const entry of entries) {
    const candidate = String(entry || "").trim();
    if (!candidate) continue;
    let url;
    try {
      url = new URL(candidate);
    } catch {
      throw new Error(`Invalid ECO_ALLOWED_ORIGINS entry: ${candidate}`);
    }
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error(`ECO_ALLOWED_ORIGINS entries must be HTTP(S) origins: ${candidate}`);
    }
    origins.add(url.origin);
  }
  return origins;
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

async function initDatabase(crisisCatalog = [], database = defaultDb) {
  await database.get("SELECT 1 AS connected");
  const meta = await database.get("SELECT id FROM round1_meta WHERE id = 1");
  if (!meta) throw new Error("Supabase schema is missing round1_meta id 1; apply supabase/schema.sql first.");
  await persistPublicState(database);

  if (crisisCatalog.length > 0) {
    await database.transaction(async () => {
      for (const crisis of crisisCatalog) {
        await database.run(
          `INSERT INTO crisis_definitions (id, title, description, options_json, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          crisis.id,
          crisis.title,
          crisis.description,
          JSON.stringify(crisis.options),
          Date.now()
        );
      }
    });
  }
}

async function persistPublicState(database) {
  const [meta, boxes] = await Promise.all([
    database.get("SELECT round1_open, current_box_id FROM round1_meta WHERE id = 1"),
    database.all(
      `SELECT b.id, b.status, b.base_price, t.name AS team_name
       FROM round1_boxes b
       LEFT JOIN teams t ON t.id = b.team_id
       ORDER BY b.id ASC`
    )
  ]);
  const snapshot = {
    round1Open: Boolean(meta && meta.round1_open === 1),
    currentBoxId: meta ? meta.current_box_id : null,
    boxes: boxes.map((box) => ({
      id: box.id,
      status: box.status,
      basePrice: box.base_price,
      teamName: box.team_name || null
    }))
  };
  await database.run(
    "UPDATE public_state SET snapshot = ?::jsonb, updated_at = ? WHERE id = 1",
    JSON.stringify(snapshot),
    Date.now()
  );
}

function createApp(options = {}) {
  const staticRoot = options.staticRoot || __dirname;
  const db = options.db || defaultDb;
  const crisisCatalog = Array.isArray(options.crisisCatalog) ? options.crisisCatalog : [];
  const rawHostCode = options.hostCode !== undefined ? options.hostCode : process.env.ECO_HOST_CODE;
  const hostCode = rawHostCode && String(rawHostCode).trim() ? normalizeCode(rawHostCode) : "";
  const allowedOrigins = parseAllowedOrigins(
    options.allowedOrigins !== undefined ? options.allowedOrigins : process.env.ECO_ALLOWED_ORIGINS
  );
  const isProduction = process.env.NODE_ENV === "production";
  const serveStaticFiles = options.serveStatic !== undefined ? Boolean(options.serveStatic) : !isProduction;
  const ready = initDatabase(crisisCatalog, db);
  ready.catch((error) => {
    console.error("Backend database initialization failed:", error);
  });

  function requireConfiguredCrisisCatalog() {
    if (crisisCatalog.length === 0) {
      throw new HttpError(409, "Crisis actions are disabled until organizer-approved card data is configured.");
    }
  }

  function withTx(fn) {
    return db.transaction(fn);
  }

  async function publishPublicState() {
    await persistPublicState(db);
  }

  async function broadcast() {
    try {
      await publishPublicState();
    } catch (error) {
      console.error("Could not publish public Realtime state:", error);
    }
  }

  async function bumpRound1Revision(ts) {
    await db.prepare("UPDATE round1_meta SET revision = revision + 1, updated_at = ? WHERE id = 1").run(ts);
  }

  async function addRound1Event(event) {
    await db.prepare("INSERT INTO round1_history (event_json) VALUES (?)").run(JSON.stringify(event));
  }

  async function addRound2Event(teamId, message, ts) {
    await db.prepare("INSERT INTO round2_events (team_id, message, created_at) VALUES (?, ?, ?)").run(
      teamId || null,
      message,
      ts || Date.now()
    );
  }

  async function readRound1State(isHost = false) {
    const [meta, teams, boxRows, historyRows] = await Promise.all([
      await db.prepare("SELECT * FROM round1_meta WHERE id = 1").get(),
      await db.prepare("SELECT id, name, code FROM teams ORDER BY team_number ASC").all(),
      await db.prepare("SELECT * FROM round1_boxes ORDER BY id ASC").all(),
      await db.prepare("SELECT event_json FROM round1_history ORDER BY seq DESC LIMIT 200").all()
    ]);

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

  async function requireTeam(teamId, lock = false) {
    const team = await db.prepare(`SELECT * FROM teams WHERE id = ?${lock ? " FOR UPDATE" : ""}`).get(teamId);
    if (!team) throw new HttpError(404, "Choose a valid team from the roster.");
    return team;
  }

  async function getMapAccess(teamId) {
    const row = await db.prepare("SELECT unlocked, updated_at FROM round2_access WHERE team_id = ?").get(teamId);
    return { unlocked: Boolean(row && row.unlocked === 1), updatedAt: row ? row.updated_at : null };
  }

  async function requireMapAccess(teamId) {
    if (!(await getMapAccess(teamId)).unlocked) {
      throw new HttpError(403, "The host has locked this team's Round 2 map.");
    }
  }

  async function getPointsLedger(teamId) {
    const [totals, rows] = await Promise.all([
      db.prepare("SELECT COALESCE(SUM(points), 0)::INTEGER AS total FROM activity_points WHERE team_id = ?").get(teamId),
      await db.prepare("SELECT id, category, label, points, note, entered_at FROM activity_points WHERE team_id = ? ORDER BY id DESC LIMIT 100").all(teamId)
    ]);
    const entries = rows
      .map((row) => ({
        id: row.id,
        category: row.category,
        label: row.label,
        points: row.points,
        note: row.note,
        enteredAt: row.entered_at
      }));
    return { total: totals.total, entries };
  }

  async function getCrisisDefinitions() {
    if (crisisCatalog.length === 0) return [];
    const rows = await db.prepare("SELECT id, title, description, options_json FROM crisis_definitions").all();
    const order = new Map(crisisCatalog.map((crisis, index) => [crisis.id, index]));
    return rows.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER)).map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      options: JSON.parse(row.options_json)
    }));
  }

  async function getTeamCrises(teamId) {
    if (crisisCatalog.length === 0) return [];
    const now = Date.now();
    const rows = await db
      .prepare(
        `SELECT c.*, r.option_id, r.gc_spent, r.selected_at, r.hidden_score
         FROM crisis_instances c
         JOIN crisis_targets t ON t.instance_id = c.id AND t.team_id = ?
         LEFT JOIN crisis_responses r ON r.instance_id = c.id AND r.team_id = t.team_id
         ORDER BY c.id DESC LIMIT 50`
      )
      .all(teamId)
    return rows.map((row) => {
        const status = row.status === "closed" || (row.deadline_at !== null && row.deadline_at <= now) ? "closed" : "open";
        const response = row.option_id ? {
          optionId: row.option_id,
          gcSpent: row.gc_spent,
          selectedAt: row.selected_at
        } : null;
        return {
          instanceId: row.id,
          crisisId: row.crisis_id,
          title: row.title,
          description: row.description,
          options: JSON.parse(row.options_json).map((option) => ({
            id: option.id,
            label: option.label,
            gcCost: option.gcCost
          })),
          status,
          deadlineAt: row.deadline_at,
          createdAt: row.created_at,
          closedAt: row.closed_at,
          response,
          revealedScore: row.revealed_at && response ? row.hidden_score : null,
          revealedAt: row.revealed_at
        };
      });
  }

  async function getHostCrises() {
    if (crisisCatalog.length === 0) return [];
    const now = Date.now();
    const rows = await db.prepare("SELECT * FROM crisis_instances ORDER BY id DESC LIMIT 100").all();
    return Promise.all(rows.map(async (row) => {
      const options = JSON.parse(row.options_json);
      const targetRows = await db
        .prepare(
          `SELECT t.team_id, teams.name, r.option_id, r.gc_spent, r.hidden_score, r.selected_at
           FROM crisis_targets t
           JOIN teams ON teams.id = t.team_id
           LEFT JOIN crisis_responses r ON r.instance_id = t.instance_id AND r.team_id = t.team_id
           WHERE t.instance_id = ? ORDER BY teams.team_number`
        )
        .all(row.id);
      const targets = targetRows.map((target) => ({
          teamId: target.team_id,
          teamName: target.name,
          response: target.option_id ? {
            optionId: target.option_id,
            gcSpent: target.gc_spent,
            hiddenScore: target.hidden_score,
            selectedAt: target.selected_at
          } : null
        }));
      return {
        instanceId: row.id,
        crisisId: row.crisis_id,
        title: row.title,
        description: row.description,
        options,
        status: row.status === "closed" || (row.deadline_at !== null && row.deadline_at <= now) ? "closed" : "open",
        deadlineAt: row.deadline_at,
        createdAt: row.created_at,
        closedAt: row.closed_at,
        revealedAt: row.revealed_at,
        targets
      };
    }));
  }

  async function requireBox(boxId) {
    const id = Number(boxId);
    if (!Number.isInteger(id) || id < 1 || id > Engine.BOXES.length) {
      throw new HttpError(400, "Choose a valid package number from 1 to " + Engine.BOXES.length + ".");
    }
    return await db.prepare("SELECT * FROM round1_boxes WHERE id = ? FOR UPDATE").get(id);
  }

  function validateAmount(amount, label) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new HttpError(400, label + " must be a non-negative whole number of GC.");
    }
  }

  async function ensureTownship(teamId, awardRow) {
    let row = await db.prepare("SELECT * FROM townships WHERE team_id = ? FOR UPDATE").get(teamId);
    if (row) return row;

    const inv = {};
    const buildings = {};
    const now = Date.now();
    const team = await requireTeam(teamId);
    const hist = [
      `Township initialized for ${team.name} with Box ${String(awardRow.id).padStart(2, "0")}`
    ];

    await db.prepare(
      `INSERT INTO townships (team_id, box_id, gc, inventory_json, buildings_json, last_production_json, history_json, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT (team_id) DO NOTHING`
    ).run(teamId, awardRow.id, 0, JSON.stringify(inv), JSON.stringify(buildings), JSON.stringify(hist), now);

    return await db.prepare("SELECT * FROM townships WHERE team_id = ? FOR UPDATE").get(teamId);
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
    const activeCrises = [];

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

  async function getOpenMarketListings() {
    const rows = await db
      .prepare(
        `SELECT m.id, m.seller_team_id, t.name AS seller_name, m.item, m.qty, m.price, m.created_at
         FROM market_listings m
         JOIN teams t ON t.id = m.seller_team_id
         JOIN round2_access a ON a.team_id = m.seller_team_id AND a.unlocked = 1
         WHERE m.status = 'open' AND m.qty > 0
         ORDER BY m.id DESC`
      )
      .all();
    return rows.map((r) => ({
        id: r.id,
        sellerTeamId: r.seller_team_id,
        sellerName: r.seller_name,
        item: r.item,
        qty: r.qty,
        price: r.price,
        createdAt: r.created_at
      }));
  }

  async function getLeaderboard() {
    const rows = await db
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

  async function getSession(req) {
    const rawToken = getRawSessionCookie(req);
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const sess = await db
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
    const team = await db.prepare("SELECT id, name, code FROM teams WHERE id = ?").get(sess.team_id);
    if (!team || !team.name.trim()) return null;
    return {
      tokenHash: sess.token,
      role: "player",
      teamId: team.id,
      team,
      csrfToken: sess.csrf_token || ""
    };
  }

  async function requireHost(req) {
    const sess = await getSession(req);
    if (!sess) throw new HttpError(401, "Host sign-in required.");
    if (sess.role !== "host") throw new HttpError(403, "Host role required.");
    return sess;
  }

  async function requirePlayer(req) {
    const sess = await getSession(req);
    if (!sess) throw new HttpError(401, "Sign in with your team code first.");
    if (sess.role !== "player" || !sess.team) throw new HttpError(403, "Player team session required.");
    return sess;
  }

  function assertAllowedOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return null;
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      throw new HttpError(403, "Invalid request origin.");
    }
    if (parsed.origin !== origin) {
      throw new HttpError(403, "Invalid request origin.");
    }
    const requestOrigin = (isSecureRequest(req) ? "https://" : "http://") + (req.headers.host || "");
    if (!allowedOrigins.has(parsed.origin) && parsed.origin !== requestOrigin) {
      throw new HttpError(403, "Cross-origin request rejected.");
    }
    return parsed.origin;
  }

  function applyApiCors(req, res) {
    if (req.method.toUpperCase() === "OPTIONS") {
      const origin = assertAllowedOrigin(req);
      if (!origin) throw new HttpError(403, "A request origin is required.");
      const requestedMethod = String(req.headers["access-control-request-method"] || "").toUpperCase();
      if (!["GET", "POST", "DELETE"].includes(requestedMethod)) {
        throw new HttpError(405, "CORS request method is not allowed.");
      }
      const requestedHeaders = String(req.headers["access-control-request-headers"] || "")
        .split(",")
        .map((header) => header.trim().toLowerCase())
        .filter(Boolean);
      if (requestedHeaders.some((header) => !["accept", "content-type", "x-csrf-token"].includes(header))) {
        throw new HttpError(403, "CORS request header is not allowed.");
      }
      res.writeHead(204, {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Accept, Content-Type, X-CSRF-Token",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
        "Vary": "Origin"
      });
      res.end();
      return true;
    }

    const origin = assertAllowedOrigin(req);
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    return false;
  }

  function requireCsrf(req, sess) {
    assertAllowedOrigin(req);
    const headerCsrf = req.headers["x-csrf-token"];
    if (!headerCsrf || typeof headerCsrf !== "string" || !sess.csrfToken || !safeEqual(headerCsrf.trim(), sess.csrfToken)) {
      throw new HttpError(403, "Invalid or missing CSRF token.");
    }
  }

  function isSecureRequest(req) {
    return Boolean(isProduction || (req.socket && req.socket.encrypted) || req.headers["x-forwarded-proto"] === "https");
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

  async function createSessionRecord(role, teamId) {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const csrfToken = crypto.randomBytes(24).toString("hex");
    await db.prepare(
      "INSERT INTO sessions (token, role, team_id, csrf_token, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(tokenHash, role, teamId || "", csrfToken, Date.now());
    return { rawToken, csrfToken };
  }

  async function buildRound2Session(team) {
    if (!team) {
      return {
        status: "no-team",
        source: "backend-postgres",
        team: null,
        box: null,
        mapAccess: { unlocked: false, updatedAt: null },
        saved: null,
        message: "No team is signed in."
      };
    }
    const mapAccess = await getMapAccess(team.id);
    if (!mapAccess.unlocked) {
      return {
        status: "locked",
        source: "backend-postgres",
        team: { id: team.id, name: team.name },
        box: null,
        mapAccess,
        saved: null,
        message: "The host has not unlocked this team's Round 2 map."
      };
    }

    const awardRow = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(team.id);
    let box = null;
    let saved;
    if (awardRow) {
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

      box = {
        boxId: awardRow.id,
        land: awardRow.land || "Land 1",
        factory: awardRow.factory,
        resource: awardRow.resource,
        houseTiers: tiers,
        unlocked: awardRow.opened === 1,
        items
      };
      const townshipRow = await withTx(() => ensureTownship(team.id, awardRow));
      saved = hydrateTownship(townshipRow, team, awardRow);
    } else {
      saved = {
        teamId: team.id,
        name: team.name,
        box: null,
        gc: 0,
        inventory: {},
        buildings: {},
        lastProduction: null,
        history: [],
        activeCrises: [],
        updatedAt: null
      };
    }

    return {
      status: "ready",
      source: "backend-postgres",
      team: { id: team.id, name: team.name },
      box,
      mapAccess,
      saved,
      points: await getPointsLedger(team.id),
      crises: await getTeamCrises(team.id),
      market: await getOpenMarketListings(),
      message: box
        ? "Round 2 is connected to the backend."
        : "The host unlocked an empty township; no box or starting resources are assigned."
    };
  }

  function pushTownshipHistory(row, message) {
    const hist = JSON.parse(row.history_json || "[]");
    hist.unshift(message);
    return JSON.stringify(hist.slice(0, 50));
  }

  async function resetSingleTownship(teamId) {
    const team = await requireTeam(teamId);
    const awardRow = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ? AND opened = 1").get(teamId);
    if (!awardRow) throw new HttpError(400, "Team does not have an opened box in Round 2.");

    // Reclaim/cancel any open market listings owned by this team before resetting
    const openListings = await db
      .prepare("SELECT id FROM market_listings WHERE seller_team_id = ? AND status = 'open'")
      .all(teamId);
    if (openListings.length) {
      await db.prepare("UPDATE market_listings SET status = 'cancelled', qty = 0 WHERE seller_team_id = ? AND status = 'open'").run(teamId);
    }
    await db.prepare("DELETE FROM team_crises WHERE team_id = ?").run(teamId);
    await db.prepare("DELETE FROM townships WHERE team_id = ?").run(teamId);
    const fresh = await ensureTownship(teamId, awardRow);
    await addRound2Event(teamId, `${team.name}'s township was reset to an empty state.`, Date.now());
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
      return sendJson(res, 200, { ok: true, db: "postgres", clients: 0 });
    }

    if (method === "GET" && pathname === "/api/events") {
      const state = await db.prepare("SELECT snapshot, updated_at FROM public_state WHERE id = 1").get();
      if (!state) throw new Error("Supabase schema is missing public_state id 1.");
      return sendJson(res, 200, { snapshot: state.snapshot, updatedAt: state.updated_at });
    }

    // ---------- Auth & Session API ----------
    if (method === "GET" && pathname === "/api/auth/session") {
      const sess = await getSession(req);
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
      const { rawToken, csrfToken } = await withTx(async () => createSessionRecord("host", ""));
      await broadcast("auth");
      return sendJson(
        res,
        200,
        { ok: true, role: "host", csrfToken },
        { "Set-Cookie": buildSessionCookies(rawToken, csrfToken, req) }
      );
    }

    if (method === "POST" && pathname === "/api/host/signout") {
      const sess = await getSession(req);
      if (sess) {
        requireCsrf(req, sess);
        await withTx(async () => db.prepare("DELETE FROM sessions WHERE token = ?").run(sess.tokenHash));
      }
      await broadcast("auth");
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookies(req) });
    }

    // ---------- Round 1 API ----------
    if (method === "GET" && pathname === "/api/round1/state") {
      const sess = await getSession(req);
      const isHost = Boolean(sess && sess.role === "host");
      return sendJson(res, 200, await readRound1State(isHost));
    }

    if (method === "POST" && pathname === "/api/round1/availability") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      if (typeof body.open !== "boolean") {
        throw new HttpError(400, "Availability 'open' must be a boolean.");
      }
      const openVal = body.open ? 1 : 0;
      const state = await withTx(async () => {
        const ts = Date.now();
        await db.prepare("UPDATE round1_meta SET round1_open = ? WHERE id = 1").run(openVal);
        await addRound1Event({ type: body.open ? "round1-opened" : "round1-closed", at: ts });
        await bumpRound1Revision(ts);
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/teams") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const state = await withTx(async () => {
        const meta = await db.prepare("SELECT * FROM round1_meta WHERE id = 1").get();
        const id = teamIdFromNumber(meta.next_team_number);
        await db.prepare("INSERT INTO teams (id, team_number, name, code) VALUES (?, ?, '', '')").run(
          id,
          meta.next_team_number
        );
        await db.prepare("UPDATE round1_meta SET next_team_number = next_team_number + 1 WHERE id = 1").run();
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    let m = /^\/api\/round1\/teams\/([^/]+)\/cancel$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const state = await withTx(async () => {
        const team = await requireTeam(id);
        const awarded = await db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(id);
        if (team.name.trim() || team.code || awarded) {
          throw new HttpError(400, "Only a new, unsaved team row can be cancelled.");
        }
        await db.prepare("DELETE FROM teams WHERE id = ?").run(id);
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const state = await withTx(async () => {
        await requireTeam(id);
        const awarded = await db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(id);
        if (awarded) throw new HttpError(400, "A team with an awarded box cannot be deleted.");
        await db.prepare("DELETE FROM sessions WHERE team_id = ?").run(id);
        await db.prepare("DELETE FROM teams WHERE id = ?").run(id);
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/target") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const count = Number(body.count);
      if (!Number.isSafeInteger(count) || count < 1) {
        throw new HttpError(400, "The expected team count must be a positive whole number.");
      }
      const state = await withTx(async () => {
        await db.prepare("UPDATE round1_meta SET team_target_count = ? WHERE id = 1").run(count);
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)\/name$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const body = await readJsonBody(req);
      const cleanName = String(body.name || "").trim();
      if (!cleanName) throw new HttpError(400, "Team name cannot be blank.");
      if (cleanName.length > 80) throw new HttpError(400, "Team names must be 80 characters or fewer.");
      const state = await withTx(async () => {
        await requireTeam(id);
        await db.prepare("UPDATE teams SET name = ? WHERE id = ?").run(cleanName, id);
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/teams\/([^/]+)\/code$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const id = decodeURIComponent(m[1]);
      const body = await readJsonBody(req);
      const cleanCode = normalizeCode(body.code);
      if (!/^ECO-[A-HJ-NP-Z2-9]{6}$/.test(cleanCode)) {
        throw new HttpError(400, "Team code must use the generated ECO-XXXXXX format.");
      }
      const state = await withTx(async () => {
        const team = await requireTeam(id);
        if (!team.name.trim()) throw new HttpError(400, "Save a team name before issuing its code.");
        const dup = await db
          .prepare("SELECT id FROM teams WHERE id != ? AND UPPER(code) = ?")
          .get(id, cleanCode);
        if (dup) throw new HttpError(409, "That team code is already assigned. Generate a new code.");
        await db.prepare("UPDATE teams SET code = ? WHERE id = ?").run(cleanCode, id);
        await db.prepare("DELETE FROM sessions WHERE team_id = ?").run(id);
        await bumpRound1Revision(Date.now());
        return await readRound1State(true);
      });
      await broadcast("round1");
      await broadcast("round2", { teamId: id });
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/base-price$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const body = await readJsonBody(req);
      const amount = Number(body.amount);
      validateAmount(amount, "Base price");
      const state = await withTx(async () => {
        const box = await requireBox(boxId);
        if (box.status === "sold") throw new HttpError(400, "A sold package cannot be repriced.");
        if (box.status === "shown") {
          throw new HttpError(400, "The displayed package cannot be repriced. Mark it unsold first if the price must change.");
        }
        const ts = Date.now();
        await db.prepare("UPDATE round1_boxes SET base_price = ? WHERE id = ?").run(amount, boxId);
        await addRound1Event({ type: "base-price-set", at: ts, boxId, amount, currency: Engine.CURRENCY });
        await bumpRound1Revision(ts);
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/show$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const state = await withTx(async () => {
        const box = await requireBox(boxId);
        if (box.status === "sold") throw new HttpError(400, "A sold package cannot be shown again.");
        if (box.base_price === null) throw new HttpError(400, "Set and save a base price before showing this package.");
        const meta = await db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== null && meta.current_box_id !== boxId) {
          const cur = await db.prepare("SELECT status FROM round1_boxes WHERE id = ?").get(meta.current_box_id);
          if (cur && cur.status === "shown") {
            throw new HttpError(400, "Record the current package as sold or unsold before showing another package.");
          }
        }
        const ts = Date.now();
        await db.prepare("UPDATE round1_boxes SET status = 'shown' WHERE id = ?").run(boxId);
        await db.prepare("UPDATE round1_meta SET current_box_id = ? WHERE id = 1").run(boxId);
        await addRound1Event({ type: "package-shown", at: ts, boxId });
        await bumpRound1Revision(ts);
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/unsold$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const state = await withTx(async () => {
        const box = await requireBox(boxId);
        const meta = await db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== boxId || box.status !== "shown") {
          throw new HttpError(400, "Only the currently displayed package can be marked unsold.");
        }
        const ts = Date.now();
        await db.prepare("UPDATE round1_boxes SET status = 'unsold' WHERE id = ?").run(boxId);
        await addRound1Event({ type: "package-unsold", at: ts, boxId });
        await bumpRound1Revision(ts);
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    m = /^\/api\/round1\/boxes\/(\d+)\/sale$/.exec(pathname);
    if (method === "POST" && m) {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const boxId = Number(m[1]);
      const body = await readJsonBody(req);
      const amount = Number(body.amount);
      const winnerId = String(body.teamId || "");
      validateAmount(amount, "Final sale amount");
      const state = await withTx(async () => {
        const box = await requireBox(boxId);
        const team = await requireTeam(winnerId, true);
        const meta = await db.prepare("SELECT current_box_id FROM round1_meta WHERE id = 1").get();
        if (meta.current_box_id !== boxId || box.status !== "shown") {
          throw new HttpError(400, "Only the currently displayed package can be awarded.");
        }
        if (box.team_id || box.status === "sold") {
          throw new HttpError(409, "This package has already been awarded.");
        }
        if (!team.name.trim() || !team.code) {
          throw new HttpError(400, "The winning team needs a saved name and an issued team code.");
        }
        const existingAward = await db.prepare("SELECT id FROM round1_boxes WHERE team_id = ?").get(winnerId);
        if (existingAward) {
          throw new HttpError(409, "This prototype allows one awarded box per team. Choose an eligible team.");
        }
        const pkg = Engine.BOXES[boxId - 1];
        const ts = Date.now();
        const awarded = await db.prepare(
          `UPDATE round1_boxes
           SET status = 'sold', team_id = ?, land = ?, factory = ?, resource = ?, sale_amount = ?, currency = ?, awarded_at = ?, opened = 0, opened_at = NULL
           WHERE id = ? AND team_id IS NULL AND status = 'shown'
           RETURNING id`
        ).run(winnerId, pkg.land, pkg.factory, pkg.resource, amount, Engine.CURRENCY, new Date(ts).toISOString(), boxId);
        if (!awarded.changes) throw new HttpError(409, "This package has already been awarded.");
        await addRound1Event({ type: "sale-recorded", at: ts, boxId, teamId: winnerId, amount, currency: Engine.CURRENCY });
        await bumpRound1Revision(ts);
        return await readRound1State(true);
      });
      await broadcast("round1");
      return sendJson(res, 200, state);
    }

    if (method === "POST" && pathname === "/api/round1/signin") {
      const body = await readJsonBody(req);
      const teamId = String(body.teamId || "");
      const code = normalizeCode(body.code);
      if (!teamId || !code) throw new HttpError(400, "Select a team and enter your team code.");
      const result = await withTx(async () => {
        const meta = await db.prepare("SELECT round1_open FROM round1_meta WHERE id = 1").get();
        if (!meta || meta.round1_open !== 1) {
          throw new HttpError(403, "Round 1 is not open yet. Wait for the host to open Round 1.");
        }
        const team = await requireTeam(teamId);
        if (!team.name.trim() || !team.code) {
          throw new HttpError(400, "This team is not ready for sign-in yet.");
        }
        if (!safeEqual(normalizeCode(team.code), code)) {
          throw new HttpError(401, "Team code does not match the selected team.");
        }
        const { rawToken, csrfToken } = await createSessionRecord("player", team.id);
        return {
          rawToken,
          csrfToken,
          team: { id: team.id, name: team.name },
          state: await readRound1State(false)
        };
      });
      await broadcast("auth");
      return sendJson(
        res,
        200,
        { team: result.team, csrfToken: result.csrfToken, state: result.state },
        { "Set-Cookie": buildSessionCookies(result.rawToken, result.csrfToken, req) }
      );
    }

    if (method === "POST" && pathname === "/api/round1/signout") {
      const sess = await getSession(req);
      if (sess) {
        requireCsrf(req, sess);
        await withTx(async () => db.prepare("DELETE FROM sessions WHERE token = ?").run(sess.tokenHash));
      }
      await broadcast("auth");
      return sendJson(
        res,
        200,
        { ok: true },
        { "Set-Cookie": clearSessionCookies(req) }
      );
    }

    if (method === "POST" && pathname === "/api/round1/open-box") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      const teamId = sess.team.id;
      const state = await withTx(async () => {
        const box = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(teamId);
        if (!box) throw new HttpError(404, "No awarded package is recorded for this team yet.");
        if (box.opened === 1) throw new HttpError(409, "This awarded package has already been opened.");
        const ts = Date.now();
        await db.prepare("UPDATE round1_boxes SET opened = 1, opened_at = ? WHERE id = ?").run(new Date(ts).toISOString(), box.id);
        await ensureTownship(teamId, box);
        await addRound1Event({ type: "box-opened", at: ts, boxId: box.id, teamId });
        await bumpRound1Revision(ts);
        return await readRound1State(false);
      });
      await broadcast("round1");
      await broadcast("round2", { teamId });
      return sendJson(res, 200, state);
    }

    // ---------- Round 2 API ----------
    if (method === "GET" && pathname === "/api/round2/session") {
      const sess = await getSession(req);
      const team = sess && sess.role === "player" ? sess.team : null;
      return sendJson(res, 200, await buildRound2Session(team));
    }

    if (method === "POST" && pathname === "/api/round2/build") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const body = await readJsonBody(req);
      const kind = String(body.kind || "");
      const plotId = String(body.plotId || "");
      const session = await withTx(async () => {
        await requireMapAccess(team.id);
        const awardRow = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(team.id);
        if (!awardRow) throw new HttpError(403, "No awarded box is assigned; no build options are available.");
        const row = await ensureTownship(team.id, awardRow);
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
        await db.prepare("UPDATE townships SET gc = ?, buildings_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          nextGc,
          JSON.stringify(buildings),
          nextHist,
          ts,
          team.id
        );
        await addRound2Event(team.id, msg, ts);
        return await buildRound2Session(team);
      });
      await broadcast("round2", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/produce") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      throw new HttpError(409, "Production is disabled until organizers confirm recipes, amounts, and timing.");
    }

    if (method === "POST" && pathname === "/api/round2/market/list") {
      const sess = await requirePlayer(req);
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

      const session = await withTx(async () => {
        await requireMapAccess(team.id);
        const awardRow = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(team.id);
        if (!awardRow) throw new HttpError(403, "No awarded box is assigned; no market items are available.");
        const row = await ensureTownship(team.id, awardRow);
        const inv = JSON.parse(row.inventory_json || "{}");
        if (!((inv[item] || 0) >= qty)) {
          throw new HttpError(400, "Not enough " + item + " in inventory.");
        }
        inv[item] -= qty;
        const ts = Date.now();
        await db.prepare("INSERT INTO market_listings (seller_team_id, item, qty, price, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)").run(
          team.id,
          item,
          qty,
          price,
          ts
        );
        const msg = `${team.name} listed ${qty} ${item} @ ${price} GC`;
        const nextHist = pushTownshipHistory(row, msg);
        await db.prepare("UPDATE townships SET inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          JSON.stringify(inv),
          nextHist,
          ts,
          team.id
        );
        await addRound2Event(team.id, msg, ts);
        return await buildRound2Session(team);
      });
      await broadcast("market", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/market/buy") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      const buyer = sess.team;
      const body = await readJsonBody(req);
      const listingId = Number(body.listingId);
      const qty = Number(body.qty);
      if (!Number.isSafeInteger(listingId) || listingId < 1) throw new HttpError(400, "Invalid listing.");
      if (!Number.isSafeInteger(qty) || qty < 1) throw new HttpError(400, "Enter a whole quantity.");

      const session = await withTx(async () => {
        await requireMapAccess(buyer.id);
        const listing = await db.prepare("SELECT * FROM market_listings WHERE id = ? FOR UPDATE").get(listingId);
        if (!listing || listing.status !== "open" || listing.qty < 1) {
          throw new HttpError(409, "Listing is closed.");
        }
        await requireMapAccess(listing.seller_team_id);
        if (listing.seller_team_id === buyer.id) {
          throw new HttpError(400, "You can't buy your own listing.");
        }
        if (qty > listing.qty) {
          throw new HttpError(409, "Only " + listing.qty + " in stock.");
        }
        const totalCost = qty * listing.price;
        const buyerRow = await db.prepare("SELECT * FROM townships WHERE team_id = ? FOR UPDATE").get(buyer.id);
        const sellerRow = await db.prepare("SELECT * FROM townships WHERE team_id = ? FOR UPDATE").get(listing.seller_team_id);
        if (!buyerRow || !sellerRow) throw new HttpError(404, "Township state missing.");
        if (buyerRow.gc < totalCost) throw new HttpError(400, "Not enough GC.");

        const buyerInv = JSON.parse(buyerRow.inventory_json || "{}");
        buyerInv[listing.item] = (buyerInv[listing.item] || 0) + qty;
        const nextRemaining = listing.qty - qty;
        const nextStatus = nextRemaining === 0 ? "sold" : "open";
        const ts = Date.now();
        const sellerTeam = await requireTeam(listing.seller_team_id);

        const updatedListing = await db.prepare("UPDATE market_listings SET qty = ?, status = ? WHERE id = ? AND status = 'open' AND qty >= ?").run(
          nextRemaining,
          nextStatus,
          listing.id,
          qty
        );
        if (!updatedListing.changes) throw new HttpError(409, "Listing is closed.");
        const buyerMsg = `${buyer.name} bought ${qty} ${listing.item} from ${sellerTeam.name} for ${totalCost} GC`;
        const sellerMsg = `${sellerTeam.name} sold ${qty} ${listing.item} to ${buyer.name} for ${totalCost} GC`;

        await db.prepare("UPDATE townships SET gc = ?, inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          buyerRow.gc - totalCost,
          JSON.stringify(buyerInv),
          pushTownshipHistory(buyerRow, buyerMsg),
          ts,
          buyer.id
        );
        await db.prepare("UPDATE townships SET gc = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          sellerRow.gc + totalCost,
          pushTownshipHistory(sellerRow, sellerMsg),
          ts,
          sellerTeam.id
        );
        await addRound2Event(buyer.id, buyerMsg, ts);
        return await buildRound2Session(buyer);
      });
      await broadcast("market", { teamId: buyer.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/market/cancel") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      const seller = sess.team;
      const body = await readJsonBody(req);
      const listingId = Number(body.listingId);
      if (!Number.isSafeInteger(listingId) || listingId < 1) throw new HttpError(400, "Invalid listing.");

      const session = await withTx(async () => {
        await requireMapAccess(seller.id);
        const listing = await db.prepare("SELECT * FROM market_listings WHERE id = ? FOR UPDATE").get(listingId);
        if (!listing || listing.status !== "open" || listing.seller_team_id !== seller.id || listing.qty < 1) {
          throw new HttpError(409, "Listing is closed.");
        }
        const reclaimedQty = listing.qty;
        const cancelled = await db.prepare("UPDATE market_listings SET status = 'cancelled', qty = 0 WHERE id = ? AND status = 'open'").run(listing.id);
        if (!cancelled.changes) throw new HttpError(409, "Listing is closed.");
        const sellerRow = await db.prepare("SELECT * FROM townships WHERE team_id = ? FOR UPDATE").get(seller.id);
        const inv = JSON.parse(sellerRow.inventory_json || "{}");
        inv[listing.item] = (inv[listing.item] || 0) + reclaimedQty;
        const ts = Date.now();
        const msg = `${seller.name} cancelled a listing and reclaimed ${reclaimedQty} ${listing.item}`;
        await db.prepare("UPDATE townships SET inventory_json = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
          JSON.stringify(inv),
          pushTownshipHistory(sellerRow, msg),
          ts,
          seller.id
        );
        await addRound2Event(seller.id, msg, ts);
        return await buildRound2Session(seller);
      });
      await broadcast("market", { teamId: seller.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/crisis/choose") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      requireConfiguredCrisisCatalog();
      const team = sess.team;
      const body = await readJsonBody(req);
      const instanceId = Number(body.instanceId);
      const optionId = String(body.optionId || "");
      if (!Number.isSafeInteger(instanceId) || instanceId < 1 || !optionId) {
        throw new HttpError(400, "Choose a valid published crisis option.");
      }

      const session = await withTx(async () => {
        await requireMapAccess(team.id);
        const crisisRow = await db.prepare("SELECT * FROM crisis_instances WHERE id = ? FOR UPDATE").get(instanceId);
        if (!crisisRow) throw new HttpError(404, "Published crisis not found.");
        const target = await db.prepare("SELECT 1 AS found FROM crisis_targets WHERE instance_id = ? AND team_id = ?").get(instanceId, team.id);
        if (!target) throw new HttpError(403, "This crisis is not assigned to your team.");
        const now = Date.now();
        if (crisisRow.status !== "open" || (crisisRow.deadline_at !== null && crisisRow.deadline_at <= now)) {
          throw new HttpError(409, "The choice period for this crisis has ended.");
        }
        const options = JSON.parse(crisisRow.options_json);
        const option = options.find((item) => item.id === optionId);
        if (!option) throw new HttpError(400, "Choose one of the published options.");
        const alreadyChosen = await db.prepare("SELECT 1 AS found FROM crisis_responses WHERE instance_id = ? AND team_id = ?").get(instanceId, team.id);
        if (alreadyChosen) throw new HttpError(409, "Your team has already submitted its choice.");

        const township = await db.prepare("SELECT * FROM townships WHERE team_id = ?").get(team.id);
        const currentGc = township ? township.gc : 0;
        if (currentGc < option.gcCost) throw new HttpError(409, "Your team does not have enough GC for this option.");

        await db.prepare(
          "INSERT INTO crisis_responses (instance_id, team_id, option_id, gc_spent, hidden_score, selected_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(instanceId, team.id, option.id, option.gcCost, option.hiddenScore, now);
        if (township && option.gcCost > 0) {
          const note = `${team.name} submitted a crisis choice (${option.label})`;
          await db.prepare("UPDATE townships SET gc = ?, history_json = ?, updated_at = ? WHERE team_id = ?").run(
            township.gc - option.gcCost,
            pushTownshipHistory(township, note),
            now,
            team.id
          );
        }
        await addRound2Event(team.id, `${team.name} submitted a choice for ${crisisRow.title}.`, now);
        return await buildRound2Session(team);
      });
      await broadcast("crisis", { teamId: team.id, instanceId });
      await broadcast("round2", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    if (method === "POST" && pathname === "/api/round2/crisis/resolve") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      throw new HttpError(409, "Legacy crisis recovery is disabled; choose an option in a published crisis.");
    }

    if (method === "POST" && pathname === "/api/round2/reset") {
      const sess = await requirePlayer(req);
      requireCsrf(req, sess);
      const team = sess.team;
      const session = await withTx(async () => {
        await requireMapAccess(team.id);
        await resetSingleTownship(team.id);
        return await buildRound2Session(team);
      });
      await broadcast("round2", { teamId: team.id });
      return sendJson(res, 200, session);
    }

    // ---------- Host Console API ----------
    if (method === "GET" && pathname === "/api/host/overview") {
      await requireHost(req);
      const teamRows = await db.prepare("SELECT id, name, team_number FROM teams ORDER BY team_number ASC").all();
      const teams = await Promise.all(teamRows.map(async (team) => {
        const row = await db.prepare("SELECT * FROM townships WHERE team_id = ?").get(team.id);
        const awardedBox = await db.prepare("SELECT * FROM round1_boxes WHERE team_id = ?").get(team.id);
        const township = row && awardedBox
          ? hydrateTownship(row, { id: team.id, name: team.name }, awardedBox)
          : {
              teamId: team.id,
              name: team.name,
              box: awardedBox ? {
                boxId: awardedBox.id,
                land: awardedBox.land || "Land 1",
                factory: awardedBox.factory,
                resource: awardedBox.resource,
                unlocked: awardedBox.opened === 1
              } : null,
              gc: 0,
              inventory: {},
              buildings: {},
              history: [],
              activeCrises: []
            };
        township.mapAccess = await getMapAccess(team.id);
        township.points = await getPointsLedger(team.id);
        township.activeCrises = await getTeamCrises(team.id);
        return township;
      }));
      const recentEvents = await db
        .prepare("SELECT team_id, message, created_at FROM round2_events ORDER BY seq DESC LIMIT 30")
        .all();
      const activityRows = await db
        .prepare(
          `SELECT p.id, p.team_id, t.name AS team_name, p.category, p.label, p.points, p.note, p.entered_at
           FROM activity_points p JOIN teams t ON t.id = p.team_id
           ORDER BY p.id DESC LIMIT 100`
        )
        .all();
      const activityLedger = activityRows.map((row) => ({
          id: row.id,
          teamId: row.team_id,
          teamName: row.team_name,
          category: row.category,
          label: row.label,
          points: row.points,
          note: row.note,
          enteredAt: row.entered_at
        }));

      return sendJson(res, 200, {
        version: 2,
        game: "eco-arena-map",
        updatedAt: Date.now(),
        teams,
        market: await getOpenMarketListings(),
        crisisCatalog: await getCrisisDefinitions(),
        crises: await getHostCrises(),
        activityLedger,
        recentEvents,
        rulesStatus: {
          recipesActive: false,
          productionActive: false,
          automaticCrisisEffects: false,
          crisisCardsConfigured: crisisCatalog.length > 0,
          activityAndPuzzlePointsManualOnly: true
        }
      });
    }

    if (method === "POST" && pathname === "/api/host/round2/access") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const teamId = String(body.teamId || "");
      if (!teamId || typeof body.unlocked !== "boolean") {
        throw new HttpError(400, "Choose a team and set its map access to locked or unlocked.");
      }
      const result = await withTx(async () => {
        const team = await requireTeam(teamId);
        const now = Date.now();
        await db.prepare(
          `INSERT INTO round2_access (team_id, unlocked, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(team_id) DO UPDATE SET unlocked = excluded.unlocked, updated_at = excluded.updated_at`
        ).run(teamId, body.unlocked ? 1 : 0, now);
        await addRound2Event(teamId, `${team.name}'s Round 2 map was ${body.unlocked ? "unlocked" : "locked"} by the host.`, now);
        return await getMapAccess(teamId);
      });
      await broadcast("round2-access", { teamId });
      return sendJson(res, 200, { ok: true, teamId, mapAccess: result });
    }

    if (method === "POST" && pathname === "/api/host/crisis/configure") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      requireConfiguredCrisisCatalog();
      const body = await readJsonBody(req);
      const crisisId = String(body.crisisId || "");
      if (!Array.isArray(body.options) || body.options.length !== 3) {
        throw new HttpError(400, "Each crisis must have exactly three configured options.");
      }
      const result = await withTx(async () => {
        const definition = await db.prepare("SELECT * FROM crisis_definitions WHERE id = ?").get(crisisId);
        if (!definition) throw new HttpError(404, "Choose a valid crisis card.");
        const activeRows = await db.prepare("SELECT id, deadline_at FROM crisis_instances WHERE crisis_id = ? AND status = 'open'").all(crisisId);
        const active = activeRows.some((instance) => instance.deadline_at === null || instance.deadline_at > Date.now());
        if (active) throw new HttpError(409, "Close the published crisis before editing its options.");
        const currentOptions = JSON.parse(definition.options_json);
        const updates = new Map();
        body.options.forEach((option) => {
          if (!option || typeof option.id !== "string" ||
              !Number.isSafeInteger(option.gcCost) || option.gcCost < 0 ||
              !Number.isSafeInteger(option.hiddenScore) || option.hiddenScore < 0 || option.hiddenScore > 10) {
            throw new HttpError(400, "Option costs must be non-negative whole GC and scores must be whole numbers from 0 to 10.");
          }
          if (updates.has(option.id)) throw new HttpError(400, "Duplicate crisis option.");
          updates.set(option.id, option);
        });
        if (currentOptions.some((option) => !updates.has(option.id)) || updates.size !== currentOptions.length) {
          throw new HttpError(400, "Edit the three existing options without changing their identifiers.");
        }
        const options = currentOptions.map((option) => {
          const update = updates.get(option.id);
          return { ...option, gcCost: update.gcCost, hiddenScore: update.hiddenScore };
        });
        await db.prepare("UPDATE crisis_definitions SET options_json = ?, updated_at = ? WHERE id = ?")
          .run(JSON.stringify(options), Date.now(), crisisId);
        return { crisisId, options };
      });
      await broadcast("crisis-catalog", { crisisId });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === "POST" && pathname === "/api/host/crisis/publish") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      requireConfiguredCrisisCatalog();
      const body = await readJsonBody(req);
      const crisisId = String(body.crisisId || "");
      const targetTeamId = String(body.teamId || "all");
      let deadlineAt = null;
      if (body.deadlineAt !== undefined && body.deadlineAt !== null && body.deadlineAt !== "") {
        deadlineAt = typeof body.deadlineAt === "number" ? body.deadlineAt : Date.parse(String(body.deadlineAt));
        if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= Date.now()) {
          throw new HttpError(400, "The optional choice deadline must be a future date and time.");
        }
      }
      const published = await withTx(async () => {
        const definition = await db.prepare("SELECT * FROM crisis_definitions WHERE id = ?").get(crisisId);
        if (!definition) throw new HttpError(404, "Choose a valid crisis card.");
        let targets;
        if (targetTeamId === "all") {
          const targetRows = await db.prepare(
            `SELECT a.team_id FROM round2_access a
             JOIN teams ON teams.id = a.team_id
             WHERE a.unlocked = 1 ORDER BY teams.team_number`
          ).all();
          targets = targetRows.map((row) => row.team_id);
        } else {
          targets = [targetTeamId];
        }
        if (targets.length === 0) throw new HttpError(400, "Unlock at least one team's Round 2 map before targeting all teams.");
        for (const teamId of targets) {
          await requireTeam(teamId);
          await requireMapAccess(teamId);
        }
        const createdAt = Date.now();
        const inserted = await db.prepare(
          "INSERT INTO crisis_instances (crisis_id, title, description, options_json, status, deadline_at, created_at) VALUES (?, ?, ?, ?, 'open', ?, ?) RETURNING id"
        ).run(crisisId, definition.title, definition.description, definition.options_json, deadlineAt, createdAt);
        const instanceId = Number(inserted.lastInsertRowid);
        const insertTarget = await db.prepare("INSERT INTO crisis_targets (instance_id, team_id) VALUES (?, ?)");
        for (const teamId of targets) {
          await insertTarget.run(instanceId, teamId);
        }
        await addRound2Event(null, `The host published ${definition.title} to ${targets.length} team(s).`, createdAt);
        return { instanceId, affectedTeams: targets.length, deadlineAt };
      });
      await broadcast("crisis", { crisisId, instanceId: published.instanceId, targetTeamId });
      return sendJson(res, 200, { ok: true, ...published });
    }

    if (method === "POST" && pathname === "/api/host/crisis/close") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      requireConfiguredCrisisCatalog();
      const body = await readJsonBody(req);
      const instanceId = Number(body.instanceId);
      if (!Number.isSafeInteger(instanceId) || instanceId < 1) throw new HttpError(400, "Choose a valid published crisis.");
      const closedAt = Date.now();
      const result = await withTx(async () => {
        const crisis = await db.prepare("SELECT id, status FROM crisis_instances WHERE id = ?").get(instanceId);
        if (!crisis) throw new HttpError(404, "Published crisis not found.");
        if (crisis.status !== "open") throw new HttpError(409, "This crisis is already closed.");
        await db.prepare("UPDATE crisis_instances SET status = 'closed', closed_at = ? WHERE id = ?").run(closedAt, instanceId);
        return { instanceId, closedAt };
      });
      await broadcast("crisis", { instanceId });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === "POST" && pathname === "/api/host/crisis/reveal") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      requireConfiguredCrisisCatalog();
      const body = await readJsonBody(req);
      const instanceId = Number(body.instanceId);
      if (!Number.isSafeInteger(instanceId) || instanceId < 1) throw new HttpError(400, "Choose a valid published crisis.");
      const revealedAt = Date.now();
      const result = await withTx(async () => {
        const crisis = await db.prepare("SELECT id, status, deadline_at, revealed_at FROM crisis_instances WHERE id = ?").get(instanceId);
        if (!crisis) throw new HttpError(404, "Published crisis not found.");
        if (crisis.status !== "closed" && (crisis.deadline_at === null || crisis.deadline_at > revealedAt)) {
          throw new HttpError(409, "Close the choice period before revealing scores.");
        }
        if (crisis.revealed_at !== null) throw new HttpError(409, "Scores for this crisis are already revealed.");
        await db.prepare("UPDATE crisis_instances SET revealed_at = ? WHERE id = ?").run(revealedAt, instanceId);
        return { instanceId, revealedAt };
      });
      await broadcast("crisis", { instanceId, revealed: true });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === "POST" && pathname === "/api/host/points") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const teamId = String(body.teamId || "");
      const category = String(body.category || "");
      const label = String(body.label || "").trim();
      const points = Number(body.points);
      const note = String(body.note || "").trim();
      if (!["activity", "puzzle"].includes(category)) throw new HttpError(400, "Choose activity or puzzle points.");
      if (!label || label.length > 160) throw new HttpError(400, "Enter a point-entry label of 1 to 160 characters.");
      if (!Number.isSafeInteger(points) || points < 0) throw new HttpError(400, "Points must be a non-negative whole number.");
      if (note.length > 500) throw new HttpError(400, "Point-entry notes cannot exceed 500 characters.");
      const result = await withTx(async () => {
        const team = await requireTeam(teamId);
        const enteredAt = Date.now();
        const inserted = await db.prepare(
          "INSERT INTO activity_points (team_id, category, label, points, note, entered_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id"
        ).run(teamId, category, label, points, note, enteredAt);
        return {
          teamId,
          teamName: team.name,
          entry: { id: Number(inserted.lastInsertRowid), category, label, points, note, enteredAt },
          points: await getPointsLedger(teamId)
        };
      });
      await broadcast("points", { teamId });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === "POST" && pathname === "/api/host/crisis/trigger") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      throw new HttpError(409, "Use manual crisis publishing; choices, GC costs, and revealed scores are recorded separately.");
    }

    if (method === "POST" && pathname === "/api/host/reset-team") {
      const sess = await requireHost(req);
      requireCsrf(req, sess);
      const body = await readJsonBody(req);
      const targetTeamId = body.teamId ? String(body.teamId) : "all";
      const count = await withTx(async () => {
        const targets =
          targetTeamId === "all"
            ? await db.prepare("SELECT team_id FROM townships").all()
            : [{ team_id: targetTeamId }];
        for (const target of targets) {
          await resetSingleTownship(target.team_id);
        }
        return targets.length;
      });
      await broadcast("round2", { targetTeamId });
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
    if (path.basename(resolved) === "eco_arena_crises.js") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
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

  async function handleRequest(req, res) {
    const urlObj = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(urlObj.pathname);
    if (pathname.startsWith("/api/")) {
      try {
        if (applyApiCors(req, res)) return;
        await ready;
        await handleApi(req, res, pathname);
      } catch (err) {
        if (err instanceof HttpError) {
          sendJson(res, err.status, { error: err.message });
        } else {
          console.error("Unhandled API request error:", err);
          sendJson(res, 500, { error: "Internal server error." });
        }
      }
      return;
    }
    if (!serveStaticFiles) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    serveStatic(req, res, pathname);
  }

  const server = http.createServer(handleRequest);

  async function close() {
    await new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
    });
    if (options.closeDatabaseOnClose !== false) {
      try {
        await ready;
      } finally {
        await db.close();
      }
    }
  }

  return { server, db, ready, handler: handleRequest, close };
}

if (require.main === module) {
  if (!String(process.env.ECO_HOST_CODE || "").trim()) {
    console.error("FATAL: ECO_HOST_CODE environment variable must be set before starting the server.");
    process.exit(1);
  }
  if (process.env.NODE_ENV === "production" && !String(process.env.ECO_ALLOWED_ORIGINS || "").trim()) {
    console.error("FATAL: ECO_ALLOWED_ORIGINS must be configured before starting in production.");
    process.exit(1);
  }
  if (!String(process.env.DATABASE_URL || "").trim()) {
    console.error("FATAL: DATABASE_URL must be configured before starting the server.");
    process.exit(1);
  }
  const app = createApp();
  app.ready.then(() => {
    app.server.listen(DEFAULT_PORT, "0.0.0.0", () => {
      console.log(`ECO ARENA backend listening on port ${DEFAULT_PORT} (Postgres)`);
    });
  }).catch((error) => {
    console.error("FATAL: could not initialize the Postgres backend.", error);
    process.exitCode = 1;
  });
}

module.exports = { createApp, initDatabase };
