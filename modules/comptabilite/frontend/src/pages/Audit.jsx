import { useState, useEffect } from 'react';
import { comptaApi } from '../api/client';

export default function Audit() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try { setItems(await comptaApi.getAudit(200)); }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  const filtered = items.filter(i =>
    !filter ||
    i.action?.toLowerCase().includes(filter.toLowerCase()) ||
    i.entity_type?.toLowerCase().includes(filter.toLowerCase())
  );

  if (loading) return <div className="loading-container"><div className="spinner spinner-lg" /></div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-5)' }}>
        <h2 style={{ color: 'var(--rdc-blue-700)' }}>📜 Journal d'audit</h2>
        <div className="search-input" style={{ maxWidth: '300px' }}>
          <input placeholder="Filtrer par action..." value={filter} onChange={e => setFilter(e.target.value)} />
        </div>
      </div>

      <div className="alert alert-info">
        <span>ℹ️</span>
        <span><strong>Traçabilité :</strong> Toutes les modifications sont enregistrées automatiquement avec utilisateur, date et adresse IP.</span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Utilisateur</th>
              <th>Action</th>
              <th>Entité</th>
              <th>ID</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Aucune action enregistrée</td></tr>}
            {filtered.map(a => (
              <tr key={a.id}>
                <td style={{ fontSize: '0.75rem' }}>{a.created_at}</td>
                <td>{a.user_id ? `User #${a.user_id}` : 'Système'}</td>
                <td><span className="badge badge-info">{a.action}</span></td>
                <td>{a.entity_type}</td>
                <td>{a.entity_id || '-'}</td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{a.ip_address || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
