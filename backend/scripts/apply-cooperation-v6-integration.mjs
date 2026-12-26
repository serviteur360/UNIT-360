import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");

const expectedV5 =
  "eada55d65e1f270f44a54b3bf19c3b47e04c3cf997bc96a561bb4490aef5325f";



if (!existsSync(dbPath)) {
  throw new Error("REFUS : base d'intégration introuvable.");
}

if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : autorisation explicite de test absente.");
}

const sql = `
DROP TRIGGER trg_invitation_official_decision_guard_v5;

CREATE TRIGGER trg_invitation_official_decision_guard_v6
BEFORE UPDATE OF status ON cooperation_invitations
WHEN OLD.status = 'pending'
 AND NEW.status IN ('accepted', 'rejected')
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organization_mandates m
    JOIN organization_governance_claims g
      ON g.id = m.governance_claim_id
     AND g.organization_id = m.organization_id
     AND g.claimant_user_id = m.representative_user_id
    JOIN users verifier
      ON verifier.id = g.verified_by
     AND verifier.status = 'active'
    JOIN users representative
      ON representative.id = m.representative_user_id
     AND representative.status = 'active'
    JOIN memberships membership
      ON membership.user_id = m.representative_user_id
     AND membership.organization_id = m.organization_id
     AND membership.status = 'active'
    WHERE m.organization_id = OLD.organization_id
      AND m.representative_user_id = NEW.responded_by
      AND m.scope = 'accept_participation'
      AND m.revoked_at IS NULL
      AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
      AND (
        m.ends_at IS NULL
        OR datetime(m.ends_at) > CURRENT_TIMESTAMP
      )
      AND g.status = 'verified'
      AND g.verified_at IS NOT NULL
      AND g.evidence_reference IS NOT NULL
      AND length(trim(g.evidence_reference)) > 0
  )
  THEN RAISE(ABORT, 'INVITATION_REQUIRES_VALID_PARTICIPATION_MANDATE')
  END;
END;
`;

const checksum = createHash("sha256").update(sql).digest("hex");

let db = new DatabaseSync(dbPath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  const v5 = db.prepare(
    "SELECT checksum FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_005");

  if (!v5 || v5.checksum !== expectedV5) {
    throw new Error("REFUS : COOPERATION_005 absente ou checksum incorrect.");
  }

  if (db.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_006")) {
    throw new Error("REFUS : COOPERATION_006 déjà enregistrée.");
  }

  const oldTrigger = db.prepare(`
    SELECT sql FROM sqlite_master
    WHERE type = 'trigger'
      AND name = 'trg_invitation_official_decision_guard_v5'
  `).get();

  if (!oldTrigger) {
    throw new Error("REFUS : déclencheur officiel V5 absent.");
  }

  if (
    !oldTrigger.sql.includes("accept_participation") ||
    !oldTrigger.sql.includes("evidence_reference") ||
    oldTrigger.sql.includes("verified_at")
  ) {
    throw new Error("REFUS : structure du déclencheur V5 inattendue.");
  }

  const verifiedAt = db.prepare(`
    SELECT 1
    FROM pragma_table_info('organization_governance_claims')
    WHERE name = 'verified_at'
  `).get();

  if (!verifiedAt) {
    throw new Error("REFUS : colonne verified_at absente.");
  }

  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();
  db = null;

  const backup =
    `${dbPath}.before-cooperation-006-${Date.now()}.bak`;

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
      "COOPERATION_006",
      "COOPÉRER V1 - date obligatoire de vérification du mandat d'invitation",
      checksum
    );

    const fk = db.prepare("PRAGMA foreign_key_check").all();
    const integrity = db.prepare("PRAGMA integrity_check").all();

    if (fk.length) {
      throw new Error("FOREIGN KEY CHECK échoué : " + JSON.stringify(fk));
    }

    if (
      integrity.length !== 1 ||
      integrity[0].integrity_check !== "ok"
    ) {
      throw new Error("INTEGRITY CHECK échoué : " + JSON.stringify(integrity));
    }

    db.exec("COMMIT");

    console.log("MIGRATION : COOPERATION_006");
    console.log("CHECKSUM :", checksum);
    console.log("FOREIGN KEY CHECK : OK");
    console.log("INTEGRITY CHECK : OK");
    console.log("DECLENCHEUR : V6");
    console.log("VERIFIED_AT OBLIGATOIRE : OUI");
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
