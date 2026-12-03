import express from "express";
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

export default router;
