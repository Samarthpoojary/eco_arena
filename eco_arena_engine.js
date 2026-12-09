/*
 * ECO ARENA — Shared Gameplay Engine (Node + Browser)
 * Shared box catalog, build validation, and display-only population ranges.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ECOArenaEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var CURRENCY = "GC";
  var FACTORY_COST = 45;
  var SOURCE_COST = 25;

  var HOUSE_TIERS = [
    { tier: 1, key: "h0", name: "House Tier 1", range: "2-5", minPop: 2, maxPop: 5, cost: 10 },
    { tier: 2, key: "h1", name: "House Tier 2", range: "5-15", minPop: 5, maxPop: 15, cost: 20 },
    { tier: 3, key: "h2", name: "House Tier 3", range: "15-40", minPop: 15, maxPop: 40, cost: 35 },
    { tier: 4, key: "h3", name: "House Tier 4", range: "50-150", minPop: 50, maxPop: 150, cost: 55 },
    { tier: 5, key: "h4", name: "House Tier 5", range: "150-300", minPop: 150, maxPop: 300, cost: 80 }
  ];

  var BOXES = [
    ["Dairy", "Bamboo"],
    ["Bakery", "Sugarcane"],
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
      houses: HOUSE_TIERS.map(function (h) { return { tier: h.tier, range: h.range }; }),
      factory: contents[0],
      resource: contents[1]
    };
  });

  // Empty by default until organizers confirm factory recipes, inputs, outputs, and rates.
  var RECIPES = {};

  // Configurable crisis event metadata only (no invented penalties, drains, or costs).
  var CRISES = {};

  var MANUFACTURED_ITEMS = Object.keys(RECIPES).reduce(function (set, k) {
    RECIPES[k].outputs.forEach(function (o) { set[o.item] = true; });
    return set;
  }, {});

  // Map grid rules (shared with eco_arena.html for server-side build validation)
  var SPECIAL_PLOTS = {
    beach: ["-1,2", "-1,5", "8,3", "8,6", "2,-1", "5,8"],
    shallow: ["-2,3", "9,4", "4,-2", "6,9"],
    elig: { beach: ["h0", "h1", "h2", "s"], shallow: ["h0", "s"] }
  };

  function isRoad(x, y) {
    return ((x === 1 || x === 6) && y >= 1 && y <= 6) || ((y === 1 || y === 6) && x >= 1 && x <= 6);
  }

  function tileFeature(x, y) {
    if (isRoad(x, y)) return "road";
    if ((x >= 4 && x <= 5 && y >= 4 && y <= 5 && !(x === 4 && y === 5)) || (x === 0 && y >= 6) || (x === 1 && y === 7)) {
      return "water";
    }
    return null;
  }

  function tileKind(x, y) {
    return (x < -1 || x > 8 || y < -1 || y > 8) ? "sea" : (x < 0 || x > 7 || y < 0 || y > 7) ? "beach" : "land";
  }

  function getBuildOptionsForBox(box) {
    var tiers = (box && box.houseTiers && box.houseTiers.length) ? box.houseTiers : [1, 2, 3, 4, 5];
    var list = HOUSE_TIERS.filter(function (h) {
      return tiers.indexOf(h.tier) !== -1;
    }).map(function (h) {
      return { k: h.key, n: h.name, gc: h.cost, pop: h.range };
    });
    if (box && box.factory) {
      list.push({
        k: "f",
        n: box.factory + (box.factory === "Hospital" ? " (facility)" : " factory"),
        gc: FACTORY_COST
      });
    }
    if (box && box.resource) {
      list.push({ k: "s", n: box.resource + " resource", gc: SOURCE_COST });
    }
    return list;
  }

  function validateBuild(township, kind, plotId) {
    if (!township || !township.box) return "Township not initialized";
    var opts = getBuildOptionsForBox(township.box);
    var opt = opts.filter(function (o) { return o.k === kind; })[0];
    if (!opt) return "Not in this team's box";
    var m = /^(-?\d+),(-?\d+)$/.exec(String(plotId || ""));
    if (!m) return "Invalid plot";
    var x = Number(m[1]), y = Number(m[2]);
    if (x < -2 || y < -2 || x > 9 || y > 9) return "Plot out of bounds";
    var tk = tileKind(x, y);
    if (tk === "land") {
      if (tileFeature(x, y)) return "Roads and water can't be built on";
    } else {
      var isBeach = tk === "beach";
      var allowedPlots = isBeach ? SPECIAL_PLOTS.beach : SPECIAL_PLOTS.shallow;
      if (allowedPlots.indexOf(plotId) === -1) {
        return isBeach ? "Only marked beach plots are buildable" : "Open shallow water";
      }
      var allowedKinds = isBeach ? SPECIAL_PLOTS.elig.beach : SPECIAL_PLOTS.elig.shallow;
      if (allowedKinds.indexOf(kind) === -1) {
        return "Not allowed on " + (isBeach ? "beach" : "shallow-water") + " plots";
      }
    }
    var buildings = township.buildings || {};
    if (buildings[plotId]) return "That plot is taken";
    var builtKinds = Object.keys(buildings).map(function (p) { return buildings[p]; });
    if (builtKinds.indexOf(kind) !== -1) return "The box holds only one of this building";
    if (township.gc < opt.gc) return "Not enough GC";
    return null;
  }

  // Display-only house population range; no invented scoring or occupancy formulas.
  function computePopulationAndScore(township) {
    var buildings = (township && township.buildings) || {};
    var builtValues = Object.keys(buildings).map(function (k) { return buildings[k]; });
    var minRange = 0;
    var maxRange = 0;
    builtValues.forEach(function (k) {
      var tier = HOUSE_TIERS.filter(function (h) { return h.key === k; })[0];
      if (tier) {
        minRange += tier.minPop;
        maxRange += tier.maxPop;
      }
    });
    return {
      minRange: minRange,
      maxRange: maxRange,
      rangeText: minRange + "\u2013" + maxRange,
      currentPopulation: null,
      score: null,
      crisisPenalty: 0
    };
  }

  return {
    CURRENCY: CURRENCY,
    FACTORY_COST: FACTORY_COST,
    SOURCE_COST: SOURCE_COST,
    HOUSE_TIERS: HOUSE_TIERS,
    BOXES: BOXES,
    RECIPES: RECIPES,
    CRISES: CRISES,
    getRecipe: function (factory) { return RECIPES[factory] || null; },
    getBuildOptionsForBox: getBuildOptionsForBox,
    validateBuild: validateBuild,
    computePopulationAndScore: computePopulationAndScore
  };
});
