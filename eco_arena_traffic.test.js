"use strict";

const Traffic = require("./eco_arena_traffic.js");

let assertions = 0;
function check(condition, message) {
  if (!condition) throw new Error(message);
  assertions += 1;
}

function assertSpacing(cars, length, message) {
  const laneCars = cars.filter((car) => car.lane === 0).sort((a, b) => a.s - b.s);
  for (let index = 0; index < laneCars.length; index += 1) {
    const current = laneCars[index];
    const next = laneCars[(index + 1) % laneCars.length];
    const gap = ((next.s - current.s) % length + length) % length;
    check(gap + 1e-8 >= Traffic.minSeparation, message + " (gap " + gap + ")");
  }
}

const laneLength = 21;
const cars = [
  { lane: 0, l: 0, s: 0, v: 0.9 },
  { lane: 0, l: 0, s: 0.24, v: 0.1 },
  { lane: 0, l: 0, s: 10, v: 0.9 }
];
for (let frame = 0; frame < 6000; frame += 1) {
  Traffic.advance(cars, [laneLength], 1 / 30);
  assertSpacing(cars, laneLength, "same-lane cars do not overlap");
}

const wrapCars = [
  { lane: 0, l: 0, s: 0.1, v: 0.9 },
  { lane: 0, l: 0, s: 20.86, v: 0.1 }
];
for (let frame = 0; frame < 300; frame += 1) {
  Traffic.advance(wrapCars, [laneLength], 1 / 60);
  assertSpacing(wrapCars, laneLength, "wrap-around cars do not overlap");
}

const separatedLaneCars = [
  { lane: 0, l: 0, s: 2, v: 0.9 },
  { lane: 1, l: 1, s: 2.99, v: 0.1 }
];
Traffic.advance(separatedLaneCars, [laneLength, 3], 1 / 30);
check(separatedLaneCars[0].s !== separatedLaneCars[1].s, "different lanes advance independently");
console.log("PASS", assertions, "traffic assertions");
