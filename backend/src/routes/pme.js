import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

router.use(authenticate);

function getMembership(userId, organizationId) {
  return db.prepare(`
    SELECT id, role, status
    FROM memberships
    WHERE user_id = ?
      AND organization_id = ?
      AND status = 'active'
  `).get(userId, organizationId);
}

function audit(organizationId, actorId, action, entityId, metadata) {
  db.prepare(`
    INSERT INTO audit_logs (
      id, organization_id, actor_id,
      action, entity_type, entity_id, metadata_json
    )
    VALUES (?, ?, ?, ?, 'pme', ?, ?)
  `).run(
    randomUUID(),
    organizationId,
    actorId,
    action,
    entityId,
    JSON.stringify(metadata)
  );
}

function optionalText(value, field) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`Le champ ${field} doit être du texte.`);
  }

  return value.trim();
}

function validateEmployeeCount(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw new Error("Le nombre d'employés doit être un entier positif ou nul.");
  }

  return value;
}

// LISTE DES PME ACCESSIBLES
router.get("/", (req, res) => {
  try {
    const pmes = db.prepare(`
      SELECT
        o.id, o.name, o.slug,
        d.sector, d.legal_form, d.manager_name,
        d.phone, d.email, d.address,
        d.employee_count, d.created_at, d.updated_at,
        m.role
      FROM memberships m
      JOIN organizations o ON o.id = m.organization_id
      JOIN pme_details d ON d.organization_id = o.id
      WHERE m.user_id = ?
        AND m.status = 'active'
        AND o.organization_type = 'company'
      ORDER BY d.created_at DESC
    `).all(req.user.id);


    const userExists = db.prepare(
      "SELECT COUNT(*) AS total FROM users WHERE id = ?"
    ).get(req.user.id).total;

    const activeMemberships = db.prepare(
      "SELECT COUNT(*) AS total FROM memberships WHERE user_id = ? AND status = 'active'"
    ).get(req.user.id).total;

    const companyMemberships = db.prepare(`
      SELECT COUNT(*) AS total
      FROM memberships m
      JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ?
        AND m.status = 'active'
        AND o.organization_type = 'company'
    `).get(req.user.id).total;

    const totalPmeDetails = db.prepare(
      "SELECT COUNT(*) AS total FROM pme_details"
    ).get().total;

    console.info("[PME_DIAGNOSTIC]", JSON.stringify({
      userExists,
      activeMemberships,
      companyMemberships,
      totalPmeDetails,
      accessiblePmes: pmes.length
    }));

    res.json({ total: pmes.length, pmes });
  } catch (error) {
    console.error("Erreur liste PME :", error);
    res.status(500).json({ error: "Impossible de charger les PME." });
  }
});

// CONSULTER UNE PME
router.get("/:id", (req, res) => {
  try {
    const membership = getMembership(req.user.id, req.params.id);

    if (!membership) {
      return res.status(403).json({ error: "Accès non autorisé à cette PME." });
    }

    const pme = db.prepare(`
      SELECT
        o.id, o.name, o.slug,
        d.sector, d.legal_form, d.manager_name,
        d.phone, d.email, d.address,
        d.employee_count, d.created_at, d.updated_at,
        ? AS role
      FROM organizations o
      JOIN pme_details d ON d.organization_id = o.id
      WHERE o.id = ?
        AND o.organization_type = 'company'
    `).get(membership.role, req.params.id);

    if (!pme) {
      return res.status(404).json({ error: "PME introuvable." });
    }

    res.json({ pme });
  } catch (error) {
    console.error("Erreur consultation PME :", error);
    res.status(500).json({ error: "Impossible de consulter cette PME." });
  }
});

// HISTORIQUE DES ACTIVITÉS D'UNE PME
router.get("/:id/history", (req, res) => {
  try {
    const id = req.params.id;
    const membership = getMembership(req.user.id, id);

    if (!membership) {
      return res.status(403).json({
        error: "Accès non autorisé à l'historique de cette PME."
      });
    }

    const history = db.prepare(`
      SELECT
        a.id,
        a.action,
        a.metadata_json,
        a.created_at,
        u.username,
        u.full_name
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.organization_id = ?
        AND a.entity_id = ?
        AND a.entity_type = 'pme'
      ORDER BY a.created_at DESC, a.rowid DESC
      LIMIT 50
    `).all(id, id).map(entry => {
      let metadata = {};

      try {
        metadata = JSON.parse(entry.metadata_json || "{}");
      } catch {
        metadata = {};
      }

      return {
        id: entry.id,
        action: entry.action,
        date: entry.created_at,
        actor: entry.full_name || entry.username || "Utilisateur inconnu",
        username: entry.username,
        metadata
      };
    });

    res.json({
      total: history.length,
      history
    });
  } catch (error) {
    console.error("Erreur historique PME :", error);
    res.status(500).json({
      error: "Impossible de charger l'historique de cette PME."
    });
  }
});

// CRÉER UNE PME
router.post("/", (req, res) => {
  let transactionStarted = false;

  try {
    const body = req.body || {};

    const ecosystem = db.prepare(`
      SELECT id
      FROM organizations
      WHERE slug = 'unite-360'
        AND organization_type = 'ecosystem'
    `).get();

    if (!ecosystem) {
      return res.status(500).json({ error: "Organisation UNITÉ 360 introuvable." });
    }

    const admin = getMembership(req.user.id, ecosystem.id);

    if (!admin || admin.role !== "admin") {
      return res.status(403).json({
        error: "Seul un administrateur de UNITÉ 360 peut créer une PME."
      });
    }

    const name = optionalText(body.name, "name");
    const sector = optionalText(body.sector, "sector");

    if (!name || !sector) {
      return res.status(400).json({
        error: "Le nom et le secteur de la PME sont obligatoires."
      });
    }

    const legalForm = optionalText(body.legal_form, "legal_form");
    const managerName = optionalText(body.manager_name, "manager_name");
    const phone = optionalText(body.phone, "phone");
    const email = optionalText(body.email, "email");
    const address = optionalText(body.address, "address");
    const employeeCount = validateEmployeeCount(body.employee_count);

    const id = randomUUID();
    const slug = name.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") + "-" + id.slice(0, 8);

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    db.prepare(`
      INSERT INTO organizations (
        id, name, slug, organization_type, created_by
      )
      VALUES (?, ?, ?, 'company', ?)
    `).run(id, name, slug, req.user.id);

    db.prepare(`
      INSERT INTO pme_details (
        organization_id, sector, legal_form, manager_name,
        phone, email, address, employee_count
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, sector, legalForm, managerName,
      phone, email, address, employeeCount
    );

    db.prepare(`
      INSERT INTO memberships (
        id, user_id, organization_id, role, status
      )
      VALUES (?, ?, ?, 'advisor', 'active')
    `).run(randomUUID(), req.user.id, id);

    audit(id, req.user.id, "pme_created", id, {
      name,
      sector
    });

    db.exec("COMMIT");
    transactionStarted = false;

    res.status(201).json({
      message: "PME créée avec succès.",
      pme: { id, name, slug, sector, role: "advisor" }
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Erreur rollback PME :", rollbackError);
      }
    }

    console.error("Erreur création PME :", error);
    res.status(400).json({
      error: error.message || "Impossible de créer la PME."
    });
  }
});

// MODIFIER UNE PME
router.put("/:id", (req, res) => {
  let transactionStarted = false;

  try {
    const id = req.params.id;
    const body = req.body || {};
    const membership = getMembership(req.user.id, id);

    if (!membership || !["admin", "advisor"].includes(membership.role)) {
      return res.status(403).json({
        error: "Vous n'avez pas le droit de modifier cette PME."
      });
    }

    const current = db.prepare(`
      SELECT o.id
      FROM organizations o
      JOIN pme_details d ON d.organization_id = o.id
      WHERE o.id = ?
        AND o.organization_type = 'company'
    `).get(id);

    if (!current) {
      return res.status(404).json({ error: "PME introuvable." });
    }

    const organizationFields = [];
    const detailFields = [];
    const changedFields = [];

    if (Object.hasOwn(body, "name")) {
      const name = optionalText(body.name, "name");

      if (!name) {
        return res.status(400).json({
          error: "Le nom de la PME ne peut pas être vide."
        });
      }

      organizationFields.push(name);
      changedFields.push("name");
    }

    const textFields = {
      sector: "sector",
      legal_form: "legal_form",
      manager_name: "manager_name",
      phone: "phone",
      email: "email",
      address: "address"
    };

    for (const [field, column] of Object.entries(textFields)) {
      if (Object.hasOwn(body, field)) {
        const value = optionalText(body[field], field);

        if (field === "sector" && !value) {
          return res.status(400).json({
            error: "Le secteur ne peut pas être vide."
          });
        }

        detailFields.push({ column, value });
        changedFields.push(field);
      }
    }

    if (Object.hasOwn(body, "employee_count")) {
      detailFields.push({
        column: "employee_count",
        value: validateEmployeeCount(body.employee_count)
      });
      changedFields.push("employee_count");
    }

    if (changedFields.length === 0) {
      return res.status(400).json({
        error: "Aucune information à modifier."
      });
    }

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    if (organizationFields.length > 0) {
      db.prepare(`
        UPDATE organizations
        SET name = ?
        WHERE id = ?
      `).run(organizationFields[0], id);
    }

    for (const field of detailFields) {
      db.prepare(`
        UPDATE pme_details
        SET ${field.column} = ?, updated_at = CURRENT_TIMESTAMP
        WHERE organization_id = ?
      `).run(field.value, id);
    }

    audit(id, req.user.id, "pme_updated", id, {
      modified_fields: changedFields
    });

    db.exec("COMMIT");
    transactionStarted = false;

    const updated = db.prepare(`
      SELECT
        o.id, o.name, o.slug,
        d.sector, d.legal_form, d.manager_name,
        d.phone, d.email, d.address,
        d.employee_count, d.created_at, d.updated_at
      FROM organizations o
      JOIN pme_details d ON d.organization_id = o.id
      WHERE o.id = ?
    `).get(id);

    res.json({
      message: "PME modifiée avec succès.",
      pme: updated
    });

  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Erreur rollback PME :", rollbackError);
      }
    }

    console.error("Erreur modification PME :", error);
    res.status(400).json({
      error: error.message || "Impossible de modifier cette PME."
    });
  }
});

export default router;
