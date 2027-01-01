import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function Journaux() {
  const [journaux, setJournaux] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ code: '', libelle: '', type: 'VENTE', compte_contrepartie: '' });

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const data = await comptaApi.getJournaux();
      setJournaux(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      await comptaApi.createJournal(form);
      setShowForm(false);
      setForm({ code: '', libelle: '', type: 'VENTE', compte_contrepartie: '' });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleDelete(id) {
    if (!confirm('Supprimer ce journal ?')) return;
    try {
      await comptaApi.deleteJournal(id);
      load();
    } catch (e) {
      alert(e.message);
    }
  }

  if (loading) return <div className="p-4">Chargement...</div>;

  return (
    <div className="p-4">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <h2>Journaux comptables</h2>
        <button
          onClick={() => setShowForm(!showForm)}
          style={{ padding: '0.5rem 1rem', background: '#1e4d7b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
        >
          + Nouveau journal
        </button>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '1rem' }}>{error}</div>}

      {showForm && (
        <form onSubmit={handleSubmit} style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', marginBottom: '1rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <input placeholder="Code (VE, AC...)" value={form.code} onChange={e => setForm({...form, code: e.target.value.toUpperCase()})} required style={{ padding: '0.5rem' }} />
            <input placeholder="Libellé" value={form.libelle} onChange={e => setForm({...form, libelle: e.target.value})} required style={{ padding: '0.5rem' }} />
            <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} style={{ padding: '0.5rem' }}>
              <option value="ACHAT">Achat</option>
              <option value="VENTE">Vente</option>
              <option value="BANQUE">Banque</option>
              <option value="CAISSE">Caisse</option>
              <option value="PAIE">Paie</option>
              <option value="OPERATIONS_DIVERSES">Opérations diverses</option>
              <option value="A_NOUVEAU">À nouveau</option>
            </select>
            <input placeholder="Contrepartie (ex: 401)" value={form.compte_contrepartie} onChange={e => setForm({...form, compte_contrepartie: e.target.value})} style={{ padding: '0.5rem' }} />
          </div>
          <button type="submit" style={{ padding: '0.5rem 1rem', background: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
            Créer
          </button>
          <button type="button" onClick={() => setShowForm(false)} style={{ marginLeft: '0.5rem', padding: '0.5rem 1rem' }}>
            Annuler
          </button>
        </form>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
        <thead>
          <tr style={{ background: '#1e4d7b', color: '#fff' }}>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Libellé</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Type</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Contrepartie</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Écritures</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Total D.</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Total C.</th>
            <th style={{ padding: '0.5rem' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {journaux.map(j => (
            <tr key={j.id} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.5rem' }}><strong>{j.code}</strong></td>
              <td style={{ padding: '0.5rem' }}>{j.libelle}</td>
              <td style={{ padding: '0.5rem' }}>{j.type}</td>
              <td style={{ padding: '0.5rem' }}>{j.compte_contrepartie || '-'}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right' }}>{j.nb_ecritures || 0}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#2980b9' }}>{fmt(j.total_debit)}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#e67e22' }}>{fmt(j.total_credit)}</td>
              <td style={{ padding: '0.5rem' }}>
                <button onClick={() => handleDelete(j.id)} style={{ background: '#e74c3c', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>
                  Supprimer
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
