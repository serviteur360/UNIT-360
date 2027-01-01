import { useState, useEffect } from 'react';
import { comptaApi } from '../api/client';

export default function PlanComptable() {
  const [plan, setPlan] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    comptaApi.getPlanComptable()
      .then(setPlan)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = plan.filter(c =>
    !search ||
    c.code.toLowerCase().includes(search.toLowerCase()) ||
    c.intitule.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <div className="p-4">Chargement...</div>;
  if (error) return <div className="p-4" style={{ color: 'red' }}>{error}</div>;

  return (
    <div className="p-4">
      <h2>Plan comptable SYSCOHADA</h2>
      <input
        placeholder="🔍 Rechercher un compte..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        style={{ width: '100%', padding: '0.5rem', marginBottom: '1rem', borderRadius: '6px', border: '1px solid #ddd' }}
      />
      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
        <thead>
          <tr style={{ background: '#1e4d7b', color: '#fff' }}>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Classe</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Type</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Nature</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(c => (
            <tr key={c.code} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.5rem' }}><strong>{c.code}</strong></td>
              <td style={{ padding: '0.5rem' }}>{c.intitule}</td>
              <td style={{ padding: '0.5rem' }}>{c.classe}</td>
              <td style={{ padding: '0.5rem' }}>{c.type}</td>
              <td style={{ padding: '0.5rem' }}>{c.nature || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
