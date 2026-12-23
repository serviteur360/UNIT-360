import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { syncDiagnosticAction } from "../services/ketha-sync.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();
router.use(authenticate);
function getMembership(userId, organizationId) {
  return db.prepare("SELECT id, role FROM memberships WHERE user_id = ? AND organization_id = ? AND status = 'active'").get(userId, organizationId);
}

function getDiagnostic(diagnosticId) {
  return db.prepare("SELECT * FROM pme_diagnostics WHERE id = ?").get(diagnosticId);
}

function canAccess(diagnostic, userId) {
  if (!diagnostic) return false;
  if (diagnostic.confidentiality === "private") return diagnostic.created_by === userId;
  return Boolean(getMembership(userId, diagnostic.organization_id));
}

function canManage(diagnostic, userId) {
  if (!diagnostic) return false;
  if (diagnostic.created_by === userId) return true;
  if (diagnostic.confidentiality === "private") return false;
  const membership = getMembership(userId, diagnostic.organization_id);
  return Boolean(membership && ["admin", "advisor"].includes(membership.role));
}

// LISTER LES DIAGNOSTICS ACCESSIBLES D'UNE PME
router.get("/organizations/:organizationId", (req, res) => {
  try {
    const { organizationId } = req.params;
    const userId = req.user.id;

    const membership = getMembership(userId, organizationId);

    const diagnostics = db.prepare(`
      SELECT id, organization_id, title, summary,
             confidentiality, status, created_by,
             created_at, updated_at
      FROM pme_diagnostics
      WHERE organization_id = ?
        AND (
          (confidentiality = 'private' AND created_by = ?)
          OR
          (confidentiality = 'organization' AND ? = 1)
        )
      ORDER BY updated_at DESC
    `).all(organizationId, userId, membership ? 1 : 0);

    res.json(diagnostics);
  } catch (error) {
    res.status(500).json({ message: "Erreur lors du chargement." });
  }
});

// CREER UN DIAGNOSTIC
router.post("/organizations/:organizationId", (req, res) => {
  try {
    const { organizationId } = req.params;
    const userId = req.user.id;
    const { title, summary, confidentiality = "private" } = req.body;

    if (!getMembership(userId, organizationId)) {
      return res.status(403).json({ message: "Adhésion active requise." });
    }

    if (typeof title !== "string" || !title.trim() || title.trim().length > 160) {
      return res.status(400).json({ message: "Le titre est obligatoire et limité à 160 caractères." });
    }

    if (summary !== undefined && summary !== null &&
        (typeof summary !== "string" || summary.length > 2000)) {
      return res.status(400).json({ message: "Résumé invalide : 2000 caractères maximum." });
    }

    if (!["private", "organization"].includes(confidentiality)) {
      return res.status(400).json({ message: "Confidentialité invalide." });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO pme_diagnostics
        (id, organization_id, title, summary, confidentiality, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, organizationId, title.trim(), summary || null, confidentiality, userId);

    res.status(201).json(getDiagnostic(id));
  } catch (error) {
    res.status(500).json({ message: "Impossible de créer le diagnostic." });
  }
});

// CONSULTER UN DIAGNOSTIC
router.get("/:diagnosticId", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable." });
    }

    res.json(diagnostic);
  } catch (error) {
    res.status(500).json({ message: "Erreur de consultation." });
  }
});

// MODIFIER UN DIAGNOSTIC
router.patch("/:diagnosticId", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);
    if (!canAccess(diagnostic, req.user.id) || !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const { title, summary, confidentiality, status } = req.body;

    if (title !== undefined &&
        (typeof title !== "string" || !title.trim() || title.trim().length > 160)) {
      return res.status(400).json({ message: "Titre invalide : 160 caractères maximum." });
    }

    if (summary !== undefined && summary !== null &&
        (typeof summary !== "string" || summary.length > 2000)) {
      return res.status(400).json({ message: "Résumé invalide : 2000 caractères maximum." });
    }

    if (confidentiality !== undefined && !["private", "organization"].includes(confidentiality)) {
      return res.status(400).json({ message: "Confidentialité invalide." });
    }

    if (status !== undefined && !["draft", "active", "completed"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    db.prepare(`
      UPDATE pme_diagnostics
      SET title = ?, summary = ?, confidentiality = ?,
          status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      title === undefined ? diagnostic.title : title.trim(),
      summary === undefined ? diagnostic.summary : summary,
      confidentiality === undefined ? diagnostic.confidentiality : confidentiality,
      status === undefined ? diagnostic.status : status,
      diagnostic.id
    );

    res.json(getDiagnostic(diagnostic.id));
  } catch (error) {
    res.status(500).json({ message: "Impossible de modifier le diagnostic." });
  }
});


// CONSULTER LES CONSTATS
router.get("/:diagnosticId/items", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable." });
    }

    const items = db.prepare(
      "SELECT * FROM pme_diagnostic_items WHERE diagnostic_id = ? ORDER BY created_at DESC"
    ).all(diagnostic.id);

    res.json(items);
  } catch (error) {
    res.status(500).json({ message: "Erreur de chargement des constats." });
  }
});


// AJOUTER UN CONSTAT
router.post("/:diagnosticId/items", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const {
      domain, findingType, description,
      priority = "medium", recommendation = null
    } = req.body;

    const domains = [
      "management", "finance", "sales",
      "operations", "human_resources", "strategy"
    ];

    if (!domains.includes(domain)) {
      return res.status(400).json({ message: "Domaine invalide." });
    }

    if (!["strength", "difficulty"].includes(findingType)) {
      return res.status(400).json({ message: "Type de constat invalide." });
    }

    if (typeof description !== "string" ||
        !description.trim() || description.length > 3000) {
      return res.status(400).json({ message: "Description invalide." });
    }

    if (!["low", "medium", "high", "critical"].includes(priority)) {
      return res.status(400).json({ message: "Priorité invalide." });
    }

    if (recommendation !== null &&
        (typeof recommendation !== "string" || recommendation.length > 3000)) {
      return res.status(400).json({ message: "Recommandation invalide." });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO pme_diagnostic_items
        (id, diagnostic_id, domain, finding_type, description,
         priority, recommendation, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, diagnostic.id, domain, findingType,
      description.trim(), priority, recommendation, req.user.id
    );

    const item = db.prepare(
      "SELECT * FROM pme_diagnostic_items WHERE id = ?"
    ).get(id);

    res.status(201).json(item);
  } catch (error) {
    res.status(500).json({ message: "Impossible d'ajouter le constat." });
  }
});

// MODIFIER UN CONSTAT
router.patch("/:diagnosticId/items/:itemId", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const item = db.prepare(
      "SELECT * FROM pme_diagnostic_items WHERE id = ? AND diagnostic_id = ?"
    ).get(req.params.itemId, diagnostic.id);

    if (!item) {
      return res.status(404).json({ message: "Constat introuvable." });
    }

    const {
      domain, findingType, description,
      priority, recommendation, status
    } = req.body;

    const domains = [
      "management", "finance", "sales",
      "operations", "human_resources", "strategy"
    ];

    if (domain !== undefined && !domains.includes(domain)) {
      return res.status(400).json({ message: "Domaine invalide." });
    }

    if (findingType !== undefined &&
        !["strength", "difficulty"].includes(findingType)) {
      return res.status(400).json({ message: "Type invalide." });
    }

    if (description !== undefined &&
        (typeof description !== "string" ||
         !description.trim() || description.length > 3000)) {
      return res.status(400).json({ message: "Description invalide." });
    }

    if (priority !== undefined &&
        !["low", "medium", "high", "critical"].includes(priority)) {
      return res.status(400).json({ message: "Priorité invalide." });
    }

    if (recommendation !== undefined && recommendation !== null &&
        (typeof recommendation !== "string" || recommendation.length > 3000)) {
      return res.status(400).json({ message: "Recommandation invalide." });
    }

    if (status !== undefined &&
        !["open", "in_progress", "resolved"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    db.prepare(`
      UPDATE pme_diagnostic_items
      SET domain = ?, finding_type = ?, description = ?,
          priority = ?, recommendation = ?, status = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND diagnostic_id = ?
    `).run(
      domain === undefined ? item.domain : domain,
      findingType === undefined ? item.finding_type : findingType,
      description === undefined ? item.description : description.trim(),
      priority === undefined ? item.priority : priority,
      recommendation === undefined ? item.recommendation : recommendation,
      status === undefined ? item.status : status,
      item.id, diagnostic.id
    );

    res.json(db.prepare(
      "SELECT * FROM pme_diagnostic_items WHERE id = ?"
    ).get(item.id));
  } catch (error) {
    res.status(500).json({ message: "Impossible de modifier le constat." });
  }
});

// SUPPRIMER UN CONSTAT
router.delete("/:diagnosticId/items/:itemId", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const item = db.prepare(
      "SELECT id FROM pme_diagnostic_items WHERE id = ? AND diagnostic_id = ?"
    ).get(req.params.itemId, diagnostic.id);

    if (!item) {
      return res.status(404).json({ message: "Constat introuvable." });
    }

    db.prepare(
      "DELETE FROM pme_diagnostic_items WHERE id = ? AND diagnostic_id = ?"
    ).run(item.id, diagnostic.id);

    res.json({ message: "Constat supprimé." });
  } catch (error) {
    res.status(500).json({ message: "Impossible de supprimer le constat." });
  }
});

// CONSULTER LES ACTIONS
router.get("/:diagnosticId/actions", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable." });
    }

    const actions = db.prepare(`
      SELECT
        a.*,
        u.username AS responsible_username
      FROM pme_diagnostic_actions a
      LEFT JOIN users u ON u.id = a.responsible_user_id
      WHERE a.diagnostic_id = ?
      ORDER BY
        CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END,
        a.due_date ASC,
        a.created_at DESC
    `).all(diagnostic.id);

    res.json(actions);
  } catch (error) {
    res.status(500).json({ message: "Erreur de chargement des actions." });
  }
});

// CONSULTER L'HISTORIQUE D'UNE ACTION
router.get("/:diagnosticId/actions/:actionId/history", (req, res) => {
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);
    if (!canAccess(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable." });
    }
    const action = db.prepare(
      "SELECT id FROM pme_diagnostic_actions WHERE id = ? AND diagnostic_id = ?"
    ).get(req.params.actionId, diagnostic.id);
    if (!action) {
      return res.status(404).json({ message: "Action introuvable." });
    }
    const history = db.prepare(`
      SELECT h.*, u.username AS recorded_by_username
      FROM pme_diagnostic_action_history h
      LEFT JOIN users u ON u.id = h.recorded_by
      WHERE h.action_id = ? AND h.diagnostic_id = ?
      ORDER BY h.recorded_at DESC, h.rowid DESC
    `).all(action.id, diagnostic.id);
    res.json(history);
  } catch (error) {
    res.status(500).json({ message: "Impossible de charger l'historique." });
  }
});

// CRÉER UNE ACTION
router.post("/:diagnosticId/actions", (req, res) => {
  let transactionStarted = false;
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const {
      title, description = null,
      itemId = null, responsibleUserId = null,
      dueDate = null, status = "pending",
      result = null, learning = null
    } = req.body;

    if (typeof itemId !== "string" || !itemId.trim()) {
      return res.status(400).json({ message: "Chaque action doit être associée à un constat." });
    }

    if (responsibleUserId !== null &&
        (typeof responsibleUserId !== "string" || !responsibleUserId.trim())) {
      return res.status(400).json({ message: "Identifiant du responsable invalide." });
    }


    if (typeof title !== "string" ||
        !title.trim() || title.length > 160) {
      return res.status(400).json({ message: "Titre invalide." });
    }

    if (description !== null &&
        (typeof description !== "string" || description.length > 3000)) {
      return res.status(400).json({ message: "Description invalide." });
    }

    if (!["pending", "in_progress", "completed", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    if (result !== null &&
        (typeof result !== "string" || result.length > 3000)) {
      return res.status(400).json({ message: "Résultat invalide." });
    }

    if (learning !== null &&
        (typeof learning !== "string" || learning.length > 3000)) {
      return res.status(400).json({ message: "Apprentissage invalide." });
    }

    if (dueDate !== null &&
        (typeof dueDate !== "string" ||
         !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
         Number.isNaN(Date.parse(dueDate)) ||
         new Date(dueDate).toISOString().slice(0, 10) !== dueDate)) {
      return res.status(400).json({ message: "Échéance invalide." });
    }

    if (itemId !== null) {
      const item = db.prepare(
        "SELECT id FROM pme_diagnostic_items WHERE id = ? AND diagnostic_id = ?"
      ).get(itemId, diagnostic.id);

      if (!item) {
        return res.status(400).json({ message: "Constat associé invalide." });
      }
    }

    if (responsibleUserId !== null) {
      const membership = getMembership(
        responsibleUserId, diagnostic.organization_id
      );

      if (!membership) {
        return res.status(400).json({ message: "Le responsable doit être membre actif de la PME." });
      }
    }

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    const id = randomUUID();

    db.prepare(`
      INSERT INTO pme_diagnostic_actions (
        id, diagnostic_id, item_id, title, description,
        responsible_user_id, due_date, status,
        result, learning, created_by
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      diagnostic.id,
      itemId,
      title.trim(),
      description === null ? null : description.trim(),
      responsibleUserId,
      dueDate,
      status,
      result === null ? null : result.trim(),
      learning === null ? null : learning.trim(),
      req.user.id
    );

    const action = db.prepare(`
      SELECT
        a.*,
        u.username AS responsible_username
      FROM pme_diagnostic_actions a
      LEFT JOIN users u ON u.id = a.responsible_user_id
      WHERE a.id = ?
    `).get(id);

    db.prepare("INSERT INTO pme_diagnostic_action_history (id, action_id, diagnostic_id, status, result, learning, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)").run(randomUUID(), id, diagnostic.id, status, result === null ? null : result.trim(), learning === null ? null : learning.trim(), req.user.id);
    const linkedProject = db.prepare(
      "SELECT project_id FROM project_diagnostics WHERE diagnostic_id = ?"
    ).get(diagnostic.id);

    if (linkedProject) {
      syncDiagnosticAction(db, {
        diagnostic, action,
        projectId: linkedProject.project_id,
        actorId: req.user.id
      });
    }

    db.exec("COMMIT");
    transactionStarted = false;
    res.status(201).json(action);
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Erreur rollback création action :", rollbackError);
      }
    }
    console.error("Erreur création action :", error);
    res.status(500).json({ message: "Impossible de créer l'action." });
  }
});

// MODIFIER UNE ACTION
router.patch("/:diagnosticId/actions/:actionId", (req, res) => {
  let transactionStarted = false;
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const action = db.prepare(
      "SELECT * FROM pme_diagnostic_actions WHERE id = ? AND diagnostic_id = ?"
    ).get(req.params.actionId, diagnostic.id);

    if (!action) {
      return res.status(404).json({ message: "Action introuvable." });
    }

    const {
      title, description, itemId,
      responsibleUserId, dueDate, status,
      result, learning
    } = req.body;

    if (title !== undefined &&
        (typeof title !== "string" ||
         !title.trim() || title.length > 160)) {
      return res.status(400).json({ message: "Titre invalide." });
    }

    if (description !== undefined && description !== null &&
        (typeof description !== "string" || description.length > 3000)) {
      return res.status(400).json({ message: "Description invalide." });
    }

    if (itemId !== undefined && itemId !== null &&
        (typeof itemId !== "string" || !itemId.trim())) {
      return res.status(400).json({ message: "Identifiant du constat invalide." });
    }

    if (responsibleUserId !== undefined && responsibleUserId !== null &&
        (typeof responsibleUserId !== "string" || !responsibleUserId.trim())) {
      return res.status(400).json({ message: "Identifiant du responsable invalide." });
    }

    if (dueDate !== undefined && dueDate !== null &&
        (typeof dueDate !== "string" ||
         !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
         Number.isNaN(Date.parse(dueDate)) ||
         new Date(dueDate).toISOString().slice(0, 10) !== dueDate)) {
      return res.status(400).json({ message: "Échéance invalide." });
    }

    if (status !== undefined &&
        !["pending", "in_progress", "completed", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    if (result !== undefined && result !== null &&
        (typeof result !== "string" || result.length > 3000)) {
      return res.status(400).json({ message: "Résultat invalide." });
    }

    if (learning !== undefined && learning !== null &&
        (typeof learning !== "string" || learning.length > 3000)) {
      return res.status(400).json({ message: "Apprentissage invalide." });
    }

    const nextItemId = itemId === undefined ? action.item_id : itemId;
    const nextResponsibleId = responsibleUserId === undefined
      ? action.responsible_user_id
      : responsibleUserId;

    if (nextItemId !== null) {
      const item = db.prepare(
        "SELECT id FROM pme_diagnostic_items WHERE id = ? AND diagnostic_id = ?"
      ).get(nextItemId, diagnostic.id);

      if (!item) {
        return res.status(400).json({ message: "Constat associé invalide." });
      }
    }

    if (nextResponsibleId !== null) {
      const membership = getMembership(
        nextResponsibleId, diagnostic.organization_id
      );

      if (!membership) {
        return res.status(400).json({ message: "Le responsable doit être membre actif de la PME." });
      }
    }

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    db.prepare(`
      UPDATE pme_diagnostic_actions
      SET title = ?,
          description = ?,
          item_id = ?,
          responsible_user_id = ?,
          due_date = ?,
          status = ?,
          result = ?,
          learning = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND diagnostic_id = ?
    `).run(
      title === undefined ? action.title : title.trim(),
      description === undefined ? action.description : description,
      nextItemId,
      nextResponsibleId,
      dueDate === undefined ? action.due_date : dueDate,
      status === undefined ? action.status : status,
      result === undefined ? action.result : (result === null ? null : result.trim()),
      learning === undefined ? action.learning : (learning === null ? null : learning.trim()),
      action.id,
      diagnostic.id
    );

    const currentAction = db.prepare(
      "SELECT status, result, learning FROM pme_diagnostic_actions WHERE id = ? AND diagnostic_id = ?"
    ).get(action.id, diagnostic.id);

    db.prepare(
      "INSERT INTO pme_diagnostic_action_history (id, action_id, diagnostic_id, status, result, learning, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(randomUUID(), action.id, diagnostic.id, currentAction.status, currentAction.result, currentAction.learning, req.user.id);

    const updatedAction = db.prepare(`
      SELECT
        a.*,
        u.username AS responsible_username
      FROM pme_diagnostic_actions a
      LEFT JOIN users u ON u.id = a.responsible_user_id
      WHERE a.id = ?
    `).get(action.id);

    const linkedProject = db.prepare(
      "SELECT project_id FROM project_diagnostics WHERE diagnostic_id = ?"
    ).get(diagnostic.id);

    if (linkedProject) {
      syncDiagnosticAction(db, {
        diagnostic, action: updatedAction,
        projectId: linkedProject.project_id,
        actorId: req.user.id
      });
    }

    db.exec("COMMIT");
    transactionStarted = false;
    res.json(updatedAction);
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Erreur rollback modification action :", rollbackError);
      }
    }
    console.error("Erreur modification action :", error);
    res.status(500).json({ message: "Impossible de modifier l'action." });
  }
});


// SUPPRIMER UNE ACTION
router.delete("/:diagnosticId/actions/:actionId", (req, res) => {
  let transactionStarted = false;
  try {
    const diagnostic = getDiagnostic(req.params.diagnosticId);

    if (!canAccess(diagnostic, req.user.id) ||
        !canManage(diagnostic, req.user.id)) {
      return res.status(404).json({ message: "Diagnostic introuvable ou accès refusé." });
    }

    const action = db.prepare(
      "SELECT * FROM pme_diagnostic_actions WHERE id = ? AND diagnostic_id = ?"
    ).get(req.params.actionId, diagnostic.id);

    if (!action) {
      return res.status(404).json({ message: "Action introuvable." });
    }

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    db.prepare(`
      UPDATE pme_diagnostic_actions
      SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND diagnostic_id = ?
    `).run(action.id, diagnostic.id);

    db.prepare(`
      INSERT INTO pme_diagnostic_action_history
      (id, action_id, diagnostic_id, status, result, learning, recorded_by)
      VALUES (?, ?, ?, 'cancelled', ?, ?, ?)
    `).run(randomUUID(), action.id, diagnostic.id, action.result, action.learning, req.user.id);

    const linkedProject = db.prepare(
      "SELECT project_id FROM project_diagnostics WHERE diagnostic_id = ?"
    ).get(diagnostic.id);

    if (linkedProject) {
      syncDiagnosticAction(db, {
        diagnostic,
        action: { ...action, status: "cancelled" },
        projectId: linkedProject.project_id,
        actorId: req.user.id
      });
    }

    db.exec("COMMIT");
    transactionStarted = false;
    return res.json({ message: "Action annulée. Son historique est conservé." });
  } catch (error) {
    if (transactionStarted) {
      try { db.exec("ROLLBACK"); } catch {}
    }
    console.error("Erreur annulation action :", error);
    return res.status(500).json({ message: "Impossible d'annuler l'action." });
  }
});

export default router;
