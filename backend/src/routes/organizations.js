import express from "express";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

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

export default router;
