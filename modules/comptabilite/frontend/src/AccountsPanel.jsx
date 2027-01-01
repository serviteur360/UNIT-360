import { useCallback, useEffect, useMemo, useState } from 'react'

const ORG_ID = 1

const styles = {
  panel: { maxWidth: 1100, margin: '24px auto', padding: '0 18px 40px' },
  card: { background: '#fff', border: '1px solid #e5eaf1', borderRadius: 14, padding: 18, marginBottom: 18 },
  input: { width: '100%', padding: 11, border: '1px solid #ccd5e0', borderRadius: 8, fontSize: 15, boxSizing: 'border-box' },
  button: { padding: '11px 16px', border: 0, borderRadius: 8, background: '#173b67', color: 'white', fontWeight: 600, cursor: 'pointer' },
  secondary: { padding: '10px 14px', border: '1px solid #ccd5e0', borderRadius: 8, background: 'white', cursor: 'pointer' },
  label: { display: 'block', fontWeight: 600, marginBottom: 6, color: '#26384d' },
}

export default function AccountsPanel({ token, onBack }) {
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('all')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({
    code: '', name: '', nature: 'ACTIF',
    parent_account_id: '', allow_entries: true,
  })

  const loadAccounts = useCallback(async () => {
    setError('')
    try {
      const response = await fetch(
        `/api/organizations/${ORG_ID}/accounts?active=${activeFilter}`,
        { headers: { Authorization: `Bearer ${token}` } }
      )
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Chargement impossible.')
      setAccounts(Array.isArray(data) ? data : data.accounts || [])
    } catch (err) {
      setError(err.message || 'Erreur de chargement.')
    } finally {
      setLoading(false)
    }
  }, [activeFilter, token])

  useEffect(() => {
    let cancelled = false

    Promise.resolve().then(() => {
      if (!cancelled) loadAccounts()
    })

    return () => {
      cancelled = true
    }
  }, [loadAccounts])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return accounts
    return accounts.filter(a =>
      String(a.code).toLowerCase().includes(term) ||
      String(a.name).toLowerCase().includes(term)
    )
  }, [accounts, search])

  const availableParents = accounts.filter(a => {
    const code = form.code.trim()
    return Number(a.allow_entries) === 0 &&
      code.length > String(a.code).length &&
      code.startsWith(String(a.code)) &&
      Number(a.account_class) === Number(code.charAt(0))
  })

  function renderTree(parentId = null, depth = 0, visited = new Set()) {
    return filtered
      .filter(a => (a.parent_account_id ?? null) === parentId)
      .filter(a => !visited.has(a.id))
      .map(a => {
        const nextVisited = new Set(visited)
        nextVisited.add(a.id)
        const hasChildren = filtered.some(child => child.parent_account_id === a.id)
        return (
          <div key={a.id}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '12px 8px', borderBottom: '1px solid #edf0f4',
              paddingLeft: 12 + depth * 24,
            }}>
              <strong style={{ minWidth: 65, color: '#173b67' }}>{a.code}</strong>
              <span style={{ flex: 1 }}>{a.name}</span>
              <small style={{ color: '#66758a' }}>{a.nature}</small>
              <small style={{
                color: Number(a.allow_entries) === 1 ? '#167348' : '#9a6810',
                background: Number(a.allow_entries) === 1 ? '#e8f5ee' : '#fff4dc',
                padding: '4px 7px', borderRadius: 6,
              }}>
                {Number(a.allow_entries) === 1 ? 'Imputable' : 'Regroupement'}
              </small>
              {Number(a.is_active) === 0 && <small style={{ color: '#b42318' }}>Inactif</small>}
            </div>
            {hasChildren && renderTree(a.id, depth + 1, nextVisited)}
          </div>
        )
      })
  }

  async function createAccount(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSaving(true)
    try {
      const payload = {
        ...form,
        parent_account_id: form.parent_account_id || null,
      }
      const response = await fetch(`/api/organizations/${ORG_ID}/accounts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Création impossible.')
      setMessage(data.message || 'Compte créé.')
      setForm({ code: '', name: '', nature: 'ACTIF', parent_account_id: '', allow_entries: true })
      setShowForm(false)
      await loadAccounts()
    } catch (err) {
      setError(err.message || 'Erreur de création.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section style={styles.panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: '0 0 5px', color: '#173b67' }}>Plan comptable</h1>
          <p style={{ margin: 0, color: '#66758a' }}>Gestion hiérarchique des comptes — CEPTL-BUNIA</p>
        </div>
        <button type="button" style={styles.secondary} onClick={onBack}>← Retour au tableau de bord</button>
      </div>

      {error && <p role="alert" style={{ background: '#fff0ef', color: '#a32119', padding: 12, borderRadius: 8 }}>{error}</p>}
      {message && <p role="status" style={{ background: '#eaf7ef', color: '#17643c', padding: 12, borderRadius: 8 }}>{message}</p>}

      <div style={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Comptes de l'organisation</h2>
          <button type="button" style={styles.button} onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Fermer le formulaire' : '+ Nouveau compte'}
          </button>
        </div>

        {showForm && (
          <form onSubmit={createAccount} style={{ marginTop: 20 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              <div>
                <label style={styles.label} htmlFor="account-code">Code comptable</label>
                <input id="account-code" style={styles.input} value={form.code} required minLength={2} maxLength={8} pattern="[1-9][0-9]{1,7}" placeholder="Ex. 10 ou 101" onChange={e => setForm({ ...form, code: e.target.value, parent_account_id: '' })} />
              </div>
              <div>
                <label style={styles.label} htmlFor="account-name">Intitulé du compte</label>
                <input id="account-name" style={styles.input} value={form.name} required minLength={2} maxLength={150} placeholder="Nom du compte" onChange={e => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label style={styles.label} htmlFor="account-nature">Nature</label>
                <select id="account-nature" style={styles.input} value={form.nature} onChange={e => setForm({ ...form, nature: e.target.value })}>
                  <option value="ACTIF">Actif</option>
                  <option value="PASSIF">Passif</option>
                  <option value="CHARGE">Charge</option>
                  <option value="PRODUIT">Produit</option>
                  <option value="MIXTE">Mixte</option>
                </select>
              </div>
              <div>
                <label style={styles.label} htmlFor="account-parent">Compte parent (facultatif)</label>
                <select id="account-parent" style={styles.input} value={form.parent_account_id} onChange={e => setForm({ ...form, parent_account_id: e.target.value })}>
                  <option value="">Aucun — compte principal</option>
                  {availableParents.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                </select>
              </div>
            </div>

            <label style={{ display: 'flex', gap: 9, alignItems: 'center', margin: '18px 0' }}>
              <input type="checkbox" checked={form.allow_entries} onChange={e => setForm({ ...form, allow_entries: e.target.checked })} />
              Autoriser les écritures directement sur ce compte (compte imputable)
            </label>
            <button type="submit" disabled={saving} style={{ ...styles.button, opacity: saving ? 0.6 : 1 }}>
              {saving ? 'Enregistrement...' : 'Enregistrer le compte'}
            </button>
          </form>
        )}
      </div>

      <div style={styles.card}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 16 }}>
          <input style={styles.input} value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher par code ou intitulé..." />
          <select style={styles.input} value={activeFilter} onChange={e => setActiveFilter(e.target.value)}>
            <option value="all">Tous les comptes</option>
            <option value="1">Comptes actifs</option>
            <option value="0">Comptes inactifs</option>
          </select>
        </div>
        {loading ? <p>Chargement des comptes...</p> :
          filtered.length === 0 ? <p style={{ color: '#66758a' }}>Aucun compte à afficher. Vous pourrez ajouter les premiers comptes après validation du plan comptable.</p> :
          <div>{renderTree()}</div>
        }
        <p style={{ color: '#66758a', fontSize: 13, marginBottom: 0 }}>
          {filtered.length} compte(s) affiché(s). Les comptes de regroupement ne reçoivent pas directement d'écritures.
        </p>
      </div>
    </section>
  )
}
