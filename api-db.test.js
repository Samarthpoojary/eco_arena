"use strict";

const assert = require("node:assert/strict");
const { AsyncLocalStorage } = require("node:async_hooks");
const { convertPlaceholders, createDatabaseAdapter, normalizeRow } = require("./api/_lib/db.js");

assert.equal(
  convertPlaceholders("SELECT '?' AS literal, \"?\" AS quoted, value FROM sample WHERE id = ? AND note = '?'"),
  "SELECT '?' AS literal, \"?\" AS quoted, value FROM sample WHERE id = $1 AND note = '?'"
);
assert.deepEqual(normalizeRow({ id: 12n }), { id: 12 });
assert.throws(() => normalizeRow({ id: BigInt(Number.MAX_SAFE_INTEGER) + 1n }), RangeError);

async function run() {
  const calls = [];
  function makeClient(name) {
    return {
      async unsafe(statement, params) {
        calls.push({ name, statement, params });
        const rows = statement.includes("RETURNING id") ? [{ id: 27 }] : [{ value: 3 }];
        rows.count = 1;
        return rows;
      }
    };
  }
  const transactionClient = makeClient("transaction");
  const rootClient = makeClient("root");
  rootClient.begin = (callback) => callback(transactionClient);
  const database = createDatabaseAdapter(() => rootClient, new AsyncLocalStorage());

  assert.deepEqual(await database.prepare("SELECT * FROM sample WHERE id = ?").get("row-1"), { value: 3 });
  const inserted = await database.prepare("INSERT INTO sample DEFAULT VALUES RETURNING id").run();
  assert.equal(inserted.changes, 1);
  assert.equal(inserted.lastInsertRowid, 27);

  await database.transaction(async () => {
    await database.run("UPDATE sample SET value = ?", 4);
    await database.transaction(async () => {
      await database.run("UPDATE sample SET value = ?", 5);
    });
  });

  assert.deepEqual(calls.map((call) => call.name), ["root", "root", "transaction", "transaction"]);
  assert.equal(calls[0].statement, "SELECT * FROM sample WHERE id = $1");
  assert.deepEqual(calls[0].params, ["row-1"]);
  console.log("PASS async Postgres adapter assertions");
}

run().catch((error) => {
  console.error("FAIL:", error);
  process.exitCode = 1;
});
