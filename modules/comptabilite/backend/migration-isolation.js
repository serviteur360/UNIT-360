const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync('./data/comptabilite.sqlite');

try {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('BEGIN IMMEDIATE');

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_account_org_protection
    BEFORE UPDATE OF organization_id ON accounts
    WHEN NEW.organization_id <> OLD.organization_id
      AND EXISTS (
        SELECT 1 FROM entry_lines
        WHERE account_id = OLD.id
      )
    BEGIN
      SELECT RAISE(ABORT,
        'Compte deja utilise : transfert interdit');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_org_protection
    BEFORE UPDATE OF organization_id ON journals
    WHEN NEW.organization_id <> OLD.organization_id
      AND EXISTS (
        SELECT 1 FROM entries
        WHERE journal_id = OLD.id
      )
    BEGIN
      SELECT RAISE(ABORT,
        'Journal deja utilise : transfert interdit');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_fiscal_org_protection
    BEFORE UPDATE OF organization_id ON fiscal_years
    WHEN NEW.organization_id <> OLD.organization_id
      AND EXISTS (
        SELECT 1 FROM entries
        WHERE fiscal_year_id = OLD.id
      )
    BEGIN
      SELECT RAISE(ABORT,
        'Exercice deja utilise : transfert interdit');
    END;
  `);

  db.exec('COMMIT');
  console.log('SUCCES : protections d’appartenance installées.');

} catch (error) {
  try { db.exec('ROLLBACK'); } catch {}
  console.error('ECHEC :', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
