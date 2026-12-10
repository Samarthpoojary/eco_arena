"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const postgres = require("postgres");

const tables = [
  { name: "round1_meta", keys: ["id"], required: ["id"] },
  { name: "teams", keys: ["id"], required: ["id", "team_number", "name"] },
  { name: "round1_boxes", keys: ["id"], required: ["id", "status"] },
  { name: "round1_history", keys: ["seq"], required: ["seq", "event_json"] },
  { name: "sessions", keys: ["token"], required: ["token", "team_id", "created_at"] },
  { name: "townships", keys: ["team_id"], required: ["team_id", "box_id"] },
  { name: "market_listings", keys: ["id"], required: ["id", "seller_team_id"] },
  { name: "team_crises", keys: ["id"], required: ["id", "team_id"] },
  { name: "round2_access", keys: ["team_id"], required: ["team_id"] },
  { name: "crisis_definitions", keys: ["id"], required: ["id", "options_json"] },
  { name: "crisis_instances", keys: ["id"], required: ["id", "crisis_id"] },
  { name: "crisis_targets", keys: ["instance_id", "team_id"], required: ["instance_id", "team_id"] },
  { name: "crisis_responses", keys: ["instance_id", "team_id"], required: ["instance_id", "team_id"] },
  { name: "activity_points", keys: ["id"], required: ["id", "team_id"] },
  { name: "round2_events", keys: ["seq"], required: ["seq", "message"] }
];

const identitySequences = [
  ["round1_history", "seq"],
  ["market_listings", "id"],
  ["team_crises", "id"],
  ["crisis_instances", "id"],
  ["activity_points", "id"],
  ["round2_events", "seq"]
];

function quoteIdentifier(identifier) {
  return '"' + String(identifier).replace(/"/g, '""') + '"';
}

function inspectSource(source) {
  const existingTables = new Set(
    source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
  );
  const sourceData = [];

  for (const table of tables) {
    if (!existingTables.has(table.name)) continue;
    const availableColumns = new Set(
      source.prepare(`PRAGMA table_info(${quoteIdentifier(table.name)})`).all().map((column) => column.name)
    );
    const columns = [...availableColumns].filter((column) =>
      table.required.includes(column) ||
      ["revision", "updated_at", "next_team_number", "team_target_count", "current_box_id", "round1_open",
        "name", "code", "base_price", "team_id", "land", "factory", "resource", "sale_amount", "currency",
        "awarded_at", "opened", "opened_at", "event_json", "role", "csrf_token", "created_at", "box_id",
        "gc", "inventory_json", "buildings_json", "last_production_json", "history_json", "seller_team_id",
        "item", "qty", "price", "status", "triggered_at", "resolved", "resolved_at", "resolution_note",
        "unlocked", "title", "description", "options_json", "crisis_id", "deadline_at", "closed_at",
        "revealed_at", "instance_id", "option_id", "gc_spent", "hidden_score", "selected_at", "category",
        "label", "points", "note", "entered_at", "message"].includes(column)
    );
    const missingRequired = table.required.filter((column) => !availableColumns.has(column));
    if (missingRequired.length > 0) {
      throw new Error(`SQLite table ${table.name} is missing required columns: ${missingRequired.join(", ")}.`);
    }
    const rows = source.prepare(
      `SELECT ${columns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(table.name)}`
    ).all();
    if (table.name === "sessions") {
      const unsafeSessions = rows.some((row) =>
        !/^[a-f0-9]{64}$/i.test(String(row.token)) ||
        !String(row.csrf_token || "").trim() ||
        !String(row.role || "").trim()
      );
      if (unsafeSessions) {
        throw new Error("The sessions table contains plaintext tokens or incomplete CSRF/role data; migrate game data without sessions and require users to sign in again.");
      }
    }
    sourceData.push({ ...table, columns, rows });
  }
  return sourceData;
}

async function copyRows(sql, sourceData) {
  await sql.begin(async (transaction) => {
    const metaRows = await transaction.unsafe(
      "SELECT revision, updated_at, next_team_number, team_target_count, current_box_id, round1_open FROM public.round1_meta WHERE id = 1 FOR UPDATE"
    );
    const meta = metaRows[0];
    if (
      !meta ||
      Number(meta.revision) !== 0 ||
      meta.updated_at !== null ||
      Number(meta.next_team_number) !== 1 ||
      Number(meta.team_target_count) !== 20 ||
      meta.current_box_id !== null ||
      Number(meta.round1_open) !== 0
    ) {
      throw new Error("Supabase already has Round 1 data; no rows were changed. Use a fresh schema or reconcile the target manually.");
    }

    const boxes = await transaction.unsafe(
      "SELECT id, status, base_price, team_id, land, factory, resource, sale_amount, currency, awarded_at, opened, opened_at FROM public.round1_boxes ORDER BY id FOR UPDATE"
    );
    const boxesAreSeeded = boxes.length === 30 && boxes.every((box, index) =>
      Number(box.id) === index + 1 &&
      box.status === "available" &&
      box.base_price === null &&
      box.team_id === null &&
      box.land === null &&
      box.factory === null &&
      box.resource === null &&
      box.sale_amount === null &&
      box.currency === null &&
      box.awarded_at === null &&
      Number(box.opened) === 0 &&
      box.opened_at === null
    );
    if (!boxesAreSeeded) {
      throw new Error("Supabase box data is not in its schema-seeded state; no rows were changed.");
    }

    for (const table of tables) {
      if (table.name === "round1_meta" || table.name === "round1_boxes") continue;
      const countRows = await transaction.unsafe(
        `SELECT count(*)::int AS count FROM public.${quoteIdentifier(table.name)}`
      );
      if (Number(countRows[0].count) > 0) {
        throw new Error(`Supabase table ${table.name} already contains data; no rows were changed.`);
      }
    }

    const publicStateRows = await transaction.unsafe(
      "SELECT snapshot, updated_at FROM public.public_state WHERE id = 1 FOR UPDATE"
    );
    const publicState = publicStateRows[0];
    if (
      !publicState ||
      Number(publicState.updated_at) !== 0 ||
      publicState.snapshot.round1Open !== false ||
      publicState.snapshot.currentBoxId !== null ||
      publicState.snapshot.boxes.length !== 0 ||
      publicState.snapshot.teams.length !== 0
    ) {
      throw new Error("Supabase public_state is not in its schema-seeded state; no rows were changed.");
    }

    for (const table of sourceData) {
      if (table.rows.length === 0) continue;
      const insertColumns = table.columns.map(quoteIdentifier).join(", ");
      const conflictKeys = table.keys.map(quoteIdentifier).join(", ");
      const updates = table.columns.filter((column) => !table.keys.includes(column));
      const canReplaceSchemaSeed = table.name === "round1_meta" || table.name === "round1_boxes";
      const conflictAction = canReplaceSchemaSeed && updates.length > 0
        ? `DO UPDATE SET ${updates.map((column) => `${quoteIdentifier(column)} = EXCLUDED.${quoteIdentifier(column)}`).join(", ")}`
        : "DO NOTHING";
      for (const row of table.rows) {
        const values = table.columns.map((column) => row[column]);
        const placeholders = values.map((_, index) => `$${index + 1}`).join(", ");
        await transaction.unsafe(
          `INSERT INTO public.${quoteIdentifier(table.name)} (${insertColumns}) VALUES (${placeholders}) ON CONFLICT (${conflictKeys}) ${conflictAction}`,
          values
        );
      }
    }
    for (const [table, column] of identitySequences) {
      await transaction.unsafe(
        `SELECT setval(pg_get_serial_sequence('public.${table}', '${column}'), COALESCE(MAX(${quoteIdentifier(column)}), 1), COUNT(*) > 0) FROM public.${quoteIdentifier(table)}`
      );
    }
  });
}

async function main() {
  const sourcePathValue = process.argv[2];
  if (!sourcePathValue || sourcePathValue.startsWith("--")) {
    throw new Error("Usage: node scripts/migrate-sqlite-to-supabase.js <sqlite-file> --confirm-private-data-transfer");
  }
  const sourcePath = path.resolve(sourcePathValue);
  if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
    throw new Error("The SQLite source path must point to an existing database file.");
  }

  const source = new DatabaseSync(sourcePath, { readOnly: true });
  let sql;
  try {
    const sourceData = inspectSource(source);
    for (const table of sourceData) {
      console.log(`${table.name}: ${table.rows.length} row(s)`);
    }
    if (!process.argv.includes("--confirm-private-data-transfer")) {
      console.log("No data copied. Re-run with --confirm-private-data-transfer only after confirming the records should be transferred.");
      return;
    }
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL must be configured before copying data.");
    }

    sql = postgres(process.env.DATABASE_URL, {
      ssl: "require",
      prepare: false,
      max: 1,
      connect_timeout: 10
    });
    const schema = await sql`SELECT to_regclass('public.round1_meta') AS round1_meta`;
    if (!schema[0].round1_meta) {
      throw new Error("Supabase schema is missing public.round1_meta; apply supabase/schema.sql first.");
    }
    await copyRows(sql, sourceData);
    console.log("SQLite data copied to Supabase without deleting source or target rows.");
  } finally {
    source.close();
    if (sql) await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error("SQLite-to-Supabase migration failed:", error.message);
  process.exitCode = 1;
});
