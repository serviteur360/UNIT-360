import { useState, useEffect } from 'react';
import { auth } from './api/client';
import { ToastContainer } from './components/Toast';
import Header from './components/Header';

import PlanComptable from './pages/PlanComptable';
import Journaux from './pages/Journaux';
import Ecritures from './pages/Ecritures';
import Rapports from './pages/Rapports';
import Factures from './pages/Factures';
import Immobilisations from './pages/Immobilisations';
import Rapprochement from './pages/Rapprochement';
import Periodes from './pages/Periodes';
import Sauvegardes from './pages/Sauvegardes';
import Audit from './pages/Audit';
import './styles/design-system.css';

const MENU = [
  { section: 'PRINCIPAL', items: [
    { id: 'dashboard', icon: '🏠', label: 'Tableau de bord' },
    { id: 'rapports', icon: '📊', label: 'Rapports' },
  ]},
  { section: 'COMPTABILITÉ', items: [
    { id: 'plan', icon: '📋', label: 'Plan comptable' },
    { id: 'journaux', icon: '📔', label: 'Journaux' },
    { id: 'ecritures', icon: '✍️', label: 'Écritures' },
  ]},
  { section: 'OPÉRATIONS', items: [
    { id: 'factures', icon: '📄', label: 'Factures' },
    { id: 'immobilisations', icon: '🏭', label: 'Immobilisations' },
  ]},
  { section: 'ADMINISTRATION', items: [
    { id: 'rapprochement', icon: '🏦', label: 'Rapprochement' },
    { id: 'periodes', icon: '📅', label: 'Clôture mensuelle' },
    { id: 'sauvegardes', icon: '💾', label: 'Sauvegardes' },
    { id: 'audit', icon: '📜', label: 'Audit trail' },
  ]},
];

const PAGE_TITLES = {
  dashboard: { title: 'Tableau de bord', subtitle: 'Vue d\'ensemble de la comptabilité' },
  plan: { title: 'Plan comptable', subtitle: 'SYSCOHADA — 172 comptes' },
  journaux: { title: 'Journaux comptables', subtitle: 'Organisation des opérations' },
  ecritures: { title: 'Écritures comptables', subtitle: 'Saisie et suivi' },
  rapports: { title: 'Rapports', subtitle: 'États financiers' },
  factures: { title: 'Factures normalisées DGI', subtitle: 'Conformité fiscale' },
  immobilisations: { title: 'Immobilisations', subtitle: 'Amortissements & VNC' },
  rapprochement: { title: 'Rapprochement bancaire', subtitle: 'Contrôle des soldes bancaires' },
  periodes: { title: 'Clôture mensuelle', subtitle: 'Verrouillage des périodes' },
  sauvegardes: { title: 'Sauvegardes', subtitle: 'Traçabilité et restauration' },
  audit: { title: 'Audit trail', subtitle: 'Historique des opérations' },
};

export default function App({ currentUser, onBack }) {
  const user = currentUser || {};
  const [page, setPage] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem('u360_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('u360_theme', theme);
  }, [theme]);

  const pageInfo = PAGE_TITLES[page] || { title: 'UNITÉ 360' };

  return (
    <div className="app-layout">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-logo">
          <h1>📊 UNITÉ 360</h1>
          <div className="subtitle">Comptabilité SYSCOHADA</div>
        </div>



        <nav className="sidebar-nav">
          {MENU.map(section => (
            <div key={section.section}>
              <div className="nav-section-title">{section.section}</div>
              {section.items.map(item => (
                <button
                  key={item.id}
                  className={`nav-item ${page === item.id ? 'active' : ''}`}
                  onClick={() => { setPage(item.id); setSidebarOpen(false); }}
                >
                  <span className="icon">{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">\n        <button className="btn btn-ghost btn-sm" style={{width:"100%"}} onClick={() => onBack?.()}>← Retour à UNITÉ 360</button>
          <div className="user-info">
            <div className="user-avatar">{user.username?.charAt(0).toUpperCase()}</div>
            <div className="user-details">
              <div className="user-name">{user.username}</div>
              <div className="user-role">Administrateur</div>
            </div>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            style={{ width: '100%', color: 'rgba(255,255,255,0.9)' }}
            onClick={() => onBack?.()}
          >
            🚪 Déconnexion
          </button>
        </div>
      </aside>

      <main className="main-content">
        <Header
          title={pageInfo.title}
          subtitle={pageInfo.subtitle}
          user={user}
          onLogout={() => onBack?.()}
          onMenuClick={() => setSidebarOpen(!sidebarOpen)}
        />

        <div className="page-content">
          {page === 'dashboard' && <Rapports />}
          {page === 'plan' && <PlanComptable />}
          {page === 'journaux' && <Journaux />}
          {page === 'ecritures' && <Ecritures />}
          {page === 'rapports' && <Rapports />}
          {page === 'factures' && <Factures />}
          {page === 'immobilisations' && <Immobilisations />}
          {page === 'rapprochement' && <Rapprochement />}
          {page === 'periodes' && <Periodes />}
          {page === 'sauvegardes' && <Sauvegardes />}
          {page === 'audit' && <Audit />}
        </div>
      </main>

      <ToastContainer />
    </div>
  );
}
