// ============================================================
// CONFIGURATION FRONTEND — UNITÉ 360
// ============================================================

function detectApiBase() {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }

  const hostname = window.location.hostname;

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'http://localhost:5000/api';
  }

  return '/api';
}

export const API_BASE = detectApiBase();
export const IS_DEV = API_BASE.includes('localhost');
export const IS_PROD = !IS_DEV;
