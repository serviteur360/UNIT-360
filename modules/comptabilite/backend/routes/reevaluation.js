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

// GET /api/reevaluation — liste des réévaluations
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM reevaluations WHERE organization_id = ? ORDER BY date_reevaluation DESC').all(req.orgId);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/reevaluation — calculer les écarts de change
router.post('/', (req, res) => {
  try {
    const d = req.body;
    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    // Comptes clients/fournisseurs en devise
    const comptes = db.prepare(`
      SELECT sc.compte_code, SUM(sc.solde_debit - sc.solde_credit) AS solde
      FROM soldes_comptes sc
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND (sc.compte_code LIKE '411%' OR sc.compte_code LIKE '401%')
      GROUP BY sc.compte_code
    `).all(req.orgId, ex.id);

    let ecartTotal = 0;
    const ecarts = comptes.map(c => {
      const ecart = c.solde * (d.taux_actuel - d.taux_origine) / d.taux_origine;
      ecartTotal += ecart;
      return { compte: c.compte_code, solde: c.solde, ecart };
    });

    const info = db.prepare(`
      INSERT INTO reevaluations (organization_id, exercice_id, devise, taux_origine, taux_actuel, ecart_total, details, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.orgId, ex.id, d.devise || 'USD', d.taux_origine, d.taux_actuel, ecartTotal, JSON.stringify(ecarts), req.userId);

    res.json({ id: Number(info.lastInsertRowid), ecart_total: ecartTotal, details: ecarts, message: 'Réévaluation calculée' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

module.exports = router;
