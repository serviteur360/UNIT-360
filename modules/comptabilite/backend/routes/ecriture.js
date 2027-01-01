// ============================================================
// ÉCRITURES COMPTABLES — VERSION SÉCURISÉE
// - Vérification organisation sur chaque ressource
// - Suppression limitée à l'organisation
// - Interdiction de modifier/supprimer une écriture validée
// - Extourne obligatoire pour les écritures validées
// ============================================================

const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { verifierPeriodeOuverte } = require('../middleware/cloture');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

// Middleware obligatoire : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

function getExerciceActif(orgId) {
  return db.prepare(`
    SELECT * FROM exercices
    WHERE organization_id = ? AND statut = 'OUVERT'
    ORDER BY date_debut DESC LIMIT 1
  `).get(orgId);
}

function recalculerSoldes(orgId, exerciceId) {
  const soldes = db.prepare(`
    SELECT l.compte_code, SUM(l.debit) AS td, SUM(l.credit) AS tc
    FROM lignes_ecriture l
    JOIN ecritures e ON e.id = l.ecriture_id
    WHERE e.organization_id = ? AND e.exercice_id = ? AND e.statut = 'VALIDE'
    GROUP BY l.compte_code
  `).all(orgId, exerciceId);

  const upsert = db.prepare(`
    INSERT INTO soldes_comptes (organization_id, exercice_id, compte_code,
      total_debit, total_credit, solde_debit, solde_credit)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(organization_id, exercice_id, compte_code) DO UPDATE SET
      total_debit = excluded.total_debit,
      total_credit = excluded.total_credit,
      solde_debit = excluded.solde_debit,
      solde_credit = excluded.solde_credit,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const s of soldes) {
    upsert.run(orgId, exerciceId, s.compte_code,
      s.td, s.tc,
      Math.max(0, s.td - s.tc),
      Math.max(0, s.tc - s.td));
  }
}

// GET /api/ecritures
router.get('/', (req, res) => {
  try {
    const { statut, journal_id, date_debut, date_fin, limit } = req.query;
    const ex = getExerciceActif(req.organizationId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice ouvert.' });

    let sql = `SELECT e.*, j.code AS journal_code, j.libelle AS journal_libelle
      FROM ecritures e
      JOIN journaux j ON j.id = e.journal_id AND j.organization_id = e.organization_id
      WHERE e.organization_id = ? AND e.exercice_id = ?`;
    const params = [req.organizationId, ex.id];

    if (statut) { sql += ' AND e.statut = ?'; params.push(statut); }
    if (journal_id) { sql += ' AND e.journal_id = ?'; params.push(journal_id); }
    if (date_debut) { sql += ' AND e.date_ecriture >= ?'; params.push(date_debut); }
    if (date_fin) { sql += ' AND e.date_ecriture <= ?'; params.push(date_fin); }
    sql += ' ORDER BY e.date_ecriture DESC, e.id DESC';
    if (limit) { sql += ' LIMIT ?'; params.push(parseInt(limit)); }

    const ecritures = db.prepare(sql).all(...params);

    const getLignes = db.prepare(`
      SELECT l.*, pc.intitule AS compte_intitule, t.raison_sociale AS tiers_nom
      FROM lignes_ecriture l
      LEFT JOIN plan_comptable pc ON pc.code = l.compte_code AND pc.organization_id = ?
      LEFT JOIN tiers t ON t.id = l.tiers_id AND t.organization_id = ?
      WHERE l.ecriture_id = ? ORDER BY l.ordre
    `);

    for (const e of ecritures) {
      e.lignes = getLignes.all(req.organizationId, req.organizationId, e.id);
      e.total_debit = e.lignes.reduce((s, l) => s + l.debit, 0);
      e.total_credit = e.lignes.reduce((s, l) => s + l.credit, 0);
    }
    res.json(ecritures);
  } catch (e) {
    console.error('GET /ecritures:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/ecritures — Créer une écriture
router.post('/', requireRole('ADMIN', 'COMPTABLE', 'owner', 'accountant'), (req, res) => {
  try {
    const data = req.body;

    // === VALIDATIONS ===
    if (!data.lignes || data.lignes.length < 2) {
      throw new Error('Minimum 2 lignes requises.');
    }

    // Vérifier les montants
    const td = data.lignes.reduce((s, l) => {
      const d = parseFloat(l.debit) || 0;
      if (d < 0) throw new Error('Débit négatif interdit.');
      return s + d;
    }, 0);

    const tc = data.lignes.reduce((s, l) => {
      const c = parseFloat(l.credit) || 0;
      if (c < 0) throw new Error('Crédit négatif interdit.');
      return s + c;
    }, 0);

    if (Math.abs(td - tc) > 0.01) {
      throw new Error(`Déséquilibre: Débit ${td} ≠ Crédit ${tc}`);
    }
    if (td === 0) throw new Error('Montant nul interdit.');

    // Vérifier la date
    if (!data.date_ecriture || !/^\d{4}-\d{2}-\d{2}$/.test(data.date_ecriture)) {
      throw new Error('Date d\'écriture invalide (format YYYY-MM-DD).');
    }
    const dateEcriture = new Date(data.date_ecriture);
    if (isNaN(dateEcriture.getTime())) {
      throw new Error('Date d\'écriture invalide.');
    }

    // Vérifier l'exercice
    const ex = getExerciceActif(req.organizationId);
    if (!ex) throw new Error('Aucun exercice ouvert.');

    if (dateEcriture < new Date(ex.date_debut) || dateEcriture > new Date(ex.date_fin)) {
      throw new Error('Date hors exercice.');
    }

    // Vérifier la période (clôture)
    verifierPeriodeOuverte(req.organizationId, ex.id, data.date_ecriture);

    // === VÉRIFIER LE JOURNAL APPARTIENT À L'ORGANISATION ===
    const journal = db.prepare(`
      SELECT id FROM journaux
      WHERE id = ? AND organization_id = ?
    `).get(data.journal_id, req.organizationId);

    if (!journal) {
      throw new Error('Journal introuvable dans cette organisation.');
    }

    // === VÉRIFIER CHAQUE COMPTE ET TIERS ===
    for (const l of data.lignes) {
      const compte = db.prepare(`
        SELECT code FROM plan_comptable
        WHERE organization_id = ? AND code = ?
      `).get(req.organizationId, l.compte_code);
      if (!compte) {
        throw new Error(`Compte ${l.compte_code} inexistant dans cette organisation.`);
      }

      // Vérifier le tiers si fourni
      if (l.tiers_id) {
        const tiers = db.prepare(`
          SELECT id FROM tiers
          WHERE id = ? AND organization_id = ?
        `).get(l.tiers_id, req.organizationId);
        if (!tiers) {
          throw new Error(`Tiers ${l.tiers_id} inexistant dans cette organisation.`);
        }
      }
    }

    // === INSERTION TRANSACTIONNELLE ===
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        INSERT INTO ecritures
          (organization_id, exercice_id, journal_id, numero_piece, date_ecriture,
           libelle, reference, devise, taux_change, created_by, statut)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BROUILLON')
      `).run(
        req.organizationId, ex.id, data.journal_id, data.numero_piece,
        data.date_ecriture, data.libelle, data.reference || null,
        data.devise || 'CDF', data.taux_change || 1, req.userId
      );
      const id = Number(info.lastInsertRowid);

      const insL = db.prepare(`
        INSERT INTO lignes_ecriture
          (ecriture_id, compte_code, tiers_id, libelle, debit, credit, ordre)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      data.lignes.forEach((l, i) => {
        insL.run(id, l.compte_code, l.tiers_id || null,
                 l.libelle || data.libelle,
                 parseFloat(l.debit) || 0,
                 parseFloat(l.credit) || 0, i);
      });

      db.exec('COMMIT');
      res.json({ id, message: 'Écriture créée (brouillon).' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ecritures/:id/valider
router.post('/:id/valider', requireRole('ADMIN', 'RESPONSABLE', 'owner'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    // VÉRIFICATION ORGANISATION
    const ecr = db.prepare(`
      SELECT * FROM ecritures
      WHERE id = ? AND organization_id = ?
    `).get(id, req.organizationId);

    if (!ecr) throw new Error('Écriture introuvable dans cette organisation.');
    if (ecr.statut !== 'BROUILLON') throw new Error('Écriture déjà validée ou annulée.');

    // Vérifier l'exercice appartient à l'organisation
    const ex = db.prepare(`
      SELECT * FROM exercices
      WHERE id = ? AND organization_id = ?
    `).get(ecr.exercice_id, req.organizationId);
    if (!ex) throw new Error('Exercice invalide.');
    if (ex.statut !== 'OUVERT') throw new Error('Exercice clôturé.');

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        UPDATE ecritures
        SET statut = ?, validated_by = ?, validated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND organization_id = ?
      `).run('VALIDE', req.userId, id, req.organizationId);

      if (info.changes === 0) {
        throw new Error('Échec validation.');
      }

      recalculerSoldes(req.organizationId, ecr.exercice_id);
      db.exec('COMMIT');
      res.json({ message: 'Écriture validée.' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ecritures/:id/annuler
router.post('/:id/annuler', requireRole('ADMIN', 'COMPTABLE', 'owner', 'accountant'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const ecr = db.prepare(`
      SELECT * FROM ecritures
      WHERE id = ? AND organization_id = ?
    `).get(id, req.organizationId);

    if (!ecr) throw new Error('Écriture introuvable.');

    // INTERDIRE d'annuler une écriture validée
    if (ecr.statut === 'VALIDE') {
      throw new Error('Écriture validée : utilisez une extourne tracée.');
    }

    db.prepare(`
      UPDATE ecritures SET statut = 'ANNULE'
      WHERE id = ? AND organization_id = ?
    `).run(id, req.organizationId);

    res.json({ message: 'Écriture annulée.' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ecritures/:id/extourner — Extourne d'une écriture validée
router.post('/:id/extourner', requireRole('ADMIN', 'RESPONSABLE', 'owner'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const ecr = db.prepare(`
      SELECT * FROM ecritures
      WHERE id = ? AND organization_id = ?
    `).get(id, req.organizationId);

    if (!ecr) throw new Error('Écriture introuvable.');
    if (ecr.statut !== 'VALIDE') throw new Error('Seules les écritures validées peuvent être extournées.');

    const lignes = db.prepare(`
      SELECT * FROM lignes_ecriture WHERE ecriture_id = ?
    `).all(id);

    if (lignes.length === 0) throw new Error('Aucune ligne à extourner.');

    db.exec('BEGIN IMMEDIATE');
    try {
      // Créer l'écriture inverse
      const info = db.prepare(`
        INSERT INTO ecritures
          (organization_id, exercice_id, journal_id, numero_piece, date_ecriture,
           libelle, reference, devise, taux_change, created_by, statut)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BROUILLON')
      `).run(
        req.organizationId, ecr.exercice_id, ecr.journal_id,
        `EXTOURNE-${ecr.numero_piece}`,
        new Date().toISOString().split('T')[0],
        `Extourne de ${ecr.libelle}`,
        `EXT-${ecr.id}`,
        ecr.devise, ecr.taux_change, req.userId
      );
      const extourneId = Number(info.lastInsertRowid);

      const insL = db.prepare(`
        INSERT INTO lignes_ecriture
          (ecriture_id, compte_code, tiers_id, libelle, debit, credit, ordre)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      // Inverse : débit ↔ crédit
      lignes.forEach((l, i) => {
        insL.run(extourneId, l.compte_code, l.tiers_id,
                 `Extourne: ${l.libelle || ''}`,
                 l.credit, l.debit, i);
      });

      // Marquer l'écriture originale comme extournée
      db.prepare(`
        UPDATE ecritures SET statut = 'ANNULE', reference = ?
        WHERE id = ? AND organization_id = ?
      `).run(`EXTOURNE-PAR-${extourneId}`, id, req.organizationId);

      db.exec('COMMIT');
      res.json({
        extourne_id: extourneId,
        message: `Écriture #${id} extournée → nouvelle écriture #${extourneId} (brouillon)`
      });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/ecritures/:id
router.get('/:id', (req, res) => {
  try {
    const ecr = db.prepare(`
      SELECT e.*, j.code AS journal_code, j.libelle AS journal_libelle
      FROM ecritures e
      JOIN journaux j ON j.id = e.journal_id AND j.organization_id = e.organization_id
      WHERE e.id = ? AND e.organization_id = ?
    `).get(req.params.id, req.organizationId);

    if (!ecr) return res.status(404).json({ error: 'Introuvable.' });

    ecr.lignes = db.prepare(`
      SELECT l.*, pc.intitule AS compte_intitule, t.raison_sociale AS tiers_nom
      FROM lignes_ecriture l
      LEFT JOIN plan_comptable pc ON pc.code = l.compte_code AND pc.organization_id = ?
      LEFT JOIN tiers t ON t.id = l.tiers_id AND t.organization_id = ?
      WHERE l.ecriture_id = ? ORDER BY l.ordre
    `).all(req.organizationId, req.organizationId, ecr.id);

    res.json(ecr);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/ecritures/:id — BROUILLON UNIQUEMENT
router.delete('/:id', requireRole('ADMIN', 'COMPTABLE', 'owner', 'accountant'), (req, res) => {
  try {
    const id = parseInt(req.params.id);

    // VÉRIFICATION ORGANISATION + STATUT
    const ecr = db.prepare(`
      SELECT * FROM ecritures
      WHERE id = ? AND organization_id = ?
    `).get(id, req.organizationId);

    if (!ecr) return res.status(404).json({ error: 'Introuvable.' });

    // INTERDIRE de supprimer une écriture validée
    if (ecr.statut === 'VALIDE') {
      return res.status(400).json({
        error: 'Écriture validée : utilisez l\'extourne (écriture inverse tracée).'
      });
    }

    // SUPPRESSION TRANSACTIONNELLE LIMITÉE À L'ORGANISATION
    db.exec('BEGIN IMMEDIATE');
    try {
      // Supprimer les lignes d'abord
      db.prepare(`
        DELETE FROM lignes_ecriture
        WHERE ecriture_id = ?
          AND ecriture_id IN (SELECT id FROM ecritures WHERE organization_id = ?)
      `).run(id, req.organizationId);

      // Supprimer l'écriture (avec vérification organisation)
      const info = db.prepare(`
        DELETE FROM ecritures
        WHERE id = ? AND organization_id = ?
      `).run(id, req.organizationId);

      if (info.changes === 0) {
        throw new Error('Suppression refusée.');
      }

      db.exec('COMMIT');
      res.json({ message: 'Écriture supprimée.' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
