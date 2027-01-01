import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function Immobilisations() {
  const [immos, setImmos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    code: 'IMMO-' + Date.now(),
    designation: '',
    categorie: 'MATERIEL',
    compte_immobilisation: '244',
    compte_amortissement: '282',
    date_acquisition: new Date().toISOString().split('T')[0],
    valeur_acquisition: 0,
    duree_ans: 5,
    methode: 'LINEAIRE',
    valeur_residuelle: 0
  });

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      setImmos(await comptaApi.getImmobilisations());
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      const res = await comptaApi.createImmobilisation(form);
      setSuccess(`Immobilisation ${res.id} créée`);
      setShowForm(false);
      load();
    } catch (err) { setError(err.message); }
  }

  async function handleAmortir(id) {
    if (!confirm('Générer l\'écriture d\'amortissement pour cet exercice ?')) return;
    setError(''); setSuccess('');
    try {
      const res = await comptaApi.amortirImmobilisation(id);
      setSuccess(`Dotation: ${fmt(res.dotation)} CDF, VNC: ${fmt(res.vnc)} CDF, Écriture #${res.ecriture_id}`);
      load();
    } catch (err) { setError(err.message); }
  }

  if (loading) return <div style={{ padding: '2rem' }}>Chargement...</div>;

  return (
    <div style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
        <h2 style={{ margin: 0, color: '#1e4d7b' }}>🏭 Immobilisations & Amortissements</h2>
        <button onClick={() => setShowForm(!showForm)} style={{ padding: '0.5rem 1rem', background: '#1e4d7b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
          + Nouvelle immobilisation
        </button>
      </div>

      {error && <div style={{ padding: '0.75rem', background: '#f8d7da', color: '#721c24', borderRadius: '6px', marginBottom: '1rem' }}>{error}</div>}
      {success && <div style={{ padding: '0.75rem', background: '#d4edda', color: '#155724', borderRadius: '6px', marginBottom: '1rem' }}>{success}</div>}

      {showForm && (
        <form onSubmit={handleSubmit} style={{ background: '#f8fafc', padding: '1.5rem', borderRadius: '8px', marginBottom: '1.5rem', border: '1px solid #e0e6ed' }}>
          <h3 style={{ marginTop: 0 }}>Nouvelle immobilisation</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Code</label>
              <input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Désignation</label>
              <input value={form.designation} onChange={e => setForm({ ...form, designation: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Catégorie</label>
              <select value={form.categorie} onChange={e => setForm({ ...form, categorie: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }}>
                <option value="TERRAIN">Terrain</option>
                <option value="BATIMENT">Bâtiment</option>
                <option value="MATERIEL">Matériel</option>
                <option value="VEHICULE">Véhicule</option>
                <option value="MOBILIER">Mobilier</option>
                <option value="LOGICIEL">Logiciel</option>
                <option value="AUTRE">Autre</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Date acquisition</label>
              <input type="date" value={form.date_acquisition} onChange={e => setForm({ ...form, date_acquisition: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Compte immo</label>
              <input value={form.compte_immobilisation} onChange={e => setForm({ ...form, compte_immobilisation: e.target.value })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Valeur (CDF)</label>
              <input type="number" value={form.valeur_acquisition} onChange={e => setForm({ ...form, valeur_acquisition: parseFloat(e.target.value) || 0 })} required step="0.01" style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Durée (ans)</label>
              <input type="number" value={form.duree_ans} onChange={e => setForm({ ...form, duree_ans: parseInt(e.target.value) || 5 })} required style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#666', marginBottom: '0.25rem' }}>Méthode</label>
              <select value={form.methode} onChange={e => setForm({ ...form, methode: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '6px', boxSizing: 'border-box' }}>
                <option value="LINEAIRE">Linéaire</option>
                <option value="DEGRESSIF">Dégressif</option>
              </select>
            </div>
          </div>
          <button type="submit" style={{ padding: '0.5rem 1.5rem', background: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Créer</button>
          <button type="button" onClick={() => setShowForm(false)} style={{ marginLeft: '0.5rem', padding: '0.5rem 1.5rem' }}>Annuler</button>
        </form>
      )}

      <div style={{ background: '#fff', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#1e4d7b', color: '#fff' }}>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Code</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Désignation</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Catégorie</th>
              <th style={{ padding: '0.75rem', textAlign: 'left' }}>Acquisition</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>Valeur</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>Amort. cumulé</th>
              <th style={{ padding: '0.75rem', textAlign: 'right' }}>VNC</th>
              <th style={{ padding: '0.75rem' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {immos.length === 0 && (
              <tr><td colSpan="8" style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>Aucune immobilisation</td></tr>
            )}
            {immos.map(i => (
              <tr key={i.id} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '0.75rem' }}><strong>{i.code}</strong></td>
                <td style={{ padding: '0.75rem' }}>{i.designation}</td>
                <td style={{ padding: '0.75rem' }}>{i.categorie}</td>
                <td style={{ padding: '0.75rem' }}>{i.date_acquisition}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right' }}>{fmt(i.valeur_acquisition)}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right', color: '#e67e22' }}>{fmt(i.amort_cumule)}</td>
                <td style={{ padding: '0.75rem', textAlign: 'right', fontWeight: 'bold', color: '#27ae60' }}>{fmt(i.vnc)}</td>
                <td style={{ padding: '0.75rem' }}>
                  <button onClick={() => handleAmortir(i.id)} style={{ background: '#f39c12', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem' }}>Amortir</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
