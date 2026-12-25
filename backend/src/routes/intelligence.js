import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

router.use(authenticate);

const RECORD_TYPES = [
  "OBSERVATION", "PREUVE", "PROBLEME", "HYPOTHESE",
  "IDEE", "OPPORTUNITE", "ANALYSE", "DECISION",
  "ACTION", "RESULTAT", "LECON"
];

const ENTITY_TYPES = [
  "pme", "project", "task", "organization",
  "user", "ecosystem", "general"
];

function getMembership(userId, organizationId) {
  return db.prepare(`
    SELECT id, role
    FROM memberships
    WHERE user_id = ?
      AND organization_id = ?
      AND status = 'active'
  `).get(userId, organizationId);
}

function canReadRelated(record, userId) {
  if (!record) return false;

  if (record.confidentiality === "private") {
    return record.author_id === userId;
  }

  return true;
}

// CONSULTER LES ENREGISTREMENTS ACCESSIBLES
router.get("/", (req, res) => {
  try {
    const organizationId = String(
      req.query.organizationId || ""
    ).trim();

    if (!organizationId) {
      return res.status(400).json({
        error: "Identifiant de l'organisation requis."
      });
    }

    const membership = getMembership(req.user.id, organizationId);

    if (!membership) {
      return res.status(403).json({
        error: "Une adhésion active est nécessaire pour consulter cette organisation."
      });
    }

    const records = db.prepare(`
      SELECT
        r.id,
        r.organization_id,
        r.author_id,
        r.record_type,
        r.title,
        r.content,
        r.source,
        r.verification_status,
        r.confidentiality,
        r.entity_type,
        r.entity_id,
        CASE
          WHEN r.related_record_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM intelligence_records linked
            WHERE linked.id = r.related_record_id
              AND linked.organization_id = r.organization_id
              AND linked.archived_at IS NULL
              AND (
                (
                  linked.confidentiality = 'organization'
                  AND ? = 1
                )
                OR (
                  linked.confidentiality = 'private'
                  AND linked.author_id = ?
                )
              )
          )
          THEN r.related_record_id
          ELSE NULL
        END AS related_record_id,
        r.metadata_json,
        r.created_at,
        r.updated_at
      FROM intelligence_records r
      WHERE r.organization_id = ?
        AND r.archived_at IS NULL
        AND (
          (r.confidentiality = 'private' AND r.author_id = ?)
          OR
          (r.confidentiality = 'organization' AND ? = 1)
        )
      ORDER BY r.created_at DESC
      LIMIT 100
    `).all(
      membership ? 1 : 0,
      req.user.id,
      organizationId,
      req.user.id,
      membership ? 1 : 0
    );

    res.json({
      total: records.length,
      records: records.map(record => ({
        ...record,
        metadata: (() => {
          try {
            const parsed = record.metadata_json
              ? JSON.parse(record.metadata_json)
              : {};
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? parsed
              : {};
          } catch {
            return {};
          }
        })()
      }))
    });

  } catch (error) {
    console.error("Erreur consultation intelligence :", error);
    res.status(500).json({
      error: "Impossible de consulter la mémoire intelligente."
    });
  }
});

// CREER UN ENREGISTREMENT
router.post("/", (req, res) => {
  let transactionStarted = false;

  try {
    const body = req.body || {};

    const organizationId = String(
      body.organizationId || ""
    ).trim();

    if (!organizationId) {
      return res.status(400).json({
        error: "Organisation requise."
      });
    }

    const membership = getMembership(req.user.id, organizationId);

    if (!membership) {
      return res.status(403).json({
        error: "Une adhésion active est nécessaire."
      });
    }

    const recordType = String(body.record_type || "").trim();
    const title = typeof body.title === "string"
      ? body.title.trim()
      : "";
    const content = typeof body.content === "string"
      ? body.content.trim()
      : "";

    if (!RECORD_TYPES.includes(recordType)) {
      return res.status(400).json({
        error: "Type d'enregistrement invalide."
      });
    }

    if (!title || title.length > 200 || !content || content.length > 20000) {
      return res.status(400).json({
        error: "Titre ou contenu invalide."
      });
    }

    const confidentiality = body.confidentiality || "organization";

    if (!["private", "organization"].includes(confidentiality)) {
      return res.status(400).json({
        error: "Niveau de confidentialité invalide."
      });
    }

    const source = body.source == null
      ? null
      : String(body.source).trim().slice(0, 1000);

    const entityType = body.entity_type || null;
    const entityId = body.entity_id || null;

    if (
      (entityType === null) !== (entityId === null) ||
      (entityType !== null && !ENTITY_TYPES.includes(entityType))
    ) {
      return res.status(400).json({
        error: "Référence d'entité invalide."
      });
    }


    const relatedRecordId = body.related_record_id || null;

    if (relatedRecordId) {
      const related = db.prepare(`
        SELECT id, organization_id, author_id, confidentiality
        FROM intelligence_records
        WHERE id = ?
          AND archived_at IS NULL
      `).get(relatedRecordId);

      if (
        !related ||
        related.organization_id !== organizationId ||
        !canReadRelated(related, req.user.id)
      ) {
        return res.status(403).json({
          error: "Enregistrement lié inaccessible."
        });
      }
    }

    let metadataJson = null;

    if (body.metadata !== undefined) {
      if (
        !body.metadata ||
        typeof body.metadata !== "object" ||
        Array.isArray(body.metadata)
      ) {
        return res.status(400).json({
          error: "Les métadonnées doivent être un objet."
        });
      }

      metadataJson = JSON.stringify(body.metadata);
    }

    const sourceDiagnosticId = body.metadata?.source_diagnostic_id;

    if (sourceDiagnosticId !== undefined) {
      if (
        recordType !== "DECISION" ||
        body.metadata?.framework !== "KETHA" ||
        confidentiality !== "organization" ||
        typeof sourceDiagnosticId !== "string" ||
        !sourceDiagnosticId.trim()
      ) {
        return res.status(400).json({
          error: "Le rattachement à un diagnostic est réservé aux décisions KETHA partagées."
        });
      }
    }

    const id = randomUUID();

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    // Vérifier les rattachements KETHA dans l'organisation active.
    const rejectEntity = (status, payload) => {
      db.exec("ROLLBACK");
      transactionStarted = false;
      return res.status(status).json(payload);
    };

    if (sourceDiagnosticId !== undefined) {
      const diagnostic = db.prepare(`
        SELECT id, organization_id, confidentiality
        FROM pme_diagnostics
        WHERE id = ?
      `).get(sourceDiagnosticId);

      if (!diagnostic || diagnostic.organization_id !== organizationId) {
        return rejectEntity(403, {
          error: "Diagnostic inaccessible ou appartenant à une autre organisation."
        });
      }

      if (diagnostic.confidentiality !== "organization") {
        return rejectEntity(403, {
          error: "Une décision KETHA ne peut être liée qu'à un diagnostic partagé."
        });
      }
    }

    if (["organization", "project", "task"].includes(entityType)) {
      if (typeof entityId !== "string" || !entityId.trim()) {
        return rejectEntity(400, {
          error: "Identifiant de rattachement invalide."
        });
      }

      if (entityType === "organization" && entityId !== organizationId) {
        return rejectEntity(403, {
          error: "Le rattachement ne correspond pas à cette organisation."
        });
      }

      if (entityType === "project") {
        const project = db.prepare(`
          SELECT id
          FROM projects
          WHERE id = ? AND organization_id = ?
        `).get(entityId, organizationId);

        if (!project) {
          return rejectEntity(400, {
            error: "Projet inexistant ou appartenant à une autre organisation."
          });
        }
      }

      if (entityType === "task") {
        const task = db.prepare(`
          SELECT t.id
          FROM tasks t
          LEFT JOIN projects p
            ON p.id = t.project_id
           AND p.organization_id = t.organization_id
          WHERE t.id = ?
            AND t.organization_id = ?
            AND (t.project_id IS NULL OR p.id IS NOT NULL)
        `).get(entityId, organizationId);

        if (!task) {
          return rejectEntity(400, {
            error: "Tâche inexistante ou appartenant à une autre organisation."
          });
        }
      }
    }


    db.prepare(`
      INSERT INTO intelligence_records (
        id, organization_id, author_id,
        record_type, title, content, source,
        verification_status, confidentiality,
        entity_type, entity_id, related_record_id,
        metadata_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, ?, ?)
    `).run(
      id,
      organizationId,
      req.user.id,
      recordType,
      title,
      content,
      source,
      confidentiality,
      entityType,
      entityId,
      relatedRecordId,
      metadataJson
    );

    if (confidentiality === "organization") {
    db.prepare(`
      INSERT INTO audit_logs (
        id, organization_id, actor_id,
        action, entity_type, entity_id, metadata_json
      )
      VALUES (?, ?, ?, 'intelligence_record_created',
              'intelligence_record', ?, ?)
    `).run(
      randomUUID(),
      organizationId,
      req.user.id,
      id,
      JSON.stringify({ record_type: recordType, confidentiality })
    );
    }

    db.exec("COMMIT");
    transactionStarted = false;

    res.status(201).json({
      message: "Enregistrement créé.",
      record: {
        id,
        organization_id: organizationId,
        author_id: req.user.id,
        record_type: recordType,
        title,
        content,
        verification_status: "unverified",
        confidentiality
      }
    });

  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch {}
    }

    console.error("Erreur création intelligence :", error);
    res.status(500).json({
      error: "Impossible de créer cet enregistrement."
    });
  }
});


/**
 * WORKFLOW KETHA
 * Les déclarations ne deviennent jamais automatiquement des faits vérifiés.
 */
router.patch("/:recordId/workflow", (req, res) => {
  let transactionStarted = false;

  try {
    const organizationId = String(req.body?.organizationId || "").trim();
    const recordId = String(req.params.recordId || "").trim();
    const action = String(req.body?.action || "").trim();

    if (!organizationId || !recordId || !action) {
      return res.status(400).json({
        error: "Organisation, enregistrement et action obligatoires."
      });
    }

    const membership = getMembership(req.user.id, organizationId);
    if (!membership) {
      return res.status(403).json({
        error: "Adhésion active à cette organisation obligatoire."
      });
    }

    const record = db.prepare(`
      SELECT id, organization_id, author_id, record_type,
             verification_status, confidentiality, related_record_id, content, metadata_json
      FROM intelligence_records
      WHERE id = ? AND organization_id = ?
    `).get(recordId, organizationId);

    if (!record) {
      return res.status(404).json({
        error: "Enregistrement introuvable dans cette organisation."
      });
    }

    if (record.confidentiality !== "organization") {
      return res.status(403).json({
        error: "Les validations collectives ne s'appliquent pas aux données privées."
      });
    }

    let metadata;
    try {
      metadata = record.metadata_json
        ? JSON.parse(record.metadata_json)
        : {};
    } catch {
      return res.status(409).json({
        error: "Métadonnées illisibles : validation interrompue."
      });
    }

    if (metadata?.framework !== "KETHA") {
      return res.status(400).json({
        error: "Cet enregistrement ne relève pas du cadre KETHA."
      });
    }

    const isAdmin = membership.role === "admin";
    const isApprover = ["admin", "advisor"].includes(membership.role);
    const workflow = {
      ...(metadata.workflow && typeof metadata.workflow === "object"
        ? metadata.workflow
        : {})
    };

    const hasVerifiedSourceResult = () => {
      if (record.record_type !== "LECON" || !record.related_record_id) {
        return false;
      }

      const result = db.prepare(`
        SELECT id, record_type, verification_status, confidentiality,
               content, metadata_json
        FROM intelligence_records
        WHERE id = ? AND organization_id = ?
          AND archived_at IS NULL
      `).get(record.related_record_id, organizationId);

      if (!result ||
          result.record_type !== "RESULTAT" ||
          result.confidentiality !== "organization" ||
          result.verification_status !== "verified" ||
          result.content.startsWith("Résultat retiré de l'action source.")) {
        return false;
      }

      try {
        const source = JSON.parse(result.metadata_json || "{}");
        const lessonSource = metadata.source_action_id;
        return source.framework === "KETHA" &&
          source.source_kind === "result" &&
          source.source_action_id &&
          (!lessonSource || source.source_action_id === lessonSource);
      } catch {
        return false;
      }
    };

    let verificationStatus = record.verification_status;
    let auditAction = "";
    let message = "";

    switch (action) {
      case "mark_sensitive": {
        if (!isAdmin || record.record_type !== "DECISION") {
          return res.status(403).json({
            error: "Seul l'administrateur peut classer une décision comme stratégique."
          });
        }
        if (workflow.decision_status === "approved") {
          return res.status(409).json({
            error: "Une décision déjà approuvée ne peut pas être reclassée. Elle doit être réexaminée."
          });
        }
        workflow.sensitive = true;
        workflow.sensitivity_marked_by = req.user.id;
        workflow.sensitivity_marked_at = new Date().toISOString();
        auditAction = "ketha_decision_marked_sensitive";
        message = "Décision classée comme stratégique.";
        break;
      }

      case "approve_decision": {
        if (!isApprover || record.record_type !== "DECISION") {
          return res.status(403).json({
            error: "Approbation réservée à l'administrateur ou au conseiller pour une décision KETHA."
          });
        }
        if (workflow.sensitive === true && !isAdmin) {
          return res.status(403).json({
            error: "Une décision stratégique exige l'approbation finale de l'administrateur."
          });
        }
        if (workflow.decision_status === "approved") {
          return res.json({
            message: "Cette décision est déjà approuvée.",
            workflow
          });
        }
        workflow.decision_status = "approved";
        workflow.decision_approved_by = req.user.id;
        workflow.decision_approved_at = new Date().toISOString();
        auditAction = "ketha_decision_approved";
        message = "Décision approuvée.";
        break;
      }

      case "verify": {
        if (!isApprover ||
            !["PREUVE", "RESULTAT"].includes(record.record_type)) {
          return res.status(403).json({
            error: "Vérification réservée à l'administrateur ou au conseiller pour une preuve ou un résultat."
          });
        }
        if (record.author_id === req.user.id) {
          return res.status(403).json({
            error: "L'auteur ne peut pas vérifier son propre enregistrement."
          });
        }
        if (record.verification_status === "verified") {
          return res.json({
            message: "Cet enregistrement est déjà vérifié.",
            verification_status: verificationStatus
          });
        }
        if (record.verification_status === "disputed") {
          return res.status(409).json({
            error: "Un enregistrement contesté doit être réexaminé avant vérification."
          });
        }
        if (record.record_type === "RESULTAT" &&
            record.content.startsWith("Résultat retiré de l'action source.")) {
          return res.status(409).json({
            error: "Un résultat retiré ne peut pas être vérifié."
          });
        }
        verificationStatus = "verified";
        workflow.verified_by = req.user.id;
        workflow.verified_at = new Date().toISOString();
        auditAction = "ketha_record_verified";
        message = "Enregistrement vérifié explicitement.";
        break;
      }

      case "dispute": {
        if (!isApprover ||
            !["PREUVE", "RESULTAT"].includes(record.record_type)) {
          return res.status(403).json({
            error: "Contestation réservée à l'administrateur ou au conseiller pour une preuve ou un résultat."
          });
        }
        if (record.verification_status === "disputed") {
          return res.json({
            message: "Cet enregistrement est déjà contesté.",
            verification_status: verificationStatus
          });
        }
        verificationStatus = "disputed";
        workflow.disputed_by = req.user.id;
        workflow.disputed_at = new Date().toISOString();
        auditAction = "ketha_record_disputed";
        message = "Enregistrement marqué comme contesté.";
        break;
      }

      case "request_capitalization": {
        if (record.record_type !== "LECON" ||
            (record.author_id !== req.user.id && !isApprover)) {
          return res.status(403).json({
            error: "Seul l'auteur ou un approbateur peut proposer la capitalisation d'une leçon."
          });
        }
        if (workflow.capitalization_status === "approved") {
          return res.status(409).json({
            error: "Cette leçon est déjà capitalisée."
          });
        }
        if (!hasVerifiedSourceResult()) {
          return res.status(409).json({
            error: "La leçon doit être reliée à un résultat KETHA vérifié par un administrateur ou un conseiller."
          });
        }
        workflow.capitalization_status = "pending";
        workflow.capitalization_requested_by = req.user.id;
        workflow.capitalization_requested_at = new Date().toISOString();
        auditAction = "ketha_capitalization_requested";
        message = "Demande de capitalisation enregistrée. Approbation humaine requise.";
        break;
      }

      case "approve_capitalization": {
        if (!isApprover || record.record_type !== "LECON") {
          return res.status(403).json({
            error: "Capitalisation réservée à l'administrateur ou au conseiller pour une leçon."
          });
        }
        if (workflow.capitalization_status === "approved") {
          return res.json({
            message: "Cette leçon est déjà capitalisée.",
            workflow
          });
        }
        if (workflow.capitalization_status !== "pending") {
          return res.status(409).json({
            error: "Une demande de capitalisation doit d'abord être soumise."
          });
        }
        if (!hasVerifiedSourceResult()) {
          return res.status(409).json({
            error: "Capitalisation refusée : le résultat source doit être vérifié et toujours valide."
          });
        }
        workflow.capitalization_status = "approved";
        workflow.capitalization_approved_by = req.user.id;
        workflow.capitalization_approved_at = new Date().toISOString();
        auditAction = "ketha_capitalization_approved";
        message = "Leçon capitalisée et autorisée pour réutilisation.";
        break;
      }

      default:
        return res.status(400).json({
          error: "Action de workflow KETHA inconnue."
        });
    }

    metadata.workflow = workflow;

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    const updateResult = db.prepare(`
      UPDATE intelligence_records
      SET metadata_json = ?,
          verification_status = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND organization_id = ?
        AND metadata_json IS ?
        AND verification_status = ?
    `).run(
      JSON.stringify(metadata),
      verificationStatus,
      recordId,
      organizationId,
      record.metadata_json,
      record.verification_status
    );

    if (updateResult.changes !== 1) {
      db.exec("ROLLBACK");
      transactionStarted = false;
      return res.status(409).json({
        error: "Cet enregistrement a été modifié simultanément. Rechargez KETHA avant de réessayer."
      });
    }

    db.prepare(`
      INSERT INTO audit_logs (
        id, organization_id, actor_id,
        action, entity_type, entity_id, metadata_json
      )
      VALUES (?, ?, ?, ?, 'intelligence_record', ?, ?)
    `).run(
      randomUUID(),
      organizationId,
      req.user.id,
      auditAction,
      recordId,
      JSON.stringify({
        framework: "KETHA",
        record_type: record.record_type,
        workflow_action: action,
        verification_status: verificationStatus
      })
    );

    db.exec("COMMIT");
    transactionStarted = false;

    return res.json({
      message,
      recordId,
      verification_status: verificationStatus,
      workflow
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch {}
    }

    console.error("Erreur workflow KETHA :", error);
    return res.status(500).json({
      error: "Impossible de traiter cette étape du workflow KETHA."
    });
  }
});

export default router;
