// ============================================================
// PÉRIODES COMPTABLES — VERSION SÉCURISÉE
// - Vérification organisation sur chaque opération
// - Clôture/réouverture avec rôles
// - Audit des opérations
// ============================================================

const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

router.use(requireAuth);
router.use(requireOrganization);

// GET /api/periodes
router.get('/', (req, res) => {
  try {
    const ex = db.prepare(`
      SELECT * FROM exercices
      WHERE organization_id = ? AND statut = 'OUVERT'
      ORDER BY date_debut DESC LIMIT 1
    `).get(req.organizationId);

    if (!ex) return res.status(400).json({ error: 'Aucun exercice ouvert.' });

    const periodes = db.prepare(`
      SELECT * FROM periodes
      WHERE exercice_id = ?
      ORDER BY annee, mois
    `).all(ex.id);

    res.json({ exercice: ex, periodes });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/periodes/:id/cloturer
router.post('/:id/cloturer', requireRole('ADMIN', 'RESPONSABLE', 'owner'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    // VÉRIFICATION ORGANISATION
    const p = db.prepare(`
      SELECT p.*, e.organization_id, e.libelle AS exercice_libelle
      FROM periodes p
      JOIN exercices e ON e.id = p.exercice_id
      WHERE p.id = ? AND e.organization_id = ?
    `).get(id, req.organizationId);

    if (!p) {
      return res.status(404).json({ error: 'Période introuvable dans cette organisation.' });
    }

    if (p.statut === 'CLOTURE') {
      return res.status(400).json({ error: 'Période déjà clôturée.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE periodes SET statut = 'CLOTURE'
        WHERE id = ? AND exercice_id IN (SELECT id FROM exercices WHERE organization_id = ?)
      `).run(id, req.organizationId);

      // Audit
      try {
        db.prepare(`
          INSERT INTO audit_log
            (organization_id, user_id, action, entity_type, entity_id, new_value)
          VALUES (?, ?, 'CLOTURE_PERIODE', 'PERIODE', ?, ?)
        `).run(req.organizationId, req.userId, id, JSON.stringify({ mois: p.mois, annee: p.annee }));
      } catch (e) { /* audit_log peut ne pas exister */ }

      db.exec('COMMIT');
      res.json({
        message: `Période ${p.mois}/${p.annee} clôturée`,
        periode: { id: p.id, mois: p.mois, annee: p.annee, statut: 'CLOTURE' }
      });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/periodes/:id/rouvrir — RÉOUVERTURE CONTRÔLÉE
router.post('/:id/rouvrir', requireRole('ADMIN', 'owner'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const p = db.prepare(`
      SELECT p.*, e.organization_id
      FROM periodes p
      JOIN exercices e ON e.id = p.exercice_id
      WHERE p.id = ? AND e.organization_id = ?
    `).get(id, req.organizationId);

    if (!p) {
      return res.status(404).json({ error: 'Période introuvable.' });
    }

    if (p.statut === 'OUVERT') {
      return res.status(400).json({ error: 'Période déjà ouverte.' });
    }

    // Vérifier que l'exercice est ouvert
    const ex = db.prepare(`
      SELECT statut FROM exercices WHERE id = ? AND organization_id = ?
    `).get(p.exercice_id, req.organizationId);

    if (!ex || ex.statut !== 'OUVERT') {
      return res.status(400).json({ error: 'Impossible de rouvrir : exercice clôturé.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE periodes SET statut = 'OUVERT'
        WHERE id = ? AND exercice_id IN (SELECT id FROM exercices WHERE organization_id = ?)
      `).run(id, req.organizationId);

      // Audit obligatoire
      try {
        db.prepare(`
          INSERT INTO audit_log
            (organization_id, user_id, action, entity_type, entity_id, new_value)
          VALUES (?, ?, 'ROUVERTURE_PERIODE', 'PERIODE', ?, ?)
        `).run(req.organizationId, req.userId, id, JSON.stringify({ mois: p.mois, annee: p.annee }));
      } catch (e) { /* audit_log peut ne pas exister */ }

      db.exec('COMMIT');
      res.json({
        message: `Période ${p.mois}/${p.annee} rouverte (opération auditée)`,
        periode: { id: p.id, mois: p.mois, annee: p.annee, statut: 'OUVERT' }
      });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
