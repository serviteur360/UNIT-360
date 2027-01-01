const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync('./data/comptabilite.sqlite');

try {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('BEGIN IMMEDIATE');

  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      currency TEXT NOT NULL DEFAULT 'CDF',
      decimal_places INTEGER NOT NULL DEFAULT 0
        CHECK(decimal_places IN (0, 2)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner','admin','accountant','viewer')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(organization_id, user_id),
      FOREIGN KEY(organization_id) REFERENCES organizations(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      account_class INTEGER NOT NULL CHECK(account_class BETWEEN 1 AND 9),
      nature TEXT NOT NULL CHECK(nature IN ('ACTIF','PASSIF','CHARGE','PRODUIT','MIXTE')),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(organization_id, code),
      FOREIGN KEY(organization_id) REFERENCES organizations(id)
    );

    CREATE TABLE IF NOT EXISTS journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('ACHAT','VENTE','BANQUE','CAISSE','OD','AN')),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
      UNIQUE(organization_id, code),
      FOREIGN KEY(organization_id) REFERENCES organizations(id)
    );

    CREATE TABLE IF NOT EXISTS fiscal_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK(status IN ('OPEN','CLOSED')),
      CHECK(start_date <= end_date),
      UNIQUE(organization_id, label),
      FOREIGN KEY(organization_id) REFERENCES organizations(id)
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      journal_id INTEGER NOT NULL,
      fiscal_year_id INTEGER NOT NULL,
      entry_number TEXT NOT NULL,
      numero_piece TEXT,
      date_ecriture TEXT NOT NULL,
      libelle TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK(status IN ('DRAFT','POSTED')),
      created_by INTEGER NOT NULL,
      posted_by INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      posted_at TEXT,
      UNIQUE(organization_id, journal_id, entry_number),
      FOREIGN KEY(organization_id) REFERENCES organizations(id),
      FOREIGN KEY(journal_id) REFERENCES journals(id),
      FOREIGN KEY(fiscal_year_id) REFERENCES fiscal_years(id),
      FOREIGN KEY(created_by) REFERENCES users(id),
      FOREIGN KEY(posted_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS entry_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      libelle TEXT,
      debit_minor INTEGER NOT NULL DEFAULT 0 CHECK(debit_minor >= 0),
      credit_minor INTEGER NOT NULL DEFAULT 0 CHECK(credit_minor >= 0),
      CHECK(
        (debit_minor > 0 AND credit_minor = 0)
        OR (credit_minor > 0 AND debit_minor = 0)
      ),
      FOREIGN KEY(entry_id) REFERENCES entries(id),
      FOREIGN KEY(account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(organization_id) REFERENCES organizations(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_memberships_user
      ON memberships(user_id);

    CREATE INDEX IF NOT EXISTS idx_accounts_org
      ON accounts(organization_id, code);

    CREATE INDEX IF NOT EXISTS idx_entries_org_date
      ON entries(organization_id, date_ecriture);

    CREATE INDEX IF NOT EXISTS idx_entry_lines_entry
      ON entry_lines(entry_id);

    CREATE INDEX IF NOT EXISTS idx_audit_org_date
      ON audit_logs(organization_id, created_at);
  `);

  db.exec('COMMIT');
  console.log('Migration comptable exécutée avec succès.');

} catch (error) {
  try { db.exec('ROLLBACK'); } catch {}
  console.error('Échec de la migration :', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
