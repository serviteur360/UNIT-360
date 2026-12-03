import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import {
  authenticate,
  requireOrganizationMembership
} from "../middleware/authenticate.js";

const router = Router();

router.use(authenticate);

const PROJECT_STATUSES = ["active", "completed", "archived"];

function findProject(id, organizationId) {
  return db.prepare(`
    SELECT *
    FROM projects
    WHERE id = ? AND organization_id = ?
  `).get(id, organizationId);
}

// Liste des projets d'une organisation
router.get("/", requireOrganizationMembership, (req, res) => {
  try {
    const projects = db.prepare(`
      SELECT p.*, u.username AS owner_username,
             u.full_name AS owner_name
      FROM projects p
      LEFT JOIN users u ON u.id = p.owner_id
      WHERE p.organization_id = ?
      ORDER BY p.created_at DESC
    `).all(req.organizationId);

    res.json(projects);
  } catch (error) {
    console.error("Erreur liste projets :", error);
    res.status(500).json({ error: "Impossible de charger les projets." });
  }
});

// Détail d'un projet
router.get("/:id", requireOrganizationMembership, (req, res) => {
  try {
    const project = findProject(req.params.id, req.organizationId);

    if (!project) {
      return res.status(404).json({ error: "Projet introuvable." });
    }

    res.json(project);
  } catch (error) {
    console.error("Erreur détail projet :", error);
    res.status(500).json({ error: "Impossible de charger ce projet." });
  }
});

// Création
router.post("/", requireOrganizationMembership, (req, res) => {
  try {
    const title = typeof req.body.title === "string"
      ? req.body.title.trim()
      : "";

    const description = typeof req.body.description === "string"
      ? req.body.description.trim()
      : "";

    if (!title) {
      return res.status(400).json({ error: "Le titre est obligatoire." });
    }

    if (title.length > 200 || description.length > 10000) {
      return res.status(400).json({ error: "Contenu trop long." });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO projects (
        id, organization_id, title, description, status, owner_id
      )
      VALUES (?, ?, ?, ?, 'active', ?)
    `).run(id, req.organizationId, title, description, req.user.id);

    res.status(201).json(
      findProject(id, req.organizationId)
    );
  } catch (error) {
    console.error("Erreur création projet :", error);
    res.status(500).json({ error: "Impossible de créer le projet." });
  }
});

// Modification
router.put("/:id", requireOrganizationMembership, (req, res) => {
  try {
    const project = findProject(req.params.id, req.organizationId);

    if (!project) {
      return res.status(404).json({ error: "Projet introuvable." });
    }

    const isAdmin = req.membership.role === "admin";
    const isOwner = project.owner_id === req.user.id;

    if (!isAdmin && !isOwner) {
      return res.status(403).json({
        error: "Seul le créateur ou un administrateur peut modifier ce projet."
      });
    }

    const { title, description, status } = req.body;

    const newTitle = title === undefined
      ? project.title
      : typeof title === "string" ? title.trim() : "";

    const newDescription = description === undefined
      ? project.description
      : typeof description === "string" ? description.trim() : null;

    const newStatus = status === undefined ? project.status : status;

    if (!newTitle || newTitle.length > 200) {
      return res.status(400).json({ error: "Titre invalide." });
    }

    if (newDescription === null || newDescription.length > 10000) {
      return res.status(400).json({ error: "Description invalide." });
    }

    if (!PROJECT_STATUSES.includes(newStatus)) {
      return res.status(400).json({ error: "Statut de projet invalide." });
    }

    db.prepare(`
      UPDATE projects
      SET title = ?, description = ?, status = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      newTitle,
      newDescription,
      newStatus,
      project.id,
      req.organizationId
    );

    res.json(findProject(project.id, req.organizationId));
  } catch (error) {
    console.error("Erreur modification projet :", error);
    res.status(500).json({ error: "Impossible de modifier le projet." });
  }
});

// Suppression protégée contre la perte de données liées
router.delete("/:id", requireOrganizationMembership, (req, res) => {
  try {
    if (req.membership.role !== "admin") {
      return res.status(403).json({
        error: "Seul un administrateur peut supprimer un projet."
      });
    }

    const project = findProject(req.params.id, req.organizationId);

    if (!project) {
      return res.status(404).json({ error: "Projet introuvable." });
    }

    const taskCount = db.prepare(`
      SELECT COUNT(*) AS total
      FROM tasks
      WHERE project_id = ? AND organization_id = ?
    `).get(project.id, req.organizationId).total;

    const documentCount = db.prepare(`
      SELECT COUNT(*) AS total
      FROM documents
      WHERE project_id = ? AND organization_id = ?
    `).get(project.id, req.organizationId).total;

    if (taskCount > 0 || documentCount > 0) {
      return res.status(409).json({
        error: "Ce projet contient des tâches ou des documents. Archivez-le plutôt que de le supprimer.",
        tasks: taskCount,
        documents: documentCount
      });
    }

    db.prepare(`
      DELETE FROM projects
      WHERE id = ? AND organization_id = ?
    `).run(project.id, req.organizationId);

    res.json({ message: "Projet supprimé." });
  } catch (error) {
    console.error("Erreur suppression projet :", error);
    res.status(500).json({ error: "Impossible de supprimer le projet." });
  }
});

export default router;
