const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync('./data/comptabilite.sqlite');

try {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('BEGIN IMMEDIATE');

  db.exec(`
    -- Une écriture doit utiliser le journal et l'exercice
    -- de sa propre entreprise.
    CREATE TRIGGER IF NOT EXISTS trg_entry_org_insert
    BEFORE INSERT ON entries
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM journals
        WHERE id = NEW.journal_id
          AND organization_id = NEW.organization_id
      ) THEN RAISE(ABORT, 'Journal d une autre entreprise') END;

      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM fiscal_years
        WHERE id = NEW.fiscal_year_id
          AND organization_id = NEW.organization_id
      ) THEN RAISE(ABORT, 'Exercice d une autre entreprise') END;

      SELECT CASE WHEN NEW.status <> 'DRAFT'
        THEN RAISE(ABORT, 'Une ecriture doit commencer en brouillon')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_entry_org_update
    BEFORE UPDATE OF organization_id, journal_id, fiscal_year_id ON entries
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM journals
        WHERE id = NEW.journal_id
          AND organization_id = NEW.organization_id
      ) THEN RAISE(ABORT, 'Journal d une autre entreprise') END;

      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM fiscal_years
        WHERE id = NEW.fiscal_year_id
          AND organization_id = NEW.organization_id
      ) THEN RAISE(ABORT, 'Exercice d une autre entreprise') END;
    END;

    -- Une ligne ne peut utiliser qu'un compte de l'entreprise
    -- à laquelle appartient son écriture.
    CREATE TRIGGER IF NOT EXISTS trg_line_org_insert
    BEFORE INSERT ON entry_lines
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1
        FROM entries e
        JOIN accounts a ON a.id = NEW.account_id
        WHERE e.id = NEW.entry_id
          AND e.organization_id = a.organization_id
          AND e.status = 'DRAFT'
      ) THEN RAISE(ABORT, 'Compte incompatible ou ecriture non modifiable') END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_line_org_update
    BEFORE UPDATE OF entry_id, account_id ON entry_lines
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1
        FROM entries e
        JOIN accounts a ON a.id = NEW.account_id
        WHERE e.id = NEW.entry_id
          AND e.organization_id = a.organization_id
          AND e.status = 'DRAFT'
      ) THEN RAISE(ABORT, 'Compte incompatible ou ecriture non modifiable') END;
    END;

    -- Une écriture doit être équilibrée avant validation.
    CREATE TRIGGER IF NOT EXISTS trg_entry_post_validation
    BEFORE UPDATE OF status ON entries
    WHEN NEW.status = 'POSTED' AND OLD.status = 'DRAFT'
    BEGIN
      SELECT CASE WHEN (
        SELECT COUNT(*) FROM entry_lines WHERE entry_id = NEW.id
      ) < 2 THEN RAISE(ABORT, 'Une ecriture exige au moins deux lignes') END;

      SELECT CASE WHEN (
        SELECT COALESCE(SUM(debit_minor), 0)
        FROM entry_lines WHERE entry_id = NEW.id
      ) <= 0 THEN RAISE(ABORT, 'Total debit nul') END;

      SELECT CASE WHEN (
        SELECT COALESCE(SUM(debit_minor), 0)
        FROM entry_lines WHERE entry_id = NEW.id
      ) <> (
        SELECT COALESCE(SUM(credit_minor), 0)
        FROM entry_lines WHERE entry_id = NEW.id
      ) THEN RAISE(ABORT, 'Ecriture non equilibree') END;

      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM fiscal_years
        WHERE id = NEW.fiscal_year_id
          AND organization_id = NEW.organization_id
          AND status = 'OPEN'
          AND NEW.date_ecriture BETWEEN start_date AND end_date
      ) THEN RAISE(ABORT, 'Exercice ferme ou date hors exercice') END;
    END;

    -- Une écriture validée devient immuable.
    CREATE TRIGGER IF NOT EXISTS trg_posted_entry_update
    BEFORE UPDATE ON entries
    WHEN OLD.status = 'POSTED'
    BEGIN
      SELECT RAISE(ABORT, 'Ecriture validee non modifiable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_posted_entry_delete
    BEFORE DELETE ON entries
    WHEN OLD.status = 'POSTED'
    BEGIN
      SELECT RAISE(ABORT, 'Ecriture validee non supprimable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_posted_line_insert
    BEFORE INSERT ON entry_lines
    WHEN EXISTS (
      SELECT 1 FROM entries
      WHERE id = NEW.entry_id AND status = 'POSTED'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Ecriture validee non modifiable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_posted_line_update
    BEFORE UPDATE ON entry_lines
    WHEN EXISTS (
      SELECT 1 FROM entries
      WHERE id = OLD.entry_id AND status = 'POSTED'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Ecriture validee non modifiable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_posted_line_delete
    BEFORE DELETE ON entry_lines
    WHEN EXISTS (
      SELECT 1 FROM entries
      WHERE id = OLD.entry_id AND status = 'POSTED'
    )
    BEGIN
      SELECT RAISE(ABORT, 'Ecriture validee non modifiable');
    END;
  `);

  db.exec('COMMIT');
  console.log('SUCCES : protections comptables installées.');

} catch (error) {
  try { db.exec('ROLLBACK'); } catch {}
  console.error('ECHEC :', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
