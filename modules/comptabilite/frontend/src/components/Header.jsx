import { useState } from 'react';

export default function Header({ title, subtitle, user, onLogout, onMenuClick, onSearch }) {
  const [showUserMenu, setShowUserMenu] = useState(false);

  return (
    <header className="topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <button className="mobile-menu-toggle" onClick={onMenuClick}>☰</button>
        <div>
          <h1 className="topbar-title">{title}</h1>
          {subtitle && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{subtitle}</div>}
        </div>
      </div>

      <div className="topbar-actions">
        {onSearch && (
          <button className="btn btn-ghost btn-sm" onClick={onSearch}>
            🔍 Rechercher <kbd style={{ marginLeft: '0.5rem', fontSize: '0.7rem', padding: '2px 6px', background: 'var(--gray-200)', borderRadius: '4px' }}>Ctrl+K</kbd>
          </button>
        )}

        <button
          className="btn btn-ghost btn-icon"
          title="Notifications"
          style={{ position: 'relative' }}
        >
          🔔
          <span style={{
            position: 'absolute',
            top: '4px',
            right: '4px',
            width: '8px',
            height: '8px',
            background: 'var(--danger)',
            borderRadius: '50%'
          }} />
        </button>

        <div style={{ position: 'relative' }}>
          <button
            className="btn btn-ghost"
            onClick={() => setShowUserMenu(!showUserMenu)}
          >
            👤 {user?.username || 'Utilisateur'}
          </button>

          {showUserMenu && (
            <>
              <div
                style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                onClick={() => setShowUserMenu(false)}
              />
              <div style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '0.5rem',
                background: 'var(--bg-secondary)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-lg)',
                border: '1px solid var(--border-light)',
                minWidth: '200px',
                zIndex: 100
              }}>
                <div style={{ padding: 'var(--space-4)', borderBottom: '1px solid var(--border-light)' }}>
                  <div style={{ fontWeight: 600 }}>{user?.username}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Administrateur</div>
                </div>
                <button
                  onClick={onLogout}
                  className="btn btn-ghost"
                  style={{ width: '100%', justifyContent: 'flex-start', borderRadius: 0 }}
                >
                  🚪 Déconnexion
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
