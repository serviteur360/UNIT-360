import express from "express";
import { randomUUID, createHash } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

router.use(authenticate);

const TYPES = ["organizational", "productive", "economic"];

function activeMembership(userId, organizationId) {
  return db.prepare(`
    SELECT id, user_id, organization_id, role
    FROM memberships
    WHERE user_id = ?
      AND organization_id = ?
      AND status = 'active'
  `).get(userId, organizationId);
}

function acceptedParticipant(cooperationId, organizationId) {
  return db.prepare(`
    SELECT id
    FROM cooperation_organizations
    WHERE cooperation_id = ?
      AND organization_id = ?
      AND participation_status = 'accepted'
  `).get(cooperationId, organizationId);
}

function canAccessCooperation(userId, cooperationId) {
  return db.prepare(`
    SELECT c.id
    FROM cooperations c
    JOIN cooperation_organizations o
      ON o.cooperation_id = c.id
     AND o.participation_status = 'accepted'
    JOIN memberships m
      ON m.organization_id = o.organization_id
     AND m.user_id = ?
     AND m.status = 'active'
    WHERE c.id = ?
    LIMIT 1
  `).get(userId, cooperationId);
}

function audit({
  cooperationId,
  organizationId = null,
  actorId,
  action,
  entityType,
  entityId,
  details = {}
}) {
  db.prepare(`
    INSERT INTO cooperation_audit_log (
      id, cooperation_id, organization_id, actor_id,
      action, entity_type, entity_id, details_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    cooperationId,
    organizationId,
    actorId,
    action,
    entityType,
    entityId,
    JSON.stringify(details)
  );
}

function event(cooperationId, actorId, eventType, details = {}) {
  db.prepare(`
    INSERT INTO cooperation_events (
      id, cooperation_id, actor_id, event_type, details_json
    )
    VALUES (?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    cooperationId,
    actorId,
    eventType,
    JSON.stringify(details)
  );
}

function transaction(work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw error;
  }
}

function handleError(res, error, context) {
  console.error(`[COOPÉRER] ${context}:`, error);

  const message = String(error?.message || "");

  if (
    message.includes("UNIQUE constraint failed") ||
    message.includes("already participates") ||
    message.includes("ALREADY_PARTICIPATES") ||
    message.includes("INVITATION_ALREADY_CLOSED") ||
    message.includes("INVALID_")
  ) {
    return res.status(409).json({
      error: "Cette opération est incompatible avec l'état actuel du dossier."
    });
  }

  if (
    message.includes("FOREIGN KEY constraint failed") ||
    message.includes("REQUIRES_") ||
    message.includes("NOT_AUTHORIZED") ||
    message.includes("MANDATE") ||
    message.includes("MEMBERSHIP")
  ) {
    return res.status(403).json({
      error: "Les conditions de participation ou d'autorisation ne sont pas réunies."
    });
  }

  return res.status(500).json({
    error: "Une erreur empêche de traiter cette opération."
  });
}

/* LISTE DES COOPÉRATIONS ACCESSIBLES */
router.get("/mine", (req, res) => {
  try {
    const cooperations = db.prepare(`
      SELECT DISTINCT
        c.id,
        c.title,
        c.description,
        c.cooperation_type,
        c.status,
        c.initiator_user_id,
        c.initiator_organization_id,
        c.created_at
      FROM cooperations c
      JOIN cooperation_organizations o
        ON o.cooperation_id = c.id
       AND o.participation_status = 'accepted'
      JOIN memberships m
        ON m.organization_id = o.organization_id
       AND m.user_id = ?
       AND m.status = 'active'
      ORDER BY c.created_at DESC
    `).all(req.user.id);

    return res.json({
      total: cooperations.length,
      cooperations
    });
  } catch (error) {
    return handleError(res, error, "liste des coopérations");
  }
});

/* INVITATIONS REÇUES PAR LES MEMBRES DES ORGANISATIONS */
router.get("/invitations/mine", (req, res) => {
  try {
    const invitations = db.prepare(`
      SELECT
        i.id,
        i.cooperation_id,
        i.organization_id,
        o.name AS organization_name,
        c.title AS cooperation_title,
        i.status,
        i.expires_at,
        i.created_at,
        u.full_name AS invited_by_name
      FROM cooperation_invitations i
      JOIN organizations o ON o.id = i.organization_id
      JOIN cooperations c ON c.id = i.cooperation_id
      JOIN users u ON u.id = i.invited_by
      JOIN memberships m
        ON m.organization_id = i.organization_id
       AND m.user_id = ?
       AND m.status = 'active'
      WHERE i.status = 'pending'
      ORDER BY i.created_at DESC
    `).all(req.user.id);

    return res.json({
      total: invitations.length,
      invitations
    });
  } catch (error) {
    return handleError(res, error, "invitations reçues");
  }
});

/* INITIER UNE COOPÉRATION : TOUT MEMBRE ACTIF PEUT PROPOSER */
router.post("/", (req, res) => {
  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const organizationId = String(req.body.organizationId || "").trim();
  const cooperationType = String(req.body.cooperationType || "");

  if (!organizationId || !title || title.length > 180) {
    return res.status(400).json({
      error: "Organisation et titre requis. Le titre est limité à 180 caractères."
    });
  }

  if (description.length > 5000) {
    return res.status(400).json({
      error: "La description dépasse la limite de 5 000 caractères."
    });
  }

  if (!TYPES.includes(cooperationType)) {
    return res.status(400).json({
      error: "Type de coopération invalide."
    });
  }

  if (!activeMembership(req.user.id, organizationId)) {
    return res.status(403).json({
      error: "Une adhésion active est nécessaire pour initier cette proposition."
    });
  }

  try {
    const id = randomUUID();

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperations (
          id, title, description, cooperation_type,
          initiator_user_id, initiator_organization_id
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        title,
        description || null,
        cooperationType,
        req.user.id,
        organizationId
      );

      audit({
        cooperationId: id,
        organizationId,
        actorId: req.user.id,
        action: "COOPERATION_CREATED",
        entityType: "cooperation",
        entityId: id,
        details: { title, cooperationType }
      });

      event(id, req.user.id, "COOPERATION_CREATED", {
        organizationId,
        title
      });
    });

    return res.status(201).json({
      message: "Proposition de coopération créée.",
      cooperationId: id
    });
  } catch (error) {
    return handleError(res, error, "création");
  }
});

/* DÉTAIL D'UNE COOPÉRATION */
router.get("/:id", (req, res) => {
  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    const cooperation = db.prepare(`
      SELECT
        c.*,
        u.full_name AS initiator_name,
        o.name AS initiator_organization_name
      FROM cooperations c
      JOIN users u ON u.id = c.initiator_user_id
      JOIN organizations o ON o.id = c.initiator_organization_id
      WHERE c.id = ?
    `).get(req.params.id);

    const participants = db.prepare(`
      SELECT
        o.organization_id,
        org.name AS organization_name,
        o.participation_status,
        o.accepted_at
      FROM cooperation_organizations o
      JOIN organizations org ON org.id = o.organization_id
      WHERE o.cooperation_id = ?
      ORDER BY org.name
    `).all(req.params.id);

    return res.json({ cooperation, participants });
  } catch (error) {
    return handleError(res, error, "consultation");
  }
});

/* ORGANISATIONS DISPONIBLES POUR UNE INVITATION */
router.get("/:id/organizations/available", (req, res) => {
  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    const organizations = db.prepare(`
      SELECT org.id, org.name, org.organization_type
      FROM organizations org
      WHERE NOT EXISTS (
        SELECT 1
        FROM cooperation_organizations participant
        WHERE participant.cooperation_id = ?
          AND participant.organization_id = org.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM cooperation_invitations invitation
        WHERE invitation.cooperation_id = ?
          AND invitation.organization_id = org.id
          AND invitation.status = 'pending'
          AND (
            invitation.expires_at IS NULL
            OR invitation.expires_at > CURRENT_TIMESTAMP
          )
      )
      ORDER BY org.name COLLATE NOCASE
    `).all(req.params.id, req.params.id);

    return res.json({
      total: organizations.length,
      organizations
    });
  } catch (error) {
    return handleError(res, error, "organisations disponibles");
  }
});

/* PASSER DE PROPOSÉE À EN NÉGOCIATION */
router.post("/:id/start", (req, res) => {
  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    transaction(() => {
      const result = db.prepare(`
        UPDATE cooperations
        SET status = 'negotiating'
        WHERE id = ? AND status = 'proposed'
      `).run(req.params.id);

      if (result.changes !== 1) {
        throw new Error("INVALID_COOPERATION_STATUS");
      }

      audit({
        cooperationId: req.params.id,
        actorId: req.user.id,
        action: "COOPERATION_NEGOTIATION_STARTED",
        entityType: "cooperation",
        entityId: req.params.id
      });

      event(req.params.id, req.user.id, "NEGOTIATION_STARTED");
    });

    return res.json({ message: "La coopération est passée en négociation." });
  } catch (error) {
    return handleError(res, error, "démarrage négociation");
  }
});

/* INVITER UNE ORGANISATION À PARTICIPER */
/* HISTORIQUE DES INVITATIONS ENVOYÉES POUR UNE COOPÉRATION */
router.get("/:id/invitations", (req, res) => {
  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    const invitations = db.prepare(`
      SELECT
        i.id,
        i.organization_id,
        o.name AS organization_name,
        i.status,
        i.created_at,
        i.expires_at,
        i.responded_at,
        u.full_name AS invited_by_name
      FROM cooperation_invitations i
      JOIN organizations o ON o.id = i.organization_id
      JOIN users u ON u.id = i.invited_by
      WHERE i.cooperation_id = ?
      ORDER BY i.created_at DESC
    `).all(req.params.id);

    return res.json({
      total: invitations.length,
      invitations
    });
  } catch (error) {
    return handleError(res, error, "historique des invitations");
  }
});

router.post("/:id/invitations", (req, res) => {
  const organizationId = String(req.body.organizationId || "").trim();

  if (!organizationId) {
    return res.status(400).json({
      error: "Organisation invitée requise."
    });
  }

  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    if (acceptedParticipant(req.params.id, organizationId)) {
      return res.status(409).json({
        error: "Cette organisation participe déjà à la coopération."
      });
    }

    const pendingInvitation = db.prepare(`
      SELECT id
      FROM cooperation_invitations
      WHERE cooperation_id = ?
        AND organization_id = ?
        AND status = 'pending'
        AND (
          expires_at IS NULL
          OR expires_at > CURRENT_TIMESTAMP
        )
      LIMIT 1
    `).get(req.params.id, organizationId);

    if (pendingInvitation) {
      return res.status(409).json({
        error: "Une invitation est déjà en attente pour cette organisation."
      });
    }

    const organization = db.prepare(`
      SELECT id FROM organizations WHERE id = ?
    `).get(organizationId);

    if (!organization) {
      return res.status(404).json({
        error: "Organisation invitée introuvable."
      });
    }

    const invitationId = randomUUID();

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperation_invitations (
          id, cooperation_id, organization_id,
          invited_by, expires_at
        )
        VALUES (
          ?, ?, ?, ?,
          datetime(CURRENT_TIMESTAMP, '+30 days')
        )
      `).run(
        invitationId,
        req.params.id,
        organizationId,
        req.user.id
      );

      audit({
        cooperationId: req.params.id,
        organizationId,
        actorId: req.user.id,
        action: "COOPERATION_INVITATION_CREATED",
        entityType: "invitation",
        entityId: invitationId
      });

      event(req.params.id, req.user.id, "ORGANIZATION_INVITED", {
        organizationId,
        invitationId
      });
    });

    return res.status(201).json({
      message: "Invitation de participation envoyée.",
      invitationId
    });
  } catch (error) {
    return handleError(res, error, "création invitation");
  }
});

/* EXPRESSION D'INTÉRÊT : NON CONTRAIGNANTE POUR L'ORGANISATION */
router.post("/invitations/:id/interest", (req, res) => {
  const expression = req.body.expression;

  if (!["interested", "not_interested"].includes(expression)) {
    return res.status(400).json({
      error: "Expression attendue : interested ou not_interested."
    });
  }

  try {
    const invitation = db.prepare(`
      SELECT *
      FROM cooperation_invitations
      WHERE id = ?
        AND status = 'pending'
        AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
    `).get(req.params.id);

    if (!invitation) {
      return res.status(404).json({
        error: "Invitation introuvable, expirée ou déjà traitée."
      });
    }

    if (!activeMembership(req.user.id, invitation.organization_id)) {
      return res.status(403).json({
        error: "Seul un membre actif de l'organisation invitée peut exprimer son intérêt."
      });
    }

    const existing = db.prepare(`
      SELECT id
      FROM cooperation_invitation_interests
      WHERE invitation_id = ? AND user_id = ?
    `).get(invitation.id, req.user.id);

    if (existing) {
      return res.status(409).json({
        error: "Vous avez déjà exprimé votre position sur cette invitation."
      });
    }

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperation_invitation_interests
          (invitation_id, user_id, expression)
        VALUES (?, ?, ?)
      `).run(invitation.id, req.user.id, expression);

      audit({
        cooperationId: invitation.cooperation_id,
        organizationId: invitation.organization_id,
        actorId: req.user.id,
        action: "COOPERATION_INVITATION_INTEREST_EXPRESSED",
        entityType: "invitation",
        entityId: invitation.id
      });

      event(
        invitation.cooperation_id,
        req.user.id,
        "INVITATION_INTEREST_EXPRESSED",
        {
          organizationId: invitation.organization_id,
          expression
        }
      );
    });

    return res.status(201).json({
      message: "Votre expression personnelle a été enregistrée. Elle ne vaut pas acceptation officielle de l'organisation."
    });
  } catch (error) {
    return handleError(res, error, "expression intérêt invitation");
  }
});

/* DÉCISION OFFICIELLE : MANDAT VÉRIFIÉ accept_participation OBLIGATOIRE */
router.post("/invitations/:id/official-response", (req, res) => {
  const { decision, mandateId } = req.body;

  if (!["accept", "reject"].includes(decision) || !mandateId) {
    return res.status(400).json({
      error: "Décision accept/reject et identifiant du mandat obligatoires."
    });
  }

  try {
    const invitation = db.prepare(`
      SELECT *
      FROM cooperation_invitations
      WHERE id = ? AND status = 'pending'
        AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
    `).get(req.params.id);

    if (!invitation) {
      return res.status(404).json({
        error: "Invitation introuvable, expirée ou déjà traitée."
      });
    }

    if (!activeMembership(req.user.id, invitation.organization_id)) {
      return res.status(403).json({
        error: "Vous devez être membre actif de l'organisation invitée."
      });
    }

    const mandate = db.prepare(`
      SELECT m.id
      FROM organization_mandates m
      JOIN organization_governance_claims g
        ON g.id = m.governance_claim_id
       AND g.organization_id = m.organization_id
       AND g.claimant_user_id = m.representative_user_id
      JOIN users verifier
        ON verifier.id = g.verified_by
       AND verifier.status = 'active'
      JOIN users representative
        ON representative.id = m.representative_user_id
       AND representative.status = 'active'
      WHERE m.id = ?
        AND m.organization_id = ?
        AND m.representative_user_id = ?
        AND m.scope = 'accept_participation'
        AND m.revoked_at IS NULL
        AND m.starts_at <= CURRENT_TIMESTAMP
        AND (m.ends_at IS NULL OR m.ends_at > CURRENT_TIMESTAMP)
        AND g.status = 'verified'
        AND g.verified_at IS NOT NULL
        AND g.evidence_reference IS NOT NULL
        AND TRIM(g.evidence_reference) <> ''
    `).get(mandateId, invitation.organization_id, req.user.id);

    if (!mandate) {
      return res.status(403).json({
        error: "Mandat de représentation vérifié et valide avec portée accept_participation requis."
      });
    }

    transaction(() => {
      const result = db.prepare(`
        UPDATE cooperation_invitations
        SET status = ?,
            responded_by = ?,
            responded_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `).run(
        decision === "accept" ? "accepted" : "rejected",
        req.user.id,
        invitation.id
      );

      if (result.changes !== 1) {
        throw new Error("INVITATION_ALREADY_CLOSED");
      }

      audit({
        cooperationId: invitation.cooperation_id,
        organizationId: invitation.organization_id,
        actorId: req.user.id,
        action: decision === "accept"
          ? "COOPERATION_INVITATION_ACCEPTED"
          : "COOPERATION_INVITATION_REJECTED",
        entityType: "invitation",
        entityId: invitation.id
      });

      event(
        invitation.cooperation_id,
        req.user.id,
        decision === "accept"
          ? "ORGANIZATION_ACCEPTED"
          : "ORGANIZATION_DECLINED",
        { organizationId: invitation.organization_id }
      );
    });

    return res.json({
      message: decision === "accept"
        ? "Participation officielle de l'organisation acceptée."
        : "Invitation officiellement refusée."
    });
  } catch (error) {
    return handleError(res, error, "décision officielle invitation");
  }
});

/* ENGAGEMENTS : VISIBLES AUX MEMBRES DES ORGANISATIONS PARTICIPANTES */
router.get("/:id/commitments", (req, res) => {
  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    const commitments = db.prepare(`
      SELECT
        c.id,
        c.cooperation_id,
        c.organization_id,
        o.name AS organization_name,
        c.description,
        c.commitment_type,
        c.status,
        c.submitted_by,
        u.full_name AS submitted_by_name,
        c.validated_by,
        c.validated_at,
        c.evidence_reference,
        c.created_at
      FROM cooperation_commitments c
      JOIN organizations o ON o.id = c.organization_id
      JOIN users u ON u.id = c.submitted_by
      WHERE c.cooperation_id = ?
      ORDER BY c.created_at DESC
    `).all(req.params.id);

    return res.json({
      total: commitments.length,
      commitments
    });
  } catch (error) {
    return handleError(res, error, "liste engagements");
  }
});

/* DÉCLARER ET SOUMETTRE UN ENGAGEMENT DE SON ORGANISATION */
router.post("/:id/commitments", (req, res) => {
  const organizationId = String(req.body.organizationId || "").trim();
  const description = String(req.body.description || "").trim();
  const commitmentType = String(req.body.commitmentType || "").trim();
  const evidenceReference = String(req.body.evidenceReference || "").trim();

  if (
    !organizationId ||
    !description ||
    description.length > 3000 ||
    !commitmentType ||
    commitmentType.length > 80 ||
    evidenceReference.length > 1000
  ) {
    return res.status(400).json({
      error: "Organisation, description et type requis. Vérifiez les limites de longueur."
    });
  }

  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    if (!acceptedParticipant(req.params.id, organizationId)) {
      return res.status(403).json({
        error: "Votre organisation ne participe pas activement à cette coopération."
      });
    }

    if (!activeMembership(req.user.id, organizationId)) {
      return res.status(403).json({
        error: "Vous devez être membre actif de l'organisation déclarante."
      });
    }

    const commitmentId = randomUUID();

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperation_commitments (
          id, cooperation_id, organization_id,
          description, commitment_type, status,
          submitted_by, evidence_reference
        )
        VALUES (?, ?, ?, ?, ?, 'declared', ?, ?)
      `).run(
        commitmentId,
        req.params.id,
        organizationId,
        description,
        commitmentType,
        req.user.id,
        evidenceReference || null
      );

      const result = db.prepare(`
        UPDATE cooperation_commitments
        SET status = 'submitted'
        WHERE id = ? AND status = 'declared'
      `).run(commitmentId);

      if (result.changes !== 1) {
        throw new Error("INVALID_COMMITMENT_STATUS");
      }

      audit({
        cooperationId: req.params.id,
        organizationId,
        actorId: req.user.id,
        action: "COMMITMENT_SUBMITTED",
        entityType: "commitment",
        entityId: commitmentId,
        details: { commitmentType }
      });

      event(req.params.id, req.user.id, "COMMITMENT_SUBMITTED", {
        organizationId,
        commitmentId
      });
    });

    return res.status(201).json({
      message: "Engagement soumis. Il reste à le faire valider par un représentant habilité.",
      commitmentId
    });
  } catch (error) {
    return handleError(res, error, "soumission engagement");
  }
});

/* VALIDATION D'UN ENGAGEMENT PAR MANDAT EXPLICITE */
router.post("/:id/commitments/:commitmentId/validate", (req, res) => {
  const mandateId = String(req.body.mandateId || "").trim();

  if (!mandateId) {
    return res.status(400).json({
      error: "Identifiant du mandat requis."
    });
  }

  try {
    if (!canAccessCooperation(req.user.id, req.params.id)) {
      return res.status(404).json({
        error: "Coopération introuvable ou non accessible."
      });
    }

    const commitment = db.prepare(`
      SELECT id, cooperation_id, organization_id, status
      FROM cooperation_commitments
      WHERE id = ? AND cooperation_id = ?
    `).get(req.params.commitmentId, req.params.id);

    if (!commitment) {
      return res.status(404).json({
        error: "Engagement introuvable."
      });
    }

    if (commitment.status !== "submitted") {
      return res.status(409).json({
        error: "Seul un engagement soumis peut être validé."
      });
    }

    const mandate = db.prepare(`
      SELECT m.id
      FROM organization_mandates m
      JOIN organization_governance_claims g
        ON g.id = m.governance_claim_id
       AND g.organization_id = m.organization_id
       AND g.claimant_user_id = m.representative_user_id
      JOIN memberships ms
        ON ms.user_id = m.representative_user_id
       AND ms.organization_id = m.organization_id
       AND ms.status = 'active'
      JOIN users representative
        ON representative.id = m.representative_user_id
       AND representative.status = 'active'
      JOIN users verifier
        ON verifier.id = g.verified_by
       AND verifier.status = 'active'
      WHERE m.id = ?
        AND m.organization_id = ?
        AND m.representative_user_id = ?
        AND m.scope = 'validate_commitment'
        AND m.revoked_at IS NULL
        AND datetime(m.starts_at) <= CURRENT_TIMESTAMP
        AND (m.ends_at IS NULL OR datetime(m.ends_at) > CURRENT_TIMESTAMP)
        AND g.status = 'verified'
        AND g.verified_at IS NOT NULL
        AND g.evidence_reference IS NOT NULL
        AND length(trim(g.evidence_reference)) > 0
    `).get(mandateId, commitment.organization_id, req.user.id);

    if (!mandate) {
      return res.status(403).json({
        error: "Aucun mandat actif correspondant à votre identité et au périmètre de validation."
      });
    }

    transaction(() => {
      const result = db.prepare(`
        UPDATE cooperation_commitments
        SET status = 'validated',
            validated_by = ?,
            validated_at = CURRENT_TIMESTAMP,
            validated_mandate_id = ?
        WHERE id = ?
          AND cooperation_id = ?
          AND status = 'submitted'
      `).run(
        req.user.id,
        mandateId,
        commitment.id,
        req.params.id
      );

      if (result.changes !== 1) {
        throw new Error("INVALID_COMMITMENT_STATUS");
      }

      audit({
        cooperationId: req.params.id,
        organizationId: commitment.organization_id,
        actorId: req.user.id,
        action: "COMMITMENT_VALIDATED",
        entityType: "commitment",
        entityId: commitment.id,
        details: { mandateId }
      });

      event(req.params.id, req.user.id, "COMMITMENT_VALIDATED", {
        organizationId: commitment.organization_id,
        commitmentId: commitment.id,
        mandateId
      });
    });

    return res.json({
      message: "Engagement validé par un représentant disposant d'un mandat actif."
    });
  } catch (error) {
    return handleError(res, error, "validation engagement");
  }
});



/* COOPERATION_AGREEMENTS_V1
 * Versions immuables après soumission.
 * Une approbation par organisation et par version.
 * Les déclencheurs SQLite restent l'autorité finale.
 */

function agreementHash(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function agreementAccess(req, res) {
  if (!canAccessCooperation(req.user.id, req.params.id)) {
    res.status(404).json({
      error: "Coopération introuvable ou non accessible."
    });
    return false;
  }
  return true;
}

/* LISTE DES VERSIONS */
router.get("/:id/agreements", (req, res) => {
  try {
    if (!agreementAccess(req, res)) return;

    const agreements = db.prepare(`
      SELECT
        a.id,
        a.cooperation_id,
        a.version_number,
        a.status,
        a.content_hash,
        a.created_by,
        a.submitted_at,
        a.activated_at,
        a.created_at,
        (SELECT COUNT(*)
         FROM cooperation_agreement_participants p
         WHERE p.agreement_version_id = a.id) AS participant_count,
        (SELECT COUNT(*)
         FROM cooperation_approvals x
         WHERE x.agreement_version_id = a.id
           AND x.decision = 'approved'
           AND x.content_hash = a.content_hash) AS approval_count
      FROM cooperation_agreement_versions a
      WHERE a.cooperation_id = ?
      ORDER BY a.version_number DESC
    `).all(req.params.id);

    return res.json({ agreements });
  } catch (error) {
    return handleError(res, error, "liste des accords");
  }
});

/* CRÉER UNE NOUVELLE VERSION */
router.post("/:id/agreements", (req, res) => {
  const agreementText = String(req.body.agreementText || "").trim();

  if (!agreementText || agreementText.length > 30000) {
    return res.status(400).json({
      error: "Le texte de l'accord est obligatoire et limité à 30 000 caractères."
    });
  }

  try {
    if (!agreementAccess(req, res)) return;

    const cooperation = db.prepare(`
      SELECT id, status
      FROM cooperations
      WHERE id = ?
    `).get(req.params.id);

    if (!cooperation ||
        !["negotiating", "agreement_pending"].includes(cooperation.status)) {
      throw new Error("INVALID_AGREEMENT_COOPERATION_STATUS");
    }

    const participants = db.prepare(`
      SELECT id, organization_id
      FROM cooperation_organizations
      WHERE cooperation_id = ?
        AND participation_status = 'accepted'
      ORDER BY organization_id
    `).all(req.params.id);

    if (participants.length < 2) {
      throw new Error("INVALID_AGREEMENT_REQUIRES_TWO_ORGANIZATIONS");
    }

    const openVersion = db.prepare(`
      SELECT id
      FROM cooperation_agreement_versions
      WHERE cooperation_id = ?
        AND status IN ('draft', 'pending_approval', 'approved', 'active')
      LIMIT 1
    `).get(req.params.id);

    if (openVersion) {
      throw new Error("INVALID_AGREEMENT_VERSION_ALREADY_OPEN");
    }

    const versionNumber = db.prepare(`
      SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version
      FROM cooperation_agreement_versions
      WHERE cooperation_id = ?
    `).get(req.params.id).next_version;

    const agreementId = randomUUID();
    const hash = agreementHash(agreementText);

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperation_agreement_versions (
          id, cooperation_id, version_number, status,
          agreement_text, content_hash, created_by
        )
        VALUES (?, ?, ?, 'draft', ?, ?, ?)
      `).run(
        agreementId,
        req.params.id,
        versionNumber,
        agreementText,
        hash,
        req.user.id
      );

      const insertParticipant = db.prepare(`
        INSERT INTO cooperation_agreement_participants (
          id, agreement_version_id, cooperation_id,
          organization_id, cooperation_organization_id
        )
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const participant of participants) {
        insertParticipant.run(
          randomUUID(),
          agreementId,
          req.params.id,
          participant.organization_id,
          participant.id
        );
      }

      audit({
        cooperationId: req.params.id,
        actorId: req.user.id,
        action: "AGREEMENT_DRAFT_CREATED",
        entityType: "agreement",
        entityId: agreementId,
        details: { versionNumber, hash, participantCount: participants.length }
      });

      event(req.params.id, req.user.id, "AGREEMENT_DRAFT_CREATED", {
        agreementId, versionNumber, hash
      });
    });

    return res.status(201).json({
      message: "Brouillon d'accord créé.",
      agreementId,
      versionNumber,
      contentHash: hash
    });
  } catch (error) {
    return handleError(res, error, "création brouillon accord");
  }
});

/* CONSULTER UNE VERSION */
router.get("/:id/agreements/:agreementId", (req, res) => {
  try {
    if (!agreementAccess(req, res)) return;

    const agreement = db.prepare(`
      SELECT *
      FROM cooperation_agreement_versions
      WHERE id = ? AND cooperation_id = ?
    `).get(req.params.agreementId, req.params.id);

    if (!agreement) {
      return res.status(404).json({ error: "Version d'accord introuvable." });
    }

    const participants = db.prepare(`
      SELECT
        p.organization_id,
        o.name AS organization_name
      FROM cooperation_agreement_participants p
      JOIN organizations o ON o.id = p.organization_id
      WHERE p.agreement_version_id = ?
      ORDER BY o.name
    `).all(agreement.id);

    const approvals = db.prepare(`
      SELECT
        organization_id,
        decision,
        approved_at
      FROM cooperation_approvals
      WHERE agreement_version_id = ?
      ORDER BY approved_at
    `).all(agreement.id);

    return res.json({ agreement, participants, approvals });
  } catch (error) {
    return handleError(res, error, "consultation accord");
  }
});

/* MODIFIER UN BROUILLON : SEUL SON AUTEUR */
router.put("/:id/agreements/:agreementId", (req, res) => {
  const agreementText = String(req.body.agreementText || "").trim();

  if (!agreementText || agreementText.length > 30000) {
    return res.status(400).json({
      error: "Le texte est obligatoire et limité à 30 000 caractères."
    });
  }

  try {
    if (!agreementAccess(req, res)) return;

    const agreement = db.prepare(`
      SELECT id, status, created_by
      FROM cooperation_agreement_versions
      WHERE id = ? AND cooperation_id = ?
    `).get(req.params.agreementId, req.params.id);

    if (!agreement || agreement.status !== "draft" ||
        agreement.created_by !== req.user.id) {
      throw new Error("INVALID_AGREEMENT_DRAFT_PERMISSION");
    }

    const hash = agreementHash(agreementText);

    transaction(() => {
      db.prepare(`
        UPDATE cooperation_agreement_versions
        SET agreement_text = ?, content_hash = ?
        WHERE id = ? AND status = 'draft'
      `).run(agreementText, hash, agreement.id);

      audit({
        cooperationId: req.params.id,
        actorId: req.user.id,
        action: "AGREEMENT_DRAFT_UPDATED",
        entityType: "agreement",
        entityId: agreement.id,
        details: { hash }
      });

      event(req.params.id, req.user.id, "AGREEMENT_DRAFT_UPDATED", {
        agreementId: agreement.id, hash
      });
    });

    return res.json({
      message: "Brouillon modifié.",
      contentHash: hash
    });
  } catch (error) {
    return handleError(res, error, "modification brouillon accord");
  }
});

/* SOUMETTRE LA VERSION À TOUTES LES ORGANISATIONS */
router.post("/:id/agreements/:agreementId/submit", (req, res) => {
  try {
    if (!agreementAccess(req, res)) return;

    const cooperation = db.prepare(`
      SELECT status FROM cooperations WHERE id = ?
    `).get(req.params.id);

    const agreement = db.prepare(`
      SELECT *
      FROM cooperation_agreement_versions
      WHERE id = ? AND cooperation_id = ?
    `).get(req.params.agreementId, req.params.id);

    if (!agreement || agreement.status !== "draft") {
      throw new Error("INVALID_AGREEMENT_DRAFT_STATUS");
    }

    if (!["negotiating", "agreement_pending"].includes(cooperation?.status)) {
      throw new Error("INVALID_AGREEMENT_COOPERATION_STATUS");
    }

    transaction(() => {
      const participants = db.prepare(`
        SELECT id, organization_id
        FROM cooperation_organizations
        WHERE cooperation_id = ?
          AND participation_status = 'accepted'
      `).all(req.params.id);

      const insertParticipant = db.prepare(`
        INSERT INTO cooperation_agreement_participants (
          id, agreement_version_id, cooperation_id,
          organization_id, cooperation_organization_id
        )
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(agreement_version_id, organization_id) DO NOTHING
      `);

      for (const participant of participants) {
        insertParticipant.run(
          randomUUID(),
          agreement.id,
          req.params.id,
          participant.organization_id,
          participant.id
        );
      }

      const result = db.prepare(`
        UPDATE cooperation_agreement_versions
        SET status = 'pending_approval',
            submitted_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'draft'
      `).run(agreement.id);

      if (result.changes !== 1) {
        throw new Error("INVALID_AGREEMENT_SUBMISSION");
      }

      if (cooperation.status === "negotiating") {
        const transition = db.prepare(`
          UPDATE cooperations
          SET status = 'agreement_pending'
          WHERE id = ? AND status = 'negotiating'
        `).run(req.params.id);

        if (transition.changes !== 1) {
          throw new Error("INVALID_COOPERATION_AGREEMENT_TRANSITION");
        }
      }

      audit({
        cooperationId: req.params.id,
        actorId: req.user.id,
        action: "AGREEMENT_SUBMITTED",
        entityType: "agreement",
        entityId: agreement.id,
        details: {
          versionNumber: agreement.version_number,
          hash: agreement.content_hash
        }
      });

      event(req.params.id, req.user.id, "AGREEMENT_SUBMITTED", {
        agreementId: agreement.id,
        versionNumber: agreement.version_number,
        hash: agreement.content_hash
      });
    });

    return res.json({
      message: "Accord soumis aux organisations participantes pour approbation."
    });
  } catch (error) {
    return handleError(res, error, "soumission accord");
  }
});

/* APPROUVER OU REJETER AVEC UN MANDAT VÉRIFIABLE */
router.post("/:id/agreements/:agreementId/approvals", (req, res) => {
  const mandateId = String(req.body.mandateId || "").trim();
  const decision = String(req.body.decision || "");

  if (!mandateId || !["approved", "rejected"].includes(decision)) {
    return res.status(400).json({
      error: "Mandat requis et décision approved ou rejected attendue."
    });
  }

  try {
    if (!agreementAccess(req, res)) return;

    const agreement = db.prepare(`
      SELECT *
      FROM cooperation_agreement_versions
      WHERE id = ? AND cooperation_id = ?
        AND status = 'pending_approval'
    `).get(req.params.agreementId, req.params.id);

    if (!agreement) {
      throw new Error("INVALID_AGREEMENT_NOT_PENDING");
    }

    const mandate = db.prepare(`
      SELECT
        m.id,
        m.organization_id,
        m.representative_user_id
      FROM organization_mandates m
      JOIN organization_governance_claims g
        ON g.id = m.governance_claim_id
       AND g.organization_id = m.organization_id
       AND g.claimant_user_id = m.representative_user_id
      JOIN users verifier
        ON verifier.id = g.verified_by
       AND verifier.status = 'active'
      JOIN users representative
        ON representative.id = m.representative_user_id
       AND representative.status = 'active'
      WHERE m.id = ?
        AND m.representative_user_id = ?
        AND m.scope = 'approve_agreement'
        AND m.revoked_at IS NULL
        AND datetime(m.starts_at) <= datetime('now')
        AND (m.ends_at IS NULL OR datetime(m.ends_at) > datetime('now'))
        AND g.status = 'verified'
        AND g.verified_at IS NOT NULL
        AND g.evidence_reference IS NOT NULL
        AND length(trim(g.evidence_reference)) > 0
      LIMIT 1
    `).get(mandateId, req.user.id);

    if (!mandate) {
      throw new Error("APPROVAL_REQUIRES_VALID_MANDATE");
    }

    if (!activeMembership(req.user.id, mandate.organization_id)) {
      throw new Error("APPROVAL_REQUIRES_ACTIVE_MEMBERSHIP");
    }

    const participant = db.prepare(`
      SELECT id
      FROM cooperation_agreement_participants
      WHERE agreement_version_id = ?
        AND cooperation_id = ?
        AND organization_id = ?
    `).get(agreement.id, req.params.id, mandate.organization_id);

    if (!participant) {
      throw new Error("APPROVAL_NOT_AUTHORIZED_FOR_ORGANIZATION");
    }

    transaction(() => {
      db.prepare(`
        INSERT INTO cooperation_approvals (
          id, agreement_version_id, organization_id,
          representative_user_id, mandate_id, decision,
          approved_at, cooperation_id, content_hash
        )
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)
      `).run(
        randomUUID(),
        agreement.id,
        mandate.organization_id,
        req.user.id,
        mandate.id,
        decision,
        req.params.id,
        agreement.content_hash
      );

      audit({
        cooperationId: req.params.id,
        organizationId: mandate.organization_id,
        actorId: req.user.id,
        action: decision === "approved"
          ? "AGREEMENT_APPROVED"
          : "AGREEMENT_REJECTED",
        entityType: "agreement",
        entityId: agreement.id,
        details: {
          versionNumber: agreement.version_number,
          hash: agreement.content_hash,
          mandateId: mandate.id,
          decision
        }
      });

      event(req.params.id, req.user.id, "AGREEMENT_DECISION_RECORDED", {
        agreementId: agreement.id,
        organizationId: mandate.organization_id,
        decision,
        hash: agreement.content_hash
      });
    });

    return res.json({
      message: decision === "approved"
        ? "Approbation enregistrée pour votre organisation."
        : "Rejet enregistré. Cette version ne peut plus être approuvée."
    });
  } catch (error) {
    return handleError(res, error, "approbation accord");
  }
});

/* ACTIVER UNIQUEMENT APRÈS APPROBATION DE TOUTES LES ORGANISATIONS */
router.post("/:id/agreements/:agreementId/activate", (req, res) => {
  try {
    if (!agreementAccess(req, res)) return;

    const agreement = db.prepare(`
      SELECT *
      FROM cooperation_agreement_versions
      WHERE id = ? AND cooperation_id = ?
        AND status = 'pending_approval'
    `).get(req.params.agreementId, req.params.id);

    if (!agreement) {
      throw new Error("INVALID_AGREEMENT_ACTIVATION_STATUS");
    }

    transaction(() => {
      const counts = db.prepare(`
        SELECT
          (SELECT COUNT(*)
           FROM cooperation_agreement_participants
           WHERE agreement_version_id = ?) AS participants,
          (SELECT COUNT(*)
           FROM cooperation_approvals
           WHERE agreement_version_id = ?
             AND decision = 'approved'
             AND content_hash = ?) AS approvals
      `).get(agreement.id, agreement.id, agreement.content_hash);

      if (counts.participants < 2 ||
          counts.approvals !== counts.participants) {
        throw new Error("INVALID_AGREEMENT_NOT_FULLY_APPROVED");
      }

      const approved = db.prepare(`
        UPDATE cooperation_agreement_versions
        SET status = 'approved'
        WHERE id = ? AND status = 'pending_approval'
      `).run(agreement.id);

      if (approved.changes !== 1) {
        throw new Error("INVALID_AGREEMENT_APPROVAL_TRANSITION");
      }

      const activated = db.prepare(`
        UPDATE cooperation_agreement_versions
        SET status = 'active',
            activated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'approved'
      `).run(agreement.id);

      if (activated.changes !== 1) {
        throw new Error("INVALID_AGREEMENT_ACTIVATION_TRANSITION");
      }

      const cooperation = db.prepare(`
        UPDATE cooperations
        SET status = 'active'
        WHERE id = ? AND status = 'agreement_pending'
      `).run(req.params.id);

      if (cooperation.changes !== 1) {
        throw new Error("INVALID_COOPERATION_ACTIVATION_TRANSITION");
      }

      audit({
        cooperationId: req.params.id,
        actorId: req.user.id,
        action: "AGREEMENT_ACTIVATED",
        entityType: "agreement",
        entityId: agreement.id,
        details: {
          versionNumber: agreement.version_number,
          hash: agreement.content_hash,
          participantCount: counts.participants
        }
      });

      event(req.params.id, req.user.id, "AGREEMENT_ACTIVATED", {
        agreementId: agreement.id,
        versionNumber: agreement.version_number,
        hash: agreement.content_hash
      });
    });

    return res.json({
      message: "Accord approuvé par toutes les organisations et coopération activée."
    });
  } catch (error) {
    return handleError(res, error, "activation accord");
  }
});


export default router;
