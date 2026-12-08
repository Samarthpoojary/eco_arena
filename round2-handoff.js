/*
 * ECO ARENA - Round 2 handoff interface (Stage 1 of the Round 2 map build)
 *
 * Purpose: give the Round 2 township map ONE place to ask "which team is logged in,
 * which mystery box did it win, and has it been unlocked?" without knowing where the
 * answer comes from.
 *
 * Today the answer comes from a PROTOTYPE FALLBACK: the same-browser Round 1 adapter
 * (eco_arena_round1.js, localStorage key ecoArena.round1.auction.state.v2) plus a
 * sessionStorage team id. That is NOT secure and NOT synced across devices.
 * The backend developer replaces it by calling ECOArenaRound2Handoff.setProvider(...).
 *
 * This file does not change auction mechanics, does not run production or market rules,
 * and does not add crisis logic.
 */
(function (root) {
  "use strict";

  var VERSION = 1;
  var SESSION_KEY = "ecoArena.round2.session.v1"; // fallback only: { teamId }
  var HOUSE_RANGES = { 1: "2-5", 2: "5-15", 3: "15-40", 4: "50-150", 5: "150-300" }; // display only

  /*
   * Factory recipes. EMPTY ON PURPOSE: no organizer document supplied inputs, outputs or rates.
   * Stage 3 may only fill this from the organizer's guide. Shape when known:
   *   "Dairy": { inputs: [{ item: "...", qty: 0 }], outputs: [{ item: "...", qty: 0 }], status: "confirmed" }
   * Anything absent means "unknown": the map must show the factory as inactive, not guess.
   */
  var RECIPES = {};

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function resolved(v) { return Promise.resolve(v); }

  /* Turn a Round 1 award (or backend award) into the Round 2 view of a box. */
  function buildBox(award) {
    if (!award) return null;
    var tiers = (award.houseTiers && award.houseTiers.length ? award.houseTiers : [1, 2, 3, 4, 5]);
    var items = [];
    tiers.forEach(function (t) {
      items.push({ kind: "house", tier: t, label: "House Tier " + t, populationRange: HOUSE_RANGES[t] || null, rangeIsDisplayOnly: true });
    });
    items.push({ kind: "land", label: award.land || "Land 1" });
    items.push({ kind: "factory", label: award.factory, recipe: RECIPES[award.factory] || null });
    // Whether a resource label is an input item, a source building, or both is NOT confirmed.
    items.push({ kind: "resource", label: award.resource, classification: "unconfirmed" });
    return {
      boxId: award.boxId,
      land: award.land || "Land 1",
      factory: award.factory,
      resource: award.resource,
      houseTiers: tiers.slice(),
      unlocked: award.unlocked === true,
      items: items
    };
  }

  /* ---------- prototype fallback provider (same browser only) ---------- */
  var localProvider = {
    source: "prototype-local",
    getCurrentTeam: function () {
      var r1 = root.ECOArenaRound1, id = null, state, team;
      try { id = (JSON.parse(root.sessionStorage.getItem(SESSION_KEY)) || {}).teamId || null; } catch (e) { id = null; }
      if (!id || !r1) return null;
      state = r1.read();
      team = state.teams.filter(function (t) { return t.id === id; })[0];
      return team && team.name && team.name.trim() ? { id: team.id, name: team.name } : null;
    },
    getAwardedBox: function () {
      var r1 = root.ECOArenaRound1, team = this.getCurrentTeam(), award;
      if (!team || !r1) return null;
      award = r1.findAwardForTeam(r1.read(), team.id);
      if (!award || !award.award) return null;
      return { boxId: award.award.boxId, land: award.award.land, houseTiers: award.award.houseTiers,
               factory: award.award.factory, resource: award.award.resource, unlocked: award.award.opened === true };
    },
    getSavedState: function () { return null; }, // no Round 2 persistence in the prototype
    saveState: function () { return false; }
  };

  var provider = localProvider;

  /* Backend contract. Each getter may return a value or a Promise. */
  function checkProvider(p) {
    var need = ["getCurrentTeam", "getAwardedBox", "getSavedState"], missing = [];
    need.forEach(function (n) { if (!p || typeof p[n] !== "function") missing.push(n); });
    return missing;
  }

  /*
   * getSession() -> Promise of:
   *   { status, source, team, box, saved, message }
   * status: "ready"    team signed in, box awarded AND unlocked (opened)
   *         "no-team"  nobody is signed in
   *         "no-box"   team has no awarded box yet
   *         "locked"   box awarded but not unlocked yet
   *         "error"    provider failed
   */
  function getSession() {
    var p = provider, base = { source: p.source || "unknown", team: null, box: null, saved: null };
    function done(status, message, extra) {
      var o = clone(base); o.status = status; o.message = message;
      if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
      return o;
    }
    return resolved().then(function () { return p.getCurrentTeam(); }).then(function (team) {
      if (!team || !team.id) return done("no-team", "No team is signed in.");
      base.team = { id: team.id, name: team.name || "" };
      return resolved(p.getAwardedBox()).then(function (award) {
        if (!award) return done("no-box", "This team has not been awarded a mystery box yet.", { team: base.team });
        var box = buildBox(award);
        if (!box.unlocked) return done("locked", "The mystery box is awarded but not unlocked yet.", { team: base.team, box: box });
        return resolved(p.getSavedState()).then(function (saved) {
          return done("ready", "Round 2 can open for this team.", { team: base.team, box: box, saved: saved || null });
        });
      });
    }).then(null, function (err) { return done("error", (err && err.message) || "The handoff provider failed."); });
  }

  function subscribe(fn) {
    var off = null, r1 = root.ECOArenaRound1;
    if (typeof provider.subscribe === "function") return provider.subscribe(fn);
    if (r1 && typeof r1.subscribe === "function") off = r1.subscribe(fn);
    return typeof off === "function" ? off : function () {};
  }

  /*
   * Compare the Round 1 catalog with a list taken from the organizer's mystery-box guide.
   * guideRows: [{ boxId, factory, resource }]. Returns conflicts; it never "fixes" anything.
   */
  function compareWithGuide(guideRows) {
    var cat = root.ECOArenaRound1 ? root.ECOArenaRound1.getPackages() : [], out = [];
    (guideRows || []).forEach(function (g) {
      var c = cat.filter(function (b) { return b.id === g.boxId; })[0];
      if (!c) { out.push({ boxId: g.boxId, issue: "box missing from Round 1 catalog" }); return; }
      if (c.factory !== g.factory) out.push({ boxId: g.boxId, field: "factory", catalog: c.factory, guide: g.factory });
      if (c.resource !== g.resource) out.push({ boxId: g.boxId, field: "resource", catalog: c.resource, guide: g.resource });
    });
    return out;
  }

  root.ECOArenaRound2Handoff = {
    version: VERSION,
    setProvider: function (p) {
      var missing = checkProvider(p);
      if (missing.length) throw new Error("Provider is missing: " + missing.join(", "));
      provider = p;
    },
    useLocalPrototypeProvider: function () { provider = localProvider; },
    getSource: function () { return provider.source || "unknown"; },
    getSession: getSession,
    subscribe: subscribe,
    saveState: function (state) { return resolved(typeof provider.saveState === "function" ? provider.saveState(state) : false); },
    /* Prototype fallback only. Stage 2 calls this from the Round 1 player page after sign-in. */
    setLocalTeam: function (teamId) { try { root.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ teamId: teamId })); } catch (e) {} },
    clearLocalTeam: function () { try { root.sessionStorage.removeItem(SESSION_KEY); } catch (e) {} },
    getRecipe: function (factory) { return RECIPES[factory] || null; },
    compareWithGuide: compareWithGuide,
    houseRanges: function () { return clone(HOUSE_RANGES); },
    /* Stage 3: check if a factory's required resource input is missing from the box */
    needsInput: function (factory) {
      if (!factory || !RECIPES[factory]) {
        // Draft mapping: known factory → expected resource input (unconfirmed)
        var factoryToResource = {
          "Dairy": "Cow farm",
          "Bakery": "Poultry",
          "Feed mill": "Sheep farm",
          "Sugar factory": "Wheat",
          "Furniture": "Sugarcane",
          "Water purification": "Wood",
          "Textile": "Bamboo",
          "Paper": "Fruits",
          "Jam and juice": "Sunflower",
          "Oil": "Tablet",
          "Hospital": null
        };
        var expected = factoryToResource[factory];
        return expected ? " needs " + expected : null;
      }
      return null; // confirmed recipe means no missing input
    }
  };
})(window);