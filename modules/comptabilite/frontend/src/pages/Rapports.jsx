import { useState, useEffect } from 'react';
import { comptaApi, fmt } from '../api/client';

const TABS = [
  { id: 'dashboard', label: '📊 Tableau de bord' },
  { id: 'balance', label: '⚖️ Balance' },
  { id: 'bilan', label: '📈 Bilan' },
  { id: 'resultat', label: '💰 Résultat' },
  { id: 'journal', label: '📔 Journal général' },
  { id: 'grand-livre', label: '📚 Grand livre' },
  { id: 'tft', label: '💸 Flux Trésorerie' }
];

export default function Rapports() {
  const [tab, setTab] = useState('dashboard');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [glCompte, setGlCompte] = useState('');
  const [plan, setPlan] = useState([]);

  useEffect(() => {
    if (tab === 'grand-livre' && plan.length === 0) {
      comptaApi.getPlanComptable().then(setPlan).catch(console.error);
    }
  }, [tab]);

  useEffect(() => {
    loadTab();
  }, [tab, glCompte]);

  async function loadTab() {
    setLoading(true);
    setError('');
    setData(null);
    try {
      switch (tab) {
        case 'dashboard': setData(await comptaApi.getDashboard()); break;
        case 'balance': setData(await comptaApi.getBalance()); break;
        case 'bilan': setData(await comptaApi.getBilan()); break;
        case 'resultat': setData(await comptaApi.getCompteResultat()); break;
        case 'journal': setData(await comptaApi.getJournalGeneral()); break;
        case 'tft': setData(await comptaApi.getTFT()); break;
        case 'grand-livre':
          if (glCompte) setData(await comptaApi.getGrandLivre(glCompte));
          break;
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4">
      <h2>Rapports comptables</h2>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', borderBottom: '2px solid #eee', paddingBottom: '0.5rem', flexWrap: 'wrap' }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{
              padding: '0.5rem 1rem',
              background: tab === t.id ? '#1e4d7b' : 'transparent',
              color: tab === t.id ? '#fff' : '#333',
              border: 'none',
              borderRadius: '6px 6px 0 0',
              cursor: 'pointer',
              fontWeight: tab === t.id ? 'bold' : 'normal'
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'grand-livre' && (
        <div style={{ marginBottom: '1rem' }}>
          <select value={glCompte} onChange={e => setGlCompte(e.target.value)} style={{ padding: '0.5rem', minWidth: '400px' }}>
            <option value="">-- Choisir un compte --</option>
            {plan.map(p => <option key={p.code} value={p.code}>{p.code} - {p.intitule}</option>)}
          </select>
        </div>
      )}

      {loading && <div>Chargement...</div>}
      {error && <div style={{ color: 'red' }}>{error}</div>}

      {data && tab === 'dashboard' && <DashboardView data={data} />}
      {data && tab === 'balance' && <BalanceView data={data} />}
      {data && tab === 'bilan' && <BilanView data={data} />}
      {data && tab === 'resultat' && <ResultatView data={data} />}
      {data && tab === 'journal' && <JournalView data={data} />}
      {data && tab === 'grand-livre' && <GrandLivreView data={data} />}
      {data && tab === 'tft' && <TFTView data={data} />}
    </div>
  );
}

function DashboardView({ data }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
      <KPI label="Écritures validées" value={data.nbEcritures} />
      <KPI label="Brouillons" value={data.nbBrouillons} color="#f39c12" />
      <KPI label="Caisse" value={fmt(data.caisse) + ' CDF'} />
      <KPI label="Banque" value={fmt(data.banque) + ' CDF'} />
      <KPI label="Clients" value={fmt(data.clients) + ' CDF'} />
      <KPI label="Fournisseurs" value={fmt(data.fournisseurs) + ' CDF'} />
      <KPI label="Résultat" value={fmt(data.resultat) + ' CDF'} color={data.benefice ? '#27ae60' : '#e74c3c'} />
    </div>
  );
}

function KPI({ label, value, color }) {
  return (
    <div style={{ background: '#fff', padding: '1rem', borderRadius: '8px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', borderLeft: `4px solid ${color || '#1e4d7b'}` }}>
      <div style={{ fontSize: '0.8rem', color: '#666', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: color || '#1e4d7b', marginTop: '0.5rem' }}>{value}</div>
    </div>
  );
}

function BalanceView({ data }) {
  const actifs = data.lignes.filter(l => l.td > 0 || l.tc > 0);
  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
        <thead>
          <tr style={{ background: '#1e4d7b', color: '#fff' }}>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Débit</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Crédit</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Solde D.</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Solde C.</th>
          </tr>
        </thead>
        <tbody>
          {actifs.map(l => (
            <tr key={l.code} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.5rem' }}>{l.code}</td>
              <td style={{ padding: '0.5rem' }}>{l.intitule}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#2980b9' }}>{fmt(l.td)}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#e67e22' }}>{fmt(l.tc)}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(l.sd)}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(l.sc)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ background: '#f0f5fa', fontWeight: 'bold' }}>
            <td colSpan="2" style={{ padding: '0.5rem' }}>TOTAUX</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalDebit)}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalCredit)}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalSoldeDebit)}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalSoldeCredit)}</td>
          </tr>
          <tr>
            <td colSpan="6" style={{ padding: '0.5rem', textAlign: 'center', color: data.equilibre ? '#27ae60' : '#e74c3c', fontWeight: 'bold' }}>
              {data.equilibre ? '✅ Balance équilibrée' : '❌ Balance déséquilibrée'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function BilanView({ data }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
      <div>
        <h3 style={{ color: '#27ae60' }}>ACTIF</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: '#27ae60', color: '#fff' }}>
              <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
              <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
              <th style={{ padding: '0.5rem', textAlign: 'right' }}>Montant</th>
            </tr>
          </thead>
          <tbody>
            {data.actif.map(a => (
              <tr key={a.code} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '0.5rem' }}>{a.code}</td>
                <td style={{ padding: '0.5rem' }}>{a.intitule}</td>
                <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(a.montant)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ background: '#d4edda', fontWeight: 'bold' }}>
              <td colSpan="2" style={{ padding: '0.5rem' }}>TOTAL ACTIF</td>
              <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalActif)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div>
        <h3 style={{ color: '#e74c3c' }}>PASSIF</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr style={{ background: '#e74c3c', color: '#fff' }}>
              <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
              <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
              <th style={{ padding: '0.5rem', textAlign: 'right' }}>Montant</th>
            </tr>
          </thead>
          <tbody>
            {data.passif.map(p => (
              <tr key={p.code} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '0.5rem' }}>{p.code}</td>
                <td style={{ padding: '0.5rem' }}>{p.intitule}</td>
                <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(p.montant)}</td>
              </tr>
            ))}
            {data.resultat !== 0 && (
              <tr style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '0.5rem' }}>120</td>
                <td style={{ padding: '0.5rem' }}>Résultat de l'exercice</td>
                <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.resultat)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr style={{ background: '#f8d7da', fontWeight: 'bold' }}>
              <td colSpan="2" style={{ padding: '0.5rem' }}>TOTAL PASSIF</td>
              <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalPassif)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function ResultatView({ data }) {
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
        <div>
          <h3 style={{ color: '#e74c3c' }}>CHARGES</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
            <thead>
              <tr style={{ background: '#e74c3c', color: '#fff' }}>
                <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
                <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
                <th style={{ padding: '0.5rem', textAlign: 'right' }}>Montant</th>
              </tr>
            </thead>
            <tbody>
              {data.charges.map(c => (
                <tr key={c.code} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '0.5rem' }}>{c.code}</td>
                  <td style={{ padding: '0.5rem' }}>{c.intitule}</td>
                  <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(c.montant)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: '#f8d7da', fontWeight: 'bold' }}>
                <td colSpan="2" style={{ padding: '0.5rem' }}>TOTAL CHARGES</td>
                <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalCharges)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div>
          <h3 style={{ color: '#27ae60' }}>PRODUITS</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
            <thead>
              <tr style={{ background: '#27ae60', color: '#fff' }}>
                <th style={{ padding: '0.5rem', textAlign: 'left' }}>Code</th>
                <th style={{ padding: '0.5rem', textAlign: 'left' }}>Intitulé</th>
                <th style={{ padding: '0.5rem', textAlign: 'right' }}>Montant</th>
              </tr>
            </thead>
            <tbody>
              {data.produits.map(p => (
                <tr key={p.code} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '0.5rem' }}>{p.code}</td>
                  <td style={{ padding: '0.5rem' }}>{p.intitule}</td>
                  <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(p.montant)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: '#d4edda', fontWeight: 'bold' }}>
                <td colSpan="2" style={{ padding: '0.5rem' }}>TOTAL PRODUITS</td>
                <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalProduits)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <div style={{ marginTop: '1rem', padding: '1.5rem', textAlign: 'center', background: data.benefice ? '#d4edda' : '#f8d7da', borderRadius: '8px' }}>
        <h3>{data.benefice ? '🎉 BÉNÉFICE' : '⚠️ PERTE'}</h3>
        <div style={{ fontSize: '2rem', fontWeight: 'bold', color: data.benefice ? '#27ae60' : '#e74c3c' }}>
          {fmt(Math.abs(data.resultat))} CDF
        </div>
      </div>
    </div>
  );
}

function JournalView({ data }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
      <thead>
        <tr style={{ background: '#1e4d7b', color: '#fff' }}>
          <th style={{ padding: '0.5rem', textAlign: 'left' }}>Date</th>
          <th style={{ padding: '0.5rem', textAlign: 'left' }}>Journal</th>
          <th style={{ padding: '0.5rem', textAlign: 'left' }}>N° pièce</th>
          <th style={{ padding: '0.5rem', textAlign: 'left' }}>Compte</th>
          <th style={{ padding: '0.5rem', textAlign: 'left' }}>Libellé</th>
          <th style={{ padding: '0.5rem', textAlign: 'right' }}>Débit</th>
          <th style={{ padding: '0.5rem', textAlign: 'right' }}>Crédit</th>
        </tr>
      </thead>
      <tbody>
        {data.length === 0 && (
          <tr><td colSpan="7" style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>Aucune écriture validée</td></tr>
        )}
        {data.map((l, i) => (
          <tr key={i} style={{ borderBottom: '1px solid #eee' }}>
            <td style={{ padding: '0.5rem' }}>{l.date_ecriture}</td>
            <td style={{ padding: '0.5rem' }}>{l.journal_code}</td>
            <td style={{ padding: '0.5rem' }}>{l.numero_piece}</td>
            <td style={{ padding: '0.5rem' }}>{l.compte_code}</td>
            <td style={{ padding: '0.5rem' }}>{l.libelle}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right', color: '#2980b9' }}>{l.debit ? fmt(l.debit) : ''}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right', color: '#e67e22' }}>{l.credit ? fmt(l.credit) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GrandLivreView({ data }) {
  return (
    <div>
      <h3>{data.compte.code} - {data.compte.intitule}</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', marginTop: '1rem' }}>
        <thead>
          <tr style={{ background: '#1e4d7b', color: '#fff' }}>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Date</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Journal</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>N° pièce</th>
            <th style={{ padding: '0.5rem', textAlign: 'left' }}>Libellé</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Débit</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Crédit</th>
            <th style={{ padding: '0.5rem', textAlign: 'right' }}>Solde</th>
          </tr>
        </thead>
        <tbody>
          {data.lignes.map((l, i) => (
            <tr key={i} style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.5rem' }}>{l.date_ecriture}</td>
              <td style={{ padding: '0.5rem' }}>{l.journal_code}</td>
              <td style={{ padding: '0.5rem' }}>{l.numero_piece}</td>
              <td style={{ padding: '0.5rem' }}>{l.libelle}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#2980b9' }}>{l.debit ? fmt(l.debit) : ''}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', color: '#e67e22' }}>{l.credit ? fmt(l.credit) : ''}</td>
              <td style={{ padding: '0.5rem', textAlign: 'right', fontWeight: 'bold' }}>{fmt(l.solde_cumule)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ background: '#f0f5fa', fontWeight: 'bold' }}>
            <td colSpan="4" style={{ padding: '0.5rem' }}>TOTAUX</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalDebit)}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.totalCredit)}</td>
            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{fmt(data.soldeFinal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function TFTView({ data }) {
  return (
    <div>
      <h3>Tableau des Flux de Trésorerie (méthode {data.method})</h3>
      <div style={{ background: '#fff', padding: '1.5rem', borderRadius: '8px', marginTop: '1rem' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            <tr style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.75rem' }}>Résultat net de l'exercice</td>
              <td style={{ padding: '0.75rem', textAlign: 'right', fontWeight: 'bold' }}>{fmt(data.resultat_net)} CDF</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.75rem' }}>+ Dotations aux amortissements</td>
              <td style={{ padding: '0.75rem', textAlign: 'right' }}>{fmt(data.dotation_amortissements)} CDF</td>
            </tr>
            <tr style={{ borderBottom: '1px solid #eee' }}>
              <td style={{ padding: '0.75rem' }}>- Variation du BFR</td>
              <td style={{ padding: '0.75rem', textAlign: 'right' }}>{fmt(-data.variation_bfr)} CDF</td>
            </tr>
            <tr style={{ background: '#eaf2f8', borderBottom: '2px solid #1e4d7b' }}>
              <td style={{ padding: '0.75rem', fontWeight: 'bold' }}>= Flux de trésorerie d'exploitation</td>
              <td style={{ padding: '0.75rem', textAlign: 'right', fontWeight: 'bold', color: data.flux_exploitation >= 0 ? '#27ae60' : '#e74c3c' }}>{fmt(data.flux_exploitation)} CDF</td>
            </tr>
            <tr style={{ background: '#d4edda', borderBottom: '2px solid #27ae60' }}>
              <td style={{ padding: '0.75rem', fontWeight: 'bold', fontSize: '1.1rem' }}>TRÉSORERIE NETTE</td>
              <td style={{ padding: '0.75rem', textAlign: 'right', fontWeight: 'bold', fontSize: '1.2rem', color: data.tresorerie_nette >= 0 ? '#27ae60' : '#e74c3c' }}>{fmt(data.tresorerie_nette)} CDF</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
