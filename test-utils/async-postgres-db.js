"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { createDatabaseAdapter } = require("../api/_lib/db.js");

function createTestDatabase() {
  const postgres = new PGlite();
  const schemaFile = path.join(__dirname, "..", "supabase", "schema.sql");
  const schemaSource = fs.readFileSync(schemaFile, "utf8");
  const policySetup = schemaSource.indexOf("ALTER TABLE public.public_state ENABLE ROW LEVEL SECURITY;");
  if (policySetup < 0) throw new Error("Could not locate the RLS section in supabase/schema.sql.");
  const ready = postgres.exec(schemaSource.slice(0, policySetup));
  let queryTail = Promise.resolve();

  async function serializedQuery(connection, statement, params) {
    const previous = queryTail;
    let release;
    queryTail = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await connection.query(statement, params);
    } finally {
      release();
    }
  }

  function makeClient(connection) {
    return {
      async unsafe(statement, params = []) {
        await ready;
        const result = await serializedQuery(connection, statement, params);
        const rows = result.rows.map((row) => row);
        rows.count = Number(result.affectedRows || rows.length);
        return rows;
      },
      begin(callback) {
        return connection.transaction(async (transaction) => callback(makeClient(transaction)));
      }
    };
  }

  const client = () => makeClient(postgres);
  client.end = () => postgres.close();
  const database = createDatabaseAdapter(client, new (require("node:async_hooks").AsyncLocalStorage)());
  database.ready = ready;
  return database;
}

module.exports = { createTestDatabase };
