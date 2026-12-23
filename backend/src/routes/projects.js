import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { syncDiagnosticActions } from "../services/ketha-sync.js";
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

    if (!["admin", "advisor"].includes(req.membership.role)) {
      return res.status(403).json({
        error: "Vous ne pouvez pas transformer ce diagnostic en projet."
      });
    }

    db.exec("BEGIN IMMEDIATE");
    transaction = true;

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

    const actions = db.prepare(`
      SELECT *
      FROM pme_diagnostic_actions
      WHERE diagnostic_id = ?
      ORDER BY created_at ASC
    `).all(diagnostic.id);

    if (existingLinks.length === 1) {
      const existingProjectId = existingLinks[0].id;

      const syncResults = syncDiagnosticActions(db, {
        diagnostic,
        actions,
        projectId: existingProjectId,
        actorId: req.user.id
      });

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
        message: "Projet existant synchronisé avec KETHA.",
        project: findProject(existingProjectId, req.organizationId),
        diagnosticId: diagnostic.id,
        actionsFound: actions.length,
        tasksCreated: 0,
        tasksExisting,
        synchronizationResults: syncResults.length,
        alreadyExists: true
      });
    }

    const decisions = db.prepare(`
      SELECT metadata_json
      FROM intelligence_records
      WHERE organization_id = ?
        AND record_type = 'DECISION'
        AND confidentiality = 'organization'
        AND archived_at IS NULL
    `).all(req.organizationId);

    const hasApprovedDecision = decisions.some(row => {
      try {
        const metadata = row.metadata_json
          ? JSON.parse(row.metadata_json)
          : {};

        return (
          metadata.framework === "KETHA" &&
          metadata.source_diagnostic_id === diagnostic.id &&
          metadata.workflow?.decision_status === "approved"
        );
      } catch {
        return false;
      }
    });

    if (!hasApprovedDecision) {
      db.exec("ROLLBACK");
      transaction = false;

      return res.status(409).json({
        error: "Transformation refusée : une décision KETHA liée à ce diagnostic doit d'abord être approuvée par un administrateur ou un conseiller."
      });
    }

    const projectId = randomUUID();
    const projectTitle = diagnostic.title.slice(0, 190);
    const projectDescription = [
      "Projet issu du diagnostic PME : " + diagnostic.title,
      diagnostic.summary || "",
      "Référence du diagnostic : " + diagnostic.id
    ].filter(Boolean).join("\n\n");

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

    const syncResults = syncDiagnosticActions(db, {
      diagnostic,
      actions,
      projectId,
      actorId: req.user.id
    });

    const tasksCreated = db.prepare(`
      SELECT COUNT(*) AS total
      FROM tasks
      WHERE project_id = ?
        AND organization_id = ?
        AND source_action_id IS NOT NULL
    `).get(projectId, req.organizationId).total;

    db.exec("COMMIT");
    transaction = false;

    return res.status(201).json({
      message: "Projet créé et synchronisé avec KETHA.",
      project: findProject(projectId, req.organizationId),
      diagnosticId: diagnostic.id,
      actionsFound: actions.length,
      tasksCreated,
      synchronizationResults: syncResults.length
    });

  } catch (error) {
    if (transaction) {
      try { db.exec("ROLLBACK"); } catch {}
    }

    console.error("Erreur création projet depuis diagnostic :", error);
    return res.status(500).json({
      error: "Impossible de créer ou synchroniser le projet depuis ce diagnostic."
    });
  }
});

export default router;
