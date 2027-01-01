const express = require('express');
const { requireAuth, requireOrganization, requireRole } = require('../middleware/auth-unite360');
const router = express.Router();

// Middlewares obligatoires : auth + organisation
router.use(requireAuth);
router.use(requireOrganization);

const jwt = require('jsonwebtoken');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { generatePDF } = require('../services/pdf-generator');

const { DB_PATH, DATA_DIR, PIECES_DIR, BACKUPS_DIR, PORT: CONFIG_PORT, CORS_ORIGINS, IS_PRODUCTION } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

const JWT_SECRET = process.env.JWT_SECRET;

const getEx = (orgId) => db.prepare(`SELECT * FROM exercices WHERE organization_id = ? AND statut = 'OUVERT'
  ORDER BY date_debut DESC LIMIT 1`).get(orgId);

// GET /api/rapports/dashboard
router.get('/dashboard', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.json({ nbEcritures: 0, nbBrouillons: 0, caisse: 0, banque: 0,
      clients: 0, fournisseurs: 0, resultat: 0, benefice: false });

    const nbE = db.prepare(`SELECT COUNT(*) n FROM ecritures
      WHERE organization_id = ? AND exercice_id = ? AND statut = 'VALIDE'`).get(req.orgId, ex.id).n;
    const nbB = db.prepare(`SELECT COUNT(*) n FROM ecritures
      WHERE organization_id = ? AND exercice_id = ? AND statut = 'BROUILLON'`).get(req.orgId, ex.id).n;

    const sumCode = (pattern) => db.prepare(`SELECT COALESCE(SUM(solde_debit - solde_credit), 0) s
      FROM soldes_comptes WHERE organization_id = ? AND exercice_id = ? AND compte_code LIKE ?`)
      .get(req.orgId, ex.id, pattern).s;

    const charges = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'CHARGE'`)
      .get(req.orgId, ex.id).s;
    const produits = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'PRODUIT'`)
      .get(req.orgId, ex.id).s;

    res.json({
      nbEcritures: nbE,
      nbBrouillons: nbB,
      caisse: sumCode('571%'),
      banque: sumCode('512%'),
      clients: sumCode('411%'),
      fournisseurs: db.prepare("SELECT COALESCE(SUM(solde_credit - solde_debit), 0) s FROM soldes_comptes WHERE organization_id = ? AND exercice_id = ? AND compte_code LIKE '401%'").get(req.orgId, ex.id).s,
      resultat: produits - charges,
      benefice: (produits - charges) > 0
    });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/balance
router.get('/balance', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    const lignes = db.prepare(`
      SELECT pc.code, pc.intitule, pc.classe, pc.type,
        COALESCE(sc.total_debit, 0) td,
        COALESCE(sc.total_credit, 0) tc,
        COALESCE(sc.solde_debit, 0) sd,
        COALESCE(sc.solde_credit, 0) sc
      FROM plan_comptable pc
      LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code
        AND sc.exercice_id = ? AND sc.organization_id = pc.organization_id
      WHERE pc.organization_id = ? AND pc.est_actif = 1
      ORDER BY pc.code
    `).all(ex.id, req.orgId);

    const totalD = lignes.reduce((s, l) => s + l.td, 0);
    const totalC = lignes.reduce((s, l) => s + l.tc, 0);
    const totalSD = lignes.reduce((s, l) => s + l.sd, 0);
    const totalSC = lignes.reduce((s, l) => s + l.sc, 0);

    res.json({
      lignes, totalDebit: totalD, totalCredit: totalC,
      totalSoldeDebit: totalSD, totalSoldeCredit: totalSC,
      equilibre: Math.abs(totalD - totalC) < 0.01 && Math.abs(totalSD - totalSC) < 0.01
    });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/journal-general
router.get('/journal-general', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });
    const lignes = db.prepare(`
      SELECT e.id, e.date_ecriture, e.numero_piece, e.libelle, e.statut,
             j.code AS journal_code, l.compte_code, l.libelle AS ligne_libelle,
             l.debit, l.credit, pc.intitule AS compte_intitule
      FROM ecritures e
      JOIN journaux j ON j.id = e.journal_id
      JOIN lignes_ecriture l ON l.ecriture_id = e.id
      LEFT JOIN plan_comptable pc ON pc.code = l.compte_code AND pc.organization_id = e.organization_id
      WHERE e.organization_id = ? AND e.exercice_id = ?
      ORDER BY e.date_ecriture DESC, e.id DESC, l.ordre
    `).all(req.orgId, ex.id);
    res.json(lignes);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/grand-livre/:compte
router.get('/grand-livre/:compte', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });
    const code = req.params.compte;
    const compte = db.prepare('SELECT * FROM plan_comptable WHERE organization_id = ? AND code = ?')
      .get(req.orgId, code);
    if (!compte) return res.status(404).json({ error: 'Compte introuvable.' });

    const lignes = db.prepare(`
      SELECT e.id AS ecriture_id, e.date_ecriture, e.numero_piece, e.libelle AS libelle_ecriture,
             j.code AS journal_code, l.libelle, l.debit, l.credit
      FROM lignes_ecriture l
      JOIN ecritures e ON e.id = l.ecriture_id
      JOIN journaux j ON j.id = e.journal_id
      WHERE e.organization_id = ? AND e.exercice_id = ? AND e.statut = 'VALIDE' AND l.compte_code = ?
      ORDER BY e.date_ecriture, e.id
    `).all(req.orgId, ex.id, code);

    let solde = 0;
    const lignes2 = lignes.map(l => { solde += l.debit - l.credit; return { ...l, solde_cumule: solde }; });
    const totalD = lignes.reduce((s, l) => s + l.debit, 0);
    const totalC = lignes.reduce((s, l) => s + l.credit, 0);

    res.json({ compte, lignes: lignes2, totalDebit: totalD, totalCredit: totalC, soldeFinal: totalD - totalC });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/bilan
router.get('/bilan', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    const soldes = db.prepare(`
      SELECT pc.code, pc.intitule, pc.type, pc.nature,
        COALESCE(sc.solde_debit, 0) sd, COALESCE(sc.solde_credit, 0) sc
      FROM plan_comptable pc
      LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
      WHERE pc.organization_id = ? AND pc.type IN ('ACTIF', 'PASSIF')
      ORDER BY pc.code
    `).all(ex.id, req.orgId);

    const actif = soldes.filter(s => s.type === 'ACTIF')
      .map(s => ({ ...s, montant: s.sd - s.sc })).filter(s => s.montant !== 0);
    const passif = soldes.filter(s => s.type === 'PASSIF')
      .map(s => ({ ...s, montant: s.sc - s.sd })).filter(s => s.montant !== 0);

    // Résultat
    const charges = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'CHARGE'`)
      .get(req.orgId, ex.id).s;
    const produits = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'PRODUIT'`)
      .get(req.orgId, ex.id).s;
    const resultat = produits - charges;

    const totalActif = actif.reduce((s, a) => s + a.montant, 0);
    const totalPassif = passif.reduce((s, p) => s + p.montant, 0) + Math.max(0, resultat);

    res.json({
      actif, passif, resultat,
      totalActif, totalPassif,
      equilibre: Math.abs(totalActif - totalPassif) < 0.01
    });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/compte-resultat
router.get('/compte-resultat', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    const soldes = db.prepare(`
      SELECT pc.code, pc.intitule, pc.type,
        COALESCE(sc.solde_debit, 0) sd, COALESCE(sc.solde_credit, 0) sc
      FROM plan_comptable pc
      LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
      WHERE pc.organization_id = ? AND pc.type IN ('CHARGE', 'PRODUIT')
      ORDER BY pc.code
    `).all(ex.id, req.orgId);

    const charges = soldes.filter(s => s.type === 'CHARGE')
      .map(s => ({ ...s, montant: s.sd - s.sc })).filter(s => s.montant !== 0);
    const produits = soldes.filter(s => s.type === 'PRODUIT')
      .map(s => ({ ...s, montant: s.sc - s.sd })).filter(s => s.montant !== 0);

    const totalCharges = charges.reduce((s, c) => s + c.montant, 0);
    const totalProduits = produits.reduce((s, p) => s + p.montant, 0);

    res.json({
      charges, produits, totalCharges, totalProduits,
      resultat: totalProduits - totalCharges,
      benefice: (totalProduits - totalCharges) > 0
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/tft — Tableau des Flux de Trésorerie (méthode indirecte)
router.get('/tft', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    // Résultat net
    const charges = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'CHARGE'`).get(req.orgId, ex.id).s;
    const produits = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s
      FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code
      WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'PRODUIT'`).get(req.orgId, ex.id).s;
    const resultatNet = produits - charges;

    // Dotation amortissements (681)
    const dotationAmort = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code = '681'`).get(req.orgId, ex.id).s;

    // Variation BFR (simplifiée : stocks + clients - fournisseurs)
    const stocks = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '3%'`).get(req.orgId, ex.id).s;
    const clients = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '411%'`).get(req.orgId, ex.id).s;
    const fournisseurs = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '401%'`).get(req.orgId, ex.id).s;

    const variationBFR = (stocks + clients) - fournisseurs;

    // Flux de trésorerie d'exploitation
    const fluxExploitation = resultatNet + dotationAmort - variationBFR;

    // Trésorerie nette (512 + 521 + 571 - 561)
    const tresoActif = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND (sc.compte_code LIKE '512%' OR sc.compte_code LIKE '521%' OR sc.compte_code LIKE '571%')`).get(req.orgId, ex.id).s;
    const tresoPassif = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s
      FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '561%'`).get(req.orgId, ex.id).s;
    const tresorerieNette = tresoActif - tresoPassif;

    res.json({
      exercice: ex.libelle,
      resultat_net: resultatNet,
      dotation_amortissements: dotationAmort,
      variation_bfr: variationBFR,
      flux_exploitation: fluxExploitation,
      tresorerie_nette: tresorerieNette,
      method: 'INDIRECTE'
    });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/fec — Export Fichier des Écritures Comptables
router.get('/fec', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    const lignes = db.prepare(`
      SELECT
        j.code AS JournalCode,
        j.libelle AS JournalLib,
        e.id AS EcritureNum,
        e.date_ecriture AS EcritureDate,
        l.compte_code AS CompteNum,
        pc.intitule AS CompteLib,
        COALESCE(t.code, '') AS CompAuxNum,
        COALESCE(t.raison_sociale, '') AS CompAuxLib,
        e.numero_piece AS PieceRef,
        e.date_ecriture AS PieceDate,
        l.libelle AS EcritureLib,
        l.debit AS Debit,
        l.credit AS Credit,
        COALESCE(l.lettrage, '') AS EcritureLet,
        COALESCE(l.date_lettrage, '') AS DateLet,
        e.validated_at AS ValidDate,
        e.devise AS Montantdevise,
        e.taux_change AS Idevise
      FROM ecritures e
      JOIN journaux j ON j.id = e.journal_id
      JOIN lignes_ecriture l ON l.ecriture_id = e.id
      LEFT JOIN plan_comptable pc ON pc.code = l.compte_code AND pc.organization_id = e.organization_id
      LEFT JOIN tiers t ON t.id = l.tiers_id
      WHERE e.organization_id = ? AND e.exercice_id = ? AND e.statut = 'VALIDE'
      ORDER BY e.date_ecriture, e.id, l.ordre
    `).all(req.orgId, ex.id);

    // Générer CSV
    const headers = ['JournalCode','JournalLib','EcritureNum','EcritureDate','CompteNum','CompteLib','CompAuxNum','CompAuxLib','PieceRef','PieceDate','EcritureLib','Debit','Credit','EcritureLet','DateLet','ValidDate','Montantdevise','Idevise'];
    const csv = [headers.join(';')];
    lignes.forEach(l => {
      csv.push(headers.map(h => l[h] ?? '').join(';'));
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="FEC_' + ex.libelle.replace(/\s/g, '_') + '.csv"');
    res.send(csv.join('\n'));
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/notes-annexes — Notes annexes SYSCOHADA
router.get('/notes-annexes', (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });

    const notes = [];

    // Note 1 : Immobilisations brutes
    const immoBrut = db.prepare(`SELECT COALESCE(SUM(valeur_acquisition), 0) s FROM immobilisations WHERE organization_id = ?`).get(req.orgId).s;
    notes.push({ numero: 1, titre: 'Immobilisations brutes', valeur: immoBrut });

    // Note 2 : Amortissements cumulés
    const amortCum = db.prepare(`SELECT COALESCE(SUM(dotation), 0) s FROM amortissements`).get().s;
    notes.push({ numero: 2, titre: 'Amortissements cumulés', valeur: amortCum });

    // Note 3 : Stocks
    const stocks = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '3%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 3, titre: 'Stocks', valeur: stocks });

    // Note 4 : Créances clients
    const clients = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '411%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 4, titre: 'Créances clients', valeur: clients });

    // Note 5 : Dettes fournisseurs
    const fournisseurs = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '401%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 5, titre: 'Dettes fournisseurs', valeur: fournisseurs });

    // Note 6 : Trésorerie
    const treso = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND (sc.compte_code LIKE '512%' OR sc.compte_code LIKE '571%')`).get(req.orgId, ex.id).s;
    notes.push({ numero: 6, titre: 'Trésorerie', valeur: treso });

    // Note 7 : Capitaux propres
    const capitaux = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '10%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 7, titre: 'Capitaux propres', valeur: capitaux });

    // Note 8 : Emprunts
    const emprunts = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '16%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 8, titre: 'Emprunts', valeur: emprunts });

    // Note 9 : Chiffre d'affaires
    const ca = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '70%'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 9, titre: 'Chiffre d\'affaires', valeur: ca });

    // Note 10 : Résultat net
    const charges = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'CHARGE'`).get(req.orgId, ex.id).s;
    const produits = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'PRODUIT'`).get(req.orgId, ex.id).s;
    notes.push({ numero: 10, titre: 'Résultat net', valeur: produits - charges });

    res.json({ exercice: ex.libelle, notes });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/export-pdf/:type
router.get('/export-pdf/:type', async (req, res) => {
  try {
    const ex = getEx(req.orgId);
    if (!ex) return res.status(400).json({ error: 'Aucun exercice.' });
    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId);

    let data;
    const type = req.params.type.toUpperCase();

    if (type === 'BILAN') {
      // Appeler la logique existante
      const actif = db.prepare(`SELECT pc.code, pc.intitule, COALESCE(sc.solde_debit, 0) - COALESCE(sc.solde_credit, 0) as montant
        FROM plan_comptable pc LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
        WHERE pc.organization_id = ? AND pc.type = 'ACTIF'`).all(ex.id, req.orgId).filter(a => a.montant !== 0);
      const passif = db.prepare(`SELECT pc.code, pc.intitule, COALESCE(sc.solde_credit, 0) - COALESCE(sc.solde_debit, 0) as montant
        FROM plan_comptable pc LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
        WHERE pc.organization_id = ? AND pc.type = 'PASSIF'`).all(ex.id, req.orgId).filter(p => p.montant !== 0);
      data = { actif, passif, totalActif: actif.reduce((s, a) => s + a.montant, 0), totalPassif: passif.reduce((s, p) => s + p.montant, 0) };
    } else if (type === 'COMPTE DE RESULTAT' || type === 'RESULTAT') {
      const charges = db.prepare(`SELECT pc.code, pc.intitule, COALESCE(sc.solde_debit, 0) - COALESCE(sc.solde_credit, 0) as montant
        FROM plan_comptable pc LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
        WHERE pc.organization_id = ? AND pc.type = 'CHARGE'`).all(ex.id, req.orgId).filter(c => c.montant !== 0);
      const produits = db.prepare(`SELECT pc.code, pc.intitule, COALESCE(sc.solde_credit, 0) - COALESCE(sc.solde_debit, 0) as montant
        FROM plan_comptable pc LEFT JOIN soldes_comptes sc ON sc.compte_code = pc.code AND sc.exercice_id = ?
        WHERE pc.organization_id = ? AND pc.type = 'PRODUIT'`).all(ex.id, req.orgId).filter(p => p.montant !== 0);
      const totalCharges = charges.reduce((s, c) => s + c.montant, 0);
      const totalProduits = produits.reduce((s, p) => s + p.montant, 0);
      data = { charges, produits, totalCharges, totalProduits, resultat: totalProduits - totalCharges, benefice: totalProduits > totalCharges };
    } else if (type === 'TFT') {
      const charges = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'CHARGE'`).get(req.orgId, ex.id).s;
      const produits = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc JOIN plan_comptable pc ON pc.code = sc.compte_code WHERE sc.organization_id = ? AND sc.exercice_id = ? AND pc.type = 'PRODUIT'`).get(req.orgId, ex.id).s;
      const dotationAmort = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code = '681'`).get(req.orgId, ex.id).s;
      const stocks = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '3%'`).get(req.orgId, ex.id).s;
      const clients = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '411%'`).get(req.orgId, ex.id).s;
      const fournisseurs = db.prepare(`SELECT COALESCE(SUM(sc.solde_credit - sc.solde_debit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND sc.compte_code LIKE '401%'`).get(req.orgId, ex.id).s;
      const variationBFR = (stocks + clients) - fournisseurs;
      const treso = db.prepare(`SELECT COALESCE(SUM(sc.solde_debit - sc.solde_credit), 0) s FROM soldes_comptes sc WHERE sc.organization_id = ? AND sc.exercice_id = ? AND (sc.compte_code LIKE '512%' OR sc.compte_code LIKE '521%' OR sc.compte_code LIKE '571%')`).get(req.orgId, ex.id).s;
      data = { resultat_net: produits - charges, dotation_amortissements: dotationAmort, variation_bfr: variationBFR, flux_exploitation: produits - charges + dotationAmort - variationBFR, tresorerie_nette: treso };
    }

    generatePDF(type, data, config, res);
  } catch (e) { console.error('PDF error:', e); res.status(500).json({ error: e.message }); }
});

// GET /api/rapports/export-pdf-facture/:id
router.get('/export-pdf-facture/:id', (req, res) => {
  try {
    const facture = db.prepare('SELECT * FROM factures WHERE id = ? AND organization_id = ?').get(req.params.id, req.orgId);
    if (!facture) return res.status(404).json({ error: 'Facture introuvable' });
    facture.lignes = db.prepare('SELECT * FROM lignes_facture WHERE facture_id = ?').all(facture.id);
    const config = db.prepare('SELECT * FROM config_facturation WHERE organization_id = ?').get(req.orgId);
    generatePDF('FACTURE', facture, config, res);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
