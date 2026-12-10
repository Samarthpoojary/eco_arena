/*
 * ECO ARENA - Round 2 handoff interface (Stage 1 of the Round 2 map build)
 *
 * Purpose: give the Round 2 township map ONE place to ask which team is logged in and
 * whether the host has unlocked its map, without knowing where the answer comes from.
 *
 * The served map registers the authenticated backend provider from eco_arena_backend.js
 * before requesting a session. The same-browser localStorage/sessionStorage fallback
 * remains for isolated prototype tests only; it is not an authenticated player session.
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

  function getRecipeForFactory(factory) {
    if (provider && typeof provider.getRecipe === "function") {
      return provider.getRecipe(factory) || null;
    }
    return RECIPES[factory] || null;
  }

  /* Turn a Round 1 award (or backend award) into the Round 2 view of a box. */
  function buildBox(award) {
    if (!award) return null;
    var tiers = (award.houseTiers && award.houseTiers.length ? award.houseTiers : [1, 2, 3, 4, 5]);
    var items = [];
    tiers.forEach(function (t) {
      items.push({ kind: "house", tier: t, label: "House Tier " + t, populationRange: HOUSE_RANGES[t] || null, rangeIsDisplayOnly: true });
    });
    items.push({ kind: "land", label: award.land || "Land 1" });
    items.push({ kind: "factory", label: award.factory, recipe: getRecipeForFactory(award.factory) });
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
   *   { status, source, team, box, mapAccess, saved, message }
   * status: "ready"    team signed in and the host has unlocked its map
   *         "no-team"  nobody is signed in
   *         "no-box"   prototype team has no awarded box
   *         "locked"   host has not unlocked the backend map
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
      var hasMapAccess = typeof p.getMapAccess === "function";
      return resolved(hasMapAccess ? p.getMapAccess() : null).then(function (mapAccess) {
        if (hasMapAccess && (!mapAccess || mapAccess.unlocked !== true)) {
          return done("locked", "The host has not unlocked this team's Round 2 map.", {
            team: base.team,
            mapAccess: mapAccess || { unlocked: false }
          });
        }
        return resolved(p.getAwardedBox()).then(function (award) {
          if (!award && !hasMapAccess) {
            return done("no-box", "This team has not been awarded a mystery box yet.", { team: base.team });
          }
          var box = buildBox(award);
          if (!hasMapAccess && (!box || !box.unlocked)) {
            return done("locked", "The mystery box is awarded but not unlocked yet.", { team: base.team, box: box });
          }
          return resolved(p.getSavedState()).then(function (saved) {
            return resolved(typeof p.getSessionExtras === "function" ? p.getSessionExtras() : null).then(function (extras) {
              var session = {
                team: base.team,
                box: box,
                mapAccess: mapAccess,
                saved: saved || null
              };
              ["points", "crises", "market"].forEach(function (key) {
                if (extras && Object.prototype.hasOwnProperty.call(extras, key)) session[key] = extras[key];
              });
              return done("ready", hasMapAccess ? "The host unlocked this team's Round 2 map." : "Round 2 can open for this team.", session);
            });
          });
        });
      });
    }).then(null, function (err) { return done("error", (err && err.message) || "The handoff provider failed."); });
  }

  function subscribe(fn, onStatus) {
    var off = null, r1 = root.ECOArenaRound1;
    if (typeof provider.subscribe === "function") return provider.subscribe(fn, onStatus);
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
    getRecipe: getRecipeForFactory,
    compareWithGuide: compareWithGuide,
    houseRanges: function () { return clone(HOUSE_RANGES); },
    needsInput: function () { return null; }
  };
})(window);