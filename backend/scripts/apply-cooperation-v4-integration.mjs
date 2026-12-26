import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");

const expectedV3 =
  "7547f47ab6cf86515ec710cdca48eadf9d290d37ff93dedc4e2b1a4aa726c9ad";



if (!existsSync(dbPath)) {
  throw new Error("REFUS : base V4 introuvable.");
}

if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : autorisation explicite de test absente.");
}

const sql = `
CREATE TRIGGER trg_commitment_evidence_immutable_v4
BEFORE UPDATE OF evidence_reference ON cooperation_commitments
WHEN OLD.status = 'validated'
 AND NEW.evidence_reference IS NOT OLD.evidence_reference
BEGIN
  SELECT RAISE(
    ABORT,
    'COMMITMENT_VALIDATION_EVIDENCE_IMMUTABLE'
  );
END;
`;

const checksum = createHash("sha256").update(sql).digest("hex");

let db = new DatabaseSync(dbPath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  const v3 = db.prepare(
    "SELECT checksum FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_003");

  if (!v3 || v3.checksum !== expectedV3) {
    throw new Error("REFUS : COOPERATION_003 absente ou checksum incorrect.");
  }

  if (db.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_004")) {
    throw new Error("REFUS : COOPERATION_004 déjà enregistrée.");
  }

  const triggerExists = db.prepare(`
    SELECT 1 FROM sqlite_master
    WHERE type = 'trigger'
      AND name = 'trg_commitment_validation_immutable_v3'
  `).get();

  if (!triggerExists) {
    throw new Error("REFUS : protection V3 des validations absente.");
  }

  const evidenceColumn = db.prepare(
    "PRAGMA table_info(cooperation_commitments)"
  ).all().some(column => column.name === "evidence_reference");

  if (!evidenceColumn) {
    throw new Error("REFUS : colonne evidence_reference absente.");
  }

  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();
  db = null;

  const backup = `${dbPath}.before-cooperation-004-${Date.now()}.bak`;
  copyFileSync(dbPath, backup);
  console.log("SAUVEGARDE :", backup);

  db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("BEGIN IMMEDIATE");

  try {
    db.exec(sql);

    db.prepare(`
      INSERT INTO schema_migrations(version, name, checksum)
      VALUES (?, ?, ?)
    `).run(
      "COOPERATION_004",
      "COOPÉRER V1 - immutabilité des preuves de validation",
      checksum
    );

    const fk = db.prepare("PRAGMA foreign_key_check").all();
    const integrity = db.prepare("PRAGMA integrity_check").all();

    if (fk.length) {
      throw new Error("FOREIGN KEY CHECK échoué : " + JSON.stringify(fk));
    }

    if (integrity.length !== 1 ||
        integrity[0].integrity_check !== "ok") {
      throw new Error("INTEGRITY CHECK échoué : " + JSON.stringify(integrity));
    }

    db.exec("COMMIT");

    console.log("MIGRATION : COOPERATION_004");
    console.log("CHECKSUM :", checksum);
    console.log("FOREIGN KEY CHECK : OK");
    console.log("INTEGRITY CHECK : OK");
    console.log("RESULTAT : MIGRATION VALIDEE");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw error;
  }
} finally {
  if (db) db.close();
}
