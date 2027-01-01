import { useState, useEffect } from 'react';
import { comptaApi } from '../api/client';
import { toast } from '../components/Toast';

export default function Sauvegardes() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try { setItems(await comptaApi.getSauvegardes()); }
    catch (e) { toast.error(e.message); }
    finally { setLoading(false); }
  }

  async function handleBackup() {
    setBusy(true);
    try {
      const res = await comptaApi.createSauvegarde('MANUELLE');
      toast.success(`Sauvegarde créée : ${res.filename} (${(res.taille / 1024).toFixed(1)} Ko)`);
      load();
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  }

  async function handleRestore(filename) {
    if (!confirm(`Restaurer la sauvegarde ${filename} ?\n\n⚠️ La base actuelle sera remplacée.`)) return;
    try {
      await comptaApi.restaurerSauvegarde(filename);
      toast.success('Restauration effectuée. Redémarrez le serveur.');
    } catch (e) { toast.error(e.message); }
  }

  function fmtSize(bytes) {
    if (!bytes) return '0';
    if (bytes < 1024) return bytes + ' o';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
    return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
  }

  if (loading) return <div className="loading-container"><div className="spinner spinner-lg" /></div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-5)' }}>
        <h2 style={{ color: 'var(--rdc-blue-700)' }}>💾 Sauvegardes</h2>
        <button className="btn btn-primary" onClick={handleBackup} disabled={busy}>
          {busy ? <><span className="spinner" style={{ borderTopColor: '#fff' }} /> Sauvegarde...</> : '💾 Sauvegarder maintenant'}
        </button>
      </div>

      <div className="alert alert-info">
        <span>ℹ️</span>
        <span><strong>Obligation légale :</strong> Sauvegarde mensuelle et annuelle obligatoire avec trace datée et consultable.</span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Fichier</th>
              <th className="num">Taille</th>
              <th>Hash SHA-256</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Aucune sauvegarde</td></tr>}
            {items.map(s => (
              <tr key={s.id}>
                <td>{s.date_sauvegarde}</td>
                <td><span className="badge badge-info">{s.type}</span></td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{s.chemin_fichier}</td>
                <td className="num">{fmtSize(s.taille_octets)}</td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>{s.hash_sha256?.substring(0, 16)}...</td>
                <td>
                  <button className="btn btn-warning btn-sm" onClick={() => handleRestore(s.chemin_fichier)}>
                    ↩️ Restaurer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
