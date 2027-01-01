import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function Ecritures() {
  const [ecritures, setEcritures] = useState([]);
  const [journaux, setJournaux] = useState([]);
  const [plan, setPlan] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    journal_id: '',
    numero_piece: '',
    date_ecriture: new Date().toISOString().split('T')[0],
    libelle: '',
    lignes: [
      { compte_code: '', debit: 0, credit: 0, tiers_id: null },
      { compte_code: '', debit: 0, credit: 0, tiers_id: null }
    ]
  });

  useEffect(() => { loadAll(); }, []);

  async function loadAll() {
    setLoading(true);
    try {
      const [e, j, p, t] = await Promise.all([
        comptaApi.getEcritures(),
        comptaApi.getJournaux(),
        comptaApi.getPlanComptable(),
        comptaApi.getTiers()
      ]);
      setEcritures(e);
      setJournaux(j);
      setPlan(p);
      setTiers(t);
    } catch (err) {
      setError(err.message);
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
    setForm({ ...form, lignes: [...form.lignes, { compte_code: '', debit: 0, credit: 0, tiers_id: null }] });
  }

  function removeLigne(idx) {
    if (form.lignes.length <= 2) return;
    setForm({ ...form, lignes: form.lignes.filter((_, i) => i !== idx) });
  }

  const totalDebit = form.lignes.reduce((s, l) => s + (parseFloat(l.debit) || 0), 0);
  const totalCredit = form.lignes.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0);
  const equilibre = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!equilibre) return setError('Débit ≠ Crédit');
    setError('');
    try {
      await comptaApi.createEcriture({
        journal_id: parseInt(form.journal_id),
        numero_piece: form.numero_piece,
        date_ecriture: form.date_ecriture,
        libelle: form.libelle,
        lignes: form.lignes
          .filter(l => l.compte_code && (l.debit > 0 || l.credit > 0))
          .map(l => ({
            compte_code: l.compte_code,
            debit: parseFloat(l.debit) || 0,
            credit: parseFloat(l.credit) || 0,
            tiers_id: l.tiers_id ? parseInt(l.tiers_id) : null
          }))
      });
      setShowForm(false);
      setForm({
        journal_id: '', numero_piece: '', date_ecriture: new Date().toISOString().split('T')[0],
        libelle: '',
        lignes: [{ compte_code: '', debit: 0, credit: 0, tiers_id: null }, { compte_code: '', debit: 0, credit: 0, tiers_id: null }]
      });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleValider(id) {
    if (!confirm('Valider cette écriture ?')) return;
    try {
      await comptaApi.validerEcriture(id);
      loadAll();
    } catch (e) { alert(e.message); }
  }

  async function handleAnnuler(id) {
    if (!confirm('Annuler cette écriture ?')) return;
    try {
      await comptaApi.annulerEcriture(id);
      loadAll();
    } catch (e) { alert(e.message); }
  }

  if (loading) return <div className="p-4">Chargement...</div>;

  return (
    <div className="p-4">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <h2>Écritures comptables</h2>
        <button onClick={() => setShowForm(!showForm)} style={{ padding: '0.5rem 1rem', background: '#1e4d7b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
          + Nouvelle écriture
        </button>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '1rem' }}>{error}</div>}

      {showForm && (
        <form onSubmit={handleSubmit} style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', marginBottom: '1rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <input type="date" value={form.date_ecriture} onChange={e => setForm({...form, date_ecriture: e.target.value})} required style={{ padding: '0.5rem' }} />
            <select value={form.journal_id} onChange={e => setForm({...form, journal_id: e.target.value})} required style={{ padding: '0.5rem' }}>
              <option value="">-- Journal --</option>
              {journaux.map(j => <option key={j.id} value={j.id}>{j.code} - {j.libelle}</option>)}
            </select>
            <input placeholder="N° pièce" value={form.numero_piece} onChange={e => setForm({...form, numero_piece: e.target.value})} required style={{ padding: '0.5rem' }} />
          </div>
          <input placeholder="Libellé de l'opération" value={form.libelle} onChange={e => setForm({...form, libelle: e.target.value})} required style={{ padding: '0.5rem', width: '100%', marginBottom: '0.5rem' }} />

          <h4>Lignes d'écriture (partie double)</h4>
          {form.lignes.map((l, idx) => (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '3fr 2fr 1fr 1fr auto', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <select value={l.compte_code} onChange={e => updateLigne(idx, 'compte_code', e.target.value)} required style={{ padding: '0.5rem' }}>
                <option value="">-- Compte --</option>
                {plan.map(p => <option key={p.code} value={p.code}>{p.code} - {p.intitule}</option>)}
              </select>
              <select value={l.tiers_id || ''} onChange={e => updateLigne(idx, 'tiers_id', e.target.value)} style={{ padding: '0.5rem' }}>
                <option value="">-- Tiers (optionnel) --</option>
                {tiers.map(t => <option key={t.id} value={t.id}>{t.raison_sociale}</option>)}
              </select>
              <input type="number" placeholder="Débit" value={l.debit || ''} onChange={e => updateLigne(idx, 'debit', e.target.value)} step="0.01" style={{ padding: '0.5rem' }} />
              <input type="number" placeholder="Crédit" value={l.credit || ''} onChange={e => updateLigne(idx, 'credit', e.target.value)} step="0.01" style={{ padding: '0.5rem' }} />
              <button type="button" onClick={() => removeLigne(idx)} disabled={form.lignes.length <= 2} style={{ background: '#e74c3c', color: '#fff', border: 'none', padding: '0.5rem', borderRadius: '4px', cursor: 'pointer' }}>×</button>
            </div>
          ))}

          <div style={{ marginBottom: '1rem' }}>
            <button type="button" onClick={addLigne} style={{ padding: '0.5rem 1rem' }}>+ Ajouter ligne</button>
          </div>

          <div style={{ padding: '0.5rem', background: equilibre ? '#d4edda' : '#f8d7da', borderRadius: '6px', marginBottom: '1rem' }}>
            <strong>Débit: {fmt(totalDebit)} | Crédit: {fmt(totalCredit)}</strong>
            {' '} — {equilibre ? '✅ Équilibré' : '❌ Déséquilibre'}
          </div>

          <button type="submit" disabled={!equilibre} style={{ padding: '0.5rem 1rem', background: equilibre ? '#27ae60' : '#ccc', color: '#fff', border: 'none', borderRadius: '6px', cursor: equilibre ? 'pointer' : 'not-allowed' }}>
            Enregistrer (brouillon)
          </button>
          <button type="button" onClick={() => setShowForm(false)} style={{ marginLeft: '0.5rem', padding: '0.5rem 1rem' }}>Annuler</button>
        </form>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
        <thead>
          <tr style={{ background: '#1e4d7b', color: '#fff' }}>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Date</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Journal</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>N° pièce</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Libellé</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Statut</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Débit</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Crédit</th>
            <th style={{ padding: '0.5rem' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {ecritures.length === 0 && (
            <tr><td colSpan="8" style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>Aucune écriture</td></tr>
          )}
          {ecritures.map(e => (
            <tr key={e.id} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.5rem' }}>{e.date_ecriture}</td>
              <td style={{ padding: '0.5rem' }}>{e.journal_code}</td>
              <td style={{ padding: '0.5rem' }}>{e.numero_piece}</td>
              <td style={{ padding: '0.5rem' }}>{e.libelle}</td>
              <td style={{ padding: '0.5rem' }}>
                <span style={{
                  padding: '0.2rem 0.5rem',
                  borderRadius: '4px',
                  fontSize: '0.8rem',
                  background: e.statut === 'VALIDE' ? '#d4edda' : e.statut === 'BROUILLON' ? '#fff3cd' : '#f8d7da',
                  color: e.statut === 'VALIDE' ? '#155724' : e.statut === 'BROUILLON' ? '#856404' : '#721c24'
                }}>
                  {e.statut}
                </span>
              </td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#2980b9' }}>{fmt(e.total_debit)}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#e67e22' }}>{fmt(e.total_credit)}</td>
              <td style={{ padding: '0.5rem' }}>
                {e.statut === 'BROUILLON' && (
                  <>
                    <button onClick={() => handleValider(e.id)} style={{ background: '#27ae60', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem', marginRight: '0.25rem' }}>
                      Valider
                    </button>
                    <button onClick={() => handleAnnuler(e.id)} style={{ background: '#e74c3c', color: '#fff', border: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>
                      Annuler
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
