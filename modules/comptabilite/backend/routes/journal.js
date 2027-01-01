// ============================================================
// JOURNAUX — VERSION SÉCURISÉE
// - Statistiques filtrées par organisation
// - Isolation stricte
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

// GET /api/journaux
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT j.*,
        (SELECT COUNT(*) FROM ecritures e
         WHERE e.journal_id = j.id AND e.organization_id = j.organization_id) AS nb_ecritures,
        (SELECT COALESCE(SUM(l.debit), 0) FROM lignes_ecriture l
         JOIN ecritures e ON e.id = l.ecriture_id
         WHERE e.journal_id = j.id AND e.organization_id = j.organization_id
           AND e.statut = 'VALIDE') AS total_debit,
        (SELECT COALESCE(SUM(l.credit), 0) FROM lignes_ecriture l
         JOIN ecritures e ON e.id = l.ecriture_id
         WHERE e.journal_id = j.id AND e.organization_id = j.organization_id
           AND e.statut = 'VALIDE') AS total_credit
      FROM journaux j
      WHERE j.organization_id = ?
      ORDER BY j.code
    `).all(req.organizationId);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/journaux
router.post('/', requireRole('ADMIN', 'owner'), (req, res) => {
  const { code, libelle, type, compte_contrepartie } = req.body;
  if (!code || !libelle || !type) {
    return res.status(400).json({ error: 'Champs requis.' });
  }
  try {
    db.prepare(`
      INSERT INTO journaux
        (organization_id, code, libelle, type, compte_contrepartie)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.organizationId, code.toUpperCase(), libelle, type, compte_contrepartie || null);
    res.json({ message: 'Journal créé.', code: code.toUpperCase() });
  } catch (e) {
    res.status(400).json({ error: 'Code déjà existant.' });
  }
});

// PUT /api/journaux/:id
router.put('/:id', requireRole('ADMIN', 'owner'), (req, res) => {
  const { libelle, type, compte_contrepartie, actif } = req.body;
  try {
    const info = db.prepare(`
      UPDATE journaux
      SET libelle = ?, type = ?, compte_contrepartie = ?, actif = ?
      WHERE id = ? AND organization_id = ?
    `).run(libelle, type, compte_contrepartie, actif ?? 1, req.params.id, req.organizationId);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Journal introuvable dans cette organisation.' });
    }
    res.json({ message: 'Journal modifié.' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE /api/journaux/:id
router.delete('/:id', requireRole('ADMIN', 'owner'), (req, res) => {
  // Vérifier que le journal appartient à l'organisation
  const journal = db.prepare(`
    SELECT id FROM journaux WHERE id = ? AND organization_id = ?
  `).get(req.params.id, req.organizationId);

  if (!journal) {
    return res.status(404).json({ error: 'Journal introuvable.' });
  }

  const nb = db.prepare(`
    SELECT COUNT(*) AS n FROM ecritures
    WHERE journal_id = ? AND organization_id = ?
  `).get(req.params.id, req.organizationId).n;

  if (nb > 0) {
    return res.status(400).json({ error: `Impossible: ${nb} écritures liées.` });
  }

  db.prepare(`
    DELETE FROM journaux WHERE id = ? AND organization_id = ?
  `).run(req.params.id, req.organizationId);

  res.json({ message: 'Journal supprimé.' });
});

module.exports = router;
