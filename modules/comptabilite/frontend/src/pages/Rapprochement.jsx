import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function Rapprochement() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    compte_bancaire: '5121',
    date_rapprochement: new Date().toISOString().split('T')[0],
    solde_releve: 0
  });

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      setItems(await comptaApi.getRapprochements());
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      const res = await comptaApi.createRapprochement(form);
      setSuccess(`Rapprochement créé — Écart: ${fmt(res.ecart)} CDF (${res.statut})`);
      setShowForm(false);
      load();
    } catch (e) { setError(e.message); }
  }

  if (loading) return <div className="loading-container"><div className="spinner spinner-lg" /></div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-5)' }}>
        <h2 style={{ color: 'var(--rdc-blue-700)' }}>🏦 Rapprochement bancaire</h2>
        <button className="btn btn-primary" onClick={() => setShowForm(!showForm)}>
          + Nouveau rapprochement
        </button>
      </div>

      {error && <div className="alert alert-danger"><span>❌</span><span>{error}</span></div>}
      {success && <div className="alert alert-success"><span>✅</span><span>{success}</span></div>}

      {showForm && (
        <div className="card" style={{ marginBottom: 'var(--space-5)' }}>
          <div className="card-body">
            <h3 style={{ marginBottom: 'var(--space-4)' }}>Nouveau rapprochement</h3>
            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Compte bancaire</label>
                  <select className="form-select" value={form.compte_bancaire} onChange={e => setForm({ ...form, compte_bancaire: e.target.value })}>
                    <option value="5121">5121 - Rawbank CDF</option>
                    <option value="5122">5122 - Equity BCDC CDF</option>
                    <option value="5211">5211 - Rawbank USD</option>
                    <option value="5212">5212 - Equity BCDC USD</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Date</label>
                  <input type="date" className="form-input" value={form.date_rapprochement} onChange={e => setForm({ ...form, date_rapprochement: e.target.value })} required />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Solde relevé banque (CDF)</label>
                <input type="number" className="form-input" value={form.solde_releve} onChange={e => setForm({ ...form, solde_releve: parseFloat(e.target.value) || 0 })} step="0.01" required />
                <div className="form-hint">Le solde comptable sera calculé automatiquement</div>
              </div>
              <button type="submit" className="btn btn-success">Enregistrer</button>
              <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)} style={{ marginLeft: 'var(--space-2)' }}>Annuler</button>
            </form>
          </div>
        </div>
      )}

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Compte</th>
              <th className="num">Solde relevé</th>
              <th className="num">Solde comptable</th>
              <th className="num">Écart</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Aucun rapprochement</td></tr>}
            {items.map(r => (
              <tr key={r.id}>
                <td>{r.date_rapprochement}</td>
                <td>{r.compte_bancaire}</td>
                <td className="num">{fmt(r.solde_releve)}</td>
                <td className="num">{fmt(r.solde_comptable)}</td>
                <td className="num" style={{ color: Math.abs(r.ecart) < 0.01 ? 'var(--success)' : 'var(--danger)' }}>{fmt(r.ecart)}</td>
                <td><span className={`badge badge-${r.statut === 'VALIDE' ? 'success' : 'danger'}`}>{r.statut}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
