const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();

// Middlewares obligatoires : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

const jwt = require('jsonwebtoken');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
const JWT_SECRET = process.env.JWT_SECRET;

function getEx(orgId) {
  return db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(orgId);
}

// GET /api/immobilisations
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT i.*,
        COALESCE((SELECT SUM(a.dotation) FROM amortissements a WHERE a.immobilisation_id = i.id), 0) AS amort_cumule,
        i.valeur_acquisition - COALESCE((SELECT SUM(a.dotation) FROM amortissements a WHERE a.immobilisation_id = i.id), 0) AS vnc
      FROM immobilisations i
      WHERE i.organization_id = ?
      ORDER BY i.date_acquisition DESC
    `).all(req.orgId);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/immobilisations
router.post('/', (req, res) => {
  try {
    const d = req.body;
    const ex = getEx(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    const info = db.prepare(`
      INSERT INTO immobilisations (organization_id, exercice_id, code, designation, categorie,
        compte_immobilisation, compte_amortissement, date_acquisition, valeur_acquisition,
        duree_ans, methode, valeur_residuelle)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.orgId, ex.id, d.code || `IMMO-${Date.now()}`, d.designation, d.categorie,
           d.compte_immobilisation, d.compte_amortissement || '282',
           d.date_acquisition, d.valeur_acquisition, d.duree_ans || 5,
           d.methode || 'LINEAIRE', d.valeur_residuelle || 0);

    res.json({ id: Number(info.lastInsertRowid), message: 'Immobilisation créée' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/immobilisations/:id/amortir — calcule et génère l'écriture d'amortissement
router.post('/:id/amortir', (req, res) => {
  try {
    const immo = db.prepare('SELECT * FROM immobilisations WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!immo) throw new Error('Immobilisation introuvable');
    if (immo.statut !== 'ACTIF') throw new Error('Immobilisation non active');

    const ex = getEx(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    // Vérifier si déjà amorti pour cet exercice
    const existing = db.prepare('SELECT id FROM amortissements WHERE immobilisation_id = ? AND exercice_id = ?').get(immo.id, ex.id);
    if (existing) throw new Error('Déjà amorti pour cet exercice');

    const base = immo.valeur_acquisition - immo.valeur_residuelle;
    const dotation = immo.methode === 'LINEAIRE' ? base / immo.duree_ans : base / immo.duree_ans * 1.5;
    const cumuleAvant = db.prepare('SELECT COALESCE(SUM(dotation), 0) s FROM amortissements WHERE immobilisation_id = ?').get(immo.id).s;
    const cumuleApres = Math.min(cumuleAvant + dotation, base);
    const vnc = Math.max(immo.valeur_acquisition - cumuleApres, 0);

    db.exec('BEGIN IMMEDIATE');
    try {
      // Créer l'écriture d'amortissement
      const journal = db.prepare("SELECT id FROM journaux WHERE organization_id = ? AND code = 'OD'").get(req.orgId);
      if (!journal) throw new Error('Journal OD introuvable');

      const ecrInfo = db.prepare(`
        INSERT INTO ecritures (organization_id, exercice_id, journal_id, numero_piece,
          date_ecriture, libelle, reference, created_by, statut)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'BROUILLON')
      `).run(req.orgId, ex.id, journal.id, `AMORT-${immo.code}-${ex.id}`,
             ex.date_fin, `Dotation amortissement ${immo.designation}`,
             immo.code, req.userId);
      const ecritureId = Number(ecrInfo.lastInsertRowid);

      const insL = db.prepare(`INSERT INTO lignes_ecriture (ecriture_id, compte_code, libelle, debit, credit, ordre) VALUES (?, ?, ?, ?, ?, ?)`);
      insL.run(ecritureId, immo.compte_amortissement, `Amortissement ${immo.designation}`, 0, dotation, 0);
      insL.run(ecritureId, '681', `Dotation amortissement ${immo.designation}`, dotation, 0, 1);

      const amortInfo = db.prepare(`
        INSERT INTO amortissements (immobilisation_id, exercice_id, date_debut, date_fin, dotation, amortissement_cumule, valeur_nette_comptable, ecriture_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(immo.id, ex.id, ex.date_debut, ex.date_fin, dotation, cumuleApres, vnc, ecritureId);

      db.exec('COMMIT');
      res.json({ id: Number(amortInfo.lastInsertRowid), dotation, cumule: cumuleApres, vnc, ecriture_id: ecritureId, message: 'Amortissement enregistré' });
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  } catch (e) { res.status(400).json({ error: e.message }); }
});

module.exports = router;
