import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");

const expectedV1 =
  "a15efc464abeca94c53a6b9be8ccbc0f92111a1b1b0555aac8f4c49ea3dcf887";


if (!existsSync(dbPath)) {
  throw new Error("REFUS : base isolée introuvable.");
}
if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : confirmation explicite absente.");
}

const sql = `
ALTER TABLE cooperation_invitations ADD COLUMN expires_at TEXT;

UPDATE cooperation_invitations
SET expires_at = datetime(created_at, '+30 days')
WHERE expires_at IS NULL;

ALTER TABLE cooperation_approvals ADD COLUMN cooperation_id TEXT;
ALTER TABLE cooperation_approvals ADD COLUMN content_hash TEXT;

UPDATE cooperation_approvals
SET
  cooperation_id = (
    SELECT cooperation_id
    FROM cooperation_agreement_versions
    WHERE id = cooperation_approvals.agreement_version_id
  ),
  content_hash = (
    SELECT content_hash
    FROM cooperation_agreement_versions
    WHERE id = cooperation_approvals.agreement_version_id
  );

CREATE UNIQUE INDEX uq_cooperation_invitation_pending
ON cooperation_invitations(cooperation_id, organization_id)
WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_approval_mandate_validation;

CREATE TRIGGER trg_agreement_snapshot_insert_guard
BEFORE INSERT ON cooperation_agreement_participants
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_agreement_versions v
    JOIN cooperation_organizations o
      ON o.cooperation_id = v.cooperation_id
     AND o.organization_id = NEW.organization_id
     AND o.id = NEW.cooperation_organization_id
     AND o.participation_status = 'accepted'
    WHERE v.id = NEW.agreement_version_id
      AND v.cooperation_id = NEW.cooperation_id
      AND v.status = 'draft'
  ) THEN RAISE(ABORT, 'SNAPSHOT_REQUIRES_DRAFT_AND_ACCEPTED_PARTICIPANT') END;
END;

CREATE TRIGGER trg_agreement_snapshot_submission_check
BEFORE UPDATE OF status ON cooperation_agreement_versions
WHEN NEW.status = 'pending_approval'
BEGIN
  SELECT CASE WHEN OLD.status <> 'draft'
    THEN RAISE(ABORT, 'INVALID_AGREEMENT_SUBMISSION') END;

  SELECT CASE WHEN
    (SELECT COUNT(*)
     FROM cooperation_agreement_participants
     WHERE agreement_version_id = NEW.id) < 2
    THEN RAISE(ABORT, 'AGREEMENT_REQUIRES_TWO_ORGANIZATIONS') END;

  SELECT CASE WHEN EXISTS (
    SELECT 1
    FROM cooperation_organizations o
    WHERE o.cooperation_id = NEW.cooperation_id
      AND o.participation_status = 'accepted'
      AND NOT EXISTS (
        SELECT 1
        FROM cooperation_agreement_participants p
        WHERE p.agreement_version_id = NEW.id
          AND p.organization_id = o.organization_id
          AND p.cooperation_organization_id = o.id
      )
  ) THEN RAISE(ABORT, 'AGREEMENT_SNAPSHOT_MISSING_PARTICIPANT') END;

  SELECT CASE WHEN EXISTS (
    SELECT 1
    FROM cooperation_agreement_participants p
    JOIN cooperation_organizations o
      ON o.id = p.cooperation_organization_id
    WHERE p.agreement_version_id = NEW.id
      AND (
        o.cooperation_id <> NEW.cooperation_id
        OR o.participation_status <> 'accepted'
      )
  ) THEN RAISE(ABORT, 'AGREEMENT_SNAPSHOT_INVALID_PARTICIPANT') END;

  SELECT CASE WHEN
    NEW.agreement_text <> OLD.agreement_text
    OR NEW.content_hash <> OLD.content_hash
    OR NEW.cooperation_id <> OLD.cooperation_id
    OR NEW.version_number <> OLD.version_number
    THEN RAISE(ABORT, 'SUBMISSION_CANNOT_CHANGE_AGREEMENT_CONTENT') END;
END;

CREATE TRIGGER trg_cooperation_participants_lock_insert
BEFORE INSERT ON cooperation_organizations
WHEN EXISTS (
  SELECT 1
  FROM cooperation_agreement_versions
  WHERE cooperation_id = NEW.cooperation_id
    AND status <> 'draft'
)
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_PARTICIPANTS_LOCKED');
END;

CREATE TRIGGER trg_cooperation_participants_lock_update
BEFORE UPDATE ON cooperation_organizations
WHEN EXISTS (
  SELECT 1
  FROM cooperation_agreement_versions
  WHERE cooperation_id = OLD.cooperation_id
    AND status <> 'draft'
)
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_PARTICIPANTS_LOCKED');
END;

CREATE TRIGGER trg_cooperation_participants_lock_delete
BEFORE DELETE ON cooperation_organizations
WHEN EXISTS (
  SELECT 1
  FROM cooperation_agreement_versions
  WHERE cooperation_id = OLD.cooperation_id
    AND status <> 'draft'
)
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_PARTICIPANTS_LOCKED');
END;

CREATE TRIGGER trg_commitment_participant_insert
BEFORE INSERT ON cooperation_commitments
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_organizations
    WHERE cooperation_id = NEW.cooperation_id
      AND organization_id = NEW.organization_id
      AND participation_status = 'accepted'
  ) THEN RAISE(ABORT, 'COMMITMENT_REQUIRES_ACCEPTED_PARTICIPANT') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM memberships
    WHERE user_id = NEW.submitted_by
      AND organization_id = NEW.organization_id
      AND status = 'active'
  ) THEN RAISE(ABORT, 'COMMITMENT_REQUIRES_ACTIVE_MEMBERSHIP') END;
END;

CREATE TRIGGER trg_commitment_participant_update
BEFORE UPDATE OF cooperation_id, organization_id, submitted_by
ON cooperation_commitments
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_organizations
    WHERE cooperation_id = NEW.cooperation_id
      AND organization_id = NEW.organization_id
      AND participation_status = 'accepted'
  ) THEN RAISE(ABORT, 'COMMITMENT_REQUIRES_ACCEPTED_PARTICIPANT') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM memberships
    WHERE user_id = NEW.submitted_by
      AND organization_id = NEW.organization_id
      AND status = 'active'
  ) THEN RAISE(ABORT, 'COMMITMENT_REQUIRES_ACTIVE_MEMBERSHIP') END;
END;

CREATE TRIGGER trg_invitation_insert_guard
BEFORE INSERT ON cooperation_invitations
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1
    FROM cooperation_organizations
    WHERE cooperation_id = NEW.cooperation_id
      AND organization_id = NEW.organization_id
      AND participation_status = 'accepted'
  ) THEN RAISE(ABORT, 'ORGANIZATION_ALREADY_PARTICIPATES') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_organizations o
    JOIN memberships m
      ON m.organization_id = o.organization_id
     AND m.user_id = NEW.invited_by
     AND m.status = 'active'
    WHERE o.cooperation_id = NEW.cooperation_id
      AND o.participation_status = 'accepted'
  ) THEN RAISE(ABORT, 'INVITER_NOT_AUTHORIZED_PARTICIPANT') END;
END;

CREATE TRIGGER trg_invitation_transition_guard
BEFORE UPDATE OF status ON cooperation_invitations
WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN OLD.status <> 'pending'
    THEN RAISE(ABORT, 'INVITATION_ALREADY_CLOSED') END;

  SELECT CASE WHEN NEW.status NOT IN ('accepted','rejected','cancelled')
    THEN RAISE(ABORT, 'INVALID_INVITATION_TRANSITION') END;

  SELECT CASE WHEN NEW.responded_by IS NULL
    THEN RAISE(ABORT, 'INVITATION_RESPONDER_REQUIRED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM memberships m
    JOIN users u ON u.id = m.user_id AND u.status = 'active'
    WHERE m.user_id = NEW.responded_by
      AND m.organization_id = NEW.organization_id
      AND m.status = 'active'
  ) THEN RAISE(ABORT, 'INVITATION_RESPONSE_REQUIRES_ACTIVE_MEMBER') END;

  SELECT CASE WHEN NEW.status = 'accepted'
    AND datetime(COALESCE(
      NEW.expires_at,
      NEW.created_at,
      datetime(CURRENT_TIMESTAMP, '+30 days')
    )) <= CURRENT_TIMESTAMP
    THEN RAISE(ABORT, 'INVITATION_EXPIRED') END;
END;

CREATE TRIGGER trg_invitation_accept_participant
AFTER UPDATE OF status ON cooperation_invitations
WHEN NEW.status = 'accepted' AND OLD.status = 'pending'
BEGIN
  INSERT INTO cooperation_organizations (
    id, cooperation_id, organization_id,
    participation_status, invited_by, accepted_at
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.cooperation_id,
    NEW.organization_id,
    'accepted',
    NEW.invited_by,
    CURRENT_TIMESTAMP
  )
  ON CONFLICT(cooperation_id, organization_id)
  DO UPDATE SET
    participation_status = 'accepted',
    invited_by = NEW.invited_by,
    accepted_at = CURRENT_TIMESTAMP
  WHERE cooperation_organizations.participation_status
    IN ('invited','declined','withdrawn');
END;

CREATE TRIGGER trg_approval_mandate_validation_v2
BEFORE INSERT ON cooperation_approvals
BEGIN
  SELECT CASE WHEN NEW.cooperation_id IS NULL
    OR NEW.content_hash IS NULL
    THEN RAISE(ABORT, 'APPROVAL_VERSION_HASH_REQUIRED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_agreement_participants p
    JOIN cooperation_agreement_versions v
      ON v.id = p.agreement_version_id
     AND v.cooperation_id = p.cooperation_id
    JOIN organization_mandates m
      ON m.id = NEW.mandate_id
    JOIN memberships ms
      ON ms.user_id = NEW.representative_user_id
     AND ms.organization_id = NEW.organization_id
     AND ms.status = 'active'
    JOIN users u
      ON u.id = NEW.representative_user_id
     AND u.status = 'active'
    WHERE p.agreement_version_id = NEW.agreement_version_id
      AND p.organization_id = NEW.organization_id
      AND v.cooperation_id = NEW.cooperation_id
      AND v.content_hash = NEW.content_hash
      AND m.organization_id = NEW.organization_id
      AND m.representative_user_id = NEW.representative_user_id
      AND m.scope = 'approve_agreement'
      AND m.revoked_at IS NULL
      AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
      AND (m.ends_at IS NULL OR datetime(m.ends_at) > CURRENT_TIMESTAMP)
      AND v.status = 'pending_approval'
  ) THEN RAISE(ABORT, 'APPROVAL_NOT_AUTHORIZED_OR_HASH_MISMATCH') END;
END;

CREATE TRIGGER trg_approval_rejection_closes_version
AFTER INSERT ON cooperation_approvals
WHEN NEW.decision = 'rejected'
BEGIN
  UPDATE cooperation_agreement_versions
  SET status = 'rejected'
  WHERE id = NEW.agreement_version_id
    AND status = 'pending_approval';
END;

CREATE TRIGGER trg_agreement_status_transition
BEFORE UPDATE OF status ON cooperation_agreement_versions
WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN NOT (
    (OLD.status = 'draft' AND NEW.status IN ('pending_approval','cancelled'))
    OR (OLD.status = 'pending_approval' AND NEW.status IN ('approved','rejected','superseded','cancelled'))
    OR (OLD.status = 'approved' AND NEW.status IN ('active','superseded','cancelled'))
    OR (OLD.status = 'active' AND NEW.status IN ('completed','cancelled'))
  ) THEN RAISE(ABORT, 'INVALID_AGREEMENT_STATUS_TRANSITION') END;

  SELECT CASE WHEN NEW.status = 'approved' AND (
    (SELECT COUNT(*) FROM cooperation_agreement_participants
     WHERE agreement_version_id = NEW.id)
    <>
    (SELECT COUNT(*) FROM cooperation_approvals
     WHERE agreement_version_id = NEW.id AND decision = 'approved')
  ) THEN RAISE(ABORT, 'ALL_ORGANIZATIONS_MUST_APPROVE') END;

  SELECT CASE WHEN NEW.status = 'approved' AND EXISTS (
    SELECT 1
    FROM cooperation_agreement_participants p
    WHERE p.agreement_version_id = NEW.id
      AND NOT EXISTS (
        SELECT 1 FROM cooperation_approvals a
        WHERE a.agreement_version_id = NEW.id
          AND a.organization_id = p.organization_id
          AND a.decision = 'approved'
          AND a.content_hash = NEW.content_hash
      )
  ) THEN RAISE(ABORT, 'MISSING_POSITIVE_APPROVAL_FOR_VERSION') END;

  SELECT CASE WHEN NEW.status = 'active' AND NOT EXISTS (
    SELECT 1
    FROM cooperation_approvals a
    WHERE a.agreement_version_id = NEW.id
      AND a.decision = 'approved'
  ) THEN RAISE(ABORT, 'ACTIVE_AGREEMENT_REQUIRES_APPROVALS') END;
END;

CREATE TRIGGER trg_agreement_status_audit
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
    NEW.created_by,
    'AGREEMENT_STATUS_CHANGED',
    'agreement_version',
    NEW.id,
    json_object('from', OLD.status, 'to', NEW.status,
                'version', NEW.version_number,
                'content_hash', NEW.content_hash)
  );
END;

CREATE TRIGGER trg_cooperation_status_transition
BEFORE UPDATE OF status ON cooperations
WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN NOT (
    (OLD.status = 'proposed' AND NEW.status IN ('negotiating','cancelled'))
    OR (OLD.status = 'negotiating' AND NEW.status IN ('agreement_pending','cancelled'))
    OR (OLD.status = 'agreement_pending' AND NEW.status IN ('active','cancelled'))
    OR (OLD.status = 'active' AND NEW.status IN ('completed','cancelled'))
  ) THEN RAISE(ABORT, 'INVALID_COOPERATION_STATUS_TRANSITION') END;

  SELECT CASE WHEN NEW.status = 'active' AND NOT EXISTS (
    SELECT 1
    FROM cooperation_agreement_versions v
    WHERE v.cooperation_id = NEW.id
      AND v.status = 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM cooperation_agreement_participants p
        WHERE p.agreement_version_id = v.id
          AND NOT EXISTS (
            SELECT 1
            FROM cooperation_approvals a
            WHERE a.agreement_version_id = v.id
              AND a.organization_id = p.organization_id
              AND a.decision = 'approved'
              AND a.content_hash = v.content_hash
          )
      )
  ) THEN RAISE(ABORT, 'COOPERATION_REQUIRES_FULLY_APPROVED_ACTIVE_AGREEMENT') END;

  SELECT CASE WHEN NEW.status = 'active' AND EXISTS (
    SELECT 1
    FROM cooperation_agreement_versions v
    JOIN cooperation_agreement_participants p
      ON p.agreement_version_id = v.id
    WHERE v.cooperation_id = NEW.id
      AND v.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.organization_id = p.organization_id
          AND m.status = 'active'
      )
  ) THEN RAISE(ABORT, 'PARTICIPATING_ORGANIZATION_HAS_NO_ACTIVE_MEMBER') END;
END;

CREATE TRIGGER trg_cooperation_status_audit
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
    NEW.initiator_user_id,
    'COOPERATION_STATUS_CHANGED',
    'cooperation',
    NEW.id,
    json_object('from', OLD.status, 'to', NEW.status)
  );
END;

CREATE TRIGGER trg_commitment_audit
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
    NEW.submitted_by,
    'COMMITMENT_CREATED',
    'commitment',
    NEW.id,
    json_object('type', NEW.commitment_type, 'status', NEW.status)
  );
END;

CREATE TRIGGER trg_invitation_audit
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
    NEW.responded_by,
    'INVITATION_STATUS_CHANGED',
    'invitation',
    NEW.id,
    json_object('from', OLD.status, 'to', NEW.status)
  );
END;

CREATE TRIGGER trg_approval_audit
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
    NEW.representative_user_id,
    'AGREEMENT_APPROVAL_RECORDED',
    'approval',
    NEW.id,
    json_object('decision', NEW.decision,
                'agreement_version_id', NEW.agreement_version_id,
                'content_hash', NEW.content_hash)
  );
END;

CREATE TRIGGER trg_audit_log_no_update
BEFORE UPDATE ON cooperation_audit_log
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_AUDIT_IMMUTABLE');
END;

CREATE TRIGGER trg_audit_log_no_delete
BEFORE DELETE ON cooperation_audit_log
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_AUDIT_IMMUTABLE');
END;
`;

const checksum = createHash("sha256").update(sql).digest("hex");
let db = new DatabaseSync(dbPath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  const v1 = db.prepare(
    "SELECT checksum FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_001");

  if (!v1 || v1.checksum !== expectedV1) {
    throw new Error("REFUS : COOPERATION_001 absente ou checksum différent.");
  }

  if (db.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?"
  ).get("COOPERATION_002")) {
    throw new Error("REFUS : COOPERATION_002 déjà enregistrée.");
  }

  const duplicatePending = db.prepare(`
    SELECT cooperation_id, organization_id, COUNT(*) AS n
    FROM cooperation_invitations
    WHERE status = 'pending'
    GROUP BY cooperation_id, organization_id
    HAVING COUNT(*) > 1
  `).all();

  if (duplicatePending.length) {
    throw new Error("REFUS : invitations pending en doublon.");
  }

  const approvalColumns = db.prepare(
    "PRAGMA table_info(cooperation_approvals)"
  ).all().map(x => x.name);

  const invitationColumns = db.prepare(
    "PRAGMA table_info(cooperation_invitations)"
  ).all().map(x => x.name);

  if (approvalColumns.includes("cooperation_id")
      || approvalColumns.includes("content_hash")
      || invitationColumns.includes("expires_at")) {
    throw new Error("REFUS : colonnes 002 déjà présentes.");
  }

  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();
  db = null;

  const backup = `${dbPath}.before-cooperation-002-${Date.now()}.bak`;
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
      "COOPERATION_002",
      "COOPÉRER V1 - intégrité des engagements, invitations et accords",
      checksum
    );

    const fkErrors = db.prepare("PRAGMA foreign_key_check").all();
    if (fkErrors.length) {
      throw new Error(`ERREURS FK : ${JSON.stringify(fkErrors)}`);
    }

    const missingColumns = [
      ["cooperation_invitations", "expires_at"],
      ["cooperation_approvals", "cooperation_id"],
      ["cooperation_approvals", "content_hash"]
    ].filter(([table, column]) =>
      !db.prepare(`PRAGMA table_info("${table}")`).all()
        .some(x => x.name === column)
    );

    if (missingColumns.length) {
      throw new Error(`COLONNES MANQUANTES : ${JSON.stringify(missingColumns)}`);
    }

    db.exec("COMMIT");

    console.log("MIGRATION : COOPERATION_002");
    console.log("CHECKSUM :", checksum);
    console.log("BACKUP :", backup);
    console.log("FOREIGN KEY CHECK : OK");
    console.log("RESULTAT : MIGRATION VALIDEE");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
} finally {
  try { db?.close(); } catch {}
}
