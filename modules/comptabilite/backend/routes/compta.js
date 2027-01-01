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

// GET /api/compta/plan-comptable
router.get('/plan-comptable', (req, res) => {
  try {
    res.json(db.prepare('SELECT * FROM plan_comptable WHERE organization_id = ? AND est_actif = 1 ORDER BY code')
      .all(req.orgId));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/compta/exercices
router.get('/exercices', (req, res) => {
  try {
    res.json(db.prepare('SELECT * FROM exercices WHERE organization_id = ? ORDER BY date_debut DESC')
      .all(req.orgId));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/compta/exercices/actif
router.get('/exercices/actif', (req, res) => {
  try {
    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT'
      ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    res.json(ex || null);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/compta/tiers
router.get('/tiers', (req, res) => {
  try {
    const type = req.query.type;
    const rows = type
      ? db.prepare('SELECT * FROM tiers WHERE organization_id = ? AND type = ? AND actif = 1 ORDER BY code').all(req.orgId, type)
      : db.prepare('SELECT * FROM tiers WHERE organization_id = ? AND actif = 1 ORDER BY code').all(req.orgId);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/compta/tiers
router.post('/tiers', (req, res) => {
  try {
    const d = req.body;
    const code = d.code || ((d.type === 'CLIENT' ? '411' : '401') + String(Date.now()).slice(-6));
    const info = db.prepare(`INSERT INTO tiers
      (organization_id, type, code, raison_sociale, rccm, id_national, numero_impot,
       adresse, telephone, email, compte_collectif, ville)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(req.orgId, d.type, code, d.raison_sociale, d.rccm || null, d.id_national || null,
           d.numero_impot || null, d.adresse || null, d.telephone || null, d.email || null,
           d.type === 'CLIENT' ? '411' : '401', d.ville || null);
    res.json({ id: Number(info.lastInsertRowid), code, message: 'Tiers créé.' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

module.exports = router;
