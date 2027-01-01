// ============================================================
// GÉNÉRATEUR PDF — UNITÉ 360
// Bilan, Compte de résultat, TFT, Facture
// ============================================================

const PDFDocument = require('pdfkit');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const { DB_PATH } = require('../config');

function generatePDF(type, data, config, res) {
  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${type}_${Date.now()}.pdf"`);
  doc.pipe(res);

  // En-tête
  doc.fontSize(20).font('Helvetica-Bold').text('UNITÉ 360', { align: 'center' });
  doc.fontSize(12).font('Helvetica').text('Comptabilité SYSCOHADA', { align: 'center' });
  doc.moveDown(2);

  // Infos entreprise
  if (config) {
    doc.fontSize(10).text(`NIF: ${config.nif || '-'} | RCCM: ${config.rccm || '-'}`, { align: 'left' });
    doc.text(`Adresse: ${config.adresse_complete || '-'}`, { align: 'left' });
    doc.moveDown(2);
  }

  // Titre du document
  doc.fontSize(16).font('Helvetica-Bold').text(type, { align: 'center' });
  doc.moveDown(1);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
  doc.moveDown(1);

  // Contenu selon le type
  if (type === 'BILAN') {
    doc.fontSize(12).font('Helvetica-Bold').text('ACTIF');
    data.actif.forEach(a => {
      doc.fontSize(10).font('Helvetica').text(`${a.code} - ${a.intitule}`, { width: 350 });
      doc.text(`${(a.montant || 0).toFixed(2)}`, { align: 'right' });
    });
    doc.moveDown(1);
    doc.font('Helvetica-Bold').text(`TOTAL ACTIF: ${(data.totalActif || 0).toFixed(2)} CDF`, { align: 'right' });
    doc.moveDown(2);
    doc.font('Helvetica-Bold').text('PASSIF');
    data.passif.forEach(p => {
      doc.fontSize(10).font('Helvetica').text(`${p.code} - ${p.intitule}`, { width: 350 });
      doc.text(`${(p.montant || 0).toFixed(2)}`, { align: 'right' });
    });
    doc.moveDown(1);
    doc.font('Helvetica-Bold').text(`TOTAL PASSIF: ${(data.totalPassif || 0).toFixed(2)} CDF`, { align: 'right' });
  } else if (type === 'COMPTE DE RESULTAT') {
    doc.fontSize(12).font('Helvetica-Bold').text('CHARGES');
    data.charges.forEach(c => {
      doc.fontSize(10).font('Helvetica').text(`${c.code} - ${c.intitule}`, { width: 350 });
      doc.text(`${(c.montant || 0).toFixed(2)}`, { align: 'right' });
    });
    doc.moveDown(1);
    doc.font('Helvetica-Bold').text(`TOTAL CHARGES: ${(data.totalCharges || 0).toFixed(2)} CDF`, { align: 'right' });
    doc.moveDown(2);
    doc.font('Helvetica-Bold').text('PRODUITS');
    data.produits.forEach(p => {
      doc.fontSize(10).font('Helvetica').text(`${p.code} - ${p.intitule}`, { width: 350 });
      doc.text(`${(p.montant || 0).toFixed(2)}`, { align: 'right' });
    });
    doc.moveDown(1);
    doc.font('Helvetica-Bold').text(`TOTAL PRODUITS: ${(data.totalProduits || 0).toFixed(2)} CDF`, { align: 'right' });
    doc.moveDown(2);
    const label = data.benefice ? 'BÉNÉFICE' : 'PERTE';
    doc.fontSize(14).text(`${label}: ${Math.abs(data.resultat || 0).toFixed(2)} CDF`, { align: 'center' });
  } else if (type === 'TFT') {
    doc.fontSize(10).font('Helvetica');
    doc.text(`Résultat net: ${(data.resultat_net || 0).toFixed(2)}`);
    doc.text(`+ Dotations amortissements: ${(data.dotation_amortissements || 0).toFixed(2)}`);
    doc.text(`- Variation BFR: ${(-(data.variation_bfr || 0)).toFixed(2)}`);
    doc.font('Helvetica-Bold').text(`= Flux exploitation: ${(data.flux_exploitation || 0).toFixed(2)}`);
    doc.moveDown(1);
    doc.fontSize(14).font('Helvetica-Bold').text(`TRÉSORERIE NETTE: ${(data.tresorerie_nette || 0).toFixed(2)} CDF`, { align: 'center' });
  } else if (type === 'FACTURE') {
    doc.fontSize(10).text(`N° Facture: ${data.numero_facture}`);
    doc.text(`Date: ${data.date_facture}`);
    doc.text(`Client: ${data.client_nom || '-'}`);
    doc.text(`NIF Client: ${data.client_nif || '-'}`);
    doc.moveDown(2);
    doc.fontSize(12).font('Helvetica-Bold').text('Détail');
    (data.lignes || []).forEach(l => {
      doc.fontSize(10).font('Helvetica').text(`${l.designation} x${l.quantite} @ ${l.prix_unitaire}`, { width: 350 });
      doc.text(`${(l.montant_ht || 0).toFixed(2)}`, { align: 'right' });
    });
    doc.moveDown(1);
    doc.font('Helvetica-Bold').text(`Total HT: ${(data.montant_ht || 0).toFixed(2)} CDF`, { align: 'right' });
    doc.text(`TVA: ${(data.montant_tva || 0).toFixed(2)} CDF`, { align: 'right' });
    doc.text(`Total TTC: ${(data.montant_ttc || 0).toFixed(2)} CDF`, { align: 'right' });
    if (data.code_qr) {
      doc.moveDown(1);
      doc.fontSize(8).text(`QR: ${data.code_qr}`, { align: 'center' });
    }
  }

  // Pied de page
  doc.moveDown(2);
  doc.fontSize(8).text(`Généré le ${new Date().toLocaleString('fr-FR')}`, { align: 'center' });
  doc.end();
}

module.exports = { generatePDF };
