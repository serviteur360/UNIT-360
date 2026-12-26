import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();
router.use(authenticate);

const REVIEWER_KEY = "platform_governance_reviewer";
const INITIATOR_KEY = "ecosystem_initiator";

const REVIEW_SCOPE = {
  review_organization_governance_claims: true,
  review_admin_designations: true,
  may_choose_organization_admin: false,
  may_become_partner_admin: false,
  may_review_own_claim: false,
  may_change_memberships: false
};

const MANDATE_SCOPES = [
  "accept_participation",
  "validate_commitment",
  "approve_agreement"
];

function activeAuthority(userId, key) {
  const rows = db.prepare(`
    SELECT *
    FROM platform_authorities
    WHERE user_id = ?
      AND authority_key = ?
      AND revoked_at IS NULL
      AND datetime(starts_at) <= CURRENT_TIMESTAMP
      AND (ends_at IS NULL OR datetime(ends_at) > CURRENT_TIMESTAMP)
    ORDER BY created_at DESC
  `).all(userId, key);

  return rows.find(row => {
    try {
      return JSON.parse(row.scope);
    } catch {
      return false;
    }
  }) || null;
}

function authorityScope(authority) {
  try {
    return JSON.parse(authority.scope);
  } catch {
    return {};
  }
}

function recordPlatformEvent(authorityId, actorId, type, reason) {
  db.prepare(`
    INSERT INTO platform_governance_events
      (id, authority_id, actor_id, event_type, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), authorityId, actorId, type, reason);
}

function recordMandateEvent(mandateId, actorId, type, reason) {
  db.prepare(`
    INSERT INTO organization_mandate_events
      (id, mandate_id, actor_id, event_type, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), mandateId, actorId, type, reason);
}

function validDate(value) {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : false;
}

function reviewerAuthority(req, res) {
  const authority = activeAuthority(req.user.id, REVIEWER_KEY);
  if (!authority) {
    res.status(403).json({ error: "Autorisation de révision de gouvernance absente ou expirée." });
    return null;
  }

  const scope = authorityScope(authority);
  if (
    scope.review_organization_governance_claims !== true ||
    scope.review_admin_designations !== true ||
    scope.may_choose_organization_admin !== false ||
    scope.may_become_partner_admin !== false ||
    scope.may_review_own_claim !== false ||
    scope.may_change_memberships !== false
  ) {
    res.status(403).json({ error: "Le périmètre de révision n'est pas conforme." });
    return null;
  }

  return authority;
}

// Autorités actives de l'utilisateur connecté.
router.get("/authorities/me", (req, res) => {
  try {
    const authorities = db.prepare(`
      SELECT id, authority_key, scope, granted_by,
             starts_at, ends_at, revoked_at, created_at
      FROM platform_authorities
      WHERE user_id = ?
      ORDER BY created_at DESC
    `).all(req.user.id);

    return res.json({
      authorities: authorities.map(item => ({
        ...item,
        scope: (() => {
          try { return JSON.parse(item.scope); } catch { return null; }
        })()
      }))
    });
  } catch (error) {
    console.error("Consultation des autorités :", error);
    return res.status(500).json({ error: "Impossible de consulter les autorités." });
  }
});

// Délégation de révision par l'initiateur autorisé.
router.post("/authorities/delegate-review", (req, res) => {
  const initiator = activeAuthority(req.user.id, INITIATOR_KEY);
  const initiatorScope = initiator ? authorityScope(initiator) : {};
  if (
    !initiator ||
    initiatorScope.authorize_platform_governance_review_delegation !== true ||
    initiatorScope.review_organization_governance_claims !== false ||
    initiatorScope.review_admin_designations !== false ||
    initiatorScope.may_choose_organization_admin !== false ||
    initiatorScope.may_become_partner_admin !== false ||
    initiatorScope.may_review_own_claim !== false ||
    initiatorScope.may_change_memberships !== false
  ) {
    return res.status(403).json({ error: "Autorité de délégation absente ou portée non conforme." });
  }

  const CHANTAL_USER_ID = "1f53022e-7b33-42b0-8ce9-2004294ed72b";
  const userId = String(req.body?.user_id || "").trim();
  if (userId !== CHANTAL_USER_ID) {
    return res.status(403).json({ error: "Première délégation réservée à Chantal Nyarukumu Undoy." });
  }
  const reason = String(req.body?.reason || "").trim();
  const startsAt = req.body?.starts_at ? validDate(req.body.starts_at) : new Date().toISOString();
  const endsAt = req.body?.ends_at ? validDate(req.body.ends_at) : null;

  if (!userId || !reason || startsAt === false || endsAt === false) {
    return res.status(400).json({ error: "Destinataire, motif et dates valides requis." });
  }
  if (userId === req.user.id) {
    return res.status(400).json({ error: "L'initiateur ne peut pas se déléguer la fonction à lui-même." });
  }
  if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    return res.status(400).json({ error: "La fin doit être postérieure au début." });
  }

  const recipient = db.prepare(
    "SELECT id, full_name FROM users WHERE id = ? AND status = 'active'"
  ).get(userId);

  if (!recipient || String(recipient.full_name || "").trim().toLowerCase() !== "chantal nyarukumu undoy") {
    return res.status(404).json({ error: "Compte actif de Chantal introuvable ou non conforme." });
  }

  let transaction = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    const existing = db.prepare(`
      SELECT id FROM platform_authorities
      WHERE user_id = ? AND authority_key = ?
        AND revoked_at IS NULL
    `).get(userId, REVIEWER_KEY);

    if (existing) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "Une délégation active existe déjà pour ce destinataire." });
    }

    const id = randomUUID();
    db.prepare(`
      INSERT INTO platform_authorities
        (id, user_id, authority_key, scope, granted_by, starts_at, ends_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, userId, REVIEWER_KEY, JSON.stringify(REVIEW_SCOPE),
      req.user.id, startsAt, endsAt
    );

    recordPlatformEvent(
      initiator.id,
      req.user.id,
      "governance_review_delegated",
      reason
    );

    db.exec("COMMIT");
    transaction = false;

    return res.status(201).json({
      message: "Délégation de révision enregistrée.",
      authority_id: id,
      recipient_user_id: userId,
      scope: REVIEW_SCOPE,
      starts_at: startsAt,
      ends_at: endsAt
    });
  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Délégation de gouvernance :", error);
    return res.status(500).json({ error: "Impossible d'enregistrer la délégation." });
  }
});

// Révocation d'une délégation par l'initiateur.
router.post("/authorities/:id/revoke", (req, res) => {
  const initiator = activeAuthority(req.user.id, INITIATOR_KEY);
  const initiatorScope = initiator ? authorityScope(initiator) : {};
  if (
    !initiator ||
    initiatorScope.authorize_platform_governance_review_delegation !== true ||
    initiatorScope.review_organization_governance_claims !== false ||
    initiatorScope.review_admin_designations !== false ||
    initiatorScope.may_choose_organization_admin !== false ||
    initiatorScope.may_become_partner_admin !== false ||
    initiatorScope.may_review_own_claim !== false ||
    initiatorScope.may_change_memberships !== false
  ) {
    return res.status(403).json({ error: "Autorité de révocation absente ou portée non conforme." });
  }

  const reason = String(req.body?.reason || "").trim();
  if (!reason) {
    return res.status(400).json({ error: "Le motif de révocation est obligatoire." });
  }

  let transaction = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    const result = db.prepare(`
      UPDATE platform_authorities
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND authority_key = ?
        AND granted_by = ?
        AND user_id = ?
        AND revoked_at IS NULL
    `).run(
      req.params.id,
      REVIEWER_KEY,
      req.user.id,
      "1f53022e-7b33-42b0-8ce9-2004294ed72b"
    );

    if (result.changes !== 1) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Délégation active introuvable sous votre autorité." });
    }

    recordPlatformEvent(
      initiator.id,
      req.user.id,
      "governance_review_revoked",
      reason
    );

    db.exec("COMMIT");
    transaction = false;
    return res.json({ message: "Délégation révoquée." });
  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Révocation de délégation :", error);
    return res.status(500).json({ error: "Impossible de révoquer la délégation." });
  }
});

// Déposer une revendication de gouvernance pour une organisation dont on est membre.
router.post("/claims", (req, res) => {
  const organizationId = String(req.body?.organization_id || "").trim();
  const claimType = String(req.body?.claim_type || "").trim();
  const evidence = String(req.body?.evidence_reference || "").trim();

  if (!organizationId || !claimType || !evidence) {
    return res.status(400).json({ error: "Organisation, fonction revendiquée et référence de preuve obligatoires." });
  }

  const membership = db.prepare(`
    SELECT id FROM memberships
    WHERE user_id = ? AND organization_id = ? AND status = 'active'
  `).get(req.user.id, organizationId);

  if (!membership) {
    return res.status(403).json({ error: "Une adhésion active à cette organisation est nécessaire." });
  }

  try {
    const id = randomUUID();
    db.prepare(`
      INSERT INTO organization_governance_claims
        (id, organization_id, claimant_user_id, claim_type, evidence_reference)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, organizationId, req.user.id, claimType, evidence);

    return res.status(201).json({
      message: "Revendication déposée pour examen.",
      claim_id: id,
      status: "pending"
    });
  } catch (error) {
    console.error("Dépôt de revendication :", error);
    return res.status(500).json({ error: "Impossible de déposer la revendication." });
  }
});

// Revendications de l'utilisateur connecté.
router.get("/claims/mine", (req, res) => {
  try {
    const claims = db.prepare(`
      SELECT c.*, o.name AS organization_name,
             verifier.full_name AS verifier_name
      FROM organization_governance_claims c
      JOIN organizations o ON o.id = c.organization_id
      LEFT JOIN users verifier ON verifier.id = c.verified_by
      WHERE c.claimant_user_id = ?
      ORDER BY c.created_at DESC
    `).all(req.user.id);

    return res.json({ total: claims.length, claims });
  } catch (error) {
    console.error("Consultation des revendications :", error);
    return res.status(500).json({ error: "Impossible de charger les revendications." });
  }
});

// Liste des revendications en attente pour les réviseurs autorisés.
router.get("/claims/pending", (req, res) => {
  const authority = reviewerAuthority(req, res);
  if (!authority) return;

  try {
    const claims = db.prepare(`
      SELECT c.*, o.name AS organization_name,
             u.full_name AS claimant_name
      FROM organization_governance_claims c
      JOIN organizations o ON o.id = c.organization_id
      JOIN users u ON u.id = c.claimant_user_id
      WHERE c.status = 'pending'
        AND c.claimant_user_id <> ?
      ORDER BY c.created_at ASC
    `).all(req.user.id);

    return res.json({ total: claims.length, claims });
  } catch (error) {
    console.error("Liste des revendications à examiner :", error);
    return res.status(500).json({ error: "Impossible de charger les dossiers à examiner." });
  }
});

// Vérifier ou rejeter une revendication. Le réviseur ne peut pas examiner son propre dossier.
router.post("/claims/:id/review", (req, res) => {
  const authority = reviewerAuthority(req, res);
  if (!authority) return;

  const decision = req.body?.decision;
  const reason = String(req.body?.reason || "").trim();

  if (!["verified", "rejected"].includes(decision) || !reason) {
    return res.status(400).json({ error: "Décision verified/rejected et motif obligatoire." });
  }

  let transaction = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    const claim = db.prepare(`
      SELECT * FROM organization_governance_claims
      WHERE id = ? AND status = 'pending'
    `).get(req.params.id);

    if (!claim) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Revendication en attente introuvable." });
    }

    if (claim.claimant_user_id === req.user.id) {
      db.exec("ROLLBACK");
      return res.status(403).json({ error: "Vous ne pouvez pas examiner votre propre revendication." });
    }

    const now = new Date().toISOString();
    const result = decision === "verified"
      ? db.prepare(`
          UPDATE organization_governance_claims
          SET status = 'verified', verified_by = ?, verified_at = ?
          WHERE id = ? AND status = 'pending'
        `).run(req.user.id, now, claim.id)
      : db.prepare(`
          UPDATE organization_governance_claims
          SET status = 'rejected'
          WHERE id = ? AND status = 'pending'
        `).run(claim.id);

    if (result.changes !== 1) {
      throw new Error("La revendication a changé d'état.");
    }

    recordPlatformEvent(
      authority.id,
      req.user.id,
      decision === "verified" ? "governance_claim_verified" : "governance_claim_rejected",
      reason
    );

    db.exec("COMMIT");
    transaction = false;
    return res.json({ message: "Examen enregistré.", claim_id: claim.id, status: decision });
  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Examen de revendication :", error);
    return res.status(500).json({ error: "Impossible d'enregistrer l'examen." });
  }
});

// Mandats actifs de l'utilisateur connecté.
router.get("/mandates/mine", (req, res) => {
  try {
    const mandates = db.prepare(`
      SELECT m.*, o.name AS organization_name,
             c.claim_type, c.status AS claim_status
      FROM organization_mandates m
      JOIN organizations o ON o.id = m.organization_id
      LEFT JOIN organization_governance_claims c ON c.id = m.governance_claim_id
      WHERE m.representative_user_id = ?
      ORDER BY m.created_at DESC
    `).all(req.user.id);

    return res.json({ total: mandates.length, mandates });
  } catch (error) {
    console.error("Consultation des mandats :", error);
    return res.status(500).json({ error: "Impossible de charger les mandats." });
  }
});

// Le titulaire d'une revendication vérifiée peut enregistrer ses propres portées de mandat.
router.post("/mandates", (req, res) => {
  return res.status(403).json({
    error: "Émission suspendue : une autorisation organisationnelle explicite et vérifiable est nécessaire."
  });
});

// Révocation par le titulaire du mandat.
router.post("/mandates/:id/revoke", (req, res) => {
  const reason = String(req.body?.reason || "").trim();
  if (!reason) {
    return res.status(400).json({ error: "Le motif de révocation est obligatoire." });
  }

  let transaction = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    const mandate = db.prepare(`
      SELECT * FROM organization_mandates
      WHERE id = ? AND representative_user_id = ? AND revoked_at IS NULL
    `).get(req.params.id, req.user.id);

    if (!mandate) {
      db.exec("ROLLBACK");
      return res.status(404).json({ error: "Mandat actif introuvable." });
    }

    const result = db.prepare(`
      UPDATE organization_mandates
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE id = ? AND representative_user_id = ? AND revoked_at IS NULL
    `).run(mandate.id, req.user.id);

    if (result.changes !== 1) {
      throw new Error("Le mandat a changé d'état.");
    }

    recordMandateEvent(mandate.id, req.user.id, "mandate_revoked", reason);

    db.exec("COMMIT");
    transaction = false;
    return res.json({ message: "Mandat révoqué." });
  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Révocation de mandat :", error);
    return res.status(500).json({ error: "Impossible de révoquer le mandat." });
  }
});

export default router;
