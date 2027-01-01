// ============================================================
// POLITIQUE DE MOT DE PASSE — Comptabilité UNITÉ 360
// Minimum 12 caractères + complexité
// ============================================================

const MIN_LENGTH = 12;

function validatePassword(password) {
  const errors = [];

  if (typeof password !== 'string') {
    return { valid: false, errors: ['Mot de passe invalide.'] };
  }

  if (password.length < MIN_LENGTH) {
    errors.push(`Minimum ${MIN_LENGTH} caractères (actuellement ${password.length}).`);
  }

  if (password.length > 128) {
    errors.push('Maximum 128 caractères.');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Au moins une lettre minuscule requise.');
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Au moins une lettre majuscule requise.');
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Au moins un chiffre requis.');
  }

  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    errors.push('Au moins un caractère spécial requis (!@#$%^&*...).');
  }

  if (/\s/.test(password)) {
    errors.push('Pas d\'espaces autorisés.');
  }

  const commonPatterns = [
    /123456789/, /abcdefghi/, /qwertyuiop/, /password/i,
    /admin/i, /0123456789/
  ];
  for (const pattern of commonPatterns) {
    if (pattern.test(password)) {
      errors.push('Le mot de passe contient une suite trop commune.');
      break;
    }
  }

  if (/(.)\1{3,}/.test(password)) {
    errors.push('Pas plus de 3 caractères identiques consécutifs.');
  }

  return {
    valid: errors.length === 0,
    errors,
    strength: getStrength(password),
    minLength: MIN_LENGTH
  };
}

function getStrength(password) {
  let score = 0;
  const len = password.length;

  if (len >= 12) score += 20;
  if (len >= 16) score += 10;
  if (len >= 20) score += 10;

  if (/[a-z]/.test(password)) score += 10;
  if (/[A-Z]/.test(password)) score += 10;
  if (/[0-9]/.test(password)) score += 10;
  if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) score += 20;

  if (len - new Set(password).size >= 3) score += 5;
  if (/^[^0-9]/.test(password)) score += 5;

  return Math.min(100, score);
}

function getStrengthLabel(score) {
  if (score < 40) return 'Faible';
  if (score < 60) return 'Moyen';
  if (score < 80) return 'Fort';
  return 'Très fort';
}

function generatePassword(length = 16) {
  const crypto = require('node:crypto');
  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = '0123456789';
  const specials = '!@#$%^&*()_+-=[]{}|;:,.<>?';
  const all = lowercase + uppercase + digits + specials;

  let password = '';
  password += lowercase[crypto.randomInt(lowercase.length)];
  password += uppercase[crypto.randomInt(uppercase.length)];
  password += digits[crypto.randomInt(digits.length)];
  password += specials[crypto.randomInt(specials.length)];

  for (let i = password.length; i < length; i++) {
    password += all[crypto.randomInt(all.length)];
  }

  const arr = password.split('');
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }

  return arr.join('');
}

module.exports = {
  MIN_LENGTH,
  validatePassword,
  getStrength,
  getStrengthLabel,
  generatePassword
};
