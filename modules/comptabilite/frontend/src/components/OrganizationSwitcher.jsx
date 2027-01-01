import { useState, useEffect } from 'react';
import { comptaApi, auth } from '../api/client';
import { toast } from './Toast';

export default function OrganizationSwitcher({ onSwitch }) {
  const [orgs, setOrgs] = useState([]);
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({
    nom: '', code: '', ville: 'BUNIA', province: 'ITURI',
    devise_base: 'CDF', devise_secondaire: 'USD', regime_fiscal: 'REEL'
  });

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const data = await comptaApi.getOrganizations();
      // Compatible avec les 2 formats
      const list = data.organizations || data;
      setOrgs(list);

      const currentId = data.current_organization_id || auth.getOrg()?.id;
      const found = list.find(o => o.id === currentId) || list[0];
      setCurrent(found);
    } catch (e) {
      console.error('Erreur chargement orgs:', e);
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitch(org) {
    if (org.id === current?.id) return;
    try {
      const res = await comptaApi.switchOrganization(org.id);
      auth.setToken(res.token);
      auth.setOrg(res.organization);
      setCurrent(org);
      toast.success(`Basculé vers ${org.nom || org.name}`);
      if (onSwitch) onSwitch();
      setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      toast.error(e.message);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    try {
      const res = await comptaApi.createOrganization(form);
      toast.success(`Entreprise ${form.nom} créée`);
      setShowNew(false);
      setForm({ nom: '', code: '', ville: 'BUNIA', province: 'ITURI', devise_base: 'CDF', devise_secondaire: 'USD', regime_fiscal: 'REEL' });
      load();
    } catch (e) {
      toast.error(e.message);
    }
  }

  if (loading) return <div style={{ padding: 'var(--space-3)', color: 'rgba(255,255,255,0.6)', fontSize: '0.8rem' }}>Chargement...</div>;

  return (
    <div style={{ padding: '0 var(--space-5) var(--space-3)' }}>
      <div style={{
        background: 'rgba(255,255,255,0.1)',
        borderRadius: 'var(--radius-md)',
        padding: 'var(--space-3)',
        marginBottom: 'var(--space-2)'
      }}>
        <div style={{ fontSize: '0.7rem', opacity: 0.7, marginBottom: 'var(--space-1)', textTransform: 'uppercase' }}>
          Entreprise active
        </div>
        <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 'var(--space-2)' }}>
          {current?.nom || current?.name || 'Aucune'}
        </div>
        {orgs.length > 1 && (
          <select
            value={current?.id || ''}
            onChange={e => {
              const org = orgs.find(o => o.id === parseInt(e.target.value));
              if (org) handleSwitch(org);
            }}
            style={{
              width: '100%',
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: 'rgba(255,255,255,0.9)',
              fontSize: '0.8rem',
              cursor: 'pointer'
            }}
          >
            {orgs.map(o => (
              <option key={o.id} value={o.id}>{o.nom || o.name}</option>
            ))}
          </select>
        )}
        <button
          onClick={() => setShowNew(true)}
          className="btn btn-ghost btn-sm"
          style={{ width: '100%', marginTop: 'var(--space-2)', color: 'rgba(255,255,255,0.9)', fontSize: '0.75rem' }}
        >
          + Nouvelle entreprise
        </button>
      </div>

      {showNew && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000, padding: 'var(--space-4)'
        }} onClick={() => setShowNew(false)}>
          <div style={{
            background: 'var(--bg-secondary)', padding: 'var(--space-6)',
            borderRadius: 'var(--radius-xl)', maxWidth: '500px', width: '100%',
            maxHeight: '90vh', overflow: 'auto'
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: 'var(--space-4)' }}>🏢 Nouvelle entreprise</h3>
            <form onSubmit={handleCreate}>
              <div className="form-group">
                <label className="form-label">Nom de l'entreprise *</label>
                <input className="form-input" value={form.nom} onChange={e => setForm({...form, nom: e.target.value})} required placeholder="Ex: PME Kinshasa SARL" minLength="2" maxLength="150" />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Code unique *</label>
                  <input className="form-input" value={form.code} onChange={e => setForm({...form, code: e.target.value.toUpperCase()})} required placeholder="KIN001" pattern="[A-Z0-9_-]{2,30}" />
                </div>
                <div className="form-group">
                  <label className="form-label">Ville</label>
                  <input className="form-input" value={form.ville} onChange={e => setForm({...form, ville: e.target.value})} />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Province</label>
                  <input className="form-input" value={form.province} onChange={e => setForm({...form, province: e.target.value})} />
                </div>
                <div className="form-group">
                  <label className="form-label">Régime fiscal</label>
                  <select className="form-select" value={form.regime_fiscal} onChange={e => setForm({...form, regime_fiscal: e.target.value})}>
                    <option value="REEL">Réel</option>
                    <option value="FORFAIT">Forfait</option>
                    <option value="IS">Impôt sur sociétés</option>
                    <option value="IBP">Impôt bénéfices professionnels</option>
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Devise principale</label>
                  <select className="form-select" value={form.devise_base} onChange={e => setForm({...form, devise_base: e.target.value})}>
                    <option value="CDF">CDF</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Devise secondaire</label>
                  <select className="form-select" value={form.devise_secondaire} onChange={e => setForm({...form, devise_secondaire: e.target.value})}>
                    <option value="USD">USD</option>
                    <option value="CDF">CDF</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
                <button type="submit" className="btn btn-primary">Créer l'entreprise</button>
                <button type="button" className="btn btn-ghost" onClick={() => setShowNew(false)}>Annuler</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
