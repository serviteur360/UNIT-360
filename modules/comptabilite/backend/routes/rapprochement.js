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
const JWT_SECRET = process.env.JWT_SECRET;

// GET /api/rapprochement
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT * FROM rapprochement_bancaire
      WHERE organization_id = ?
      ORDER BY date_rapprochement DESC
    `).all(req.orgId);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/rapprochement — créer un rapprochement
router.post('/', (req, res) => {
  try {
    const d = req.body;
    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    // Récupérer le solde comptable du compte bancaire
    const solde = db.prepare(`
      SELECT COALESCE(SUM(solde_debit - solde_credit), 0) s
      FROM soldes_comptes
      WHERE organization_id = ? AND exercice_id = ? AND compte_code = ?
    `).get(req.orgId, ex.id, d.compte_bancaire).s;

    const ecart = solde - d.solde_releve;

    const info = db.prepare(`
      INSERT INTO rapprochement_bancaire (organization_id, exercice_id, compte_bancaire, date_rapprochement, solde_releve, solde_comptable, ecart, statut, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.orgId, ex.id, d.compte_bancaire, d.date_rapprochement, d.solde_releve, solde, ecart,
           Math.abs(ecart) < 0.01 ? 'VALIDE' : 'ECART', req.userId);

    res.json({ id: Number(info.lastInsertRowid), solde_comptable: solde, ecart, statut: Math.abs(ecart) < 0.01 ? 'VALIDE' : 'ECART', message: 'Rapprochement créé' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

module.exports = router;
