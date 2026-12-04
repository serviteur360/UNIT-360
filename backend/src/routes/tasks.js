import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import {
  authenticate,
  requireOrganizationMembership
} from "../middleware/authenticate.js";

const router = Router();
router.use(authenticate);

const STATUSES = ["pending", "in_progress", "completed", "cancelled"];

function findTask(id, organizationId) {
  return db.prepare(`
    SELECT t.*,
      creator.username AS creator_username,
      assignee.username AS assignee_username,
      assignee.full_name AS assignee_name
    FROM tasks t
    LEFT JOIN users creator ON creator.id = t.created_by
    LEFT JOIN users assignee ON assignee.id = t.assigned_to
    WHERE t.id = ? AND t.organization_id = ?
  `).get(id, organizationId);
}

function activeMember(userId, organizationId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM memberships
    WHERE user_id = ?
      AND organization_id = ?
      AND status = 'active'
  `).get(userId, organizationId));
}

function validDate(value) {
  if (value === null || value === "") return true;
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

// LISTE DES TACHES
router.get("/", requireOrganizationMembership, (req, res) => {
  try {
    const { projectId } = req.query;

    if (projectId) {
      const project = db.prepare(`
        SELECT id FROM projects
        WHERE id = ? AND organization_id = ?
      `).get(projectId, req.organizationId);

      if (!project) {
        return res.status(404).json({
          error: "Projet introuvable."
        });
      }
    }

    const sql = `
      SELECT t.*,
        creator.username AS creator_username,
        assignee.username AS assignee_username,
        assignee.full_name AS assignee_name
      FROM tasks t
      LEFT JOIN users creator ON creator.id = t.created_by
      LEFT JOIN users assignee ON assignee.id = t.assigned_to
      WHERE t.organization_id = ?
      ${projectId ? "AND t.project_id = ?" : ""}
      ORDER BY t.created_at DESC
    `;

    const tasks = projectId
      ? db.prepare(sql).all(req.organizationId, projectId)
      : db.prepare(sql).all(req.organizationId);

    return res.json(tasks);
  } catch (error) {
    console.error("Erreur liste tâches :", error);
    return res.status(500).json({
      error: "Impossible de charger les tâches."
    });
  }
});

// DETAIL D'UNE TACHE
router.get("/:id", requireOrganizationMembership, (req, res) => {
  try {
    const task = findTask(req.params.id, req.organizationId);

    if (!task) {
      return res.status(404).json({ error: "Tâche introuvable." });
    }

    return res.json(task);
  } catch (error) {
    console.error("Erreur détail tâche :", error);
    return res.status(500).json({ error: "Impossible de charger la tâche." });
  }
});

// CREATION D'UNE TACHE
router.post("/", requireOrganizationMembership, (req, res) => {
  try {
    const {
      title,
      description = "",
      projectId = null,
      assignedTo = null,
      dueDate = null,
      status = "pending"
    } = req.body;

    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ error: "Le titre est obligatoire et limité à 200 caractères." });
    }

    if (typeof description !== "string" || description.length > 10000) {
      return res.status(400).json({ error: "La description doit être du texte limité à 10 000 caractères." });
    }

    if (!STATUSES.includes(status)) {
      return res.status(400).json({ error: "Statut invalide." });
    }

    if (!validDate(dueDate)) {
      return res.status(400).json({ error: "Date limite invalide." });
    }

    if (projectId) {
      const project = db.prepare(`
        SELECT id FROM projects
        WHERE id = ? AND organization_id = ?
      `).get(projectId, req.organizationId);

      if (!project) {
        return res.status(400).json({
          error: "Le projet n'appartient pas à cette organisation."
        });
      }
    }

    if (assignedTo && !activeMember(assignedTo, req.organizationId)) {
      return res.status(400).json({
        error: "Le responsable doit être un membre actif de l'organisation."
      });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO tasks (
        id, organization_id, project_id, title, description,
        status, assigned_to, due_date, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.organizationId,
      projectId,
      title.trim(),
      description,
      status,
      assignedTo,
      dueDate || null,
      req.user.id
    );

    return res.status(201).json(findTask(id, req.organizationId));
  } catch (error) {
    console.error("Erreur création tâche :", error);
    return res.status(500).json({ error: "Impossible de créer la tâche." });
  }
});

// MODIFICATION D'UNE TACHE
router.put("/:id", requireOrganizationMembership, (req, res) => {
  try {
    const task = findTask(req.params.id, req.organizationId);

    if (!task) {
      return res.status(404).json({ error: "Tâche introuvable." });
    }

    const isAdmin = req.membership.role === "admin";
    const isCreator = task.created_by === req.user.id;
    const isAssignee = task.assigned_to === req.user.id;
    const isManager = isAdmin || isCreator;

    const body = req.body || {};
    const allowedFields = isManager
      ? ["title", "description", "status", "dueDate", "projectId", "assignedTo"]
      : isAssignee
        ? ["status"]
        : [];

    if (
      allowedFields.length === 0 ||
      Object.keys(body).length === 0 ||
      Object.keys(body).some(key => !allowedFields.includes(key))
    ) {
      return res.status(403).json({
        error: "Vous n'êtes pas autorisé à effectuer cette modification."
      });
    }
    const fields = [];
    const values = [];

    if (Object.hasOwn(body, "title")) {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 200) {
        return res.status(400).json({ error: "Titre invalide : 200 caractères maximum." });
      }
      fields.push("title = ?");
      values.push(body.title.trim());
    }

    if (Object.hasOwn(body, "description")) {
      if (typeof body.description !== "string" || body.description.length > 10000) {
        return res.status(400).json({ error: "Description invalide." });
      }
      fields.push("description = ?");
      values.push(body.description);
    }

    if (Object.hasOwn(body, "status")) {
      if (!STATUSES.includes(body.status)) {
        return res.status(400).json({ error: "Statut invalide." });
      }
      fields.push("status = ?");
      values.push(body.status);
    }

    if (Object.hasOwn(body, "dueDate")) {
      if (!validDate(body.dueDate)) {
        return res.status(400).json({ error: "Date limite invalide." });
      }
      fields.push("due_date = ?");
      values.push(body.dueDate || null);
    }

    if (Object.hasOwn(body, "projectId")) {
      const projectId = body.projectId || null;

      if (projectId) {
        const project = db.prepare(`
          SELECT id FROM projects
          WHERE id = ? AND organization_id = ?
        `).get(projectId, req.organizationId);

        if (!project) {
          return res.status(400).json({ error: "Projet invalide." });
        }
      }

      fields.push("project_id = ?");
      values.push(projectId);
    }

    if (Object.hasOwn(body, "assignedTo")) {
      const assignedTo = body.assignedTo || null;

      if (assignedTo && !activeMember(assignedTo, req.organizationId)) {
        return res.status(400).json({
          error: "Le responsable doit être un membre actif de l'organisation."
        });
      }

      fields.push("assigned_to = ?");
      values.push(assignedTo);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: "Aucune modification fournie." });
    }

    values.push(task.id, req.organizationId);

    db.prepare(`
      UPDATE tasks
      SET ${fields.join(", ")}
      WHERE id = ? AND organization_id = ?
    `).run(...values);

    return res.json(findTask(task.id, req.organizationId));
  } catch (error) {
    console.error("Erreur modification tâche :", error);
    return res.status(500).json({ error: "Impossible de modifier la tâche." });
  }
});

// SUPPRESSION D'UNE TACHE : ADMIN UNIQUEMENT
router.delete("/:id", requireOrganizationMembership, (req, res) => {
  try {
    if (req.membership.role !== "admin") {
      return res.status(403).json({
        error: "Seul un administrateur peut supprimer une tâche."
      });
    }

    const task = findTask(req.params.id, req.organizationId);

    if (!task) {
      return res.status(404).json({ error: "Tâche introuvable." });
    }

    db.prepare(`
      DELETE FROM tasks
      WHERE id = ? AND organization_id = ?
    `).run(task.id, req.organizationId);

    return res.json({ message: "Tâche supprimée." });
  } catch (error) {
    console.error("Erreur suppression tâche :", error);
    return res.status(500).json({ error: "Impossible de supprimer la tâche." });
  }
});

export default router;
