import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

export default function DashboardCharts() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    comptaApi.getDashboard()
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="loading-container"><div className="spinner" /></div>;
  if (!data) return null;

  const max = Math.max(data.caisse || 0, data.banque || 0, data.clients || 0, data.fournisseurs || 0, 1);

  const bars = [
    { label: 'Caisse', value: data.caisse, color: 'var(--success)' },
    { label: 'Banque', value: data.banque, color: 'var(--info)' },
    { label: 'Clients', value: data.clients, color: 'var(--rdc-blue-500)' },
    { label: 'Fournisseurs', value: data.fournisseurs, color: 'var(--warning)' },
  ];

  return (
    <div className="card">
      <div className="card-header">
        <h3 className="card-title">💰 Répartition de la trésorerie</h3>
      </div>
      <div className="card-body">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {bars.map(b => (
            <div key={b.label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-1)' }}>
                <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>{b.label}</span>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                  {fmt(b.value)} CDF
                </span>
              </div>
              <div style={{
                height: '24px',
                background: 'var(--gray-100)',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                position: 'relative'
              }}>
                <div style={{
                  height: '100%',
                  width: `${Math.max((b.value / max) * 100, 2)}%`,
                  background: b.color,
                  borderRadius: 'var(--radius-md)',
                  transition: 'width 600ms ease'
                }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
