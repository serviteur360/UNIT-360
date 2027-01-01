// ============================================================
// SAUVEGARDES — VERSION SÉCURISÉE
// - Restauration DÉSACTIVÉE en production
// - Vérification intégrité SHA-256
// - Rôle ADMIN requis
// ============================================================

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
const BACKUP_DIR = BACKUPS_DIR;
fs.mkdirSync(BACKUP_DIR, { recursive: true });

router.use(requireAuth);
router.use(requireOrganization);

// GET /api/admin/sauvegardes
router.get('/', requireRole('ADMIN', 'owner'), (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT * FROM sauvegardes
      WHERE organization_id = ?
      ORDER BY date_sauvegarde DESC LIMIT 50
    `).all(req.organizationId);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/admin/sauvegardes — Créer manuelle
router.post('/', requireRole('ADMIN', 'owner'), (req, res) => {
  try {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `backup-${req.organizationId}-${ts}.sqlite`;
    const dest = path.join(BACKUP_DIR, filename);

    // Backup SQLite propre via l'API
    const backupDb = new DatabaseSync(DB_PATH);
    backupDb.exec('PRAGMA wal_checkpoint(FULL)');
    backupDb.close();

    fs.copyFileSync(DB_PATH, dest);
    const stat = fs.statSync(dest);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');

    const info = db.prepare(`
      INSERT INTO sauvegardes
        (organization_id, type, chemin_fichier, taille_octets, hash_sha256, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(req.organizationId, req.body.type || 'MANUELLE', filename, stat.size, hash, req.userId);

    res.json({
      id: Number(info.lastInsertRowid),
      filename,
      taille: stat.size,
      hash,
      message: 'Sauvegarde créée'
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/admin/sauvegardes/restaurer — DÉSACTIVÉ
router.post('/restaurer', requireRole('ADMIN', 'owner'), (req, res) => {
  return res.status(503).json({
    error: 'Restauration désactivée en production. Contactez l\'administrateur technique.',
    info: 'Utilisez la procédure manuelle documentée dans DEPLOIEMENT_SECURISE.md'
  });
});

module.exports = router;
