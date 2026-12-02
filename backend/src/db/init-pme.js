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

  console.log("UNITÉ 360 PME : table pme_details vérifiée.");
} finally {
  db.close();
}
