import { useState, useEffect } from 'react';

let toastId = 0;
const listeners = new Set();

export function toast(message, options = {}) {
  const id = ++toastId;
  const toast = { id, message, ...options };
  listeners.forEach(fn => fn({ type: 'add', toast }));
  if (options.duration !== 0) {
    setTimeout(() => {
      listeners.forEach(fn => fn({ type: 'remove', id }));
    }, options.duration || 4000);
  }
}

toast.success = (msg, opts) => toast(msg, { ...opts, type: 'success' });
toast.error = (msg, opts) => toast(msg, { ...opts, type: 'error' });
toast.warning = (msg, opts) => toast(msg, { ...opts, type: 'warning' });
toast.info = (msg, opts) => toast(msg, { ...opts, type: 'info' });

export function ToastContainer() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const listener = (event) => {
      if (event.type === 'add') {
        setToasts(prev => [...prev, event.toast]);
      } else if (event.type === 'remove') {
        setToasts(prev => prev.filter(t => t.id !== event.id));
      }
    };
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  const icons = {
    success: '✅',
    error: '❌',
    warning: '⚠️',
    info: 'ℹ️'
  };

  return (
    <div className="toast-container">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.type || 'info'}`}>
          <div className="toast-icon">{icons[t.type || 'info']}</div>
          <div className="toast-content">
            {t.title && <div className="toast-title">{t.title}</div>}
            <div className="toast-message">{t.message}</div>
          </div>
          <button
            className="toast-close"
            onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
