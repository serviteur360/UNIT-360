const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();

// Middlewares obligatoires : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
const JWT_SECRET = process.env.JWT_SECRET;

// GET /api/signatures — liste des signatures
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM signatures_journal WHERE organization_id = ? ORDER BY date_signature DESC LIMIT 50').all(req.orgId);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/signatures — signer le journal
router.post('/', (req, res) => {
  try {
    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    // Calculer le hash de toutes les écritures validées
    const ecritures = db.prepare(`SELECT id, date_ecriture, libelle, numero_piece FROM ecritures WHERE organization_id = ? AND exercice_id = ? AND statut = 'VALIDE' ORDER BY date_ecriture, id`).all(req.orgId, ex.id);
    const content = JSON.stringify(ecritures);
    const hash = crypto.createHash('sha256').update(content).digest('hex');

    // Récupérer le hash précédent (chaînage)
    const prev = db.prepare('SELECT hash_contenu FROM signatures_journal WHERE organization_id = ? ORDER BY id DESC LIMIT 1').get(req.orgId);
    const hashPrecedent = prev ? prev.hash_contenu : null;

    const info = db.prepare(`
      INSERT INTO signatures_journal (organization_id, exercice_id, hash_contenu, hash_precedent, signataire_user_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.orgId, ex.id, hash, hashPrecedent, req.userId);

    res.json({ id: Number(info.lastInsertRowid), hash_contenu: hash, hash_precedent: hashPrecedent, nb_ecritures: ecritures.length, message: 'Journal signé' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/signatures/verifier/:id — vérifier une signature
router.get('/verifier/:id', (req, res) => {
  try {
    const sig = db.prepare('SELECT * FROM signatures_journal WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!sig) return res.status(404).json({ error: 'Signature introuvable' });

    const ecritures = db.prepare(`SELECT id, date_ecriture, libelle, numero_piece FROM ecritures WHERE organization_id = ? AND exercice_id = ? AND statut = 'VALIDE' ORDER BY date_ecriture, id`).all(req.orgId, sig.exercice_id);
    const content = JSON.stringify(ecritures);
    const hashActuel = crypto.createHash('sha256').update(content).digest('hex');

    res.json({
      signature_id: sig.id,
      hash_signature: sig.hash_contenu,
      hash_actuel: hashActuel,
      valide: hashActuel === sig.hash_contenu,
      date_signature: sig.date_signature,
      message: hashActuel === sig.hash_contenu ? '✅ Signature valide' : '❌ Journal modifié depuis la signature'
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
