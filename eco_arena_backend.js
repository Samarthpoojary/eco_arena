/*
 * ECO ARENA — Backend Client & Round 2 Provider
 * Connects all Round 1, Round 2, and Host pages to the persistent SQLite backend
 * with real-time Server-Sent Events (SSE) synchronization.
 */
(function (root) {
  "use strict";

  var cachedCsrfToken = "";
  var cachedSession = null;

  function readCookie(name) {
    try {
      var parts = String(document.cookie || "").split(";");
      for (var i = 0; i < parts.length; i += 1) {
        var idx = parts[i].indexOf("=");
        if (idx === -1) continue;
        var k = parts[i].slice(0, idx).trim();
        if (k === name) return decodeURIComponent(parts[i].slice(idx + 1).trim());
      }
    } catch (_) {}
    return "";
  }

  function getCsrfToken() {
    return readCookie("eco_csrf") || cachedCsrfToken || "";
  }

  function setCsrfToken(token) {
    cachedCsrfToken = token || "";
  }

  function isAvailable() {
    return typeof root.fetch === "function" &&
      root.location &&
      (root.location.protocol === "http:" || root.location.protocol === "https:");
  }

  function request(method, url, body) {
    var upper = String(method || "GET").toUpperCase();
    var headers = { "Accept": "application/json" };
    if (upper !== "GET" && upper !== "HEAD") {
      var csrf = getCsrfToken();
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }
    var opts = {
      method: upper,
      credentials: "same-origin",
      headers: headers
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return root.fetch(url, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error((data && data.error) || ("Request failed (" + res.status + ")"));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function subscribeEvents(onSync, onStatus) {
    if (!isAvailable() || typeof root.EventSource !== "function") {
      return function () {};
    }
    var es = null;
    var closed = false;
    var retryTimer = null;

    function connect() {
      if (closed) return;
      es = new root.EventSource("/api/events");
      es.addEventListener("open", function () {
        if (onStatus) onStatus("connected");
      });
      es.addEventListener("sync", function (ev) {
        var payload = {};
        try { payload = JSON.parse(ev.data || "{}"); } catch (_) {}
        if (onStatus) onStatus("connected");
        if (onSync) onSync(payload);
      });
      es.addEventListener("error", function () {
        if (onStatus) onStatus("reconnecting");
        if (es && es.readyState === 2 && !closed) {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(connect, 1500);
        }
      });
    }

    connect();
    return function () {
      closed = true;
      clearTimeout(retryTimer);
      if (es) es.close();
    };
  }

  function fetchRound2Session() {
    return request("GET", "/api/round2/session").then(function (s) {
      cachedSession = s;
      return s;
    });
  }

  var backend = {
    isAvailable: isAvailable,
    getCsrfToken: getCsrfToken,
    request: request,
    subscribeEvents: subscribeEvents,

    // Auth
    fetchAuthSession: function () {
      return request("GET", "/api/auth/session").then(function (res) {
        if (res && res.csrfToken) setCsrfToken(res.csrfToken);
        else if (res && !res.authenticated) setCsrfToken("");
        return res;
      });
    },
    hostSignIn: function (code) {
      return request("POST", "/api/host/signin", { code: code }).then(function (res) {
        if (res && res.csrfToken) setCsrfToken(res.csrfToken);
        return res;
      });
    },
    hostSignOut: function () {
      return request("POST", "/api/host/signout").then(function (res) {
        setCsrfToken("");
        cachedSession = null;
        return res;
      }, function (err) {
        setCsrfToken("");
        cachedSession = null;
        throw err;
      });
    },

    // Round 1
    fetchRound1State: function () { return request("GET", "/api/round1/state"); },
    setRound1Availability: function (open) { return request("POST", "/api/round1/availability", { open: Boolean(open) }); },
    addTeam: function () { return request("POST", "/api/round1/teams"); },
    cancelNewTeam: function (id) { return request("POST", "/api/round1/teams/" + encodeURIComponent(id) + "/cancel"); },
    deleteTeam: function (id) { return request("DELETE", "/api/round1/teams/" + encodeURIComponent(id)); },
    setTeamTargetCount: function (count) { return request("POST", "/api/round1/target", { count: count }); },
    saveTeamName: function (id, name) { return request("POST", "/api/round1/teams/" + encodeURIComponent(id) + "/name", { name: name }); },
    saveTeamCode: function (id, code) { return request("POST", "/api/round1/teams/" + encodeURIComponent(id) + "/code", { code: code }); },
    setBasePrice: function (boxId, amount) { return request("POST", "/api/round1/boxes/" + boxId + "/base-price", { amount: amount }); },
    showPackage: function (boxId) { return request("POST", "/api/round1/boxes/" + boxId + "/show"); },
    markUnsold: function (boxId) { return request("POST", "/api/round1/boxes/" + boxId + "/unsold"); },
    recordSale: function (boxId, teamId, amount) {
      return request("POST", "/api/round1/boxes/" + boxId + "/sale", { teamId: teamId, amount: amount });
    },
    signIn: function (teamId, code) {
      return request("POST", "/api/round1/signin", { teamId: teamId, code: code }).then(function (res) {
        if (res && res.csrfToken) setCsrfToken(res.csrfToken);
        return res;
      });
    },
    signOut: function () {
      return request("POST", "/api/round1/signout").then(function (res) {
        setCsrfToken("");
        cachedSession = null;
        return res;
      }, function (err) {
        setCsrfToken("");
        cachedSession = null;
        throw err;
      });
    },
    openAwardedBox: function (teamId) {
      return request("POST", "/api/round1/open-box", { teamId: teamId });
    },

    // Round 2
    fetchRound2Session: fetchRound2Session,
    build: function (kind, plotId) { return request("POST", "/api/round2/build", { kind: kind, plotId: plotId }); },
    produce: function () { return request("POST", "/api/round2/produce"); },
    marketList: function (item, qty, price) {
      return request("POST", "/api/round2/market/list", { item: item, qty: qty, price: price });
    },
    marketBuy: function (listingId, qty) {
      return request("POST", "/api/round2/market/buy", { listingId: listingId, qty: qty });
    },
    marketCancel: function (listingId) {
      return request("POST", "/api/round2/market/cancel", { listingId: listingId });
    },
    crisisResolve: function (teamCrisisId, optionIndex) {
      return request("POST", "/api/round2/crisis/resolve", { teamCrisisId: teamCrisisId, optionIndex: optionIndex });
    },
    resetTownship: function () { return request("POST", "/api/round2/reset"); },

    // Host Console
    fetchHostOverview: function () { return request("GET", "/api/host/overview"); },
    triggerCrisis: function (crisisId, teamId) {
      return request("POST", "/api/host/crisis/trigger", { crisisId: crisisId, teamId: teamId || "all" });
    },
    hostResetTeam: function (teamId) {
      return request("POST", "/api/host/reset-team", { teamId: teamId || "all" });
    }
  };

  root.ECOArenaBackend = backend;

  // Register the authenticated Round 2 provider before the map requests its session.
  if (isAvailable() && root.ECOArenaRound2Handoff && typeof root.ECOArenaRound2Handoff.setProvider === "function") {
    root.ECOArenaRound2Handoff.setProvider({
      source: "backend-sqlite",
      getCurrentTeam: function () {
        return fetchRound2Session().then(function (s) { return s.team || null; });
      },
      getAwardedBox: function () {
        var p = cachedSession ? Promise.resolve(cachedSession) : fetchRound2Session();
        return p.then(function (s) { return s.box || null; });
      },
      getSavedState: function () {
        var p = cachedSession ? Promise.resolve(cachedSession) : fetchRound2Session();
        return p.then(function (s) { return s.saved || null; });
      },
      getRecipe: function (factory) {
        return root.ECOArenaEngine ? root.ECOArenaEngine.getRecipe(factory) : null;
      },
      subscribe: function (fn, onStatus) {
        return subscribeEvents(function (ev) {
          fn(ev);
        }, onStatus);
      }
    });
  }
})(window);
