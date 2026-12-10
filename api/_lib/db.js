"use strict";

const { AsyncLocalStorage } = require("node:async_hooks");
const postgres = require("postgres");

let sql;
const transactionContext = new AsyncLocalStorage();

function getSql() {
  if (!sql) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL must be configured for the Supabase Postgres backend.");
    }
    sql = postgres(databaseUrl, {
      ssl: "require",
      prepare: false,
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10
    });
  }
  return sql;
}

function convertPlaceholders(statement) {
  let converted = "";
  let quote = "";
  let index = 0;

  for (let i = 0; i < statement.length; i += 1) {
    const character = statement[i];
    if (quote) {
      converted += character;
      if (character === quote) {
        if (statement[i + 1] === quote) {
          converted += statement[i + 1];
          i += 1;
        } else {
          quote = "";
        }
      }
    } else if (character === "'" || character === '"') {
      quote = character;
      converted += character;
    } else if (character === "?") {
      index += 1;
      converted += "$" + index;
    } else {
      converted += character;
    }
  }

  return converted;
}

function normalizeRow(row) {
  const normalized = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "bigint") {
      const number = Number(value);
      if (!Number.isSafeInteger(number)) {
        throw new RangeError(`Database integer ${key} exceeds JavaScript's safe integer range.`);
      }
      normalized[key] = number;
    } else {
      normalized[key] = value;
    }
  }
  return normalized;
}

function createDatabaseAdapter(client, context) {
  async function query(statement, params = []) {
    const activeClient = context.getStore() || client();
    const rows = await activeClient.unsafe(convertPlaceholders(statement), params);
    return rows.map(normalizeRow);
  }

  return {
    query,
    async get(statement, ...params) {
      const rows = await query(statement, params);
      return rows[0];
    },
    all(statement, ...params) {
      return query(statement, params);
    },
    async run(statement, ...params) {
      const activeClient = context.getStore() || client();
      const rows = await activeClient.unsafe(convertPlaceholders(statement), params);
      const normalizedRows = rows.map(normalizeRow);
      return {
        changes: Number(rows.count || 0),
        lastInsertRowid: normalizedRows[0] &&
          (normalizedRows[0].id !== undefined ? normalizedRows[0].id : normalizedRows[0].seq)
      };
    },
    prepare(statement) {
      return {
        get: (...params) => this.get(statement, ...params),
        all: (...params) => this.all(statement, ...params),
        run: (...params) => this.run(statement, ...params)
      };
    },
    async transaction(callback) {
      if (context.getStore()) return callback();
      return client().begin((transaction) => context.run(transaction, callback));
    },
    async close() {
      if (!sql) {
        if (typeof client.end === "function") await client.end({ timeout: 5 });
        return;
      }
      const activeSql = sql;
      sql = undefined;
      await activeSql.end({ timeout: 5 });
    }
  };
}

const db = createDatabaseAdapter(getSql, transactionContext);

module.exports = {
  db,
  getSql,
  createDatabaseAdapter,
  convertPlaceholders,
  normalizeRow
};
