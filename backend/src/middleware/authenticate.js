import jwt from "jsonwebtoken";
import { db } from "../db/connection.js";

// Vérifier l'identité de l'utilisateur
export function authenticate(req, res, next) {
  const authorization = req.headers.authorization || "";

  if (!authorization.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Authentification requise."
    });
  }

  const secret = process.env.JWT_SECRET;

  if (!secret) {
    return res.status(500).json({
      error: "Configuration de sécurité indisponible."
    });
  }

  try {
    const decoded = jwt.verify(
      authorization.slice(7),
      secret
    );

    if (!decoded.id) {
      return res.status(401).json({
        error: "Identité utilisateur invalide."
      });
    }

    const activeUser = db.prepare(
      "SELECT id, status FROM users WHERE id = ?"
    ).get(decoded.id);

    if (!activeUser || activeUser.status !== "active") {
      return res.status(401).json({
        error: "Compte introuvable, suspendu ou inactif."
      });
    }

    req.user = decoded;
    next();

  } catch {
    return res.status(401).json({
      error: "Session invalide ou expirée."
    });
  }
}

// Vérifier l'appartenance active à une organisation
export function requireOrganizationMembership(req, res, next) {
  const organizationId =
    req.params.organizationId ||
    req.body?.organizationId ||
    req.query.organizationId;

  if (!organizationId) {
    return res.status(400).json({
      error: "Organisation requise."
    });
  }

  try {
    const membership = db.prepare(`
      SELECT
        m.id,
        m.user_id,
        m.organization_id,
        m.role,
        m.status
      FROM memberships m
      WHERE m.user_id = ?
        AND m.organization_id = ?
        AND m.status = 'active'
    `).get(req.user.id, organizationId);

    if (!membership) {
      return res.status(403).json({
        error: "Vous ne disposez pas d'un accès actif à cette organisation."
      });
    }

    req.membership = membership;
    req.organizationId = organizationId;

    next();

  } catch (error) {
    console.error("Erreur de vérification des adhésions :", error);

    return res.status(500).json({
      error: "Impossible de vérifier les droits d'accès."
    });
  }
}

// Vérifier un ou plusieurs rôles dans l'organisation
export function requireOrganizationRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.membership) {
      return res.status(403).json({
        error: "Adhésion à l'organisation non vérifiée."
      });
    }

    if (!allowedRoles.includes(req.membership.role)) {
      return res.status(403).json({
        error: "Vous ne disposez pas des permissions nécessaires."
      });
    }

    next();
  };
}
