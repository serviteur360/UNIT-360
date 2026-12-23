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


// Créer un projet à partir d'un diagnostic partagé
router.post("/from-diagnostic", requireOrganizationMembership, (req, res) => {
  let transaction = false;

  try {
    const { diagnosticId } = req.body || {};

    if (typeof diagnosticId !== "string" || !diagnosticId.trim()) {
      return res.status(400).json({ error: "Diagnostic requis." });
    }

    const diagnostic = db.prepare(`
      SELECT * FROM pme_diagnostics
      WHERE id = ? AND organization_id = ?
    `).get(diagnosticId, req.organizationId);

    if (!diagnostic) {
      return res.status(404).json({ error: "Diagnostic introuvable." });
    }

    if (diagnostic.confidentiality !== "organization") {
      return res.status(403).json({
        error: "Seuls les diagnostics partagés peuvent générer un projet."
      });
    }

    const canManage =
      diagnostic.created_by === req.user.id ||
      ["admin", "advisor"].includes(req.membership.role);

    if (!canManage) {
      return res.status(403).json({
        error: "Vous ne pouvez pas transformer ce diagnostic en projet."
      });
    }

    const projectId = randomUUID();
    const projectTitle = diagnostic.title.slice(0, 190);
    const projectDescription = [
      "Projet issu du diagnostic PME : " + diagnostic.title,
      diagnostic.summary || "",
      "Référence du diagnostic : " + diagnostic.id
    ].filter(Boolean).join("\n\n");

    db.exec("BEGIN IMMEDIATE");
    transaction = true;

    // Un diagnostic partagé ne peut produire qu'un seul projet.
    const existingLinks = db.prepare(`
      SELECT p.id
      FROM project_diagnostics pd
      JOIN projects p ON p.id = pd.project_id
      WHERE pd.diagnostic_id = ?
        AND p.organization_id = ?
      ORDER BY pd.linked_at ASC
    `).all(diagnostic.id, req.organizationId);

    if (existingLinks.length > 1) {
      db.exec("ROLLBACK");
      transaction = false;

      return res.status(409).json({
        error: "Ce diagnostic est déjà lié à plusieurs projets. Une vérification est nécessaire.",
        diagnosticId: diagnostic.id,
        projectsFound: existingLinks.length
      });
    }

    if (existingLinks.length === 1) {
      const existingProjectId = existingLinks[0].id;
      const actionsFound = db.prepare(`
        SELECT COUNT(*) AS total
        FROM pme_diagnostic_actions
        WHERE diagnostic_id = ?
      `).get(diagnostic.id).total;

      const tasksExisting = db.prepare(`
        SELECT COUNT(*) AS total
        FROM tasks
        WHERE project_id = ?
          AND organization_id = ?
          AND source_action_id IS NOT NULL
      `).get(existingProjectId, req.organizationId).total;

      db.exec("COMMIT");
      transaction = false;

      return res.status(200).json({
        message: "Ce diagnostic possède déjà un projet.",
        project: findProject(existingProjectId, req.organizationId),
        diagnosticId: diagnostic.id,
        actionsFound,
        tasksCreated: 0,
        tasksExisting,
        alreadyExists: true
      });
    }

    db.prepare(`
      INSERT INTO projects (
        id, organization_id, title, description, status, owner_id
      ) VALUES (?, ?, ?, ?, 'active', ?)
    `).run(
      projectId,
      req.organizationId,
      projectTitle,
      projectDescription,
      req.user.id
    );

    db.prepare(`
      INSERT INTO project_diagnostics (
        project_id, diagnostic_id, linked_by
      ) VALUES (?, ?, ?)
    `).run(projectId, diagnostic.id, req.user.id);

    const actions = db.prepare(`
      SELECT a.*, i.description AS finding_description,
             i.recommendation AS finding_recommendation
      FROM pme_diagnostic_actions a
      LEFT JOIN pme_diagnostic_items i ON i.id = a.item_id
      WHERE a.diagnostic_id = ?
      ORDER BY a.created_at ASC
    `).all(diagnostic.id);

    const insertTask = db.prepare(`
      INSERT OR IGNORE INTO tasks (
        id, organization_id, project_id, title, description,
        status, assigned_to, due_date, created_by,
        source_action_id, source_item_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let createdTasks = 0;

    for (const action of actions) {
      const description = [
        action.description || "",
        action.finding_description
          ? "Constat d'origine : " + action.finding_description : "",
        action.finding_recommendation
          ? "Recommandation : " + action.finding_recommendation : "",
        "Action source : " + action.id
      ].filter(Boolean).join("\n\n");

      const result = insertTask.run(
        randomUUID(),
        req.organizationId,
        projectId,
        action.title.slice(0, 200),
        description.slice(0, 10000),
        action.status === "in_progress" ? "in_progress" :
          action.status === "completed" ? "completed" :
          action.status === "cancelled" ? "cancelled" : "pending",
        action.responsible_user_id,
        action.due_date,
        req.user.id,
        action.id,
        action.item_id
      );

      createdTasks += Number(result.changes || 0);
    }

    db.exec("COMMIT");
    transaction = false;

    return res.status(201).json({
      message: "Projet créé à partir du diagnostic.",
      project: findProject(projectId, req.organizationId),
      diagnosticId: diagnostic.id,
      actionsFound: actions.length,
      tasksCreated: createdTasks
    });

  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }

    console.error("Erreur création projet depuis diagnostic :", error);
    return res.status(500).json({
      error: "Impossible de créer le projet depuis ce diagnostic."
    });
  }
});

export default router;
