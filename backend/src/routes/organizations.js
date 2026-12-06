import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate, requireOrganizationMembership } from "../middleware/authenticate.js";

const router = express.Router();

router.use(authenticate);

// Organisations auxquelles l'utilisateur possède une adhésion active.
router.get("/mine", (req, res) => {
  try {
    const organizations = db.prepare(`
      SELECT
        o.id,
        o.name,
        o.slug,
        o.organization_type,
        m.role,
        m.status
      FROM memberships m
      JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ?
        AND m.status = 'active'
      ORDER BY o.name ASC
    `).all(req.user.id);

    res.json({
      total: organizations.length,
      organizations
    });
  } catch (error) {
    console.error("Erreur organisations utilisateur :", error);
    res.status(500).json({
      error: "Impossible de charger vos organisations."
    });
  }
});


// MEMBRES ACTIFS D'UNE ORGANISATION
router.get("/:organizationId/members", requireOrganizationMembership, (req, res) => {
  try {
    const members = db.prepare(`
      SELECT
        u.id,
        u.username,
        u.full_name,
        m.role
      FROM memberships m
      JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ?
        AND m.status = 'active'
        AND u.status = 'active'
      ORDER BY u.full_name ASC, u.username ASC
    `).all(req.organizationId);

    return res.json({
      total: members.length,
      members
    });
  } catch (error) {
    console.error("Erreur chargement membres organisation :", error);
    return res.status(500).json({
      error: "Impossible de charger les membres de l'organisation."
    });
  }
});


// ENVOYER UNE INVITATION À REJOINDRE UNE ORGANISATION
router.post("/:organizationId/invitations", requireOrganizationMembership, (req, res) => {
  try {
    if (!["admin", "advisor"].includes(req.membership.role)) {
      return res.status(403).json({ error: "Seuls les administrateurs et conseillers peuvent inviter." });
    }

    const identifier = String(req.body.identifier || "").trim();
    const role = ["member", "entrepreneur"].includes(req.body.role)
      ? req.body.role : "member";

    if (!identifier) {
      return res.status(400).json({ error: "E-mail ou nom d'utilisateur requis." });
    }

    const user = db.prepare(`
      SELECT id FROM users
      WHERE (LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?))
        AND status = 'active'
    `).get(identifier, identifier);

    if (!user) {
      return res.status(404).json({ error: "Aucun compte actif ne correspond à cet identifiant." });
    }

    if (user.id === req.user.id) {
      return res.status(400).json({ error: "Vous ne pouvez pas vous inviter vous-même." });
    }

    const existingMembership = db.prepare(`
      SELECT status FROM memberships
      WHERE user_id = ? AND organization_id = ?
    `).get(user.id, req.organizationId);

    if (existingMembership?.status === "active") {
      return res.status(409).json({ error: "Cet utilisateur est déjà membre." });
    }

    const pending = db.prepare(`
      SELECT id FROM organization_invitations
      WHERE organization_id = ? AND invited_user_id = ? AND status = 'pending'
    `).get(req.organizationId, user.id);

    if (pending) {
      return res.status(409).json({ error: "Une invitation est déjà en attente." });
    }

    const id = randomUUID();
    db.prepare(`
      INSERT INTO organization_invitations
      (id, organization_id, invited_user_id, invited_by, role)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, req.organizationId, user.id, req.user.id, role);

    return res.status(201).json({ message: "Invitation envoyée.", invitationId: id });
  } catch (error) {
    console.error("Erreur invitation organisation :", error);
    return res.status(500).json({ error: "Impossible d'envoyer l'invitation." });
  }
});

// INVITATIONS REÇUES
router.get("/invitations/mine", (req, res) => {
  try {
    const invitations = db.prepare(`
      SELECT i.id, i.organization_id, o.name AS organization_name,
             i.role, i.created_at, u.full_name AS invited_by_name
      FROM organization_invitations i
      JOIN organizations o ON o.id = i.organization_id
      JOIN users u ON u.id = i.invited_by
      WHERE i.invited_user_id = ? AND i.status = 'pending'
      ORDER BY i.created_at DESC
    `).all(req.user.id);

    return res.json({ total: invitations.length, invitations });
  } catch (error) {
    console.error("Erreur invitations reçues :", error);
    return res.status(500).json({ error: "Impossible de charger les invitations." });
  }
});

// ACCEPTER OU REFUSER UNE INVITATION
router.post("/invitations/:id/respond", (req, res) => {
  let transaction = false;
  try {
    const decision = req.body.decision;
    if (!["accept", "reject"].includes(decision)) {
      return res.status(400).json({ error: "Décision invalide." });
    }

    const invitation = db.prepare(`
      SELECT * FROM organization_invitations
      WHERE id = ? AND invited_user_id = ? AND status = 'pending'
    `).get(req.params.id, req.user.id);

    if (!invitation) {
      return res.status(404).json({ error: "Invitation introuvable ou déjà traitée." });
    }

    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    if (decision === "accept") {
      const membership = db.prepare(`
        SELECT id FROM memberships
        WHERE user_id = ? AND organization_id = ?
      `).get(req.user.id, invitation.organization_id);

      if (membership) {
        db.prepare(`
          UPDATE memberships
          SET role = ?, status = 'active'
          WHERE id = ?
        `).run(invitation.role, membership.id);
      } else {
        db.prepare(`
          INSERT INTO memberships (id, user_id, organization_id, role, status)
          VALUES (?, ?, ?, ?, 'active')
        `).run(randomUUID(), req.user.id, invitation.organization_id, invitation.role);
      }
    }

    db.prepare(`
      UPDATE organization_invitations
      SET status = ?, responded_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'pending'
    `).run(decision === "accept" ? "accepted" : "rejected", invitation.id);

    db.exec("COMMIT");
    transaction = false;

    return res.json({
      message: decision === "accept" ? "Adhésion à l'organisation activée." : "Invitation refusée."
    });
  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Erreur réponse invitation :", error);
    return res.status(500).json({ error: "Impossible de traiter l'invitation." });
  }
});

export default router;
