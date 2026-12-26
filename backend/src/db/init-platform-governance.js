import { db } from "./connection.js";

try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS platform_authorities (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      authority_key TEXT NOT NULL,
      scope TEXT NOT NULL,
      granted_by TEXT NOT NULL,
      starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ends_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (granted_by) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_platform_authorities_user
      ON platform_authorities(user_id, authority_key, revoked_at);

    CREATE TABLE IF NOT EXISTS platform_governance_events (
      id TEXT PRIMARY KEY,
      authority_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (authority_id) REFERENCES platform_authorities(id),
      FOREIGN KEY (actor_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_platform_governance_events_authority
      ON platform_governance_events(authority_id, created_at);

    CREATE TABLE IF NOT EXISTS organization_governance_claims (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      claimant_user_id TEXT NOT NULL,
      claim_type TEXT NOT NULL,
      evidence_reference TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'verified', 'rejected')),
      verified_by TEXT,
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (organization_id) REFERENCES organizations(id),
      FOREIGN KEY (claimant_user_id) REFERENCES users(id),
      FOREIGN KEY (verified_by) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_governance_claims_status
      ON organization_governance_claims(status, created_at);

    CREATE INDEX IF NOT EXISTS idx_governance_claims_organization
      ON organization_governance_claims(organization_id, claimant_user_id);

    CREATE TABLE IF NOT EXISTS organization_mandates (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      representative_user_id TEXT NOT NULL,
      governance_claim_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ends_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (organization_id) REFERENCES organizations(id),
      FOREIGN KEY (representative_user_id) REFERENCES users(id),
      FOREIGN KEY (governance_claim_id)
        REFERENCES organization_governance_claims(id)
    );

    CREATE INDEX IF NOT EXISTS idx_organization_mandates_representative
      ON organization_mandates(representative_user_id, revoked_at);

    CREATE INDEX IF NOT EXISTS idx_organization_mandates_organization
      ON organization_mandates(organization_id, scope, revoked_at);

    CREATE TABLE IF NOT EXISTS organization_mandate_events (
      id TEXT PRIMARY KEY,
      mandate_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (mandate_id) REFERENCES organization_mandates(id),
      FOREIGN KEY (actor_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_organization_mandate_events_mandate
      ON organization_mandate_events(mandate_id, created_at);
  `);

  console.log("Gouvernance de plateforme et mandats organisationnels initialisés.");
} finally {
  db.close();
}
