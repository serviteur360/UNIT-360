import { useState, useEffect } from 'react';
import { comptaApi } from '../api/client';
import { toast } from '../components/Toast';

const MOIS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

export default function Periodes() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      setData(await comptaApi.getPeriodes());
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  async function handleCloturer(id, mois, annee) {
    if (!confirm(`Clôturer la période ${mois}/${annee} ?\n\nAucune écriture ne pourra être ajoutée ou modifiée sur cette période.`)) return;
    try {
      await comptaApi.cloturerPeriode(id);
      toast.success(`Période ${mois}/${annee} clôturée`);
      load();
    } catch (e) { toast.error(e.message); }
  }

  async function handleRouvrir(id, mois, annee) {
    if (!confirm(`Rouvrir la période ${mois}/${annee} ?`)) return;
    try {
      await comptaApi.rouvrirPeriode(id);
      toast.success(`Période ${mois}/${annee} rouverte`);
      load();
    } catch (e) { toast.error(e.message); }
  }

  if (loading) return <div className="loading-container"><div className="spinner spinner-lg" /></div>;
  if (error) return <div className="alert alert-danger"><span>❌</span><span>{error}</span></div>;
  if (!data) return null;

  return (
    <div>
      <div style={{ marginBottom: 'var(--space-5)' }}>
        <h2 style={{ color: 'var(--rdc-blue-700)' }}>📅 Clôture mensuelle</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          Exercice : <strong>{data.exercice.libelle}</strong> ({data.exercice.date_debut} → {data.exercice.date_fin})
        </p>
      </div>

      <div className="alert alert-info">
        <span>ℹ️</span>
        <span><strong>Rappel légal :</strong> La clôture mensuelle doit être effectuée au plus tard le 24 du mois suivant. Une période clôturée interdit toute écriture.</span>
      </div>

      <div className="card">
        <div className="card-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 'var(--space-3)' }}>
            {data.periodes.map(p => (
              <div key={p.id} style={{
                padding: 'var(--space-4)',
                background: p.statut === 'CLOTURE' ? 'var(--danger-light)' : 'var(--success-light)',
                borderRadius: 'var(--radius-md)',
                border: `2px solid ${p.statut === 'CLOTURE' ? 'var(--danger)' : 'var(--success)'}`,
                textAlign: 'center'
              }}>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 'var(--space-1)' }}>
                  {MOIS[p.mois - 1]} {p.annee}
                </div>
                <div style={{ fontSize: '0.75rem', marginBottom: 'var(--space-3)', color: p.statut === 'CLOTURE' ? 'var(--danger)' : 'var(--success)' }}>
                  {p.statut === 'CLOTURE' ? '🔒 CLÔTURÉE' : '🔓 OUVERTE'}
                </div>
                {p.statut === 'OUVERT' ? (
                  <button className="btn btn-danger btn-sm" onClick={() => handleCloturer(p.id, p.mois, p.annee)}>
                    🔒 Clôturer
                  </button>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={() => handleRouvrir(p.id, p.mois, p.annee)}>
                    🔓 Rouvrir
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
