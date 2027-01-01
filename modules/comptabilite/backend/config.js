// ============================================================
// CONFIGURATION CENTRALISÉE — UNITÉ 360
// Un seul point de vérité pour tous les chemins
// ============================================================

const path = require('path');
const fs = require('fs');

// Répertoire de données persistant
// En dev : ./data (à côté de server.js)
// En prod Render : /var/data (disque persistant)
const DATA_DIR = process.env.DATA_DIR
  || (process.env.NODE_ENV === 'production' ? '/var/data' : path.resolve(__dirname, 'data'));

// Base SQLite
const DB_FILE = process.env.DB_FILE || 'comptabilite.sqlite';
const DB_PATH = path.resolve(DATA_DIR, DB_FILE);

// Dossiers dérivés
const PIECES_DIR = path.resolve(DATA_DIR, 'pieces');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');

// Environnement
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 5000);

// Origines CORS autorisées
const ALLOWED_ORIGINS = (process.env.APP_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

const CORS_ORIGINS = IS_PRODUCTION
  ? ALLOWED_ORIGINS
  : [...DEV_ORIGINS, ...ALLOWED_ORIGINS];

// Créer les dossiers nécessaires
function ensureDirs() {
  [DATA_DIR, PIECES_DIR, BACKUPS_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

ensureDirs();

module.exports = {
  DATA_DIR,
  DB_PATH,
  DB_FILE,
  PIECES_DIR,
  BACKUPS_DIR,
  PORT,
  IS_PRODUCTION,
  CORS_ORIGINS,
  ensureDirs
};
