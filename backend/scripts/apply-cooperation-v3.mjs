import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");

const expectedV2 =
  "f4ba83afe8fbfc2c50d4819ea30b5e7fb5c7cb981577d5f5e2430b33e5381a6f";


if (!existsSync(dbPath)) {
  throw new Error("REFUS : base isolée introuvable.");
}
if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : confirmation explicite absente.");
}

const sql = `

-- 1. Les mandats exigent une revendication de gouvernance vérifiée.

CREATE TRIGGER trg_mandate_verified_claim_insert_v3
BEFORE INSERT ON organization_mandates
BEGIN
  SELECT CASE WHEN NEW.governance_claim_id IS NULL
    THEN RAISE(ABORT, 'MANDATE_REQUIRES_GOVERNANCE_CLAIM') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organization_governance_claims c
    JOIN users verifier
      ON verifier.id = c.verified_by
     AND verifier.status = 'active'
    WHERE c.id = NEW.governance_claim_id
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.representative_user_id
      AND c.status = 'verified'
      AND c.verified_at IS NOT NULL
      AND c.evidence_reference IS NOT NULL
      AND length(trim(c.evidence_reference)) > 0
  ) THEN RAISE(ABORT, 'MANDATE_REQUIRES_VERIFIED_GOVERNANCE_CLAIM') END;
END;

CREATE TRIGGER trg_mandate_verified_claim_update_v3
BEFORE UPDATE OF organization_id, representative_user_id, governance_claim_id
ON organization_mandates
BEGIN
  SELECT CASE WHEN NEW.governance_claim_id IS NULL
    THEN RAISE(ABORT, 'MANDATE_REQUIRES_GOVERNANCE_CLAIM') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organization_governance_claims c
    JOIN users verifier
      ON verifier.id = c.verified_by
     AND verifier.status = 'active'
    WHERE c.id = NEW.governance_claim_id
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.representative_user_id
      AND c.status = 'verified'
      AND c.verified_at IS NOT NULL
      AND c.evidence_reference IS NOT NULL
      AND length(trim(c.evidence_reference)) > 0
  ) THEN RAISE(ABORT, 'MANDATE_REQUIRES_VERIFIED_GOVERNANCE_CLAIM') END;
END;

-- 2. Une revendication vérifiée doit avoir une preuve et un vérificateur actif.

CREATE TRIGGER trg_governance_claim_verified_insert_v3
BEFORE INSERT ON organization_governance_claims
WHEN NEW.status = 'verified'
BEGIN
  SELECT CASE WHEN
    NEW.verified_by IS NULL
    OR NEW.verified_at IS NULL
    OR datetime(NEW.verified_at) IS NULL
    OR NEW.evidence_reference IS NULL
    OR length(trim(NEW.evidence_reference)) = 0
    THEN RAISE(ABORT, 'VERIFIED_CLAIM_REQUIRES_EVIDENCE_AND_VERIFIER') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = NEW.verified_by AND status = 'active'
  ) THEN RAISE(ABORT, 'CLAIM_VERIFIER_MUST_BE_ACTIVE') END;
END;

CREATE TRIGGER trg_governance_claim_verified_update_v3
BEFORE UPDATE OF status, verified_by, verified_at, evidence_reference
ON organization_governance_claims
WHEN NEW.status = 'verified'
BEGIN
  SELECT CASE WHEN
    NEW.verified_by IS NULL
    OR NEW.verified_at IS NULL
    OR datetime(NEW.verified_at) IS NULL
    OR NEW.evidence_reference IS NULL
    OR length(trim(NEW.evidence_reference)) = 0
    THEN RAISE(ABORT, 'VERIFIED_CLAIM_REQUIRES_EVIDENCE_AND_VERIFIER') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM users
    WHERE id = NEW.verified_by AND status = 'active'
  ) THEN RAISE(ABORT, 'CLAIM_VERIFIER_MUST_BE_ACTIVE') END;
END;

-- Une revendication vérifiée ne peut pas être réactivée après révocation.
-- Ses éléments de preuve restent immuables après vérification.

CREATE TRIGGER trg_governance_claim_transition_v3
BEFORE UPDATE OF status ON organization_governance_claims
WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN NOT (
    (OLD.status = 'pending'
      AND NEW.status IN ('verified', 'rejected', 'expired'))
    OR
    (OLD.status = 'verified'
      AND NEW.status IN ('rejected', 'expired'))
  ) THEN RAISE(ABORT, 'INVALID_GOVERNANCE_CLAIM_TRANSITION') END;
END;

CREATE TRIGGER trg_governance_claim_verified_frozen_v3
BEFORE UPDATE ON organization_governance_claims
WHEN OLD.status = 'verified'
 AND (
   NEW.organization_id IS NOT OLD.organization_id
   OR NEW.claimant_user_id IS NOT OLD.claimant_user_id
   OR NEW.claim_type IS NOT OLD.claim_type
   OR NEW.evidence_reference IS NOT OLD.evidence_reference
   OR NEW.verified_by IS NOT OLD.verified_by
   OR NEW.verified_at IS NOT OLD.verified_at
 )
BEGIN
  SELECT RAISE(ABORT, 'VERIFIED_GOVERNANCE_CLAIM_EVIDENCE_FROZEN');
END;


-- 3. Les approbations exigent une revendication toujours vérifiée.

DROP TRIGGER IF EXISTS trg_approval_mandate_validation_v2;

CREATE TRIGGER trg_approval_mandate_validation_v3
BEFORE INSERT ON cooperation_approvals
BEGIN
  SELECT CASE WHEN
    NEW.cooperation_id IS NULL OR NEW.content_hash IS NULL
    THEN RAISE(ABORT, 'APPROVAL_VERSION_HASH_REQUIRED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_agreement_participants p
    JOIN cooperation_agreement_versions v
      ON v.id = p.agreement_version_id
     AND v.cooperation_id = p.cooperation_id
    JOIN organization_mandates m
      ON m.id = NEW.mandate_id
    JOIN organization_governance_claims c
      ON c.id = m.governance_claim_id
    JOIN memberships ms
      ON ms.user_id = NEW.representative_user_id
     AND ms.organization_id = NEW.organization_id
     AND ms.status = 'active'
    JOIN users u
      ON u.id = NEW.representative_user_id
     AND u.status = 'active'
    JOIN users verifier
      ON verifier.id = c.verified_by
     AND verifier.status = 'active'
    WHERE p.agreement_version_id = NEW.agreement_version_id
      AND p.organization_id = NEW.organization_id
      AND v.cooperation_id = NEW.cooperation_id
      AND v.content_hash = NEW.content_hash
      AND v.status = 'pending_approval'
      AND m.organization_id = NEW.organization_id
      AND m.representative_user_id = NEW.representative_user_id
      AND m.scope = 'approve_agreement'
      AND m.revoked_at IS NULL
      AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
      AND (m.ends_at IS NULL OR datetime(m.ends_at) > CURRENT_TIMESTAMP)
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.representative_user_id
      AND c.status = 'verified'
      AND c.verified_at IS NOT NULL
      AND c.evidence_reference IS NOT NULL
      AND length(trim(c.evidence_reference)) > 0
  ) THEN RAISE(ABORT, 'APPROVAL_REQUIRES_VERIFIED_CLAIM_AND_VALID_MANDATE') END;
END;

-- 4. Les invitations doivent avoir une échéance valide.

CREATE TRIGGER trg_invitation_expiry_insert_v3
BEFORE INSERT ON cooperation_invitations
BEGIN
  SELECT CASE WHEN NEW.expires_at IS NULL
    OR datetime(NEW.expires_at) IS NULL
    OR datetime(NEW.expires_at) <= CURRENT_TIMESTAMP
    THEN RAISE(ABORT, 'INVITATION_REQUIRES_FUTURE_EXPIRY') END;
END;

CREATE TRIGGER trg_invitation_expiry_immutable_v3
BEFORE UPDATE OF expires_at ON cooperation_invitations
WHEN NEW.expires_at IS NOT OLD.expires_at
BEGIN
  SELECT RAISE(ABORT, 'INVITATION_EXPIRY_IMMUTABLE');
END;

CREATE TRIGGER trg_invitation_expiry_response_v3
BEFORE UPDATE OF status ON cooperation_invitations
WHEN NEW.status = 'accepted' AND OLD.status = 'pending'
BEGIN
  SELECT CASE WHEN NEW.expires_at IS NULL
    OR datetime(NEW.expires_at) IS NULL
    OR datetime(NEW.expires_at) <= CURRENT_TIMESTAMP
    THEN RAISE(ABORT, 'INVITATION_EXPIRED_OR_INVALID_EXPIRY') END;

  SELECT CASE WHEN NEW.responded_at IS NULL
    THEN RAISE(ABORT, 'INVITATION_RESPONSE_TIMESTAMP_REQUIRED') END;
END;


-- 5. Validation des engagements par mandat spécifique et transition contrôlée.

ALTER TABLE cooperation_commitments
ADD COLUMN validated_mandate_id TEXT
REFERENCES organization_mandates(id);

-- Un engagement commence obligatoirement comme déclaration non validée.

CREATE TRIGGER trg_commitment_no_prevalidated_insert_v3
BEFORE INSERT ON cooperation_commitments
WHEN NEW.status <> 'declared'
  OR NEW.validated_by IS NOT NULL
  OR NEW.validated_at IS NOT NULL
  OR NEW.validated_mandate_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'COMMITMENT_MUST_START_AS_DECLARED');
END;

-- Transitions autorisées :
-- declared -> submitted / withdrawn
-- submitted -> validated / rejected / withdrawn
-- Les états terminaux ne peuvent pas être réouverts par une simple mise à jour.

CREATE TRIGGER trg_commitment_status_transition_v3
BEFORE UPDATE OF status ON cooperation_commitments
WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN NOT (
    (OLD.status = 'declared'
      AND NEW.status IN ('submitted', 'withdrawn'))
    OR
    (OLD.status = 'submitted'
      AND NEW.status IN ('validated', 'rejected', 'withdrawn'))
  ) THEN RAISE(ABORT, 'INVALID_COMMITMENT_STATUS_TRANSITION') END;
END;

-- Une validation doit être complète, simultanée et appuyée par un mandat valide.

CREATE TRIGGER trg_commitment_validation_guard_v3
BEFORE UPDATE OF status, validated_by, validated_at, validated_mandate_id
ON cooperation_commitments
WHEN NEW.status = 'validated'
  OR NEW.validated_by IS NOT NULL
  OR NEW.validated_at IS NOT NULL
  OR NEW.validated_mandate_id IS NOT NULL
BEGIN
  SELECT CASE WHEN
    OLD.status <> 'submitted'
    OR NEW.status <> 'validated'
    OR NEW.validated_by IS NULL
    OR NEW.validated_at IS NULL
    OR datetime(NEW.validated_at) IS NULL
    OR datetime(NEW.validated_at) > CURRENT_TIMESTAMP
    OR NEW.validated_mandate_id IS NULL
    THEN RAISE(ABORT, 'COMMITMENT_VALIDATION_FIELDS_REQUIRED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organization_mandates m
    JOIN organization_governance_claims c
      ON c.id = m.governance_claim_id
    JOIN memberships ms
      ON ms.user_id = NEW.validated_by
     AND ms.organization_id = NEW.organization_id
     AND ms.status = 'active'
    JOIN users u
      ON u.id = NEW.validated_by
     AND u.status = 'active'
    JOIN users verifier
      ON verifier.id = c.verified_by
     AND verifier.status = 'active'
    WHERE m.id = NEW.validated_mandate_id
      AND m.organization_id = NEW.organization_id
      AND m.representative_user_id = NEW.validated_by
      AND m.scope = 'validate_commitment'
      AND m.revoked_at IS NULL
      AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
      AND (m.ends_at IS NULL OR datetime(m.ends_at) > CURRENT_TIMESTAMP)
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.validated_by
      AND c.status = 'verified'
      AND c.verified_at IS NOT NULL
      AND c.evidence_reference IS NOT NULL
      AND length(trim(c.evidence_reference)) > 0
  ) THEN RAISE(ABORT, 'COMMITMENT_VALIDATION_REQUIRES_AUTHORIZED_MANDATE') END;
END;

-- Une validation enregistrée ne peut pas être modifiée silencieusement.

CREATE TRIGGER trg_commitment_validation_immutable_v3
BEFORE UPDATE OF validated_by, validated_at, validated_mandate_id
ON cooperation_commitments
WHEN OLD.status = 'validated'
 AND (
   NEW.validated_by IS NOT OLD.validated_by
   OR NEW.validated_at IS NOT OLD.validated_at
   OR NEW.validated_mandate_id IS NOT OLD.validated_mandate_id
 )
BEGIN
  SELECT RAISE(ABORT, 'COMMITMENT_VALIDATION_IMMUTABLE');
END;


-- 6. Les journaux automatiques ne prétendent plus identifier l'acteur humain.

DROP TRIGGER IF EXISTS trg_agreement_status_audit;
DROP TRIGGER IF EXISTS trg_cooperation_status_audit;
DROP TRIGGER IF EXISTS trg_commitment_audit;
DROP TRIGGER IF EXISTS trg_invitation_audit;
DROP TRIGGER IF EXISTS trg_approval_audit;

CREATE TRIGGER trg_agreement_status_audit_v3
AFTER UPDATE OF status ON cooperation_agreement_versions
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, actor_id, action,
    entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NULL,
    'AGREEMENT_STATUS_CHANGED',
    'agreement_version',
    NEW.id,
    json_object(
      'from', OLD.status,
      'to', NEW.status,
      'version', NEW.version_number,
      'content_hash', NEW.content_hash,
      'actor_source', 'database_trigger'
    )
  );
END;

CREATE TRIGGER trg_cooperation_status_audit_v3
AFTER UPDATE OF status ON cooperations
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, actor_id, action,
    entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.id,
    NULL,
    'COOPERATION_STATUS_CHANGED',
    'cooperation',
    NEW.id,
    json_object(
      'from', OLD.status,
      'to', NEW.status,
      'actor_source', 'database_trigger'
    )
  );
END;

CREATE TRIGGER trg_commitment_audit_v3
AFTER INSERT ON cooperation_commitments
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, organization_id, actor_id,
    action, entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NEW.organization_id,
    NULL,
    'COMMITMENT_CREATED',
    'commitment',
    NEW.id,
    json_object(
      'type', NEW.commitment_type,
      'status', NEW.status,
      'actor_source', 'database_trigger'
    )
  );
END;


CREATE TRIGGER trg_commitment_status_audit_v3
AFTER UPDATE OF status ON cooperation_commitments
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, organization_id, actor_id,
    action, entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NEW.organization_id,
    NULL,
    'COMMITMENT_STATUS_CHANGED',
    'commitment',
    NEW.id,
    json_object(
      'from', OLD.status,
      'to', NEW.status,
      'validated_by', NEW.validated_by,
      'validated_mandate_id', NEW.validated_mandate_id,
      'actor_source', 'database_trigger'
    )
  );
END;

CREATE TRIGGER trg_invitation_audit_v3
AFTER UPDATE OF status ON cooperation_invitations
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, organization_id, actor_id,
    action, entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NEW.organization_id,
    NULL,
    'INVITATION_STATUS_CHANGED',
    'invitation',
    NEW.id,
    json_object(
      'from', OLD.status,
      'to', NEW.status,
      'actor_source', 'database_trigger'
    )
  );
END;

CREATE TRIGGER trg_approval_audit_v3
AFTER INSERT ON cooperation_approvals
BEGIN
  INSERT INTO cooperation_audit_log (
    id, cooperation_id, organization_id, actor_id,
    action, entity_type, entity_id, details_json
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NEW.organization_id,
    NULL,
    'AGREEMENT_APPROVAL_RECORDED',
    'approval',
    NEW.id,
    json_object(
      'decision', NEW.decision,
      'agreement_version_id', NEW.agreement_version_id,
      'content_hash', NEW.content_hash,
      'actor_source', 'database_trigger'
    )
  );
END;
`;

const checksum = createHash("sha256").update(sql).digest("hex");

let db = new DatabaseSync(dbPath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  const v2 = db.prepare(
    "SELECT checksum FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_002");

  if (!v2 || v2.checksum !== expectedV2) {
    throw new Error("REFUS : COOPERATION_002 absente ou checksum différent.");
  }

  if (db.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_003")) {
    throw new Error("REFUS : COOPERATION_003 déjà enregistrée.");
  }

  const cols = table => db.prepare(
    `PRAGMA table_info("${table}")`
  ).all().map(x => x.name);

  if (cols("cooperation_commitments").includes("validated_mandate_id")) {
    throw new Error("REFUS : colonne validated_mandate_id déjà présente.");
  }

  const requiredTriggers = [
    "trg_approval_mandate_validation_v2",
    "trg_invitation_transition_guard",
    "trg_commitment_participant_insert",
    "trg_audit_log_no_update",
    "trg_audit_log_no_delete"
  ];

  for (const name of requiredTriggers) {
    if (!db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?"
    ).get(name)) {
      throw new Error(`REFUS : déclencheur requis absent : ${name}`);
    }
  }

  const invalidExpiry = db.prepare(`
    SELECT id FROM cooperation_invitations
    WHERE expires_at IS NULL OR datetime(expires_at) IS NULL
    LIMIT 1
  `).all();

  if (invalidExpiry.length) {
    throw new Error("REFUS : invitation existante avec échéance invalide.");
  }

  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();
  db = null;

  const backup = `${dbPath}.before-cooperation-003-${Date.now()}.bak`;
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
      "COOPERATION_003",
      "COOPÉRER V1 - mandats, échéances et traçabilité",
      checksum
    );

    const fkErrors = db.prepare("PRAGMA foreign_key_check").all();
    if (fkErrors.length) {
      throw new Error(`ERREURS FK : ${JSON.stringify(fkErrors)}`);
    }

    const integrity = db.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
      throw new Error(`INTEGRITY CHECK : ${JSON.stringify(integrity)}`);
    }

    const newColumn = cols("cooperation_commitments")
      .includes("validated_mandate_id");

    const newApprovalTrigger = db.prepare(`
      SELECT 1 FROM sqlite_master
      WHERE type='trigger' AND name='trg_approval_mandate_validation_v3'
    `).get();

    const newExpiryTrigger = db.prepare(`
      SELECT 1 FROM sqlite_master
      WHERE type='trigger' AND name='trg_invitation_expiry_insert_v3'
    `).get();

    if (!newColumn || !newApprovalTrigger || !newExpiryTrigger) {
      throw new Error("VERIFICATION V3 : éléments attendus manquants.");
    }

    db.exec("COMMIT");

    console.log("MIGRATION : COOPERATION_003");
    console.log("CHECKSUM :", checksum);
    console.log("BACKUP :", backup);
    console.log("FOREIGN KEY CHECK : OK");
    console.log("INTEGRITY CHECK : OK");
    console.log("RESULTAT : MIGRATION VALIDEE");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
} finally {
  try { db?.close(); } catch {}
}
