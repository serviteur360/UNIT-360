import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";

const actualData = path.resolve(process.env.UNIT360_DATA_DIR || "");
const dbPath = path.join(actualData, "database.sqlite");


if (!existsSync(dbPath)) {
  throw new Error("REFUS : base isolée introuvable.");
}
if (process.env.UNIT360_COOPERATION_ALLOW_MIGRATION !== "YES") {
  throw new Error("REFUS : confirmation explicite de migration absente.");
}

const sql = `
CREATE TABLE platform_authorities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  authority_key TEXT NOT NULL,
  scope TEXT NOT NULL,
  granted_by TEXT NOT NULL REFERENCES users(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX uq_platform_authority_active
ON platform_authorities(user_id, authority_key, scope)
WHERE revoked_at IS NULL;

CREATE TABLE platform_governance_events (
  id TEXT PRIMARY KEY,
  authority_id TEXT NOT NULL REFERENCES platform_authorities(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  event_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE organization_governance_claims (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  claimant_user_id TEXT NOT NULL REFERENCES users(id),
  claim_type TEXT NOT NULL,
  evidence_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','verified','rejected','expired')),
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE organization_mandates (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  representative_user_id TEXT NOT NULL REFERENCES users(id),
  governance_claim_id TEXT REFERENCES organization_governance_claims(id),
  mandate_type TEXT NOT NULL,
  scope TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  revoked_at TEXT,
  issued_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE organization_mandate_events (
  id TEXT PRIMARY KEY,
  mandate_id TEXT NOT NULL REFERENCES organization_mandates(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  event_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cooperations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  cooperation_type TEXT NOT NULL
    CHECK(cooperation_type IN ('organizational','productive','economic')),
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK(status IN ('proposed','negotiating','agreement_pending','active','completed','cancelled')),
  initiator_user_id TEXT NOT NULL REFERENCES users(id),
  initiator_organization_id TEXT NOT NULL REFERENCES organizations(id),
  linked_project_id TEXT REFERENCES projects(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cooperation_organizations (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT NOT NULL REFERENCES cooperations(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  participation_status TEXT NOT NULL DEFAULT 'invited'
    CHECK(participation_status IN ('invited','accepted','declined','withdrawn')),
  invited_by TEXT NOT NULL REFERENCES users(id),
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(cooperation_id, organization_id),
  UNIQUE(id, cooperation_id, organization_id)
);

CREATE TABLE cooperation_invitations (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT NOT NULL REFERENCES cooperations(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  invited_by TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','accepted','rejected','cancelled')),
  responded_by TEXT REFERENCES users(id),
  responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cooperation_commitments (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT NOT NULL REFERENCES cooperations(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  description TEXT NOT NULL,
  commitment_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'declared'
    CHECK(status IN ('declared','submitted','validated','rejected','withdrawn')),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  validated_by TEXT REFERENCES users(id),
  validated_at TEXT,
  evidence_reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cooperation_agreement_versions (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT NOT NULL REFERENCES cooperations(id),
  version_number INTEGER NOT NULL CHECK(version_number > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft','pending_approval','approved','active','rejected','superseded','cancelled')),
  agreement_text TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  submitted_at TEXT,
  activated_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(cooperation_id, version_number),
  UNIQUE(id, cooperation_id)
);

CREATE TABLE cooperation_agreement_participants (
  id TEXT PRIMARY KEY,
  agreement_version_id TEXT NOT NULL,
  cooperation_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  cooperation_organization_id TEXT NOT NULL,
  snapshot_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(agreement_version_id, cooperation_id)
    REFERENCES cooperation_agreement_versions(id, cooperation_id),
  FOREIGN KEY(cooperation_organization_id, cooperation_id, organization_id)
    REFERENCES cooperation_organizations(id, cooperation_id, organization_id),
  UNIQUE(agreement_version_id, organization_id)
);

CREATE TABLE cooperation_approvals (
  id TEXT PRIMARY KEY,
  agreement_version_id TEXT NOT NULL REFERENCES cooperation_agreement_versions(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  representative_user_id TEXT NOT NULL REFERENCES users(id),
  mandate_id TEXT NOT NULL REFERENCES organization_mandates(id),
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(agreement_version_id, organization_id)
);

CREATE TABLE cooperation_events (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT NOT NULL REFERENCES cooperations(id),
  actor_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cooperation_audit_log (
  id TEXT PRIMARY KEY,
  cooperation_id TEXT REFERENCES cooperations(id),
  organization_id TEXT REFERENCES organizations(id),
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_cooperation_orgs_org
ON cooperation_organizations(organization_id, participation_status);

CREATE INDEX idx_cooperation_orgs_cooperation
ON cooperation_organizations(cooperation_id);

CREATE INDEX idx_cooperation_commitments_org
ON cooperation_commitments(cooperation_id, organization_id);

CREATE INDEX idx_cooperation_agreements
ON cooperation_agreement_versions(cooperation_id, version_number);

CREATE INDEX idx_cooperation_approvals_version
ON cooperation_approvals(agreement_version_id);

CREATE INDEX idx_organization_mandates_validity
ON organization_mandates(organization_id, representative_user_id, starts_at, ends_at);

CREATE TRIGGER trg_cooperation_initiator_membership
BEFORE INSERT ON cooperations
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM memberships
    WHERE user_id = NEW.initiator_user_id
      AND organization_id = NEW.initiator_organization_id
      AND status = 'active'
  ) THEN RAISE(ABORT, 'INITIATOR_MEMBERSHIP_REQUIRED') END;
END;

CREATE TRIGGER trg_cooperation_add_initiator
AFTER INSERT ON cooperations
BEGIN
  INSERT INTO cooperation_organizations (
    id, cooperation_id, organization_id, participation_status,
    invited_by, accepted_at
  ) VALUES (
    lower(hex(randomblob(16))), NEW.id, NEW.initiator_organization_id,
    'accepted', NEW.initiator_user_id, CURRENT_TIMESTAMP
  );
END;

CREATE TRIGGER trg_mandate_claim_identity_insert
BEFORE INSERT ON organization_mandates
WHEN NEW.governance_claim_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM organization_governance_claims c
    WHERE c.id = NEW.governance_claim_id
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.representative_user_id
      AND c.status = 'verified'
  ) THEN RAISE(ABORT, 'MANDATE_CLAIM_NOT_VERIFIED_OR_MISMATCH') END;
END;

CREATE TRIGGER trg_mandate_claim_identity_update
BEFORE UPDATE OF governance_claim_id, organization_id, representative_user_id
ON organization_mandates
WHEN NEW.governance_claim_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM organization_governance_claims c
    WHERE c.id = NEW.governance_claim_id
      AND c.organization_id = NEW.organization_id
      AND c.claimant_user_id = NEW.representative_user_id
      AND c.status = 'verified'
  ) THEN RAISE(ABORT, 'MANDATE_CLAIM_NOT_VERIFIED_OR_MISMATCH') END;
END;

CREATE TRIGGER trg_approval_mandate_validation
BEFORE INSERT ON cooperation_approvals
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM cooperation_agreement_participants p
    JOIN cooperation_agreement_versions v
      ON v.id = p.agreement_version_id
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
      AND m.organization_id = NEW.organization_id
      AND m.representative_user_id = NEW.representative_user_id
      AND m.scope = 'approve_agreement'
      AND m.revoked_at IS NULL
      AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
      AND (m.ends_at IS NULL OR datetime(m.ends_at) > CURRENT_TIMESTAMP)
      AND v.status = 'pending_approval'
  ) THEN RAISE(ABORT, 'APPROVAL_NOT_AUTHORIZED') END;
END;

CREATE TRIGGER trg_approval_no_update
BEFORE UPDATE ON cooperation_approvals
BEGIN
  SELECT RAISE(ABORT, 'APPROVAL_IMMUTABLE');
END;

CREATE TRIGGER trg_approval_no_delete
BEFORE DELETE ON cooperation_approvals
BEGIN
  SELECT RAISE(ABORT, 'APPROVAL_IMMUTABLE');
END;

CREATE TRIGGER trg_cooperation_event_no_update
BEFORE UPDATE ON cooperation_events
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_cooperation_event_no_delete
BEFORE DELETE ON cooperation_events
BEGIN
  SELECT RAISE(ABORT, 'COOPERATION_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_mandate_event_no_update
BEFORE UPDATE ON organization_mandate_events
BEGIN
  SELECT RAISE(ABORT, 'MANDATE_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_mandate_event_no_delete
BEFORE DELETE ON organization_mandate_events
BEGIN
  SELECT RAISE(ABORT, 'MANDATE_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_platform_event_no_update
BEFORE UPDATE ON platform_governance_events
BEGIN
  SELECT RAISE(ABORT, 'PLATFORM_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_platform_event_no_delete
BEFORE DELETE ON platform_governance_events
BEGIN
  SELECT RAISE(ABORT, 'PLATFORM_EVENT_IMMUTABLE');
END;

CREATE TRIGGER trg_agreement_snapshot_no_update
BEFORE UPDATE ON cooperation_agreement_participants
BEGIN
  SELECT RAISE(ABORT, 'AGREEMENT_SNAPSHOT_IMMUTABLE');
END;

CREATE TRIGGER trg_agreement_snapshot_no_delete
BEFORE DELETE ON cooperation_agreement_participants
BEGIN
  SELECT RAISE(ABORT, 'AGREEMENT_SNAPSHOT_IMMUTABLE');
END;

CREATE TRIGGER trg_agreement_text_frozen
BEFORE UPDATE OF agreement_text, content_hash, cooperation_id, version_number
ON cooperation_agreement_versions
WHEN OLD.status <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'AGREEMENT_VERSION_FROZEN');
END;
`;

const version = "COOPERATION_001";
const checksum = createHash("sha256").update(sql).digest("hex");

const requiredBase = [
  "users",
  "organizations",
  "memberships",
  "projects"
];

const newTables = [
  "platform_authorities",
  "platform_governance_events",
  "organization_governance_claims",
  "organization_mandates",
  "organization_mandate_events",
  "cooperations",
  "cooperation_organizations",
  "cooperation_invitations",
  "cooperation_commitments",
  "cooperation_agreement_versions",
  "cooperation_agreement_participants",
  "cooperation_approvals",
  "cooperation_events",
  "cooperation_audit_log"
];

const db = new DatabaseSync(dbPath);
try {
  db.exec("PRAGMA foreign_keys = ON");

  const existing = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `).all().map(x => x.name);

  for (const name of requiredBase) {
    if (!existing.includes(name)) {
      throw new Error(`DEPENDANCE ABSENTE : ${name}`);
    }
  }

  const registry = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
  ).get();

  if (!registry) {
    throw new Error("REGISTRE ABSENT : schema_migrations.");
  }

  const registryColumns = db.prepare(
    "PRAGMA table_info(schema_migrations)"
  ).all().map(column => column.name);

  for (const column of ["version", "name", "checksum", "applied_at"]) {
    if (!registryColumns.includes(column)) {
      throw new Error(`COLONNE ABSENTE DU REGISTRE : ${column}`);
    }
  }

  for (const name of newTables) {
    if (existing.includes(name)) {
      throw new Error(`REFUS : objet déjà présent : ${name}`);
    }
  }

  const backup = `${dbPath}.before-cooperation-${Date.now()}.bak`;
  db.exec("PRAGMA wal_checkpoint(FULL)");
  db.close();

  copyFileSync(dbPath, backup);
  console.log("SAUVEGARDE :", backup);

  const target = new DatabaseSync(dbPath);
  try {
    target.exec("PRAGMA foreign_keys = ON");
    target.exec("BEGIN IMMEDIATE");
    target.exec(sql);

    target.prepare(`
      INSERT INTO schema_migrations(version, name, checksum)
      VALUES (?, ?, ?)
    `).run(version, "COOPÉRER V1 - gouvernance et accords", checksum);

    const missing = newTables.filter(name =>
      !target.prepare(`
        SELECT 1 AS ok FROM sqlite_master
        WHERE type='table' AND name=?
      `).get(name)
    );

    if (missing.length) {
      throw new Error(`TABLES NON CRÉÉES : ${missing.join(", ")}`);
    }

    const fkErrors = target.prepare("PRAGMA foreign_key_check").all();
    if (fkErrors.length) {
      throw new Error(`ERREURS DE CLÉS ÉTRANGÈRES : ${JSON.stringify(fkErrors)}`);
    }

    target.exec("COMMIT");

    console.log("MIGRATION :", version);
    console.log("EMPREINTE SHA256 :", checksum);
    console.log("TABLES COOPÉRER :", newTables.length);
    console.log("TRIGGERS :", target.prepare(`
      SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger'
    `).get().n);
    console.log("FOREIGN KEY CHECK : OK");
    console.log("RESULTAT : MIGRATION VALIDÉE");
  } catch (error) {
    try { target.exec("ROLLBACK"); } catch {}
    throw error;
  } finally {
    target.close();
  }
} catch (error) {
  try { db.close(); } catch {}
  console.error("MIGRATION REFUSÉE OU ÉCHOUÉE :", error.message);
  process.exitCode = 1;
}
