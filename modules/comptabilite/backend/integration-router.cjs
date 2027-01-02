const path = require('node:path');
const Module = require('node:module');

const dependencyPath = path.resolve(__dirname, '../../../backend/node_modules');
process.env.NODE_PATH = [process.env.NODE_PATH, dependencyPath].filter(Boolean).join(path.delimiter);
Module._initPaths();

const express = require('express');

const { DatabaseSync } = require('node:sqlite');
const { DB_PATH } = require('./config');
const { requireAuth, requireOrganization, requireRole } = require('./middleware/auth-unite360');

const router = express.Router();
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

function protect(roles) {
  return [requireAuth, requireOrganization, requireRole(...roles)];
}

// Plan comptable : consultation CEPTL-BUNIA uniquement.
router.get('/accounts', ...protect(['owner','admin','accountant','viewer']), (req, res) => {
  const active = req.query.active;
  let filter = '';
  const params = [1];

  if (active !== undefined && active !== 'all') {
    if (active !== '0' && active !== '1') {
      return res.status(400).json({error:'Filtre active invalide. Utilisez 0, 1 ou all.'});
    }
    filter = ' AND a.is_active = ?';
    params.push(Number(active));
  }

  try {
    const accounts = db.prepare(`
      SELECT a.id, a.code, a.name, a.account_class, a.nature,
             a.is_active, a.created_at, a.parent_account_id,
             a.allow_entries, p.code AS parent_code, p.name AS parent_name
      FROM accounts a
      LEFT JOIN accounts p ON p.id = a.parent_account_id
      WHERE a.organization_id = ? ${filter}
      ORDER BY a.code COLLATE NOCASE
    `).all(...params);

    res.json({organization_id:1, total:accounts.length, accounts});
  } catch (error) {
    console.error('Lecture du plan comptable :', error.message);
    res.status(500).json({error:'Impossible de charger le plan comptable.'});
  }
});

// Création d'un compte : mêmes règles de validation que l'application d'origine.
router.post('/accounts', ...protect(['owner','admin','accountant']), (req, res) => {
  const code = String(req.body?.code ?? '').trim();
  const name = String(req.body?.name ?? '').trim();
  const nature = String(req.body?.nature ?? '').trim().toUpperCase();

  if (!/^[1-9][0-9]{1,7}$/.test(code))
    return res.status(400).json({error:'Code invalide : utilisez 2 à 8 chiffres, de 1 à 9.'});
  if (name.length < 2 || name.length > 150)
    return res.status(400).json({error:'Le nom doit contenir entre 2 et 150 caractères.'});
  if (!['ACTIF','PASSIF','CHARGE','PRODUIT','MIXTE'].includes(nature))
    return res.status(400).json({error:'Nature de compte invalide.'});

  const rawParent = req.body?.parent_account_id;
  const parentId = rawParent === undefined || rawParent === null || rawParent === ''
    ? null : Number(rawParent);
  if (parentId !== null && (!Number.isSafeInteger(parentId) || parentId <= 0))
    return res.status(400).json({error:'Identifiant du compte parent invalide.'});

  const rawAllow = req.body?.allow_entries ?? true;
  if (![true,false,0,1].includes(rawAllow))
    return res.status(400).json({error:'allow_entries doit être un booléen ou 0 ou 1.'});

  const allowEntries = rawAllow === true || rawAllow === 1 ? 1 : 0;
  const accountClass = Number(code.charAt(0));

  try {
    db.exec('BEGIN IMMEDIATE');
    let parent = null;

    if (parentId !== null) {
      parent = db.prepare(`
        SELECT id, code, name, account_class, allow_entries
        FROM accounts WHERE id=? AND organization_id=1
      `).get(parentId);

      if (!parent) {
        db.exec('ROLLBACK');
        return res.status(400).json({error:'Compte parent introuvable dans cette organisation.'});
      }
      if (parent.allow_entries !== 0 || parent.account_class !== accountClass ||
          code.length <= parent.code.length || !code.startsWith(parent.code)) {
        db.exec('ROLLBACK');
        return res.status(400).json({error:'Le compte parent est incompatible avec ce sous-compte.'});
      }
    }

    const result = db.prepare(`
      INSERT INTO accounts
        (organization_id, code, name, account_class, nature, parent_account_id, allow_entries)
      VALUES (1, ?, ?, ?, ?, ?, ?)
    `).run(code, name, accountClass, nature, parentId, allowEntries);

    const id = Number(result.lastInsertRowid);
    db.prepare(`
      INSERT INTO audit_logs
        (organization_id, user_id, action, entity_type, entity_id, details)
      VALUES (1, 2, 'CREATE', 'ACCOUNT', ?, ?)
    `).run(id, JSON.stringify({code,name,nature,account_class:accountClass,
      parent_account_id:parentId,allow_entries:allowEntries}));

    db.exec('COMMIT');
    res.status(201).json({message:'Compte créé avec succès.', account:{
      id, code, name, account_class:accountClass, nature, is_active:1,
      parent_account_id:parentId, parent_code:parent?.code ?? null,
      parent_name:parent?.name ?? null, allow_entries:allowEntries
    }});
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    if (String(error.message).includes('UNIQUE'))
      return res.status(409).json({error:'Ce code de compte existe déjà pour cette entreprise.'});
    console.error('Création compte comptable :', error.message);
    res.status(500).json({error:'Impossible de créer le compte.'});
  }
});

// Toutes les fonctions comptables existantes, sans authentification autonome.
router.use('/journaux', require('./routes/journal'));
router.use('/ecritures', require('./routes/ecriture'));
router.use('/rapports', require('./routes/rapports'));
router.use('/compta', require('./routes/compta'));
router.use('/factures', require('./routes/factures'));
router.use('/immobilisations', require('./routes/immobilisations'));
router.use('/pieces', require('./routes/pieces'));
router.use('/rapprochement', require('./routes/rapprochement'));
router.use('/admin/sauvegardes', require('./routes/sauvegardes'));
router.use('/periodes', require('./routes/periodes'));
router.use('/audit', require('./routes/audit'));
router.use('/signatures', require('./routes/signatures'));
router.use('/reevaluation', require('./routes/reevaluation'));

module.exports = router;
