(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ECOArenaTraffic = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MAX_SPEED = 0.9;
  var MIN_SEPARATION = 0.2;

  function advance(cars, laneLengths, seconds) {
    var dt = Math.min(0.05, Math.max(0, Number(seconds) || 0));
    if (!dt) return;

    laneLengths.forEach(function (length, lane) {
      if (!Number.isFinite(length) || length <= 0) return;
      var group = cars.filter(function (car) { return car.l === lane; })
        .sort(function (a, b) { return a.s - b.s; });
      if (group.length < 2) {
        group.forEach(function (car) {
          car.v = MAX_SPEED;
          car.s = ((car.s + car.v * dt) % length + length) % length;
        });
        return;
      }

      var speeds = group.map(function () { return MAX_SPEED; });
      for (var pass = 0; pass < group.length; pass += 1) {
        for (var index = group.length - 1; index >= 0; index -= 1) {
          var leader = (index + 1) % group.length;
          var gap = ((group[leader].s - group[index].s) % length + length) % length;
          var safeSpeed = speeds[leader] + (gap - MIN_SEPARATION) / dt;
          speeds[index] = Math.min(speeds[index], Math.max(0, safeSpeed));
        }
      }

      group.forEach(function (car, index) {
        car.v = speeds[index];
        car.s = ((car.s + car.v * dt) % length + length) % length;
      });
    });
  }

  return { advance: advance, minSeparation: MIN_SEPARATION, maxSpeed: MAX_SPEED };
});
