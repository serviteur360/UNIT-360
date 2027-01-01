const jwt = require('jsonwebtoken');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DB_PATH } = require('../config');

const accountingDb = new DatabaseSync(DB_PATH);
accountingDb.exec('PRAGMA foreign_keys = ON');

const centralDbPath = process.env.UNIT360_DATA_DIR
  ? path.join(process.env.UNIT360_DATA_DIR, 'database.sqlite')
  : path.resolve(__dirname, '../../../../backend/database.sqlite');

const centralDb = new DatabaseSync(centralDbPath);
centralDb.exec('PRAGMA foreign_keys = ON');

const CENTRAL_USER_ID = '1f53022e-7b33-42b0-8ce9-2004294ed72b';
const CENTRAL_ORG_ID = '2ebc2a38-1091-4d0a-ad79-e0d435e8a97d';

const ACCOUNTING_USER_ID = 2;
const ACCOUNTING_ORG_ID = 1;

const ROLES = {
  ADMIN: ['ADMIN', 'owner'],
  COMPTABLE: ['ADMIN', 'COMPTABLE', 'owner', 'accountant', 'admin'],
  RESPONSABLE: ['ADMIN', 'RESPONSABLE', 'owner'],
  LECTEUR: ['ADMIN', 'COMPTABLE', 'RESPONSABLE', 'LECTEUR', 'owner', 'accountant', 'admin', 'viewer'],
  AUDITEUR: ['ADMIN', 'AUDITEUR', 'owner']
};

function reject(res, status, error) {
  return res.status(status).json({ error });
}

function requireAuth(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    if (!authorization.startsWith('Bearer ')) {
      return reject(res, 401, 'Session UNITÉ 360 requise.');
    }

    if (!process.env.JWT_SECRET) {
      return reject(res, 500, 'Configuration de sécurité indisponible.');
    }

    const decoded = jwt.verify(
      authorization.slice(7),
      process.env.JWT_SECRET
    );

    if (decoded.id !== CENTRAL_USER_ID) {
      return reject(res, 403, 'Aucun accès comptable associé à ce compte.');
    }

    const user = centralDb.prepare(`
      SELECT id, username, status
      FROM users
      WHERE id = ?
    `).get(CENTRAL_USER_ID);

    if (!user || user.status !== 'active') {
      return reject(res, 403, 'Compte UNITÉ 360 inactif ou introuvable.');
    }

    const organization = centralDb.prepare(`
      SELECT id, name
      FROM organizations
      WHERE id = ?
    `).get(CENTRAL_ORG_ID);

    if (!organization) {
      return reject(res, 403, 'Organisation UNITÉ 360 introuvable.');
    }

    const membership = centralDb.prepare(`
      SELECT role
      FROM memberships
      WHERE user_id = ?
        AND organization_id = ?
        AND status = 'active'
    `).get(CENTRAL_USER_ID, CENTRAL_ORG_ID);

    if (!membership || membership.role !== 'admin') {
      return reject(res, 403, 'Droits administrateur UNITÉ 360 requis.');
    }

    const accountingUser = accountingDb.prepare(`
      SELECT id, username
      FROM users
      WHERE id = ?
    `).get(ACCOUNTING_USER_ID);

    if (!accountingUser || accountingUser.username !== 'admin360') {
      return reject(res, 403, 'Compte comptable associé introuvable.');
    }

    const accountingMembership = accountingDb.prepare(`
      SELECT role
      FROM memberships
      WHERE user_id = ? AND organization_id = ?
    `).get(ACCOUNTING_USER_ID, ACCOUNTING_ORG_ID);

    if (!accountingMembership ||
        !['owner', 'admin'].includes(String(accountingMembership.role).toLowerCase())) {
      return reject(res, 403, 'Droits comptables CEPTL-BUNIA insuffisants.');
    }

    const accountingOrganization = accountingDb.prepare(`
      SELECT id, name, code
      FROM organizations
      WHERE id = ? AND code = 'CEPTL-BUNIA'
    `).get(ACCOUNTING_ORG_ID);

    if (!accountingOrganization) {
      return reject(res, 403, 'Organisation CEPTL-BUNIA introuvable.');
    }

    req.centralUserId = CENTRAL_USER_ID;
    req.centralOrganizationId = CENTRAL_ORG_ID;
    req.userId = ACCOUNTING_USER_ID;
    req.user = {
      id: ACCOUNTING_USER_ID,
      username: accountingUser.username
    };
    req.organizationId = ACCOUNTING_ORG_ID;
    req.orgId = ACCOUNTING_ORG_ID;
    const centralRole = String(membership.role).toLowerCase();
    const mappedRole = centralRole === 'admin' ? 'ADMIN' : 'LECTEUR';

    req.organization = {
      ...accountingOrganization,
      organization_id: ACCOUNTING_ORG_ID,
      role: mappedRole
    };
    req.role = mappedRole;

    next();
  } catch (error) {
    console.error('Authentification comptable UNITÉ 360 :', error.message);
    return reject(res, 401, 'Session invalide ou accès comptable refusé.');
  }
}

function requireOrganization(req, res, next) {
  const requested =
    req.headers['x-organization-id'] ||
    req.params.organizationId;

  if (requested !== undefined &&
      Number(requested) !== ACCOUNTING_ORG_ID) {
    return reject(res, 403, 'Cette organisation comptable n’est pas autorisée.');
  }

  if (req.organizationId !== ACCOUNTING_ORG_ID) {
    return reject(res, 403, 'Organisation comptable non autorisée.');
  }

  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const role = String(req.role || '').toUpperCase();
    const allowed = allowedRoles.map(value => String(value).toUpperCase());

    if (!allowed.includes(role)) {
      return reject(res, 403, 'Permission comptable insuffisante.');
    }

    next();
  };
}

module.exports = {
  requireAuth,
  requireOrganization,
  requireRole,
  ROLES
};
