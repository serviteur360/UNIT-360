// ============================================================
// SERVICE e-MCF — Connexion DGI RDC
// API e-DEF 2.0
// ============================================================

const DGI_API_URL = process.env.DGI_API_URL || 'https://api.dgi.gouv.cd/e-mcf';
const DGI_TOKEN = process.env.DGI_TOKEN || '';

async function normaliserFacture(facture, config) {
  if (!DGI_TOKEN) {
    throw new Error('Token DGI manquant. Configurez DGI_TOKEN dans .env');
  }

  const payload = {
    nim: config.nim,
    isf: config.isf,
    nif: config.nif,
    numero_facture: facture.numero_facture,
    date_facture: facture.date_facture,
    client_nif: facture.client_nif,
    client_nom: facture.client_nom,
    montant_ht: facture.montant_ht,
    montant_tva: facture.montant_tva,
    montant_ttc: facture.montant_ttc,
    lignes: facture.lignes || []
  };

  const res = await fetch(DGI_API_URL + '/normaliser', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + DGI_TOKEN
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error('DGI e-MCF: ' + err);
  }

  return await res.json();
  // Retourne: { code_authentification, def_id, qr_code, date_normalisation }
}

module.exports = { normaliserFacture };
