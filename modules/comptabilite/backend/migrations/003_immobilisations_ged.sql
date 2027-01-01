-- ============================================================
-- IMMOBILISATIONS + AMORTISSEMENTS + PIÈCES JUSTIFICATIVES
-- Conforme SYSCOHADA révisé / SYCEBNL
-- ============================================================

-- Immobilisations
CREATE TABLE IF NOT EXISTS immobilisations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  exercice_id INTEGER NOT NULL,
  code TEXT UNIQUE NOT NULL,
  designation TEXT NOT NULL,
  categorie TEXT NOT NULL, -- TERRAIN, BATIMENT, MATERIEL, VEHICULE, MOBILIER, LOGICIEL, AUTRE
  compte_immobilisation TEXT NOT NULL, -- 241, 245, 244, 212...
  compte_amortissement TEXT, -- 282, 281...
  date_acquisition DATE NOT NULL,
  valeur_acquisition REAL NOT NULL,
  duree_ans INTEGER DEFAULT 5,
  methode TEXT DEFAULT 'LINEAIRE' CHECK(methode IN ('LINEAIRE','DEGRESSIF')),
  valeur_residuelle REAL DEFAULT 0,
  statut TEXT DEFAULT 'ACTIF' CHECK(statut IN ('ACTIF','CEDE','REFORME')),
  date_cession DATE,
  prix_cession REAL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (exercice_id) REFERENCES exercices(id)
);

-- Amortissements (1 ligne par immobilisation et par exercice)
CREATE TABLE IF NOT EXISTS amortissements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  immobilisation_id INTEGER NOT NULL,
  exercice_id INTEGER NOT NULL,
  date_debut DATE NOT NULL,
  date_fin DATE NOT NULL,
  dotation REAL NOT NULL,
  amortissement_cumule REAL NOT NULL,
  valeur_nette_comptable REAL NOT NULL,
  ecriture_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(immobilisation_id, exercice_id),
  FOREIGN KEY (immobilisation_id) REFERENCES immobilisations(id) ON DELETE CASCADE,
  FOREIGN KEY (exercice_id) REFERENCES exercices(id),
  FOREIGN KEY (ecriture_id) REFERENCES ecritures(id)
);

-- Pièces justificatives (GED)
CREATE TABLE IF NOT EXISTS pieces_justificatives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  ecriture_id INTEGER,
  facture_id INTEGER,
  type_document TEXT NOT NULL, -- FACTURE, RECU, BON_COMMANDE, CONTRAT, RELEVE, AUTRE
  nom_fichier TEXT NOT NULL,
  chemin_fichier TEXT NOT NULL,
  taille_octets INTEGER,
  mime_type TEXT,
  date_document DATE,
  created_by INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (ecriture_id) REFERENCES ecritures(id) ON DELETE SET NULL,
  FOREIGN KEY (facture_id) REFERENCES factures(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_immo_org ON immobilisations(organization_id, exercice_id);
CREATE INDEX IF NOT EXISTS idx_amort_immo ON amortissements(immobilisation_id);
CREATE INDEX IF NOT EXISTS idx_pieces_ecriture ON pieces_justificatives(ecriture_id);
