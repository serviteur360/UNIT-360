const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const target = '/var/data/comptabilite.sqlite';
const archive = path.join(
  __dirname,
  '../../transfer/comptabilite.sqlite.gz.aesgcm'
);

if (fs.existsSync(target)) {
  const db = new DatabaseSync(target);
  const result = db.prepare('PRAGMA integrity_check').get();
  db.close();
  if (result.integrity_check !== 'ok') {
    throw new Error('Base comptable existante invalide. Arrêt sécurisé.');
  }
  console.log('Base comptable persistante déjà présente et valide.');
  process.exit(0);
}

if (!fs.existsSync(archive)) {
  throw new Error('Archive comptable absente : ' + archive);
}

const encodedKey = process.env.COMPTABILITE_TRANSFER_KEY;
if (!encodedKey) {
  throw new Error('Variable COMPTABILITE_TRANSFER_KEY absente.');
}

const key = Buffer.from(encodedKey.trim(), 'base64');
if (key.length !== 32) {
  throw new Error('La clé de transfert doit contenir 32 octets.');
}

const data = fs.readFileSync(archive);
if (data.subarray(0, 6).toString() !== 'U360C1') {
  throw new Error('Format de l’archive non reconnu.');
}

const iv = data.subarray(6, 18);
const tag = data.subarray(18, 34);
const encrypted = data.subarray(34);

const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
decipher.setAuthTag(tag);

const compressed = Buffer.concat([
  decipher.update(encrypted),
  decipher.final()
]);

const sqlite = zlib.gunzipSync(compressed);
const temporary = target + '.installing';

fs.writeFileSync(temporary, sqlite, { mode: 0o600 });

const db = new DatabaseSync(temporary);
const result = db.prepare('PRAGMA integrity_check').get();
db.close();

if (result.integrity_check !== 'ok') {
  fs.unlinkSync(temporary);
  throw new Error('Intégrité SQLite invalide.');
}

fs.renameSync(temporary, target);
console.log('Base comptable installée et vérifiée sur le disque persistant.');
