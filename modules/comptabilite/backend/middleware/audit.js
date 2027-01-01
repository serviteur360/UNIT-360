const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { DB_PATH } = require('../config');
const db = new DatabaseSync(DB_PATH);

function logAudit(orgId, userId, action, entityType, entityId, oldVal, newVal, req) {
  try {
    db.prepare(`
      INSERT INTO audit_log (organization_id, user_id, action, entity_type, entity_id, old_value, new_value, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(orgId, userId, action, entityType, entityId,
           oldVal ? JSON.stringify(oldVal) : null,
           newVal ? JSON.stringify(newVal) : null,
           req?.ip || null,
           req?.headers?.['user-agent'] || null);
  } catch (e) {
    console.error('Audit log error:', e.message);
  }
}

function auditMiddleware(action, entityType) {
  return (req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode < 400) {
        logAudit(
          req.orgId || 1,
          req.userId || null,
          action,
          entityType,
          body?.id || req.params?.id || null,
          null,
          { body, params: req.params },
          req
        );
      }
      return originalJson(body);
    };
    next();
  };
}

module.exports = { logAudit, auditMiddleware };
