import {
  DatabaseSync
} from "node:sqlite";
import {
  copyFileSync,
  existsSync,
  openSync,
  closeSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const DATA_DIR = "/var/data";
const DB_PATH = path.join(DATA_DIR, "database.sqlite");
const LOCK_PATH = path.join(DATA_DIR, ".cooperation-migration.lock");

const migrations = [
  {
    version: "COOPERATION_001",
    file: "apply-cooperation-v1.mjs",
    checksum: "a15efc464abeca94c53a6b9be8ccbc0f92111a1b1b0555aac8f4c49ea3dcf887"
  },
  {
    version: "COOPERATION_002",
    file: "apply-cooperation-v2.mjs",
    checksum: "f4ba83afe8fbfc2c50d4819ea30b5e7fb5c7cb981577d5f5e2430b33e5381a6f"
  },
  {
    version: "COOPERATION_003",
    file: "apply-cooperation-v3.mjs",
    checksum: "7547f47ab6cf86515ec710cdca48eadf9d290d37ff93dedc4e2b1a4aa726c9ad"
  },
  {
    version: "COOPERATION_004",
    file: "apply-cooperation-v4-integration.mjs",
    checksum: "d1156090667e35e43c4b45b152da282c258123c051f12b6d4c4593ae5acd584f"
  },
  {
    version: "COOPERATION_005",
    file: "apply-cooperation-v5-integration.mjs",
    checksum: "eada55d65e1f270f44a54b3bf19c3b47e04c3cf997bc96a561bb4490aef5325f"
  },
  {
    version: "COOPERATION_006",
    file: "apply-cooperation-v6-integration.mjs",
    checksum: "833652441d4a6e6446e28fd9dda904af0b8019ebe3a2efeba750d02e906389f6"
  }
];

const legacyMigrations = [
  {
    version: "0000",
    name: "legacy_schema_baseline",
    checksum: "17645034c3a866606edb96a7c233f654b07d6a296867ec58bc145b8941c8b73b"
  },
  {
    version: "0001",
    name: "academy_v1",
    checksum: "5019915a57a772d2464ca8097351eec557fc7164abe2eeca195f4e901f4bded4"
  },
  {
    version: "0002",
    name: "academy_payment_guard",
    checksum: "c6739039d3f2dca3c5056c42508e0e8034ddb9e21321b31ca0a440c70905d67e"
  },
  {
    version: "0003",
    name: "academy_virtual_classes",
    checksum: "b1933a9fd8c274ebd9c4a00919fdd3bc37c0a138367c3e6e5b615d7fdea41fa6"
  }
];

const scriptDir = path.dirname(fileURLToPath(import.meta.url));


function verifyMigrationFiles() {
  for (const migration of migrations) {
    const script = path.join(scriptDir, migration.file);

    if (!existsSync(script)) {
      throw new Error(`Script absent : ${migration.file}`);
    }

    const source = readFileSync(script, "utf8");
    const match = source.match(/const sql\s*=\s*`([\s\S]*?)`;/);

    if (!match) {
      throw new Error(`SQL introuvable : ${migration.file}`);
    }

    const actual = createHash("sha256")
      .update(match[1])
      .digest("hex");

    if (actual !== migration.checksum) {
      throw new Error(`Empreinte SQL incorrecte : ${migration.version}`);
    }
  }

  console.log("Empreintes SQL : 6/6 vérifiées.");
}

function inspectDatabase() {
  const db = new DatabaseSync(DB_PATH);

  try {
    db.exec("PRAGMA foreign_keys = ON");

    const integrity = db.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
      throw new Error("ÉCHEC : integrity_check avant migration.");
    }

    const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
    if (foreignKeys.length) {
      throw new Error("ÉCHEC : violations de clés étrangères avant migration.");
    }

    const baseTables = ["users", "organizations", "memberships", "projects"];
    for (const table of baseTables) {
      const found = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
      ).get(table);

      if (!found) throw new Error(`Table de base absente : ${table}`);
    }

    const registry = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
    ).get();

    if (!registry) {
      throw new Error("Registre schema_migrations absent.");
    }

    const columns = db.prepare("PRAGMA table_info(schema_migrations)")
      .all().map(column => column.name);

    for (const column of ["version", "name", "checksum", "applied_at"]) {
      if (!columns.includes(column)) {
        throw new Error(`Colonne du registre absente : ${column}`);
      }
    }

    const rows = db.prepare(
      "SELECT version, name, checksum FROM schema_migrations ORDER BY version"
    ).all();

    const knownVersions = migrations.map(item => item.version);
    const legacyRows = rows.filter(row => !knownVersions.includes(row.version));

    if (legacyRows.length !== legacyMigrations.length) {
      throw new Error("Historique de migrations différent des quatre entrées attendues.");
    }

    for (let i = 0; i < legacyMigrations.length; i++) {
      const expected = legacyMigrations[i];
      const actual = legacyRows[i];

      if (
        actual.version !== expected.version ||
        actual.name !== expected.name ||
        actual.checksum !== expected.checksum
      ) {
        throw new Error(`Historique existant différent : ${expected.version}`);
      }
    }

    const cooperationRows = rows.filter(row => knownVersions.includes(row.version));
    const applied = migrations.filter(item =>
      cooperationRows.some(row => row.version === item.version)
    );

    if (applied.length !== cooperationRows.length) {
      throw new Error("Registre COOPÉRER incohérent.");
    }

    for (let i = 0; i < applied.length; i++) {
      if (applied[i].version !== migrations[i].version) {
        throw new Error("Ordre des migrations COOPÉRER incohérent.");
      }

      const row = cooperationRows.find(x => x.version === applied[i].version);
      if (row.checksum !== applied[i].checksum) {
        throw new Error(`Checksum incorrect : ${applied[i].version}`);
      }
    }

    return applied.map(item => item.version);
  } finally {
    db.close();
  }
}

function finalIntegrityCheck() {
  const db = new DatabaseSync(DB_PATH);

  try {
    db.exec("PRAGMA foreign_keys = ON");

    const integrity = db.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
      throw new Error("ÉCHEC : intégrité finale SQLite.");
    }

    const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
    if (foreignKeys.length) {
      throw new Error("ÉCHEC : contrôle final des clés étrangères.");
    }

    const rows = db.prepare(
      "SELECT version FROM schema_migrations"
    ).all();

    const cooperationRows = rows.filter(row =>
      migrations.some(item => item.version === row.version)
    );

    if (
      cooperationRows.length !== 6 ||
      migrations.some(item =>
        !cooperationRows.some(row => row.version === item.version)
      )
    ) {
      throw new Error("Les six migrations COOPÉRER ne sont pas toutes enregistrées.");
    }
  } finally {
    db.close();
  }

  const applied = inspectDatabase();
  if (applied.length !== 6) {
    throw new Error("Contrôle final du registre COOPÉRER incomplet.");
  }
}

let lockFd;

try {
  if (path.resolve(process.env.UNIT360_DATA_DIR || "") !== DATA_DIR) {
    throw new Error("Cible refusée : UNIT360_DATA_DIR doit être /var/data.");
  }

  if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
    throw new Error("Confirmation absente : UNIT360_COOPERATION_ALLOW_MIGRATION=YES.");
  }

  if (!existsSync(DB_PATH)) {
    throw new Error(`Base de production introuvable : ${DB_PATH}`);
  }

  lockFd = openSync(LOCK_PATH, "wx", 0o600);
  writeFileSync(lockFd, `PID=${process.pid}\n`);

  console.log("Base ciblée :", DB_PATH);
  verifyMigrationFiles();

  const applied = inspectDatabase();
  console.log("Migrations déjà appliquées :", applied.length);

  if (applied.length === 6) {
    finalIntegrityCheck();
    console.log("COOPÉRER V1 à V6 déjà appliqué. Aucun changement nécessaire.");
  } else {
    const pending = migrations.filter(
      item => !applied.includes(item.version)
    );

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = `${DB_PATH}.before-cooperation-all-${stamp}.bak`;

    const db = new DatabaseSync(DB_PATH);
    try {
      db.exec("PRAGMA wal_checkpoint(FULL)");
      const integrity = db.prepare("PRAGMA integrity_check").all();
      if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
        throw new Error("Sauvegarde refusée : intégrité SQLite incorrecte.");
      }

      const escaped = backup.replaceAll("'", "''");
      db.exec(`VACUUM INTO '${escaped}'`);
    } finally {
      db.close();
    }

    if (!existsSync(backup)) {
      throw new Error("La sauvegarde complète n'a pas été créée.");
    }

    console.log("SAUVEGARDE COMPLÈTE :", backup);

    for (const migration of pending) {
      const script = path.join(scriptDir, migration.file);

      if (!existsSync(script)) {
        throw new Error(`Script absent : ${migration.file}`);
      }

      console.log(`\n===== APPLICATION ${migration.version} =====`);

      const result = spawnSync(
        process.execPath,
        [script],
        {
          stdio: "inherit",
          env: {
            ...process.env,
            UNIT360_DATA_DIR: DATA_DIR,
            UNIT360_COOPERATION_ALLOW_MIGRATION: "YES"
          }
        }
      );

      if (result.error) throw result.error;

      if (result.status !== 0) {
        throw new Error(
          `${migration.version} a échoué. Arrêt immédiat ; aucune migration suivante ne sera lancée.`
        );
      }

      const nowApplied = inspectDatabase();
      if (!nowApplied.includes(migration.version)) {
        throw new Error(`${migration.version} n'est pas enregistrée après exécution.`);
      }

      console.log(`${migration.version} : CONFIRMÉE`);
    }

    finalIntegrityCheck();
    console.log("\nSUCCÈS : COOPÉRER V1 à V6 appliqué.");
    console.log("Intégrité SQLite : OK");
    console.log("Clés étrangères : OK");
  }
} catch (error) {
  console.error("\nMIGRATION ARRÊTÉE :", error.message);
  process.exitCode = 1;
} finally {
  if (lockFd !== undefined) {
    closeSync(lockFd);
    try {
      unlinkSync(LOCK_PATH);
    } catch {}
  }
}
