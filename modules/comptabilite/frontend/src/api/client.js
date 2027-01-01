// ============================================================
// CLIENT API — Comptabilité UNITÉ 360
// Gestion JWT persistante (localStorage)
// ============================================================

import { API_BASE } from './config';

// ----- Gestion du token -----
export const auth = {
  getToken() {
    return localStorage.getItem('unite360_token');
  },
  getUser() {
    try {
      return JSON.parse(localStorage.getItem('unite360_user')) || null;
    } catch {
      return null;
    }
  },
  isAuthenticated() {
    return !!this.getToken();
  }
};

const COMPTA_PREFIX = '/comptabilite';

// ----- Requête générique -----
async function request(path, options = {}) {
  const token = auth.getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` }),
    ...options.headers
  };

  const res = await fetch(API_BASE + COMPTA_PREFIX + path, { ...options, headers });

  if (res.status === 401) {
    throw new Error('Session UNITÉ 360 expirée ou non autorisée.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

// ----- API Comptabilité -----
export const comptaApi = {
  // Plan comptable
  getAccounts: (active = 'all') => request('/accounts?active=' + encodeURIComponent(active)),
  createAccount: (data) => request('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  getPlanComptable: () => request('/compta/plan-comptable'),
  getExercices: () => request('/compta/exercices'),
  getExerciceActif: () => request('/compta/exercices/actif'),

  // Tiers
  getTiers: (type) => request('/compta/tiers' + (type ? `?type=${type}` : '')),
  createTiers: (data) => request('/compta/tiers', { method: 'POST', body: JSON.stringify(data) }),

  // Journaux
  getJournaux: () => request('/journaux'),
  createJournal: (data) => request('/journaux', { method: 'POST', body: JSON.stringify(data) }),
  updateJournal: (id, data) => request(`/journaux/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteJournal: (id) => request(`/journaux/${id}`, { method: 'DELETE' }),

  // Écritures
  getEcritures: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('/ecritures' + (qs ? `?${qs}` : ''));
  },
  getEcriture: (id) => request(`/ecritures/${id}`),
  createEcriture: (data) => request('/ecritures', { method: 'POST', body: JSON.stringify(data) }),
  validerEcriture: (id) => request(`/ecritures/${id}/valider`, { method: 'POST' }),
  annulerEcriture: (id) => request(`/ecritures/${id}/annuler`, { method: 'POST' }),
  deleteEcriture: (id) => request(`/ecritures/${id}`, { method: 'DELETE' }),

  // Rapports
  getDashboard: () => request('/rapports/dashboard'),

  getBalance: () => request('/rapports/balance'),
  getBilan: () => request('/rapports/bilan'),
  getCompteResultat: () => request('/rapports/compte-resultat'),
  getJournalGeneral: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('/rapports/journal-general' + (qs ? `?${qs}` : ''));
  },
  getGrandLivre: (compte) => request(`/rapports/grand-livre/${compte}`),

  // ===== FACTURES NORMALISÉES DGI =====
  getFactures: () => request('/factures'),
  getFacture: (id) => request('/factures/' + id),
  createFacture: (data) => request('/factures', { method: 'POST', body: JSON.stringify(data) }),
  genererEcritureFacture: (id) => request('/factures/' + id + '/generer-ecriture', { method: 'POST' }),
  getFactureQR: (id) => request('/factures/' + id + '/qr'),
  getConfigFacturation: () => request('/factures/config'),
  updateConfigFacturation: (data) => request('/factures/config', { method: 'PUT', body: JSON.stringify(data) }),

  // ===== IMMOBILISATIONS =====
  getImmobilisations: () => request('/immobilisations'),
  createImmobilisation: (data) => request('/immobilisations', { method: 'POST', body: JSON.stringify(data) }),
  amortirImmobilisation: (id) => request('/immobilisations/' + id + '/amortir', { method: 'POST' }),

  // ===== PIÈCES JUSTIFICATIVES =====
  getPieces: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('/pieces' + (qs ? '?' + qs : ''));
  },
  uploadPiece: async (file, metadata = {}) => {
    const formData = new FormData();
    formData.append('fichier', file);
    Object.keys(metadata).forEach(k => {
      if (metadata[k] !== undefined && metadata[k] !== null) formData.append(k, metadata[k]);
    });
    const token = auth.getToken();
    const res = await fetch(API_BASE + COMPTA_PREFIX + '/pieces', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token },
      body: formData
    });
    if (!res.ok) throw new Error('Upload échoué');
    return res.json();
  },

  // ===== TFT =====
  getTFT: () => request('/rapports/tft'),

  // ===== RAPPROCHEMENT =====
  getRapprochements: () => request('/rapprochement'),
  createRapprochement: (data) => request('/rapprochement', { method: 'POST', body: JSON.stringify(data) }),

  // ===== PÉRIODES =====
  getPeriodes: () => request('/periodes'),
  cloturerPeriode: (id) => request('/periodes/' + id + '/cloturer', { method: 'POST' }),
  rouvrirPeriode: (id) => request('/periodes/' + id + '/rouvrir', { method: 'POST' }),

  // ===== SAUVEGARDES =====
  getSauvegardes: () => request('/admin/sauvegardes'),
  createSauvegarde: (type) => request('/admin/sauvegardes', { method: 'POST', body: JSON.stringify({ type }) }),
  restaurerSauvegarde: (filename) => request('/admin/sauvegardes/restaurer', { method: 'POST', body: JSON.stringify({ filename }) }),

  // ===== AUDIT =====
  getAudit: (limit = 100) => request('/audit?limit=' + limit),

  // ===== FEC & NOTES =====
  getFEC: () => fetch(API_BASE + COMPTA_PREFIX + '/rapports/fec', {
    headers: { 'Authorization': 'Bearer ' + auth.getToken() }
  }).then(r => r.text()),
  getNotesAnnexes: () => request('/rapports/notes-annexes'),

  // ===== e-MCF =====
  normaliserFactureDGI: (id) => request('/factures/' + id + '/normaliser-dgi', { method: 'POST' }),
};

// ----- Utilitaires -----
export function fmt(n) {
  return (n || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}
