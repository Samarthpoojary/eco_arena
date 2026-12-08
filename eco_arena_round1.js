(function (root) {
  "use strict";

  var STORAGE_KEY = "ecoArena.round1.auction.state.v2";
  var LEGACY_STORAGE_KEY = "ecoArena.round1.auction.state.v1";
  var LEGACY_BOX_COUNT = 20;
  var CHANGE_EVENT = "eco-arena-round1-change";
  var DEFAULT_TEAM_TARGET = 20;
  var CURRENCY = "GC";
  var HOUSES = [
    { tier: 1, range: "2-5" },
    { tier: 2, range: "5-15" },
    { tier: 3, range: "15-40" },
    { tier: 4, range: "50-150" },
    { tier: 5, range: "150-300" }
  ];
  var BOXES = [
    ["Dairy", "Bamboo"],
    ["Bakery", "Sugarcane"],
    // Organizer correction: Box 3 uses Fruits and duplicates Box 21.
    ["Feed mill", "Fruits"],
    ["Sugar factory", "Wheat"],
    ["Furniture", "Cotton"],
    ["Textile", "Wood"],
    ["Paper", "Cotton"],
    ["Jam and juice", "Wheat"],
    ["Oil", "Cotton"],
    ["Dairy", "Wood"],
    ["Bakery", "Fruits"],
    ["Feed mill", "Bamboo"],
    ["Sugar factory", "Bamboo"],
    ["Furniture", "Bamboo"],
    ["Textile", "Groundnut"],
    ["Paper", "Wood"],
    ["Jam and juice", "Bamboo"],
    ["Oil", "Bamboo"],
    ["Dairy", "Fruits"],
    ["Bakery", "Cotton"],
    ["Feed mill", "Fruits"],
    ["Sugar factory", "Wood"],
    ["Furniture", "Fruits"],
    ["Textile", "Fruits"],
    ["Paper", "Fruits"],
    ["Jam and juice", "Wood"],
    ["Oil", "Sugarcane"],
    ["Dairy", "Cotton"],
    ["Dairy", "Sheep farm"],
    ["Oil", "Fruits"]
  ].map(function (contents, index) {
    return {
      id: index + 1,
      land: "Land 1",
      houses: HOUSES,
      factory: contents[0],
      resource: contents[1]
    };
  });

  function fail(message) {
    throw new Error(message);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function teamId(number) {
    return "team-" + String(number).padStart(2, "0");
  }

  function freshState() {
    var boxes = [];
    var index;

    for (index = 1; index <= BOXES.length; index += 1) {
      boxes.push({
        id: index,
        status: "available",
        basePrice: null,
        award: null
      });
    }

    return {
      version: 2,
      revision: 0,
      updatedAt: null,
      teams: [],
      nextTeamNumber: 1,
      teamTargetCount: DEFAULT_TEAM_TARGET,
      boxes: boxes,
      currentBoxId: null,
      history: []
    };
  }

  function storageError(action, error) {
    var message =
      "Round 1 local storage could not " +
      action +
      ". Open both Round 1 pages from the same origin with browser storage enabled.";
    if (error && error.message) {
      message += " " + error.message;
    }
    return new Error(message);
  }

  function dispatchChange() {
    if (!root || typeof root.dispatchEvent !== "function") return;
    var event;
    if (typeof root.CustomEvent === "function") {
      event = new root.CustomEvent(CHANGE_EVENT);
    } else if (root.document && root.document.createEvent) {
      event = root.document.createEvent("Event");
      event.initEvent(CHANGE_EVENT, false, false);
    }
    if (event) root.dispatchEvent(event);
  }

  function persist(state) {
    try {
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      throw storageError("save data", error);
    }
    dispatchChange();
  }

  function validateState(state) {
    var index;
    var statuses = ["available", "shown", "unsold", "sold"];
    var teamIds = Object.create(null);
    var teamCodes = Object.create(null);
    var maximumTeamNumber = 0;

    if (
      !state ||
      state.version !== 2 ||
      !Array.isArray(state.teams) ||
      !Number.isSafeInteger(state.nextTeamNumber) ||
      state.nextTeamNumber < 1 ||
      !Number.isSafeInteger(state.teamTargetCount) ||
      state.teamTargetCount < 1 ||
      !Array.isArray(state.boxes) ||
      state.boxes.length !== BOXES.length ||
      !Array.isArray(state.history) ||
      !(state.currentBoxId === null || (Number.isInteger(state.currentBoxId) && state.currentBoxId >= 1 && state.currentBoxId <= BOXES.length))
    ) {
      fail("Saved Round 1 data is invalid or from an unsupported version. Do not clear it automatically.");
    }

    for (index = 0; index < state.teams.length; index += 1) {
      var team = state.teams[index];
      var match = team && /^team-(\d+)$/.exec(team.id);
      if (!team || !match || team.id !== teamId(Number(match[1])) ||
          typeof team.name !== "string" || typeof team.code !== "string" ||
          teamIds[team.id]) {
        fail("Saved Round 1 team data is invalid. Do not clear it automatically.");
      }
      var teamNumber = Number(match[1]);
      if (!Number.isSafeInteger(teamNumber) || teamNumber < 1) {
        fail("Saved Round 1 team numbering is invalid. Do not clear the data automatically.");
      }
      teamIds[team.id] = true;
      maximumTeamNumber = Math.max(maximumTeamNumber, teamNumber);
      if (team.code) {
        var normalizedCode = normalizeCode(team.code);
        if (teamCodes[normalizedCode]) {
          fail("Saved Round 1 team codes are duplicated. Do not clear the data automatically.");
        }
        teamCodes[normalizedCode] = true;
      }
    }

    if (state.nextTeamNumber <= maximumTeamNumber) {
      fail("Saved Round 1 team numbering is invalid. Do not clear the data automatically.");
    }

    for (index = 0; index < BOXES.length; index += 1) {
      var box = state.boxes[index];
      if (
        !box ||
        box.id !== index + 1 ||
        statuses.indexOf(box.status) === -1 ||
        !(box.basePrice === null || (Number.isSafeInteger(box.basePrice) && box.basePrice >= 0)) ||
        !(box.award === null || typeof box.award === "object")
      ) {
        fail("Saved Round 1 package data is invalid. Do not clear it automatically.");
      }
    }
  }

  function migrateState(state) {
    if (!state || (state.version !== 1 && state.version !== 2)) return state;
    if (state.version === 1) {
      if (
        !Array.isArray(state.teams) ||
        state.teams.length !== DEFAULT_TEAM_TARGET ||
        !Array.isArray(state.boxes) ||
        state.boxes.length !== LEGACY_BOX_COUNT
      ) {
        fail("Saved Round 1 data is invalid or from an unsupported version. Do not clear it automatically.");
      }

      state.teams.forEach(function (team, index) {
        if (
          !team ||
          team.id !== teamId(index + 1) ||
          typeof team.name !== "string" ||
          typeof team.code !== "string"
        ) {
          fail("Saved Round 1 team data is invalid. Do not clear it automatically.");
        }
      });

      state.teams = state.teams.filter(function (team) {
        return team.name.trim() || team.code || state.boxes.some(function (box) {
          return box && box.award && box.award.teamId === team.id;
        });
      });
      state.version = 2;
      state.nextTeamNumber = state.teams.reduce(function (nextNumber, team) {
        return Math.max(nextNumber, Number(team.id.slice(5)) + 1);
      }, 1);
      state.teamTargetCount = DEFAULT_TEAM_TARGET;
    }

    if (Array.isArray(state.boxes) && state.boxes.length === LEGACY_BOX_COUNT) {
      for (var index = LEGACY_BOX_COUNT + 1; index <= BOXES.length; index += 1) {
        state.boxes.push({
          id: index,
          status: "available",
          basePrice: null,
          award: null
        });
      }
    }
    return state;
  }

  function readStoredState() {
    var raw;
    var readLegacyKey = false;
    try {
      raw = root.localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        raw = root.localStorage.getItem(LEGACY_STORAGE_KEY);
        readLegacyKey = raw !== null;
      }
    } catch (error) {
      throw storageError("read data", error);
    }

    if (raw === null) {
      var initial = freshState();
      persist(initial);
      return initial;
    }

    var state;
    try {
      state = JSON.parse(raw);
    } catch (error) {
      fail("Saved Round 1 data is not valid JSON. Do not clear it automatically.");
    }
    var wasMigrated =
      readLegacyKey ||
      (state && state.version === 1) ||
      (state && Array.isArray(state.boxes) && state.boxes.length === LEGACY_BOX_COUNT);
    state = migrateState(state);
    validateState(state);
    if (wasMigrated) {
      persist(state);
      if (readLegacyKey) {
        try {
          root.localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch (error) {
          throw storageError("finish migrating the old data", error);
        }
      }
    }
    return state;
  }

  function publicRead() {
    return clone(readStoredState());
  }

  function boxState(state, id) {
    if (!Number.isInteger(id) || id < 1 || id > BOXES.length) {
      fail("Choose a valid package number from 1 to " + BOXES.length + ".");
    }
    return state.boxes[id - 1];
  }

  function teamState(state, id) {
    var team = state.teams.filter(function (candidate) {
      return candidate.id === id;
    })[0];
    if (!team) fail("Choose a valid team from the roster.");
    return team;
  }

  function addEvent(state, event) {
    state.history.unshift(event);
  }

  function changeState(mutator) {
    var state = readStoredState();
    var timestamp = Date.now();
    mutator(state, timestamp);
    state.revision += 1;
    state.updatedAt = timestamp;
    persist(state);
    return clone(state);
  }

  function validateAmount(amount, label) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      fail(label + " must be a non-negative whole number of GC.");
    }
  }

  function normalizeCode(code) {
    return String(code || "").trim().toUpperCase();
  }

  function addTeam() {
    return changeState(function (state) {
      if (!Number.isSafeInteger(state.nextTeamNumber + 1)) {
        fail("No further team identifiers can be created in this browser.");
      }
      var id = teamId(state.nextTeamNumber);
      state.teams.push({ id: id, name: "", code: "" });
      state.nextTeamNumber += 1;
    });
  }

  function cancelNewTeam(id) {
    return changeState(function (state) {
      var team = teamState(state, id);
      if (team.name.trim() || team.code || state.boxes.some(function (box) {
        return box.award && box.award.teamId === id;
      })) {
        fail("Only a new, unsaved team row can be cancelled.");
      }
      state.teams = state.teams.filter(function (candidate) {
        return candidate.id !== id;
      });
    });
  }

  function deleteTeam(id) {
    return changeState(function (state) {
      teamState(state, id);
      if (state.boxes.some(function (box) {
        return box.award && box.award.teamId === id;
      })) {
        fail("A team with an awarded box cannot be deleted.");
      }
      state.teams = state.teams.filter(function (team) {
        return team.id !== id;
      });
    });
  }

  function setTeamTargetCount(count) {
    if (!Number.isSafeInteger(count) || count < 1) {
      fail("The expected team count must be a positive whole number.");
    }
    return changeState(function (state) {
      state.teamTargetCount = count;
    });
  }

  function saveTeamName(id, name) {
    var cleanName = String(name || "").trim();
    if (!cleanName) fail("Team name cannot be blank.");
    if (cleanName.length > 80) fail("Team names must be 80 characters or fewer.");
    return changeState(function (state) {
      teamState(state, id).name = cleanName;
    });
  }

  function saveTeamCode(id, code) {
    var cleanCode = normalizeCode(code);
    if (!/^ECO-[A-HJ-NP-Z2-9]{6}$/.test(cleanCode)) {
      fail("Team code must use the generated ECO-XXXXXX format.");
    }
    return changeState(function (state) {
      var team = teamState(state, id);
      if (!team.name.trim()) fail("Save a team name before issuing its code.");
      if (
        state.teams.some(function (candidate) {
          return candidate.id !== id && normalizeCode(candidate.code) === cleanCode;
        })
      ) {
        fail("That team code is already assigned. Generate a new code.");
      }
      team.code = cleanCode;
    });
  }

  function setBasePrice(id, amount) {
    validateAmount(amount, "Base price");
    return changeState(function (state, timestamp) {
      var box = boxState(state, id);
      if (box.status === "sold") fail("A sold package cannot be repriced.");
      if (box.status === "shown") {
        fail("The displayed package cannot be repriced. Mark it unsold first if the price must change.");
      }
      box.basePrice = amount;
      addEvent(state, {
        type: "base-price-set",
        at: timestamp,
        boxId: id,
        amount: amount,
        currency: CURRENCY
      });
    });
  }

  function showPackage(id) {
    return changeState(function (state, timestamp) {
      var box = boxState(state, id);
      if (box.status === "sold") fail("A sold package cannot be shown again.");
      if (box.basePrice === null) fail("Set and save a base price before showing this package.");
      if (
        state.currentBoxId !== null &&
        state.currentBoxId !== id &&
        boxState(state, state.currentBoxId).status === "shown"
      ) {
        fail("Record the current package as sold or unsold before showing another package.");
      }
      box.status = "shown";
      state.currentBoxId = id;
      addEvent(state, { type: "package-shown", at: timestamp, boxId: id });
    });
  }

  function markUnsold(id) {
    return changeState(function (state, timestamp) {
      var box = boxState(state, id);
      if (state.currentBoxId !== id || box.status !== "shown") {
        fail("Only the currently displayed package can be marked unsold.");
      }
      box.status = "unsold";
      addEvent(state, { type: "package-unsold", at: timestamp, boxId: id });
    });
  }

  function recordSale(boxId, teamIdValue, amount) {
    validateAmount(amount, "Final sale amount");
    return changeState(function (state, timestamp) {
      var box = boxState(state, boxId);
      var team = teamState(state, teamIdValue);
      if (state.currentBoxId !== boxId || box.status !== "shown") {
        fail("Only the currently displayed package can be awarded.");
      }
      if (box.award || box.status === "sold") fail("This package has already been awarded.");
      if (!team.name.trim() || !team.code) {
        fail("The winning team needs a saved name and an issued team code.");
      }
      if (
        state.boxes.some(function (candidate) {
          return candidate.award && candidate.award.teamId === teamIdValue;
        })
      ) {
        fail("This prototype allows one awarded box per team. Choose an eligible team.");
      }

      var packageData = BOXES[boxId - 1];
      box.status = "sold";
      box.award = {
        teamId: teamIdValue,
        boxId: boxId,
        land: packageData.land,
        houseTiers: [1, 2, 3, 4, 5],
        factory: packageData.factory,
        resource: packageData.resource,
        saleAmount: amount,
        currency: CURRENCY,
        awardedAt: new Date(timestamp).toISOString(),
        opened: false,
        openedAt: null
      };
      addEvent(state, {
        type: "sale-recorded",
        at: timestamp,
        boxId: boxId,
        teamId: teamIdValue,
        amount: amount,
        currency: CURRENCY
      });
    });
  }

  function openAwardedBox(teamIdValue) {
    return changeState(function (state, timestamp) {
      var awardedBox = state.boxes.filter(function (box) {
        return box.award && box.award.teamId === teamIdValue;
      })[0];
      if (!awardedBox) fail("No awarded package is recorded for this team yet.");
      if (awardedBox.award.opened) fail("This awarded package has already been opened.");
      awardedBox.award.opened = true;
      awardedBox.award.openedAt = new Date(timestamp).toISOString();
      addEvent(state, {
        type: "box-opened",
        at: timestamp,
        boxId: awardedBox.id,
        teamId: teamIdValue
      });
    });
  }

  function subscribe(listener) {
    function refresh() {
      try {
        listener(publicRead(), null);
      } catch (error) {
        listener(null, error);
      }
    }
    function onStorage(event) {
      if (event.key === STORAGE_KEY) refresh();
    }
    root.addEventListener("storage", onStorage);
    root.addEventListener(CHANGE_EVENT, refresh);
    return function () {
      root.removeEventListener("storage", onStorage);
      root.removeEventListener(CHANGE_EVENT, refresh);
    };
  }

  root.ECOArenaRound1 = {
    storageKey: STORAGE_KEY,
    defaultTeamTarget: DEFAULT_TEAM_TARGET,
    currency: CURRENCY,
    getHouseTiers: function () {
      return clone(HOUSES);
    },
    getPackages: function () {
      return clone(BOXES);
    },
    read: publicRead,
    subscribe: subscribe,
    findTeamByCode: function (state, code) {
      var normalized = normalizeCode(code);
      return clone(
        state.teams.filter(function (team) {
          return team.code && normalizeCode(team.code) === normalized && team.name.trim();
        })[0] || null
      );
    },
    findAwardForTeam: function (state, id) {
      return clone(
        state.boxes.filter(function (box) {
          return box.award && box.award.teamId === id;
        })[0] || null
      );
    },
    saveTeamName: saveTeamName,
    saveTeamCode: saveTeamCode,
    addTeam: addTeam,
    cancelNewTeam: cancelNewTeam,
    deleteTeam: deleteTeam,
    setTeamTargetCount: setTeamTargetCount,
    setBasePrice: setBasePrice,
    showPackage: showPackage,
    markUnsold: markUnsold,
    recordSale: recordSale,
    openAwardedBox: openAwardedBox
  };
})(window);
