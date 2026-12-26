import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");

const expectedV4 =
  "d1156090667e35e43c4b45b152da282c258123c051f12b6d4c4593ae5acd584f";



if (!existsSync(dbPath)) {
  throw new Error("REFUS : base d'intégration introuvable.");
}

if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : autorisation explicite de test absente.");
}

const sql = `
CREATE TABLE cooperation_invitation_interests (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL
    REFERENCES cooperation_invitations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  expression TEXT NOT NULL
    CHECK (expression IN ('interested', 'not_interested')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(invitation_id, user_id)
);

CREATE TRIGGER trg_invitation_interest_insert_guard_v5
BEFORE INSERT ON cooperation_invitation_interests
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_invitations i
    JOIN memberships m
      ON m.organization_id = i.organization_id
     AND m.user_id = NEW.user_id
     AND m.status = 'active'
    WHERE i.id = NEW.invitation_id
      AND i.status = 'pending'
      AND (
        i.expires_at IS NULL
        OR datetime(i.expires_at) > CURRENT_TIMESTAMP
      )
  )
  THEN RAISE(ABORT, 'INVITATION_INTEREST_NOT_AUTHORIZED')
  END;
END;

CREATE TRIGGER trg_invitation_interest_no_update_v5
BEFORE UPDATE ON cooperation_invitation_interests
BEGIN
  SELECT RAISE(ABORT, 'INVITATION_INTEREST_IMMUTABLE');
END;

CREATE TRIGGER trg_invitation_interest_no_delete_v5
BEFORE DELETE ON cooperation_invitation_interests
BEGIN
  SELECT RAISE(ABORT, 'INVITATION_INTEREST_IMMUTABLE');
END;

CREATE TRIGGER trg_invitation_official_decision_guard_v5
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

  const v4 = db.prepare(
    "SELECT checksum FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_004");

  if (!v4 || v4.checksum !== expectedV4) {
    throw new Error("REFUS : COOPERATION_004 absente ou checksum incorrect.");
  }

  if (db.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_005")) {
    throw new Error("REFUS : COOPERATION_005 déjà enregistrée.");
  }

  for (const table of [
    "cooperation_invitations",
    "organization_mandates",
    "organization_governance_claims",
    "organization_mandate_events",
    "memberships",
    "users"
  ]) {
    const exists = db.prepare(`
      SELECT 1 FROM sqlite_master
      WHERE type = 'table' AND name = ?
    `).get(table);

    if (!exists) {
      throw new Error(`REFUS : table ${table} absente.`);
    }
  }

  for (const name of [
    "trg_invitation_transition_guard",
    "trg_invitation_accept_participant"
  ]) {
    const exists = db.prepare(`
      SELECT 1 FROM sqlite_master
      WHERE type = 'trigger' AND name = ?
    `).get(name);

    if (!exists) {
      throw new Error(`REFUS : déclencheur existant ${name} absent.`);
    }
  }

  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();
  db = null;

  const backup = `${dbPath}.before-cooperation-005-${Date.now()}.bak`;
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
      "COOPERATION_005",
      "COOPÉRER V1 - intérêts et confirmation officielle des invitations",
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

    console.log("MIGRATION : COOPERATION_005");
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
