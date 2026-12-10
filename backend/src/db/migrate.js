import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { databasePath } from "./paths.js";
import { fileURLToPath } from "node:url";

const dbFile = process.argv[2] || databasePath;
const migrationsDir = process.argv[3] ||
  path.join(path.dirname(new URL(import.meta.url).pathname), "migrations");
const baselineFile = process.argv[4] ||
  path.join(path.dirname(fileURLToPath(import.meta.url)), "schema-baseline.json");

if (!baselineFile) {
  throw new Error("Fichier de référence initiale requis.");
}

if (!fs.existsSync(dbFile)) {
  throw new Error(`Base introuvable : ${dbFile}`);
}
if (!fs.existsSync(baselineFile)) {
  throw new Error(`Référence introuvable : ${baselineFile}`);
}
if (!fs.existsSync(migrationsDir)) {
  throw new Error(`Répertoire introuvable : ${migrationsDir}`);
}

const baseline = JSON.parse(fs.readFileSync(baselineFile, "utf8"));

if (baseline.version !== "0000" || !baseline.checksum) {
  throw new Error("Référence initiale invalide.");
}

function hash(content) {
  return createHash("sha256").update(content).digest("hex");
}

function schemaChecksum(db) {
  const schema = db.prepare(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
      AND name != 'schema_migrations'
    ORDER BY type, name, tbl_name
  `).all();

  return {
    count: schema.length,
    checksum: hash(JSON.stringify(schema))
  };
}

const db = new DatabaseSync(dbFile);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA busy_timeout = 5000");

try {
  const registryExists = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name = 'schema_migrations'
  `).get();

  if (!registryExists) {
    const currentSchema = schemaChecksum(db);

    if (
      currentSchema.checksum !== baseline.checksum ||
      currentSchema.count !== baseline.schema_objects
    ) {
      throw new Error(
        "Schéma initial différent de la référence. Migration refusée."
      );
    }

    db.exec(`
      CREATE TABLE schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        INSERT INTO schema_migrations (version, name, checksum)
        VALUES ('0000', ?, ?)
      `).run(baseline.name, baseline.checksum);

      db.exec("COMMIT");
      console.log("Référence initiale enregistrée : 0000");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } else {
    const baselineRecord = db.prepare(
      "SELECT checksum FROM schema_migrations WHERE version = '0000'"
    ).get();

    if (!baselineRecord || baselineRecord.checksum !== baseline.checksum) {
      throw new Error("Référence initiale absente ou incorrecte.");
    }

    console.log("Référence initiale vérifiée : 0000");
  }

  const files = fs.readdirSync(migrationsDir)
    .filter(file => /^\d{4,}_[a-z0-9_-]+\.sql$/i.test(file))
    .sort((a, b) => {
      const va = BigInt(a.split("_")[0]);
      const vb = BigInt(b.split("_")[0]);
      return va < vb ? -1 : va > vb ? 1 : 0;
    });

  const available = new Map();

  for (const file of files) {
    const version = file.split("_")[0];

    if (version === "0000" || available.has(version)) {
      throw new Error(`Version invalide ou dupliquée : ${version}`);
    }

    const content = fs.readFileSync(
      path.join(migrationsDir, file), "utf8"
    );

    if (!content.trim()) {
      throw new Error(`Migration vide : ${file}`);
    }

    available.set(version, {
      version,
      name: file.slice(version.length + 1, -4),
      content,
      checksum: hash(content)
    });
  }

  const applied = db.prepare(`
    SELECT version, checksum
    FROM schema_migrations
    ORDER BY version
  `).all();

  for (const record of applied) {
    if (record.version === "0000") continue;

    const migration = available.get(record.version);

    if (!migration) {
      throw new Error(`Fichier manquant : ${record.version}`);
    }

    if (migration.checksum !== record.checksum) {
      throw new Error(`Migration modifiée : ${record.version}`);
    }
  }

  for (const migration of available.values()) {
    const existing = db.prepare(
      "SELECT version FROM schema_migrations WHERE version = ?"
    ).get(migration.version);

    if (existing) {
      console.log(`Déjà appliquée : ${migration.version}`);
      continue;
    }

    db.exec("BEGIN IMMEDIATE");

    try {
      db.exec(migration.content);

      db.prepare(`
        INSERT INTO schema_migrations (version, name, checksum)
        VALUES (?, ?, ?)
      `).run(
        migration.version,
        migration.name,
        migration.checksum
      );

      db.exec("COMMIT");
      console.log(`Migration appliquée : ${migration.version}`);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  console.log("Moteur de migrations terminé.");
} finally {
  db.close();
}
