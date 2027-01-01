// ============================================================
// VÉRIFICATION CLÔTURE DES PÉRIODES — SÉCURISÉE
// ============================================================

const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH } = require('../config');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

/**
 * Vérifie que la période permet la saisie d'écriture
 * @param {number} orgId - ID de l'organisation
 * @param {number} exerciceId - ID de l'exercice
 * @param {string} dateEcriture - Date au format YYYY-MM-DD
 * @throws {Error} si période clôturée ou exercice invalide
 */
function verifierPeriodeOuverte(orgId, exerciceId, dateEcriture) {
  // 1. Vérifier que l'exercice appartient à l'organisation
  const exercice = db.prepare(`
    SELECT * FROM exercices
    WHERE id = ? AND organization_id = ?
  `).get(exerciceId, orgId);

  if (!exercice) {
    throw new Error('Exercice introuvable dans cette organisation.');
  }

  // 2. Vérifier que l'exercice est OUVERT
  if (exercice.statut !== 'OUVERT') {
    throw new Error(`Exercice "${exercice.libelle}" clôturé.`);
  }

  // 3. Vérifier que la date est dans l'exercice
  const date = new Date(dateEcriture);
  if (isNaN(date.getTime())) {
    throw new Error('Date d\'écriture invalide.');
  }

  const dateDebut = new Date(exercice.date_debut);
  const dateFin = new Date(exercice.date_fin);

  if (date < dateDebut || date > dateFin) {
    throw new Error(`Date ${dateEcriture} hors exercice (${exercice.date_debut} → ${exercice.date_fin}).`);
  }

  // 4. Vérifier la période correspondante
  const mois = date.getMonth() + 1;
  const annee = date.getFullYear();

  const periode = db.prepare(`
    SELECT * FROM periodes
    WHERE exercice_id = ? AND mois = ? AND annee = ?
  `).get(exerciceId, mois, annee);

  if (!periode) {
    throw new Error(`Période ${mois}/${annee} introuvable.`);
  }

  // 5. Vérifier que la période est OUVERTE
  if (periode.statut === 'CLOTURE') {
    throw new Error(`Période ${mois}/${annee} clôturée. Aucune écriture possible.`);
  }

  // 6. Vérifier que l'exercice appartient bien à l'organisation (double check)
  const orgCheck = db.prepare(`
    SELECT id FROM organizations WHERE id = ?
  `).get(orgId);

  if (!orgCheck) {
    throw new Error('Organisation inexistante.');
  }

  return true;
}

module.exports = { verifierPeriodeOuverte };
