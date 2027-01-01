-- ============================================================
-- STANDARDS OHADA : Rapprochement, Sauvegardes, Audit
-- ============================================================

-- Rapprochement bancaire
CREATE TABLE IF NOT EXISTS rapprochement_bancaire (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  exercice_id INTEGER NOT NULL,
  compte_bancaire TEXT NOT NULL, -- 5121, 5211...
  date_rapprochement DATE NOT NULL,
  solde_releve REAL NOT NULL,
  solde_comptable REAL NOT NULL,
  ecart REAL NOT NULL,
  statut TEXT DEFAULT 'EN_COURS' CHECK(statut IN ('EN_COURS','VALIDE','ECART')),
  operations_non_pointees TEXT, -- JSON
  created_by INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (exercice_id) REFERENCES exercices(id)
);

-- Sauvegardes
CREATE TABLE IF NOT EXISTS sauvegardes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER,
  type TEXT NOT NULL CHECK(type IN ('AUTO_QUOTIDIENNE','AUTO_MENSUELLE','AUTO_ANNUELLE','MANUELLE')),
  chemin_fichier TEXT NOT NULL,
  taille_octets INTEGER,
  hash_sha256 TEXT,
  date_sauvegarde DATETIME DEFAULT CURRENT_TIMESTAMP,
  statut TEXT DEFAULT 'OK' CHECK(statut IN ('OK','ERREUR')),
  created_by INTEGER
);

-- Journal d'audit (enrichi)
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  old_value TEXT,
  new_value TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Signature électronique du journal
CREATE TABLE IF NOT EXISTS signatures_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  exercice_id INTEGER NOT NULL,
  date_signature DATETIME DEFAULT CURRENT_TIMESTAMP,
  hash_contenu TEXT NOT NULL,
  hash_precedent TEXT,
  algorithme TEXT DEFAULT 'SHA256',
  signataire_user_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE INDEX IF NOT EXISTS idx_rapprochement_compte ON rapprochement_bancaire(organization_id, compte_bancaire);
CREATE INDEX IF NOT EXISTS idx_sauvegardes_date ON sauvegardes(date_sauvegarde);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
