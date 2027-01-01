import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function Factures() {
  const [factures, setFactures] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [showQR, setShowQR] = useState(null);
  const [qrData, setQrData] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    numero_facture: 'FAC-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4),
    numero_serie: 'A',
    date_facture: new Date().toISOString().split('T')[0],
    client_id: '',
    client_nom: '',
    client_nif: '',
    lignes: [
      { designation: '', quantite: 1, prix_unitaire: 0, taux_tva: 18 }
    ]
  });

  const [configForm, setConfigForm] = useState({
    nif: '', rccm: '', id_national: '', adresse_complete: '',
    telephone: '', email: '', isf: '', nim: '',
    regime_tva: 'ASSUJETTI', taux_tva: 18
  });

  useEffect(() => { loadAll(); }, []);

  async function loadAll() {
    setLoading(true);
    try {
      const [f, t, c] = await Promise.all([
        comptaApi.getFactures(),
        comptaApi.getTiers(),
        comptaApi.getConfigFacturation()
      ]);
      setFactures(f);
      setTiers(t);
      setConfig(c);
      setConfigForm({
        nif: c.nif || '', rccm: c.rccm || '', id_national: c.id_national || '',
        adresse_complete: c.adresse_complete || '', telephone: c.telephone || '',
        email: c.email || '', isf: c.isf || '', nim: c.nim || '',
        regime_tva: c.regime_tva || 'ASSUJETTI', taux_tva: c.taux_tva || 18
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  function updateLigne(idx, field, value) {
    const lignes = [...form.lignes];
    lignes[idx] = { ...lignes[idx], [field]: value };
    setForm({ ...form, lignes });
  }

  function addLigne() {
    setForm({ ...form, lignes: [...form.lignes, { designation: '', quantite: 1, prix_unitaire: 0, taux_tva: 18 }] });
  }

  function removeLigne(idx) {
    if (form.lignes.length <= 1) return;
    setForm({ ...form, lignes: form.lignes.filter((_, i) => i !== idx) });
  }

  const totalHT = form.lignes.reduce((s, l) => s + (l.quantite || 0) * (l.prix_unitaire || 0), 0);
  const totalTVA = form.lignes.reduce((s, l) => s + ((l.quantite || 0) * (l.prix_unitaire || 0) * (l.taux_tva || 18) / 100), 0);
  const totalTTC = totalHT + totalTVA;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const payload = {
        numero_facture: form.numero_facture,
        numero_serie: form.numero_serie,
        date_facture: form.date_facture,
        client_id: form.client_id ? parseInt(form.client_id) : null,
        client_nom: form.client_nom,
        client_nif: form.client_nif || null,
        lignes: form.lignes.filter(l => l.designation && l.prix_unitaire > 0).map(l => ({
          designation: l.designation,
          quantite: parseFloat(l.quantite) || 1,
          prix_unitaire: parseFloat(l.prix_unitaire) || 0,
          taux_tva: parseFloat(l.taux_tva) || 18
        }))
      };
      const res = await comptaApi.createFacture(payload);
      setSuccess(`Facture ${res.numero_facture} créée — TTC: ${fmt(res.montant_ttc)} CDF`);
      setShowForm(false);
      setForm({
        numero_facture: 'FAC-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4),
        numero_serie: 'A',
        date_facture: new Date().toISOString().split('T')[0],
        client_id: '', client_nom: '', client_nif: '',
        lignes: [{ designation: '', quantite: 1, prix_unitaire: 0, taux_tva: 18 }]
      });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleGenererEcriture(id) {
    if (!confirm('Générer l\'écriture comptable pour cette facture ?')) return;
    setError('');
    setSuccess('');
    try {
      const res = await comptaApi.genererEcritureFacture(id);
      setSuccess(`Écriture #${res.ecriture_id} générée (brouillon)`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleShowQR(id) {
    setQrData(null);
    setShowQR(id);
    try {
      const res = await comptaApi.getFactureQR(id);
      setQrData(res);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveConfig(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await comptaApi.updateConfigFacturation(configForm);
      setSuccess('Configuration enregistrée');
      setShowConfig(false);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <div style={{ padding: '2rem' }}>Chargement...</div>;

  return (
    <div style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h2 style={{ margin: 0, color: '#1e4d7b' }}>📄 Factures normalisées DGI</h2>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button onClick={() => setShowConfig(true)} style={{ padding: '0.5rem 1rem', background: '#666', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>⚙️ Configuration</button>
          <button onClick={() => setShowForm(!showForm)} style={{ padding: '0.5rem 1rem', background: '#1e4d7b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>+ Nouvelle facture</button>
        </div>
      </div>

      {error && <div style={{ padding: '0.75rem', background: '#f8d7da', color: '#721c24', borderRadius: '6px', marginBottom: '1rem' }}>{error}</div>}
      {success && <div style={{ padding: '0.75rem', background: '#d4edda', color: '#155724', borderRadius: '6px', marginBottom: '1rem' }}>{success}</div>}

      {(!config.nif || config.nif === 'NIF-À-REMPLIR') && (
        <div style={{ padding: '1rem', background: '#fff3cd', borderLeft: '4px solid #f39c12', borderRadius: '6px', marginBottom: '1rem' }}>
          <strong>⚠️ Configuration incomplète</strong> — Renseignez votre NIF, RCCM et ISF pour la conformité DGI.
          <button onClick={() => setShowConfig(true)} style={{ marginLeft: '1rem', padding: '0.25rem 0.75rem', background: '#f39c12', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Configurer maintenant</button>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} style={{ background: '#f8fafc', padding: '1.5rem', borderRadius: '8px', marginBottom: '1.5rem', border: '1px solid #e0e6ed' }}>
          <h3 style={{ marginTop: 0 }}>Nouvelle facture</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr 2fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>N° facture</label>
              <input value={form.numero_facture} onChange={e => setForm({ ...form, numero_facture: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Série</label>
              <input value={form.numero_serie} onChange={e => setForm({ ...form, numero_serie: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Date</label>
              <input type="date" value={form.date_facture} onChange={e => setForm({ ...form, date_facture: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Client</label>
              <select value={form.client_id} onChange={e => {
                const t = tiers.find(t => t.id === parseInt(e.target.value));
                setForm({ ...form, client_id: e.target.value, client_nom: t?.raison_sociale || '' });
              }} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }}>
                <option value="">-- Sélectionner --</option>
                {tiers.filter(t => t.type === 'CLIENT').map(t => (
                  <option key={t.id} value={t.id}>{t.raison_sociale}</option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Nom client (si non listé)</label>
              <input value={form.client_nom} onChange={e => setForm({ ...form, client_nom: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>NIF client</label>
              <input value={form.client_nif} onChange={e => setForm({ ...form, client_nif: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
          </div>

          <h4 style={{ marginBottom: '0.5rem' }}>Lignes de facture</h4>
          {form.lignes.map((l, idx) => (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1.5fr 1fr auto', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <input placeholder="Désignation" value={l.designation} onChange={e => updateLigne(idx, 'designation', e.target.value)} required style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px' }} />
              <input type="number" placeholder="Qté" value={l.quantite} onChange={e => updateLigne(idx, 'quantite', e.target.value)} step="0.01" style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px' }} />
              <input type="number" placeholder="Prix unitaire" value={l.prix_unitaire} onChange={e => updateLigne(idx, 'prix_unitaire', e.target.value)} step="0.01" style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px' }} />
              <input type="number" placeholder="TVA %" value={l.taux_tva} onChange={e => updateLigne(idx, 'taux_tva', e.target.value)} step="0.01" style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px' }} />
              <button type="button" onClick={() => removeLigne(idx)} disabled={form.lignes.length <= 1} style={{ background: '#e74c3c', color: '#fff', border: 'none', padding: '0.5rem', borderRadius: '4px', cursor: 'pointer' }}>×</button>
            </div>
          ))}
          <button type="button" onClick={addLigne} style={{ padding: '0.5rem 1rem', marginBottom: '1rem' }}>+ Ajouter ligne</button>

          <div style={{ padding: '1rem', background: '#fff', borderRadius: '6px', marginBottom: '1rem', border: '1px solid #ddd' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
              <div><span style={{ color: '#666', fontSize: '0.85rem' }}>Total HT</span><br /><strong style={{ fontSize: '1.2rem' }}>{fmt(totalHT)} CDF</strong></div>
              <div><span style={{ color: '#666', fontSize: '0.85rem' }}>TVA ({config.taux_tva || 18}%)</span><br /><strong style={{ fontSize: '1.2rem', color: '#e67e22' }}>{fmt(totalTVA)} CDF</strong></div>
              <div><span style={{ color: '#666', fontSize: '0.85rem' }}>Total TTC</span><br /><strong style={{ fontSize: '1.4rem', color: '#27ae60' }}>{fmt(totalTTC)} CDF</strong></div>
            </div>
          </div>

          <button type="submit" style={{ padding: '0.5rem 1.5rem', background: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Créer la facture</button>
          <button type="button" onClick={() => setShowForm(false)} style={{ marginLeft: '0.5rem', padding: '0.5rem 1.5rem' }}>Annuler</button>
        </form>
      )}

      {showQR && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => { setShowQR(null); setQrData(null); }}>
          <div style={{ background: '#fff', padding: '2rem', borderRadius: '12px', maxWidth: '500px', textAlign: 'center' }} onClick={e => e.stopPropagation()}>
            <h3>QR Code DGI</h3>
            {!qrData ? <p>Génération...</p> : (
              <>
                <img src={qrData.qr_data_url} alt="QR Code" style={{ width: '300px', height: '300px', margin: '1rem auto', display: 'block', border: '1px solid #ddd', padding: '0.5rem', background: '#fff' }} />
                <div style={{ fontSize: '0.75rem', color: '#666', wordBreak: 'break-all', padding: '0.5rem', background: '#f8fafc', borderRadius: '6px', marginTop: '1rem' }}>
                  <strong>Contenu :</strong><br />{qrData.qr_content}
                </div>
                <button onClick={() => { setShowQR(null); setQrData(null); }} style={{ marginTop: '1rem', padding: '0.5rem 1.5rem', background: '#1e4d7b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Fermer</button>
              </>
            )}
          </div>
        </div>
      )}

      {showConfig && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setShowConfig(false)}>
          <div style={{ background: '#fff', padding: '2rem', borderRadius: '12px', maxWidth: '600px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>⚙️ Configuration facturation DGI</h3>
            <form onSubmit={handleSaveConfig}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>NIF *</label>
                  <input value={configForm.nif} onChange={e => setConfigForm({ ...configForm, nif: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>RCCM *</label>
                  <input value={configForm.rccm} onChange={e => setConfigForm({ ...configForm, rccm: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>ID National</label>
                  <input value={configForm.id_national} onChange={e => setConfigForm({ ...configForm, id_national: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Téléphone</label>
                  <input value={configForm.telephone} onChange={e => setConfigForm({ ...configForm, telephone: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Adresse complète</label>
                  <input value={configForm.adresse_complete} onChange={e => setConfigForm({ ...configForm, adresse_complete: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Email</label>
                  <input type="email" value={configForm.email} onChange={e => setConfigForm({ ...configForm, email: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>ISF (Système Facturation)</label>
                  <input value={configForm.isf} onChange={e => setConfigForm({ ...configForm, isf: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>NIM (Machine)</label>
                  <input value={configForm.nim} onChange={e => setConfigForm({ ...configForm, nim: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Régime TVA</label>
                  <select value={configForm.regime_tva} onChange={e => setConfigForm({ ...configForm, regime_tva: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }}>
                    <option value="ASSUJETTI">Assujetti</option>
                    <option value="NON_ASSUJETTI">Non assujetti</option>
                    <option value="MICRO">Micro-entreprise</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Taux TVA (%)</label>
                  <input type="number" value={configForm.taux_tva} onChange={e => setConfigForm({ ...configForm, taux_tva: parseFloat(e.target.value) })} step="0.01" style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="submit" style={{ padding: '0.5rem 1.5rem', background: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Enregistrer</button>
                <button type="button" onClick={() => setShowConfig(false)} style={{ padding: '0.5rem 1.5rem' }}>Annuler</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div style={{ background: '#fff', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#1e4d7b', color: '#fff' }}>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>N° Facture</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Date</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Client</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>HT</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>TVA</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>TTC</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Statut DGI</th>
              <th style={{ padding: '0.75rem' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {factures.length === 0 && (
              <tr><td colSpan="8" style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>Aucune facture</td></tr>
            )}
            {factures.map(f => (
              <tr key={f.id} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '0.75rem' }}><strong>{f.numero_facture}</strong></td>
                <td style={{ padding: '0.75rem' }}>{f.date_facture}</td>
                <td style={{ padding: '0.75rem' }}>{f.client_nom || '-'}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right' }}>{fmt(f.montant_ht)}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right', color: '#e67e22' }}>{fmt(f.montant_tva)}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right', fontWeight: 'bold', color: '#27ae60' }}>{fmt(f.montant_ttc)}</td>
                <td style={{ padding: '0.75rem' }}>
                  <span style={{ padding: '0.2rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', background: f.statut_dgi === 'NORMALISEE' ? '#d4edda' : f.statut_dgi === 'REJETEE' ? '#f8d7da' : '#fff3cd', color: f.statut_dgi === 'NORMALISEE' ? '#155724' : f.statut_dgi === 'REJETEE' ? '#721c24' : '#856404' }}>
                    {f.statut_dgi || 'EN_ATTENTE'}
                  </span>
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <button onClick={() => handleShowQR(f.id)} style={{ background: '#3498db', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem', marginRight: '0.25rem' }}>QR</button>
                  {!f.ecriture_id && (
                    <button onClick={() => handleGenererEcriture(f.id)} style={{ background: '#27ae60', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem' }}>Écriture</button>
                  )}
                  {f.ecriture_id && (
                    <span style={{ color: '#27ae60', fontSize: '0.75rem' }}>✓ Écriture #{f.ecriture_id}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
