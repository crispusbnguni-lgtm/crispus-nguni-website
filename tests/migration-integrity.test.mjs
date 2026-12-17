import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { inspectMigrationLayout, inspectMigrationManifest } from "../scripts/check-migrations.mjs";

const roots = new Set();

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), "crispus-migration-integrity-"));
  roots.add(root);
  writeFileSync(join(root, "migration_lock.toml"), 'provider = "postgresql"\n');
  return root;
}

function addMigration(root, name, sql = "-- test migration\n", extraFiles = []) {
  const directory = join(root, name);
  mkdirSync(directory, { recursive: true });
  if (sql !== null) writeFileSync(join(directory, "migration.sql"), sql);
  for (const [fileName, contents] of extraFiles) writeFileSync(join(directory, fileName), contents);
  return directory;
}

function codes(result) {
  return result.findings.map((item) => item.code);
}

test("blocks migration preflight when local migration files are absent from the integrity manifest", () => {
  const root = makeRoot();
  addMigration(root, "20261201120000_unmanifested_step");
  const manifestPath = join(root, "manifest.md");
  writeFileSync(manifestPath, "# empty manifest\n");

  const findings = inspectMigrationManifest({ migrationRoot: root, manifestPath });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "error");
  assert.equal(findings[0].code, "MIGRATION_MANIFEST_ENTRY_MISSING");
  assert.match(findings[0].message, /20261201120000_unmanifested_step/);
});

test("blocks migration preflight when local SQL differs from its recorded successful checksum", () => {
  const root = makeRoot();
  addMigration(root, "20261201120000_changed_step", "-- changed\n");
  const manifestPath = join(root, "manifest.md");
  writeFileSync(
    manifestPath,
    "| 20261201120000_changed_step | `raw` | `normalized` | `git` | `0000000000000000000000000000000000000000000000000000000000000000` | RAW_MATCH | 1 / 0 / 1 |\n",
  );

  const findings = inspectMigrationManifest({ migrationRoot: root, manifestPath });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "error");
  assert.equal(findings[0].code, "MIGRATION_CHECKSUM_UNRESOLVED");
  assert.match(findings[0].message, /20261201120000_changed_step/);
});

test.afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.clear();
});

test("accepts a valid PostgreSQL migration tree whose SQL files are tracked", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_initial_step");
  addMigration(root, "20261101100000_follow_up");

  const result = inspectMigrationLayout({
    migrationRoot: root,
    trackedMigrationFiles: ["20261101090000_initial_step/migration.sql", "20261101100000_follow_up/migration.sql"],
  });

  assert.deepEqual(result.findings, []);
  assert.equal(result.inventory.length, 2);
  assert.ok(result.inventory.every((item) => item.migrationSql === "present" && item.tracked));
});

test("reports an empty migration directory instead of treating it as valid", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_placeholder", null);

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(result).includes("EMPTY_MIGRATION_DIRECTORY"));
  assert.equal(result.inventory[0].migrationSql, "empty-directory");
});

test("rejects malformed names, invalid timestamps, missing SQL and zero-byte SQL", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_missing_sql", null, [["README.txt", "not a migration"]]);
  addMigration(root, "20260230090000_invalid_date");
  addMigration(root, "not_a_timestamp");
  addMigration(root, "20261101100000_empty_sql", "");

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(result).includes("MIGRATION_SQL_MISSING"));
  assert.ok(codes(result).includes("INVALID_MIGRATION_NAME"));
  assert.ok(codes(result).includes("EMPTY_MIGRATION_SQL"));
});

test("rejects unexpected files inside migration directories", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_extra_file", "-- test\n", [["notes.txt", "review required"]]);

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(result).includes("UNEXPECTED_MIGRATION_ENTRY"));
});

test("checks migration lock presence and the PostgreSQL provider", () => {
  const root = makeRoot();
  writeFileSync(join(root, "migration_lock.toml"), 'provider = "mysql"\n');
  const wrongProvider = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(wrongProvider).includes("MIGRATION_LOCK_PROVIDER"));

  rmSync(join(root, "migration_lock.toml"));
  const missingLock = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(missingLock).includes("MIGRATION_LOCK_MISSING"));
});

test("surfaces untracked migrations and repeated timestamps as warnings", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_first_step");
  addMigration(root, "20261101090000_second_step");

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.equal(result.findings.filter((item) => item.code === "UNTRACKED_MIGRATION").length, 2);
  assert.ok(codes(result).includes("DUPLICATE_MIGRATION_TIMESTAMP"));
  assert.ok(result.findings.every((item) => item.severity === "warning"));
});

test("a valid untracked migration is a visible warning, not a structural failure", () => {
  const root = makeRoot();
  addMigration(root, "20261101090000_untracked_source");

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.deepEqual(codes(result), ["UNTRACKED_MIGRATION"]);
  assert.equal(result.findings[0].severity, "warning");
  assert.equal(result.inventory[0].migrationSql, "present");
  assert.equal(result.inventory[0].tracked, false);
});

test("reports Git-tracked migration SQL missing from the working tree", () => {
  const root = makeRoot();
  const result = inspectMigrationLayout({
    migrationRoot: root,
    trackedMigrationFiles: ["20261101090000_deleted/migration.sql"],
  });
  assert.ok(codes(result).includes("TRACKED_MIGRATION_MISSING"));
});

test("requires LF endings for new migrations without normalizing protected history", () => {
  const root = makeRoot();
  addMigration(root, "20261202120000_new_lf_migration", "-- new\n");
  addMigration(root, "20261202130000_new_crlf_migration", "-- new\r\n");
  addMigration(root, "20261003142325_init", "-- protected legacy bytes\r\n");

  const result = inspectMigrationLayout({ migrationRoot: root, trackedMigrationFiles: [] });
  assert.ok(codes(result).includes("NEW_MIGRATION_NOT_LF"));
  assert.equal(result.findings.filter((item) => item.code === "NEW_MIGRATION_NOT_LF").length, 1);
});
