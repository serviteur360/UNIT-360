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
        metadata: record.metadata_json
          ? JSON.parse(record.metadata_json)
          : {}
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

    const id = randomUUID();

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    // Vérifier les rattachements KETHA dans l'organisation active.
    const rejectEntity = (status, payload) => {
      db.exec("ROLLBACK");
      transactionStarted = false;
      return res.status(status).json(payload);
    };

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

export default router;
