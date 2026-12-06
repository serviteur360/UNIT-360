import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const databasePath = fileURLToPath(
  new URL("../../database.sqlite", import.meta.url)
);

const db = new DatabaseSync(databasePath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS pme_details (
      organization_id TEXT PRIMARY KEY,
      sector TEXT NOT NULL,
      legal_form TEXT,
      manager_name TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      employee_count INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON DELETE CASCADE,
      CHECK (
        employee_count IS NULL OR employee_count >= 0
      )
    );

    CREATE INDEX IF NOT EXISTS idx_pme_details_sector
    ON pme_details(sector);
  `);


    db.exec(`
      CREATE TABLE IF NOT EXISTS pme_diagnostics (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        confidentiality TEXT NOT NULL DEFAULT 'private'
          CHECK (confidentiality IN ('private', 'organization')),
        status TEXT NOT NULL DEFAULT 'draft'
          CHECK (status IN ('draft', 'active', 'completed')),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS pme_diagnostic_items (
        id TEXT PRIMARY KEY,
        diagnostic_id TEXT NOT NULL,
        domain TEXT NOT NULL CHECK (domain IN (
          'management', 'finance', 'sales',
          'operations', 'human_resources', 'strategy'
        )),
        finding_type TEXT NOT NULL
          CHECK (finding_type IN ('strength', 'difficulty')),
        description TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'medium'
          CHECK (priority IN ('low', 'medium', 'high', 'critical')),
        recommendation TEXT,
        status TEXT NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'in_progress', 'resolved')),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (diagnostic_id) REFERENCES pme_diagnostics(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS pme_diagnostic_actions (
        id TEXT PRIMARY KEY,
        diagnostic_id TEXT NOT NULL,
        item_id TEXT,
        title TEXT NOT NULL,
        description TEXT,
        responsible_user_id TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
        result TEXT,
        learning TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (diagnostic_id) REFERENCES pme_diagnostics(id) ON DELETE CASCADE,
        FOREIGN KEY (item_id) REFERENCES pme_diagnostic_items(id) ON DELETE SET NULL,
        FOREIGN KEY (responsible_user_id) REFERENCES users(id),
        FOREIGN KEY (created_by) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS pme_diagnostic_action_history (
        id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL,
        diagnostic_id TEXT NOT NULL,
        status TEXT NOT NULL,
        result TEXT,
        learning TEXT,
        recorded_by TEXT NOT NULL,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (action_id)
          REFERENCES pme_diagnostic_actions(id) ON DELETE CASCADE,
        FOREIGN KEY (diagnostic_id)
          REFERENCES pme_diagnostics(id) ON DELETE CASCADE,
        FOREIGN KEY (recorded_by)
          REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_pme_action_history_action
        ON pme_diagnostic_action_history(action_id, recorded_at);

      CREATE INDEX IF NOT EXISTS idx_pme_diagnostics_org
        ON pme_diagnostics(organization_id);

      CREATE INDEX IF NOT EXISTS idx_pme_diagnostic_items_parent
        ON pme_diagnostic_items(diagnostic_id);

      CREATE INDEX IF NOT EXISTS idx_pme_diagnostic_actions_parent
        ON pme_diagnostic_actions(diagnostic_id);
    `);

    // MIGRATION ADDITIVE : résultat et apprentissage des actions
    const actionColumns = new Set(
      db.prepare("PRAGMA table_info(pme_diagnostic_actions)")
        .all()
        .map(column => column.name)
    );

    if (!actionColumns.has("result")) {
      db.exec("ALTER TABLE pme_diagnostic_actions ADD COLUMN result TEXT");
    }

    if (!actionColumns.has("learning")) {
      db.exec("ALTER TABLE pme_diagnostic_actions ADD COLUMN learning TEXT");
    }


    // Liaison traçable entre diagnostics, projets et tâches
    const taskColumns = new Set(
      db.prepare("PRAGMA table_info(tasks)").all().map(c => c.name)
    );

    if (!taskColumns.has("source_action_id")) {
      db.exec("ALTER TABLE tasks ADD COLUMN source_action_id TEXT");
    }

    if (!taskColumns.has("source_item_id")) {
      db.exec("ALTER TABLE tasks ADD COLUMN source_item_id TEXT");
    }

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_source_action
      ON tasks(source_action_id)
      WHERE source_action_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS project_diagnostics (
        project_id TEXT NOT NULL,
        diagnostic_id TEXT NOT NULL,
        linked_by TEXT NOT NULL,
        linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (project_id, diagnostic_id),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (diagnostic_id) REFERENCES pme_diagnostics(id) ON DELETE CASCADE,
        FOREIGN KEY (linked_by) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_project_diagnostics_diagnostic
      ON project_diagnostics(diagnostic_id);
    `);

    console.log("UNITÉ 360 PME : tables de diagnostic vérifiées.");
} finally {
  db.close();
}
