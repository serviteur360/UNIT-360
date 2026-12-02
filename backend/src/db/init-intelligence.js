import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const databasePath = fileURLToPath(
  new URL("../../database.sqlite", import.meta.url)
);

const db = new DatabaseSync(databasePath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  db.exec("BEGIN IMMEDIATE");

  db.exec(`
    CREATE TABLE IF NOT EXISTS intelligence_records (
      id TEXT PRIMARY KEY,

      organization_id TEXT NOT NULL,
      author_id TEXT NOT NULL,

      record_type TEXT NOT NULL
        CHECK (
          record_type IN (
            'OBSERVATION',
            'PREUVE',
            'PROBLEME',
            'HYPOTHESE',
            'IDEE',
            'OPPORTUNITE',
            'ANALYSE',
            'DECISION',
            'ACTION',
            'RESULTAT',
            'LECON'
          )
        ),

      title TEXT NOT NULL,
      content TEXT NOT NULL,

      source TEXT,

      verification_status TEXT NOT NULL DEFAULT 'unverified'
        CHECK (
          verification_status IN (
            'unverified',
            'declared',
            'partially_verified',
            'verified',
            'disputed'
          )
        ),

      confidentiality TEXT NOT NULL DEFAULT 'organization'
        CHECK (
          confidentiality IN ('private', 'organization')
        ),

      entity_type TEXT
        CHECK (
          entity_type IS NULL OR
          entity_type IN (
            'pme',
            'project',
            'task',
            'organization',
            'user',
            'ecosystem',
            'general'
          )
        ),

      entity_id TEXT,

      related_record_id TEXT,

      metadata_json TEXT
        CHECK (
          metadata_json IS NULL OR json_valid(metadata_json)
        ),

      archived_at TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      CHECK (
        (entity_type IS NULL AND entity_id IS NULL)
        OR
        (entity_type IS NOT NULL AND entity_id IS NOT NULL)
      ),

      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON DELETE RESTRICT,

      FOREIGN KEY (author_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

      FOREIGN KEY (related_record_id)
        REFERENCES intelligence_records(id)
        ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_intelligence_organization
    ON intelligence_records(organization_id);

    CREATE INDEX IF NOT EXISTS idx_intelligence_author
    ON intelligence_records(author_id);

    CREATE INDEX IF NOT EXISTS idx_intelligence_type
    ON intelligence_records(record_type);

    CREATE INDEX IF NOT EXISTS idx_intelligence_verification
    ON intelligence_records(verification_status);

    CREATE INDEX IF NOT EXISTS idx_intelligence_entity
    ON intelligence_records(entity_type, entity_id);

    CREATE INDEX IF NOT EXISTS idx_intelligence_created
    ON intelligence_records(organization_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_intelligence_active
    ON intelligence_records(organization_id, archived_at);
  `);

  db.exec("COMMIT");

  console.log("INTELLIGENCE CORE V1 : migration réussie.");
  console.log("Table intelligence_records créée ou déjà présente.");
  console.log("Index et relations vérifiés.");

} catch (error) {
  try {
    db.exec("ROLLBACK");
  } catch {}

  console.error("ERREUR MIGRATION INTELLIGENCE :", error);
  process.exitCode = 1;

} finally {
  db.close();
}
