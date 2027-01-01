const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();

// Middlewares obligatoires : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

const jwt = require('jsonwebtoken');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { normaliserFacture } = require('../services/e-mcf');
const QRCode = require('qrcode');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

const JWT_SECRET = process.env.JWT_SECRET;

// GET /api/factures/config
router.get('/config', (req, res) => {
  try {
    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId);
    res.json(config || {});
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/factures/config
router.put('/config', (req, res) => {
  try {
    const d = req.body;
    db.prepare(`
      INSERT INTO config_facturation (organization_id, nif, rccm, id_national, adresse_complete, telephone, email, isf, nim, regime_tva, taux_tva)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        nif = excluded.nif, rccm = excluded.rccm, id_national = excluded.id_national,
        adresse_complete = excluded.adresse_complete, telephone = excluded.telephone,
        email = excluded.email, isf = excluded.isf, nim = excluded.nim,
        regime_tva = excluded.regime_tva, taux_tva = excluded.taux_tva
    `).run(req.orgId, d.nif, d.rccm, d.id_national, d.adresse_complete, d.telephone, d.email, d.isf, d.nim, d.regime_tva || 'ASSUJETTI', d.taux_tva || 18.0);
    res.json({ message: 'Configuration mise à jour' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/factures
router.get('/', (req, res) => {
  try {
    const factures = db.prepare(`
      SELECT f.*, COALESCE(c.raison_sociale, f.client_nom) AS client_nom
      FROM factures f
      LEFT JOIN tiers c ON c.id = f.client_id
      WHERE f.organization_id = ?
      ORDER BY f.date_facture DESC, f.id DESC
    `).all(req.orgId);
    res.json(factures);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/factures
router.post('/', (req, res) => {
  try {
    const d = req.body;
    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId);
    const tauxTva = d.taux_tva || config?.taux_tva || 18.0;

    let totalHT = 0, totalTVA = 0;
    const lignes = (d.lignes || []).map((l, i) => {
      const ht = (l.quantite || 1) * (l.prix_unitaire || 0);
      const tva = ht * (l.taux_tva || tauxTva) / 100;
      totalHT += ht;
      totalTVA += tva;
      return { ...l, montant_ht: ht, montant_tva: tva, montant_ttc: ht + tva, ordre: i };
    });

    const numero = d.numero_facture || `FAC-${Date.now()}`;
    const serie = d.numero_serie || 'A';

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        INSERT INTO factures (organization_id, exercice_id, numero_facture, numero_serie,
          date_facture, date_echeance, client_id, client_nom, client_nif, client_adresse,
          montant_ht, montant_tva, montant_ttc, montant_non_taxable, autres_taxes,
          def_id, statut_dgi, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EN_ATTENTE', ?)
      `).run(req.orgId, ex.id, numero, serie, d.date_facture, d.date_echeance || null,
             d.client_id || null, d.client_nom, d.client_nif || null, d.client_adresse || null,
             totalHT, totalTVA, totalHT + totalTVA, d.montant_non_taxable || 0,
             d.autres_taxes || 0, d.def_id || null, req.userId);

      const factureId = Number(info.lastInsertRowid);

      const insL = db.prepare(`
        INSERT INTO lignes_facture (facture_id, designation, quantite, prix_unitaire,
          montant_ht, taux_tva, montant_tva, montant_ttc, ordre)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of lignes) {
        insL.run(factureId, l.designation, l.quantite, l.prix_unitaire,
                 l.montant_ht, l.taux_tva || tauxTva, l.montant_tva, l.montant_ttc, l.ordre);
      }

      db.exec('COMMIT');
      res.json({ id: factureId, numero_facture: numero, montant_ht: totalHT, montant_tva: totalTVA, montant_ttc: totalHT + totalTVA, message: 'Facture créée' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/factures/:id/generer-ecriture
router.post('/:id/generer-ecriture', (req, res) => {
  try {
    const facture = db.prepare('SELECT * FROM factures WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!facture) throw new Error('Facture introuvable');

    const ex = db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT' ORDER BY date_debut DESC LIMIT 1`).get(req.orgId);
    if (!ex) throw new Error('Aucun exercice ouvert');

    const journal = db.prepare("SELECT id FROM journaux WHERE organization_id = ? AND code = 'VE'").get(req.orgId);
    if (!journal) throw new Error('Journal VE introuvable');

    const lignesEcriture = [];

    if (facture.client_id) {
      lignesEcriture.push({ compte_code: '411', tiers_id: facture.client_id, debit: facture.montant_ttc, credit: 0, libelle: `Facture ${facture.numero_facture}` });
    } else {
      lignesEcriture.push({ compte_code: '411', debit: facture.montant_ttc, credit: 0, libelle: `Facture ${facture.numero_facture}` });
    }

    if (facture.montant_ht > 0) {
      lignesEcriture.push({ compte_code: '701', debit: 0, credit: facture.montant_ht, libelle: `Vente ${facture.numero_facture}` });
    }

    if (facture.montant_tva > 0) {
      lignesEcriture.push({ compte_code: '443', debit: 0, credit: facture.montant_tva, libelle: `TVA ${facture.numero_facture}` });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        INSERT INTO ecritures (organization_id, exercice_id, journal_id, numero_piece,
          date_ecriture, libelle, reference, created_by, statut)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'BROUILLON')
      `).run(req.orgId, ex.id, journal.id, facture.numero_facture,
             facture.date_facture, `Facture ${facture.numero_facture} - ${facture.client_nom}`,
             facture.numero_facture, req.userId);

      const ecritureId = Number(info.lastInsertRowid);

      const insL = db.prepare(`
        INSERT INTO lignes_ecriture (ecriture_id, compte_code, tiers_id, libelle, debit, credit, ordre)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      lignesEcriture.forEach((l, i) => {
        insL.run(ecritureId, l.compte_code, l.tiers_id || null, l.libelle, l.debit, l.credit, i);
      });

      db.prepare('UPDATE factures SET ecriture_id = ? WHERE id = ?').run(ecritureId, facture.id);
      db.exec('COMMIT');
      res.json({ ecriture_id: ecritureId, message: 'Écriture générée' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/factures/:id/qr — Génère le QR code DGI
router.get('/:id/qr', async (req, res) => {
  try {
    const facture = db.prepare('SELECT * FROM factures WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!facture) return res.status(404).json({ error: 'Facture introuvable' });

    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId) || {};

    // Format QR DGI RDC : DGI|NIF|RCCM|NUMERO_FACTURE|DATE|MONTANT_TTC|DEVISE|DEF_ID
    const qrContent = [
      'DGI-RDC',
      config.nif || 'NIF-INCONNU',
      config.rccm || 'RCCM-INCONNU',
      facture.numero_facture,
      facture.date_facture,
      facture.montant_ttc.toFixed(2),
      'CDF',
      facture.def_id || 'DEF-EN-ATTENTE'
    ].join('|');

    // Générer le QR code en base64
    const qrDataUrl = await QRCode.toDataURL(qrContent, {
      errorCorrectionLevel: 'M',
      type: 'image/png',
      width: 300,
      margin: 1
    });

    // Sauvegarder le contenu dans la facture
    db.prepare('UPDATE factures SET code_qr = ? WHERE id = ?').run(qrContent, facture.id);

    res.json({
      facture_id: facture.id,
      numero_facture: facture.numero_facture,
      qr_content: qrContent,
      qr_data_url: qrDataUrl,
      qr_base64: qrDataUrl.split(',')[1]
    });
  } catch (e) {
    console.error('QR error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// GET /api/factures/:id — Détail d'une facture avec lignes
router.get('/:id', (req, res) => {
  try {
    const facture = db.prepare(`
      SELECT f.*, COALESCE(c.raison_sociale, f.client_nom) AS client_nom_resolved
      FROM factures f
      LEFT JOIN tiers c ON c.id = f.client_id
      WHERE f.id = ? AND f.organization_id = ?
    `).get(req.params.id, req.orgId);
    if (!facture) return res.status(404).json({ error: 'Facture introuvable' });

    facture.lignes = db.prepare('SELECT * FROM lignes_facture WHERE facture_id = ? ORDER BY ordre').all(facture.id);
    res.json(facture);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/factures/:id/normaliser-dgi — Envoyer à la DGI via e-MCF
router.post('/:id/normaliser-dgi', async (req, res) => {
  try {
    const facture = db.prepare('SELECT * FROM factures WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!facture) throw new Error('Facture introuvable');
    if (facture.statut_dgi === 'NORMALISEE') throw new Error('Facture déjà normalisée');

    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId);
    if (!config) throw new Error('Configuration facturation manquante');

    // Récupérer les lignes
    facture.lignes = db.prepare('SELECT * FROM lignes_facture WHERE facture_id = ?').all(facture.id);

    const result = await normaliserFacture(facture, config);

    db.prepare(`
      UPDATE factures SET
        code_authentification = ?,
        def_id = ?,
        code_qr = ?,
        statut_dgi = 'NORMALISEE',
        date_normalisation = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(result.code_authentification, result.def_id, result.qr_code, facture.id);

    res.json({
      message: 'Facture normalisée DGI',
      code_authentification: result.code_authentification,
      def_id: result.def_id,
      qr_code: result.qr_code
    });
  } catch (e) {
    console.error('e-MCF error:', e.message);
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
