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

// GET /api/audit
router.get('/', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const rows = db.prepare(`
      SELECT * FROM audit_log WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?
    `).all(req.orgId, limit);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
