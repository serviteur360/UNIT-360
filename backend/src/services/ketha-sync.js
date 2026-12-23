import { randomUUID } from "node:crypto";

function getKethaRecord(db, organizationId, recordType, actionId, sourceKind) {
  const records = db.prepare(`
    SELECT id, author_id, title, content, verification_status,
           related_record_id, metadata_json
    FROM intelligence_records
    WHERE organization_id = ?
      AND record_type = ?
      AND confidentiality = 'organization'
      AND archived_at IS NULL
  `).all(organizationId, recordType);

  return records.find(record => {
    try {
      const metadata = JSON.parse(record.metadata_json || "{}");
      return metadata.framework === "KETHA" &&
        metadata.source_action_id === actionId &&
        metadata.source_kind === sourceKind;
    } catch {
      return false;
    }
  }) || null;
}

function writeAudit(db, organizationId, actorId, action, recordId, details) {
  db.prepare(`
    INSERT INTO audit_logs (
      id, organization_id, actor_id,
      action, entity_type, entity_id, metadata_json
    )
    VALUES (?, ?, ?, ?, 'intelligence_record', ?, ?)
  `).run(
    randomUUID(),
    organizationId,
    actorId,
    action,
    recordId,
    JSON.stringify({ framework: "KETHA", ...details })
  );
}

function upsertKethaRecord(db, {
  organizationId,
  actorId,
  action,
  recordType,
  sourceKind,
  title,
  content,
  relatedRecordId = null
}) {
  const existing = getKethaRecord(
    db, organizationId, recordType, action.id, sourceKind
  );

  const metadata = existing
    ? JSON.parse(existing.metadata_json || "{}")
    : {};

  metadata.framework = "KETHA";
  metadata.phase = recordType === "ACTION" ? "AGIR" : recordType === "LECON" ? "APPRENDRE" : "EVALUER";
  metadata.source_diagnostic_id = action.diagnostic_id;
  metadata.source_action_id = action.id;
  metadata.source_kind = sourceKind;
  metadata.project_id = action.project_id;
  metadata.workflow = metadata.workflow || {};

  if (!existing) {
    const id = randomUUID();

    db.prepare(`
      INSERT INTO intelligence_records (
        id, organization_id, author_id, record_type,
        title, content, source, verification_status,
        confidentiality, entity_type, entity_id,
        related_record_id, metadata_json
      )
      VALUES (?, ?, ?, ?, ?, ?, 'PME_DIAGNOSTIC',
              'unverified', 'organization', 'project', ?, ?, ?)
    `).run(
      id,
      organizationId,
      actorId,
      recordType,
      title,
      content,
      action.project_id,
      relatedRecordId,
      JSON.stringify(metadata)
    );

    writeAudit(
      db, organizationId, actorId,
      "ketha_record_synchronized", id,
      { record_type: recordType, source_action_id: action.id, source_kind: sourceKind }
    );

    return { id, created: true, changed: true };
  }

  const contentChanged = existing.content !== content;
  const titleChanged = existing.title !== title;
  const relationChanged = existing.related_record_id !== relatedRecordId;

  if (!contentChanged && !titleChanged && !relationChanged) {
    return { id: existing.id, created: false, changed: false };
  }

  if (recordType === "LECON" && (contentChanged || titleChanged || relationChanged)) {
    metadata.workflow = {
      ...metadata.workflow,
      capitalization_status: "revoked",
      capitalization_revoked_at: new Date().toISOString(),
      capitalization_revoked_reason: "La leçon ou son résultat source a été modifié."
    };
    delete metadata.workflow.capitalization_approved_by;
    delete metadata.workflow.capitalization_approved_at;

    writeAudit(
      db, organizationId, actorId,
      "ketha_capitalization_invalidated", existing.id,
      { source_action_id: action.id, reason: "lesson_content_or_source_changed" }
    );
  }

  if (recordType === "RESULTAT" && contentChanged) {
    metadata.workflow = {
      ...metadata.workflow,
      verification_status: "unverified"
    };
    delete metadata.workflow.verified_by;
    delete metadata.workflow.verified_at;

    const lessons = db.prepare(`
      SELECT id, metadata_json, related_record_id
      FROM intelligence_records
      WHERE organization_id = ?
        AND record_type = 'LECON'
        AND confidentiality = 'organization'
        AND archived_at IS NULL
    `).all(organizationId);

    for (const lesson of lessons) {
      let lessonMetadata;
      try {
        lessonMetadata = JSON.parse(lesson.metadata_json || "{}");
      } catch {
        continue;
      }

      const belongsToChangedResult =
        lesson.related_record_id === existing.id ||
        lessonMetadata.source_action_id === action.id;

      if (
        lessonMetadata.framework !== "KETHA" ||
        lessonMetadata.source_kind !== "learning" ||
        !belongsToChangedResult
      ) continue;

      lessonMetadata.workflow = {
        ...lessonMetadata.workflow,
        capitalization_status: "revoked",
        capitalization_revoked_at: new Date().toISOString(),
        capitalization_revoked_reason: "Le résultat source a été modifié."
      };
      delete lessonMetadata.workflow.capitalization_approved_by;
      delete lessonMetadata.workflow.capitalization_approved_at;

      db.prepare(`
        UPDATE intelligence_records
        SET metadata_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND organization_id = ?
      `).run(JSON.stringify(lessonMetadata), lesson.id, organizationId);

      writeAudit(
        db, organizationId, actorId,
        "ketha_capitalization_invalidated",
        lesson.id,
        { source_action_id: action.id, reason: "source_result_changed" }
      );
    }
  }

  db.prepare(`
    UPDATE intelligence_records
    SET title = ?, content = ?, related_record_id = ?,
        metadata_json = ?,
        verification_status = CASE
          WHEN ? = 'RESULTAT' AND ? = 1 THEN 'unverified'
          ELSE verification_status
        END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND organization_id = ?
  `).run(
    title,
    content,
    relatedRecordId,
    JSON.stringify(metadata),
    recordType,
    contentChanged ? 1 : 0,
    existing.id,
    organizationId
  );

  writeAudit(
    db, organizationId, actorId,
    "ketha_record_updated", existing.id,
    { record_type: recordType, source_action_id: action.id, source_kind: sourceKind }
  );

  return { id: existing.id, created: false, changed: true };
}

export function syncDiagnosticAction(db, {
  diagnostic,
  action,
  projectId,
  actorId
}) {
  if (!diagnostic || !action || !projectId || !actorId) {
    throw new Error("Données insuffisantes pour synchroniser une action KETHA.");
  }

  const organizationId = diagnostic.organization_id;

  const finding = action.item_id
    ? db.prepare(`
        SELECT description, recommendation
        FROM pme_diagnostic_items
        WHERE id = ? AND diagnostic_id = ?
      `).get(action.item_id, diagnostic.id)
    : null;

  const description = [
    action.description || "",
    finding?.description ? "Constat d'origine : " + finding.description : "",
    finding?.recommendation ? "Recommandation : " + finding.recommendation : "",
    "Action source : " + action.id
  ].filter(Boolean).join("\n\n").slice(0, 10000);

  const taskStatus = ["pending", "in_progress", "completed", "cancelled"]
    .includes(action.status) ? action.status : "pending";

  db.prepare(`
    INSERT OR IGNORE INTO tasks (
      id, organization_id, project_id, title, description,
      status, assigned_to, due_date, created_by,
      source_action_id, source_item_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    organizationId,
    projectId,
    action.title.slice(0, 200),
    description,
    taskStatus,
    action.responsible_user_id,
    action.due_date,
    actorId,
    action.id,
    action.item_id
  );

  const task = db.prepare(`
    SELECT id FROM tasks
    WHERE source_action_id = ? AND organization_id = ?
  `).get(action.id, organizationId);

  if (!task) {
    throw new Error("La tâche liée à l'action PME n'a pas pu être retrouvée.");
  }

  db.prepare(`
    UPDATE tasks
    SET project_id = ?, title = ?, description = ?,
        status = ?, assigned_to = ?, due_date = ?
    WHERE id = ? AND organization_id = ?
  `).run(
    projectId,
    action.title.slice(0, 200),
    description,
    taskStatus,
    action.responsible_user_id,
    action.due_date,
    task.id,
    organizationId
  );

  action.project_id = projectId;

  upsertKethaRecord(db, {
    organizationId,
    actorId,
    action,
    recordType: "ACTION",
    sourceKind: "action",
    title: action.title.slice(0, 160),
    content: [
      action.description || action.title,
      "Statut de l'action : " + taskStatus
    ].join("\n\n").slice(0, 3000)
  });

  let resultRecord = getKethaRecord(
    db, organizationId, "RESULTAT", action.id, "result"
  );

  if (action.result && action.result.trim()) {
    const result = upsertKethaRecord(db, {
      organizationId,
      actorId,
      action,
      recordType: "RESULTAT",
      sourceKind: "result",
      title: ("Résultat : " + action.title).slice(0, 160),
      content: action.result.trim().slice(0, 3000)
    });

    resultRecord = { id: result.id };
  } else if (resultRecord) {
    upsertKethaRecord(db, {
      organizationId,
      actorId,
      action,
      recordType: "RESULTAT",
      sourceKind: "result",
      title: ("Résultat retiré : " + action.title).slice(0, 160),
      content: "Résultat retiré de l'action source. Une nouvelle évaluation humaine est nécessaire."
    });
    resultRecord = getKethaRecord(
      db, organizationId, "RESULTAT", action.id, "result"
    );
  }

  const learningRecord = getKethaRecord(
    db, organizationId, "LECON", action.id, "learning"
  );

  if (action.learning && action.learning.trim()) {
    upsertKethaRecord(db, {
      organizationId,
      actorId,
      action,
      recordType: "LECON",
      sourceKind: "learning",
      title: ("Leçon : " + action.title).slice(0, 160),
      content: action.learning.trim().slice(0, 3000),
      relatedRecordId: resultRecord?.id || null
    });
  } else if (learningRecord) {
    upsertKethaRecord(db, {
      organizationId,
      actorId,
      action,
      recordType: "LECON",
      sourceKind: "learning",
      title: ("Leçon retirée : " + action.title).slice(0, 160),
      content: "Leçon retirée de l'action source. Une nouvelle évaluation humaine est nécessaire.",
      relatedRecordId: null
    });
  }

  return { taskId: task.id, resultRecordId: resultRecord?.id || null };
}

export function syncDiagnosticActions(db, {
  diagnostic,
  actions,
  projectId,
  actorId
}) {
  const results = [];

  for (const action of actions) {
    results.push(syncDiagnosticAction(db, {
      diagnostic,
      action,
      projectId,
      actorId
    }));
  }

  return results;
}
