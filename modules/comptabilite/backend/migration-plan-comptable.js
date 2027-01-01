require('dotenv').config();

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const dbPath = path.resolve(
  process.env.DB_PATH || './data/comptabilite.sqlite'
);

const backupPath = path.resolve(
  './backups/avant-migration-plan-comptable-2026-12-31.sqlite'
);

if (!fs.existsSync(backupPath)) {
  throw new Error('Sauvegarde introuvable. Migration refusée.');
}

if (!fs.existsSync(dbPath)) {
  throw new Error('Base principale introuvable.');
}

// Vérification de la sauvegarde avant toute intervention.
const backup = new DatabaseSync(backupPath);

try {
  const integrity = backup.prepare('PRAGMA integrity_check').get();

  if (integrity.integrity_check !== 'ok') {
    throw new Error('Sauvegarde non intègre.');
  }
} finally {
  backup.close();
}

const db = new DatabaseSync(dbPath);

try {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('BEGIN IMMEDIATE');

  const columns = db.prepare(
    'PRAGMA table_info(accounts)'
  ).all();

  const names = columns.map(column => column.name);

  if (!names.includes('id') ||
      !names.includes('organization_id') ||
      !names.includes('code') ||
      !names.includes('account_class')) {
    throw new Error('Structure accounts inattendue.');
  }

  if (names.includes('parent_account_id') ||
      names.includes('allow_entries')) {
    throw new Error('Migration déjà commencée ou colonnes existantes.');
  }

  // Hiérarchie des comptes.
  db.exec(`
    ALTER TABLE accounts
    ADD COLUMN parent_account_id INTEGER
    REFERENCES accounts(id)
    CHECK (
      parent_account_id IS NULL
      OR parent_account_id <> id
    );

    ALTER TABLE accounts
    ADD COLUMN allow_entries INTEGER NOT NULL DEFAULT 1
    CHECK (allow_entries IN (0, 1));

    CREATE INDEX idx_accounts_parent
    ON accounts(parent_account_id);
  `);

  // Contrôle à la création d'un sous-compte.
  db.exec(`
    CREATE TRIGGER trg_account_parent_insert
    BEFORE INSERT ON accounts
    WHEN NEW.parent_account_id IS NOT NULL
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1
        FROM accounts p
        WHERE p.id = NEW.parent_account_id
          AND p.organization_id = NEW.organization_id
          AND p.account_class = NEW.account_class
          AND p.allow_entries = 0
          AND length(NEW.code) > length(p.code)
          AND substr(NEW.code, 1, length(p.code)) = p.code
      )
      THEN RAISE(ABORT, 'Parent comptable invalide')
      END;
    END;
  `);

  // Contrôle à la modification du rattachement.
  db.exec(`
    CREATE TRIGGER trg_account_parent_update
    BEFORE UPDATE OF
      parent_account_id, organization_id, account_class, code
    ON accounts
    WHEN NEW.parent_account_id IS NOT NULL
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1
        FROM accounts p
        WHERE p.id = NEW.parent_account_id
          AND p.organization_id = NEW.organization_id
          AND p.account_class = NEW.account_class
          AND p.allow_entries = 0
          AND length(NEW.code) > length(p.code)
          AND substr(NEW.code, 1, length(p.code)) = p.code
      )
      THEN RAISE(ABORT, 'Parent comptable invalide')
      END;

      SELECT CASE WHEN EXISTS (
        WITH RECURSIVE chain(id, parent_account_id) AS (
          SELECT id, parent_account_id
          FROM accounts
          WHERE id = NEW.parent_account_id

          UNION

          SELECT a.id, a.parent_account_id
          FROM accounts a
          JOIN chain c ON a.id = c.parent_account_id
        )
        SELECT 1 FROM chain WHERE id = NEW.id
      )
      THEN RAISE(ABORT, 'Boucle hierarchique interdite')
      END;
    END;
  `);

  // Un compte qui possède des enfants ne peut pas devenir imputable.
  db.exec(`
    CREATE TRIGGER trg_account_parent_role
    BEFORE UPDATE OF allow_entries ON accounts
    WHEN NEW.allow_entries = 1
      AND EXISTS (
        SELECT 1
        FROM accounts child
        WHERE child.parent_account_id = OLD.id
      )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Un compte parent ne peut pas devenir imputable'
      );
    END;
  `);

  // Un compte déjà utilisé ne peut pas devenir non imputable.
  db.exec(`
    CREATE TRIGGER trg_account_used_role
    BEFORE UPDATE OF allow_entries ON accounts
    WHEN NEW.allow_entries = 0
      AND EXISTS (
        SELECT 1
        FROM entry_lines
        WHERE account_id = OLD.id
      )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Compte utilise : changement de statut interdit'
      );
    END;
  `);

  // Les caractéristiques d'un parent ne peuvent pas être
  // modifiées si cela risque de désorganiser ses enfants.
  db.exec(`
    CREATE TRIGGER trg_account_parent_structure
    BEFORE UPDATE OF code, account_class, organization_id
    ON accounts
    WHEN EXISTS (
      SELECT 1
      FROM accounts child
      WHERE child.parent_account_id = OLD.id
    )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Compte parent avec enfants : modification interdite'
      );
    END;
  `);

  db.exec('COMMIT');

  console.log('MIGRATION TERMINÉE.');
  console.log('Colonnes hiérarchiques ajoutées.');
  console.log('Index hiérarchique créé.');
  console.log('Déclencheurs de protection installés.');

} catch (error) {
  try {
    db.exec('ROLLBACK');
  } catch {}

  console.error('ÉCHEC DE LA MIGRATION :', error.message);
  process.exitCode = 1;

} finally {
  db.close();
}
