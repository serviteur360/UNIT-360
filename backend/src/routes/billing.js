import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import {
  authenticate,
  requireOrganizationMembership
} from "../middleware/authenticate.js";

const router = Router();
router.use(authenticate);

const RATE = 10;
const canManage = req =>
  ["admin", "advisor"].includes(req.membership?.role);

const canReview = req =>
  ["admin", "advisor", "entrepreneur"].includes(req.membership?.role);

// Consulter les prestations
router.get("/entries", requireOrganizationMembership, (req, res) => {
  const rows = db.prepare(`
    SELECT e.*, u.full_name AS submitted_name,
           a.full_name AS approved_name
    FROM service_entries e
    LEFT JOIN users u ON u.id=e.submitted_by
    LEFT JOIN users a ON a.id=e.approved_by
    WHERE e.organization_id=?
    ORDER BY e.created_at DESC
  `).all(req.organizationId);

  res.json({ entries: rows, hourly_rate: RATE });
});

// Déclarer une prestation
router.post("/entries", requireOrganizationMembership, (req, res) => {
  try {
    const { serviceType, projectId, description } = req.body;
    const hours = Number(req.body.hours);

    if (!["pme", "project"].includes(serviceType))
      return res.status(400).json({ error: "Type de prestation invalide." });

    if (!Number.isFinite(hours) || hours <= 0 || hours > 24)
      return res.status(400).json({ error: "Les heures doivent être comprises entre 0 et 24." });

    if (typeof description !== "string" ||
        description.trim().length < 5 || description.length > 2000)
      return res.status(400).json({ error: "Description invalide." });

    if (serviceType === "pme") {
      const pme = db.prepare(
        "SELECT organization_id FROM pme_details WHERE organization_id=?"
      ).get(req.organizationId);

      if (!pme)
        return res.status(400).json({ error: "Aucune fiche PME pour cette organisation." });
    }

    if (serviceType === "project") {
      const project = db.prepare(
        "SELECT id FROM projects WHERE id=? AND organization_id=?"
      ).get(projectId, req.organizationId);

      if (!project)
        return res.status(400).json({ error: "Projet introuvable dans cette organisation." });
    }

    const id = randomUUID();
    const roundedHours = Math.round(hours * 100) / 100;

    db.prepare(`
      INSERT INTO service_entries
      (id, organization_id, service_type, project_id, description,
       hours, hourly_rate, amount, submitted_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, req.organizationId, serviceType,
      serviceType === "project" ? projectId : null,
      description.trim(), roundedHours, RATE,
      Math.round(roundedHours * RATE * 100) / 100,
      req.user.id
    );

    res.status(201).json({
      message: "Prestation déclarée, en attente de validation.",
      id,
      hours: roundedHours,
      hourly_rate: RATE,
      amount: roundedHours * RATE,
      status: "pending"
    });
  } catch (error) {
    console.error("Déclaration prestation :", error);
    res.status(500).json({ error: "Impossible d'enregistrer la prestation." });
  }
});

// Valider ou refuser une prestation
router.patch("/entries/:id/review", requireOrganizationMembership, (req, res) => {
  if (!canReview(req))
    return res.status(403).json({ error: "Validation réservée aux administrateurs et conseillers." });

  const entry = db.prepare(`
    SELECT * FROM service_entries
    WHERE id=? AND organization_id=?
  `).get(req.params.id, req.organizationId);

  if (!entry)
    return res.status(404).json({ error: "Prestation introuvable." });

  if (entry.submitted_by === req.user.id)
    return res.status(403).json({ error: "Vous ne pouvez pas valider vos propres heures." });

  if (entry.status !== "pending")
    return res.status(409).json({ error: "Cette prestation a déjà été traitée." });

  const decision = req.body.decision;
  if (!["approved", "rejected"].includes(decision))
    return res.status(400).json({ error: "Décision invalide." });

  db.prepare(`
    UPDATE service_entries
    SET status=?, approved_by=?, approved_at=CURRENT_TIMESTAMP
    WHERE id=? AND organization_id=? AND status='pending'
  `).run(decision, req.user.id, entry.id, req.organizationId);

  res.json({ message: "Décision enregistrée.", status: decision });
});

// Consulter les factures
router.get("/invoices", requireOrganizationMembership, (req, res) => {
  const invoices = db.prepare(`
    SELECT i.*, u.full_name AS created_by_name
    FROM service_invoices i
    LEFT JOIN users u ON u.id=i.created_by
    WHERE i.organization_id=?
    ORDER BY i.created_at DESC
  `).all(req.organizationId);

  res.json({ invoices });
});

// Créer une facture à partir de prestations validées
router.post("/invoices", requireOrganizationMembership, (req, res) => {
  if (!canManage(req))
    return res.status(403).json({ error: "Création de facture réservée aux administrateurs et conseillers." });

  const ids = req.body.entryIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 ||
      ids.some(id => typeof id !== "string") ||
      new Set(ids).size !== ids.length)
    return res.status(400).json({ error: "Sélection de prestations invalide." });

  let invoiceId;

  try {
    db.exec("BEGIN IMMEDIATE");

    const placeholders = ids.map(() => "?").join(",");
    const entries = db.prepare(`
      SELECT * FROM service_entries
      WHERE organization_id=?
        AND status='approved'
        AND id IN (${placeholders})
    `).all(req.organizationId, ...ids);

    if (entries.length !== ids.length) {
      db.exec("ROLLBACK");
      return res.status(400).json({
        error: "Toutes les prestations doivent être validées et appartenir à cette organisation."
      });
    }

    const totalHours = entries.reduce((sum, e) => sum + e.hours, 0);
    const totalAmount = Math.round(totalHours * RATE * 100) / 100;
    invoiceId = randomUUID();
    const invoiceNumber =
      "U360-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") +
      "-" + invoiceId.slice(0, 8).toUpperCase();

    db.prepare(`
      INSERT INTO service_invoices
      (id, organization_id, invoice_number, total_hours,
       hourly_rate, total_amount, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      invoiceId, req.organizationId, invoiceNumber,
      totalHours, RATE, totalAmount, req.user.id
    );

    const addItem = db.prepare(`
      INSERT INTO service_invoice_items (invoice_id, service_entry_id)
      VALUES (?, ?)
    `);

    const markInvoiced = db.prepare(`
      UPDATE service_entries SET status='invoiced'
      WHERE id=? AND status='approved'
    `);

    for (const entry of entries) {
      addItem.run(invoiceId, entry.id);
      markInvoiced.run(entry.id);
    }

    db.exec("COMMIT");

    res.status(201).json({
      message: "Facture créée.",
      invoice: {
        id: invoiceId, invoice_number: invoiceNumber,
        total_hours: totalHours, hourly_rate: RATE,
        total_amount: totalAmount, currency: "USD",
        status: "pending"
      }
    });
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    console.error("Création facture :", error);
    res.status(500).json({ error: "Impossible de créer la facture." });
  }
});

// Enregistrer le paiement d'une facture
router.patch("/invoices/:id/payment", requireOrganizationMembership, (req, res) => {
  if (!canManage(req))
    return res.status(403).json({ error: "Action réservée aux administrateurs et conseillers." });

  const method = typeof req.body.paymentMethod === "string"
    ? req.body.paymentMethod.trim() : "";
  const reference = typeof req.body.paymentReference === "string"
    ? req.body.paymentReference.trim() : "";

  if (method.length < 2 || method.length > 80 ||
      reference.length < 2 || reference.length > 160) {
    return res.status(400).json({
      error: "Le moyen de paiement et sa référence sont obligatoires."
    });
  }

  const invoice = db.prepare(`
    SELECT * FROM service_invoices
    WHERE id=? AND organization_id=?
  `).get(req.params.id, req.organizationId);

  if (!invoice)
    return res.status(404).json({ error: "Facture introuvable." });

  if (invoice.status !== "pending")
    return res.status(409).json({ error: "Cette facture a déjà été traitée." });

  try {
    db.exec("BEGIN IMMEDIATE");

    const result = db.prepare(`
      UPDATE service_invoices
      SET status='paid', paid_by=?, paid_at=CURRENT_TIMESTAMP,
          payment_method=?, payment_reference=?
      WHERE id=? AND organization_id=? AND status='pending'
    `).run(req.user.id, method, reference, invoice.id, req.organizationId);

    if (result.changes !== 1) {
      db.exec("ROLLBACK");
      return res.status(409).json({ error: "La facture a déjà été traitée." });
    }

    db.prepare(`
      UPDATE service_entries SET status='paid'
      WHERE id IN (
        SELECT service_entry_id FROM service_invoice_items
        WHERE invoice_id=?
      )
    `).run(invoice.id);

    db.exec("COMMIT");
    res.json({ message: "Paiement vérifié et enregistré.", status: "paid" });
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    console.error("Paiement facture :", error);
    res.status(500).json({ error: "Impossible d'enregistrer le paiement." });
  }
});

export default router;
