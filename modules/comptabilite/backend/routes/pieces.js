const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();

// Middlewares obligatoires : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
const JWT_SECRET = process.env.JWT_SECRET;

const UPLOAD_DIR = PIECES_DIR;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safe}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// GET /api/pieces?ecriture_id=X
router.get('/', (req, res) => {
  try {
    const { ecriture_id, facture_id } = req.query;
    let sql = 'SELECT * FROM pieces_justificatives WHERE organization_id = ?';
    const params = [req.orgId];
    if (ecriture_id) { sql += ' AND ecriture_id = ?'; params.push(ecriture_id); }
    if (facture_id) { sql += ' AND facture_id = ?'; params.push(facture_id); }
    sql += ' ORDER BY created_at DESC';
    res.json(db.prepare(sql).all(...params));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/pieces (upload)
router.post('/', upload.single('fichier'), (req, res) => {
  try {
    if (!req.file) throw new Error('Fichier requis');
    const { ecriture_id, facture_id, type_document, date_document } = req.body;

    const info = db.prepare(`
      INSERT INTO pieces_justificatives (organization_id, ecriture_id, facture_id, type_document,
        nom_fichier, chemin_fichier, taille_octets, mime_type, date_document, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.orgId, ecriture_id || null, facture_id || null, type_document || 'AUTRE',
           req.file.originalname, req.file.filename, req.file.size, req.file.mimetype,
           date_document || null, req.userId);

    res.json({ id: Number(info.lastInsertRowid), message: 'Pièce uploadée' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/pieces/:id/download
router.get('/:id/download', (req, res) => {
  try {
    const piece = db.prepare('SELECT * FROM pieces_justificatives WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!piece) return res.status(404).json({ error: 'Pièce introuvable' });
    const filePath = path.join(UPLOAD_DIR, piece.chemin_fichier);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Fichier manquant' });
    res.download(filePath, piece.nom_fichier);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
