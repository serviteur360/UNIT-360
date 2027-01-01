-- ============================================================
-- FACTURE NORMALISÉE DGI + TVA RDC
-- ============================================================

-- Configuration entreprise pour facturation
CREATE TABLE IF NOT EXISTS config_facturation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER UNIQUE NOT NULL,
  nif TEXT,                          -- Numéro Impôt
  rccm TEXT,                         -- Registre Commerce
  id_national TEXT,
  adresse_complete TEXT,
  telephone TEXT,
  email TEXT,
  isf TEXT,                          -- Identifiant Système Facturation
  nim TEXT,                          -- Numéro Identification Machine
  regime_tva TEXT DEFAULT 'ASSUJETTI', -- ASSUJETTI, NON_ASSUJETTI, MICRO
  taux_tva REAL DEFAULT 18.0,        -- 18% en RDC
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- Factures normalisées
CREATE TABLE IF NOT EXISTS factures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  exercice_id INTEGER NOT NULL,
  numero_facture TEXT UNIQUE NOT NULL,
  numero_serie TEXT NOT NULL,
  date_facture DATE NOT NULL,
  date_echeance DATE,

  -- Client
  client_id INTEGER,
  client_nom TEXT NOT NULL,
  client_nif TEXT,
  client_adresse TEXT,

  -- Montants
  montant_ht REAL DEFAULT 0,
  montant_tva REAL DEFAULT 0,
  montant_ttc REAL DEFAULT 0,
  montant_non_taxable REAL DEFAULT 0,
  autres_taxes REAL DEFAULT 0,

  -- DGI / DEF
  def_id TEXT,                       -- ID Dispositif Électronique Fiscal
  code_authentification TEXT,        -- Code auth DGI
  code_qr TEXT,                      -- Contenu QR code
  statut_dgi TEXT DEFAULT 'EN_ATTENTE', -- EN_ATTENTE, NORMALISEE, REJETEE
  date_normalisation DATETIME,

  -- Écriture comptable liée
  ecriture_id INTEGER,

  statut TEXT DEFAULT 'BROUILLON' CHECK(statut IN ('BROUILLON','VALIDEE','ANNULEE')),
  created_by INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (exercice_id) REFERENCES exercices(id),
  FOREIGN KEY (client_id) REFERENCES tiers(id),
  FOREIGN KEY (ecriture_id) REFERENCES ecritures(id)
);

-- Lignes de facture
CREATE TABLE IF NOT EXISTS lignes_facture (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facture_id INTEGER NOT NULL,
  designation TEXT NOT NULL,
  quantite REAL DEFAULT 1,
  prix_unitaire REAL DEFAULT 0,
  montant_ht REAL DEFAULT 0,
  taux_tva REAL DEFAULT 18.0,
  montant_tva REAL DEFAULT 0,
  montant_ttc REAL DEFAULT 0,
  ordre INTEGER DEFAULT 0,
  FOREIGN KEY (facture_id) REFERENCES factures(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_factures_date ON factures(organization_id, date_facture);
CREATE INDEX IF NOT EXISTS idx_factures_statut ON factures(statut, statut_dgi);
