import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

function membership(userId, organizationId) {
  return db.prepare(`
    SELECT role FROM memberships
    WHERE user_id=? AND organization_id=? AND status='active'
  `).get(userId, organizationId);
}


import { privateUploadDir } from "../db/paths.js";
const uploadDir = privateUploadDir;

const allowedFiles = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".webp": ["image/webp"],
  ".pdf": ["application/pdf"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, randomUUID() + ext);
    }
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedFiles[ext]?.includes(file.mimetype)) {
      return cb(new Error("Format de fichier non autorisé."));
    }
    cb(null, true);
  }
});

function canManageListing(userId, listing) {
  const role = membership(userId, listing.organization_id);
  return Boolean(role && (
    manager(role.role) ||
    (role.role === "entrepreneur" && listing.created_by === userId)
  ));
}

function manager(role) {
  return ["admin", "advisor"].includes(role);
}

// Accès aux documents selon le type d'offre et les droits du membre.
function canAccessListingAttachments(userId, listing) {
  if (canManageListing(userId, listing)) return true;

  if (listing.status !== "published") return false;

  if (listing.access_model === "free") return true;

  if (listing.access_model !== "fixed") return false;

  const listingId = listing.listing_id || listing.id;

  const verifiedPayment = db.prepare(`
    SELECT 1
    FROM marketplace_orders o
    JOIN marketplace_payments p ON p.order_id = o.id
    WHERE o.listing_id = ?
      AND o.buyer_id = ?
      AND p.status = 'verified'
    LIMIT 1
  `).get(listingId, userId);

  return Boolean(verifiedPayment);
}

// Catalogue public : uniquement les offres publiées.
router.get("/catalog", (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT l.id,l.title,l.description,l.listing_type,l.price,
             l.currency,l.access_model,l.created_at,
             (SELECT a.id FROM marketplace_attachments a
              WHERE a.listing_id=l.id
              AND a.mime_type IN ('image/jpeg','image/png','image/webp')
              ORDER BY a.created_at DESC LIMIT 1) AS cover_id,
             o.id AS organization_id,o.name AS organization_name
      FROM marketplace_listings l
      JOIN organizations o ON o.id=l.organization_id
      WHERE l.status='published'
      ORDER BY l.created_at DESC
    `).all();
    res.json(rows);
  } catch (error) {
    console.error("Marketplace catalogue:", error);
    res.status(500).json({ error: "Catalogue indisponible." });
  }
});


// Afficher uniquement les couvertures des offres publiées.
router.get("/covers/:id", (req, res) => {
  const file = db.prepare(`
    SELECT a.stored_name,a.mime_type,l.status
    FROM marketplace_attachments a
    JOIN marketplace_listings l ON l.id=a.listing_id
    WHERE a.id=?
  `).get(req.params.id);

  if (!file || file.status !== "published" ||
      !["image/jpeg","image/png","image/webp"].includes(file.mime_type))
    return res.status(404).json({ error: "Couverture indisponible." });

  const fullPath = path.join(uploadDir, file.stored_name);
  if (!fs.existsSync(fullPath))
    return res.status(404).json({ error: "Fichier indisponible." });

  res.setHeader("Content-Type", file.mime_type);
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(fullPath);
});

router.use(authenticate);


// Commandes reçues par le vendeur et commandes de l'acheteur.
router.get("/orders/mine", (req, res) => {
  const rows = db.prepare(`
    SELECT o.*,l.title,l.created_by AS seller_id,
      (SELECT p.id FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_id,
      (SELECT p.method FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_method,
      (SELECT p.reference FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_reference,
      (SELECT p.status FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_status
    FROM marketplace_orders o
    JOIN marketplace_listings l ON l.id=o.listing_id
    WHERE o.buyer_id=?
    ORDER BY o.created_at DESC
  `).all(req.user.id);
  res.json(rows);
});

router.get("/orders/seller", (req, res) => {
  const rows = db.prepare(`
    SELECT o.*,l.title,l.created_by AS seller_id,l.organization_id,
           u.full_name AS buyer_name,
      (SELECT p.id FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_id,
      (SELECT p.method FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_method,
      (SELECT p.reference FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_reference,
      (SELECT p.status FROM marketplace_payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment_status
    FROM marketplace_orders o
    JOIN marketplace_listings l ON l.id=o.listing_id
    JOIN users u ON u.id=o.buyer_id
    WHERE EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.user_id=? AND m.organization_id=l.organization_id
        AND m.status='active'
        AND (
          m.role IN ('admin','advisor')
          OR (m.role='entrepreneur' AND l.created_by=?)
        )
    )
    ORDER BY o.created_at DESC
  `).all(req.user.id, req.user.id);
  res.json(rows);
});

// Approbation ou refus par le vendeur.
router.patch("/orders/:id/approval", (req, res) => {
  try {
    const order = db.prepare(`
      SELECT o.*,l.organization_id,l.created_by AS created_by FROM marketplace_orders o
      JOIN marketplace_listings l ON l.id=o.listing_id
      WHERE o.id=?
    `).get(req.params.id);
    if (!order) return res.status(404).json({ error: "Commande introuvable." });
    if (!canManageListing(req.user.id, order))
      return res.status(403).json({ error: "Action réservée au vendeur." });
    if (order.approval_status !== "pending")
      return res.status(409).json({ error: "Cette commande a déjà été traitée." });

    const decision = req.body.decision;
    if (!["approved","rejected"].includes(decision))
      return res.status(400).json({ error: "Décision invalide." });

    db.prepare(`
      UPDATE marketplace_orders
      SET approval_status=?,approved_by=?,approved_at=CURRENT_TIMESTAMP,
          rejection_reason=?,status=?
      WHERE id=? AND approval_status='pending'
    `).run(
      decision, req.user.id,
      decision === "rejected" ? String(req.body.reason || "Commande refusée.").slice(0,300) : null,
      decision === "rejected" ? "cancelled" : "pending",
      order.id
    );
    res.json({ id: order.id, approval_status: decision });
  } catch (error) {
    console.error("Approbation commande:", error);
    res.status(500).json({ error: "Traitement de la commande impossible." });
  }
});

// Coordonnées communiquées uniquement à l'acheteur après approbation.
router.get("/orders/:id/payment-info", (req, res) => {
  const order = db.prepare(
    "SELECT buyer_id,approval_status FROM marketplace_orders WHERE id=?"
  ).get(req.params.id);
  if (!order || order.buyer_id !== req.user.id)
    return res.status(404).json({ error: "Commande introuvable." });
  if (order.approval_status !== "approved")
    return res.status(403).json({ error: "Les informations seront disponibles après approbation." });

  res.json({
    mpesa: process.env.MARKETPLACE_PAYMENT_M_PESA || null,
    whatsapp: process.env.MARKETPLACE_CONTACT_WHATSAPP || null,
    email: process.env.MARKETPLACE_CONTACT_EMAIL || null
  });
});

// Suivi de préparation et livraison par le vendeur.
router.patch("/orders/:id/status", (req, res) => {
  const order = db.prepare(`
    SELECT o.*,l.organization_id,l.created_by AS created_by
    FROM marketplace_orders o JOIN marketplace_listings l ON l.id=o.listing_id
    WHERE o.id=?
  `).get(req.params.id);
  if (!order) return res.status(404).json({ error: "Commande introuvable." });
  if (!canManageListing(req.user.id, order))
    return res.status(403).json({ error: "Action réservée au vendeur." });

  const hasVerifiedPayment = db.prepare(`
    SELECT 1 FROM marketplace_payments
    WHERE order_id=? AND status='verified'
    LIMIT 1
  `).get(order.id);

  if (!hasVerifiedPayment)
    return res.status(403).json({
      error: "Un paiement vérifié est requis pour faire progresser cette commande."
    });

  const next = req.body.status;
  const allowed = {
    confirmed: ["processing"],
    processing: ["completed"]
  };
  if (!allowed[order.status]?.includes(next))
    return res.status(400).json({ error: "Transition de commande invalide." });

  db.prepare("UPDATE marketplace_orders SET status=? WHERE id=?")
    .run(next, order.id);
  res.json({ id: order.id, status: next });
});

// Mes offres
router.get("/mine", (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT l.*,o.name AS organization_name
      FROM marketplace_listings l
      JOIN organizations o ON o.id=l.organization_id
      WHERE l.created_by=?
      ORDER BY l.created_at DESC
    `).all(req.user.id);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: "Impossible de charger vos offres." });
  }
});

// Créer une offre
router.post("/listings", (req, res) => {
  try {
    const { organizationId,title,description,listingType,price,currency,accessModel } = req.body;
    const role = membership(req.user.id, organizationId);

    if (!role) return res.status(403).json({ error: "Adhésion active requise." });
    if (!["admin", "advisor", "entrepreneur"].includes(role.role))
      return res.status(403).json({ error: "Votre rôle ne permet pas de créer une offre." });
    if (!title?.trim() || title.trim().length > 200)
      return res.status(400).json({ error: "Titre obligatoire (200 caractères maximum)." });
    if (!["product","service","book"].includes(listingType))
      return res.status(400).json({ error: "Type d'offre invalide." });
    if (!["fixed","quote","free"].includes(accessModel || "quote"))
      return res.status(400).json({ error: "Mode d'accès invalide." });
    if (accessModel === "fixed" && (!Number.isFinite(price) || price < 0))
      return res.status(400).json({ error: "Prix fixe invalide." });

    const id = randomUUID();
    db.prepare(`
      INSERT INTO marketplace_listings
      (id,organization_id,created_by,title,description,listing_type,price,currency,access_model)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(
      id,organizationId,req.user.id,title.trim(),
      typeof description === "string" ? description.slice(0,10000) : "",
      listingType,accessModel === "fixed" ? price : null,
      currency === "CDF" ? "CDF" : "USD",accessModel || "quote"
    );

    res.status(201).json({ id,status:"draft",message:"Offre enregistrée en brouillon." });
  } catch (error) {
    console.error("Marketplace création offre:", error);
    res.status(500).json({ error: "Impossible de créer cette offre." });
  }
});


// Importer des photos et documents dans une offre.
router.post("/listings/:id/attachments", (req, res, next) => {
  const listing = db.prepare(
    "SELECT * FROM marketplace_listings WHERE id=?"
  ).get(req.params.id);

  if (!listing) return res.status(404).json({ error: "Offre introuvable." });
  if (!canManageListing(req.user.id, listing))
    return res.status(403).json({ error: "Accès refusé." });

  upload.array("files", 8)(req, res, (error) => {
    if (error) {
      const message = error.code === "LIMIT_FILE_SIZE"
        ? "Chaque fichier doit faire au maximum 10 Mo."
        : error.code === "LIMIT_FILE_COUNT"
          ? "Maximum 8 fichiers par offre."
          : error.message || "Importation impossible.";
      return res.status(400).json({ error: message });
    }
    next();
  });
}, (req, res) => {
  const saved = [];
  try {
    const listing = db.prepare(
      "SELECT * FROM marketplace_listings WHERE id=?"
    ).get(req.params.id);

    const existing = db.prepare(
      "SELECT COUNT(*) AS total FROM marketplace_attachments WHERE listing_id=?"
    ).get(listing.id).total;

    if (existing + (req.files || []).length > 8) {
      for (const file of req.files || []) fs.unlinkSync(file.path);
      return res.status(400).json({ error: "Maximum 8 pièces jointes par offre." });
    }

    const insert = db.prepare(`
      INSERT INTO marketplace_attachments
      (id,listing_id,uploaded_by,original_name,stored_name,mime_type,file_size)
      VALUES (?,?,?,?,?,?,?)
    `);

    for (const file of req.files || []) {
      const id = randomUUID();
      const originalName = path.basename(file.originalname).slice(0, 240);
      insert.run(
        id, listing.id, req.user.id, originalName,
        file.filename, file.mimetype, file.size
      );
      saved.push({ id, name: originalName, type: file.mimetype, size: file.size });
    }

    res.status(201).json({ attachments: saved });
  } catch (error) {
    for (const file of req.files || []) {
      try { fs.unlinkSync(file.path); } catch {}
    }
    console.error("Marketplace pièces jointes:", error);
    res.status(500).json({ error: "Enregistrement des fichiers impossible." });
  }
});

// Liste des pièces jointes accessibles.
router.get("/listings/:id/attachments", (req, res) => {
  const listing = db.prepare(
    "SELECT * FROM marketplace_listings WHERE id=?"
  ).get(req.params.id);

  if (!listing) return res.status(404).json({ error: "Offre introuvable." });
  if (!canAccessListingAttachments(req.user.id, listing))
    return res.status(403).json({ error: "Accès refusé." });

  const files = db.prepare(`
    SELECT id,original_name,mime_type,file_size,created_at
    FROM marketplace_attachments WHERE listing_id=?
    ORDER BY created_at
  `).all(listing.id);

  res.json(files);
});

// Télécharger une pièce jointe après contrôle des droits.
router.get("/attachments/:id", (req, res) => {
  const file = db.prepare(`
    SELECT a.*,l.organization_id,l.status,l.access_model,l.created_by
    FROM marketplace_attachments a
    JOIN marketplace_listings l ON l.id=a.listing_id
    WHERE a.id=?
  `).get(req.params.id);

  if (!file) return res.status(404).json({ error: "Fichier introuvable." });

  if (!canAccessListingAttachments(req.user.id, file))
    return res.status(403).json({ error: "Accès refusé." });

  const fullPath = path.join(uploadDir, file.stored_name);
  if (!fs.existsSync(fullPath))
    return res.status(404).json({ error: "Fichier indisponible." });

  res.setHeader("Content-Type", file.mime_type);
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="document"; filename*=UTF-8''${encodeURIComponent(file.original_name)}`
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(fullPath);
});

// Publier ou archiver une offre
router.patch("/listings/:id/status", (req, res) => {
  try {
    const listing = db.prepare(
      "SELECT * FROM marketplace_listings WHERE id=?"
    ).get(req.params.id);
    if (!listing) return res.status(404).json({ error: "Offre introuvable." });

    const role = membership(req.user.id, listing.organization_id);
    if (!role) return res.status(403).json({ error: "Accès refusé." });
    if (listing.created_by !== req.user.id && !manager(role.role))
      return res.status(403).json({ error: "Modification non autorisée." });

    const status = req.body.status;
    if (!["published","archived","draft"].includes(status))
      return res.status(400).json({ error: "Statut invalide." });

    db.prepare(`
      UPDATE marketplace_listings
      SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?
    `).run(status,listing.id);

    res.json({ id:listing.id,status });
  } catch (error) {
    res.status(500).json({ error: "Modification impossible." });
  }
});

// Demande de devis ou partenariat
router.post("/requests", (req, res) => {
  try {
    const { listingId,organizationId,requestType,message } = req.body;
    if (typeof message !== "string" || message.trim().length < 5 || message.length > 5000)
      return res.status(400).json({ error: "Message requis (5 à 5000 caractères)." });

    if (organizationId && !membership(req.user.id,organizationId))
      return res.status(403).json({ error: "Adhésion active requise." });

    if (listingId) {
      const listing = db.prepare(
        "SELECT id FROM marketplace_listings WHERE id=? AND status='published'"
      ).get(listingId);
      if (!listing) return res.status(404).json({ error: "Offre introuvable." });
    }

    const type = ["quote","partnership","general"].includes(requestType) ? requestType : "general";
    const id = randomUUID();
    db.prepare(`
      INSERT INTO marketplace_requests
      (id,listing_id,buyer_id,organization_id,request_type,message)
      VALUES (?,?,?,?,?,?)
    `).run(id,listingId || null,req.user.id,organizationId || null,type,message.trim());

    res.status(201).json({ id,status:"open" });
  } catch (error) {
    console.error("Marketplace demande:",error);
    res.status(500).json({ error: "Impossible d'enregistrer la demande." });
  }
});

// Commander une offre à prix fixe
router.post("/orders", (req, res) => {
  try {
    const { listingId,quantity } = req.body;
    const listing = db.prepare(`
      SELECT * FROM marketplace_listings
      WHERE id=? AND status='published'
    `).get(listingId);

    if (!listing) return res.status(404).json({ error: "Offre introuvable." });
    if (listing.access_model !== "fixed" || listing.price === null)
      return res.status(400).json({ error: "Demandez un devis pour cette offre." });

    const qty = quantity === undefined ? 1 : Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000)
      return res.status(400).json({ error: "Quantité invalide." });

    const id = randomUUID();
    const amount = Math.round(listing.price * qty * 100) / 100;
    db.prepare(`
      INSERT INTO marketplace_orders
      (id,listing_id,buyer_id,quantity,amount,currency)
      VALUES (?,?,?,?,?,?)
    `).run(id,listing.id,req.user.id,qty,amount,listing.currency);

    res.status(201).json({ id,amount,currency:listing.currency,status:"pending" });
  } catch (error) {
    console.error("Marketplace commande:",error);
    res.status(500).json({ error: "Impossible de créer la commande." });
  }
});

// Déclarer un paiement : reste en attente de vérification.
router.post("/orders/:id/payment", (req, res) => {
  try {
    const order = db.prepare(
      "SELECT * FROM marketplace_orders WHERE id=? AND buyer_id=?"
    ).get(req.params.id,req.user.id);
    if (!order) return res.status(404).json({ error: "Commande introuvable." });
    const approval = db.prepare(
      "SELECT approval_status FROM marketplace_orders WHERE id=?"
    ).get(order.id);
    if (approval.approval_status !== "approved")
      return res.status(403).json({ error: "Le vendeur doit approuver la commande avant le paiement." });

    const { method,reference } = req.body;
    if (typeof method !== "string" || !method.trim() ||
        typeof reference !== "string" || !reference.trim())
      return res.status(400).json({ error: "Moyen et référence de paiement requis." });

    const id = randomUUID();
    db.prepare(`
      INSERT INTO marketplace_payments (id,order_id,method,reference)
      VALUES (?,?,?,?)
    `).run(id,order.id,method.trim().slice(0,50),reference.trim().slice(0,150));

    res.status(201).json({ id,status:"pending",message:"Paiement soumis à vérification." });
  } catch (error) {
    res.status(500).json({ error: "Impossible d'enregistrer le paiement." });
  }
});

// Vérification atomique réservée aux responsables de l'organisation vendeuse.
router.patch("/payments/:id/verify", (req, res) => {
  let transactionStarted = false;
  const conflict = (message) => {
    const error = new Error(message);
    error.statusCode = 409;
    return error;
  };

  try {
    const payment = db.prepare(`
      SELECT p.*,o.listing_id,o.approval_status,o.status AS order_status,
             l.organization_id
      FROM marketplace_payments p
      JOIN marketplace_orders o ON o.id=p.order_id
      JOIN marketplace_listings l ON l.id=o.listing_id
      WHERE p.id=?
    `).get(req.params.id);

    if (!payment) return res.status(404).json({ error: "Paiement introuvable." });

    const role = membership(req.user.id,payment.organization_id);
    if (!role || !manager(role.role))
      return res.status(403).json({ error: "Validation réservée aux responsables vendeurs." });

    const status = req.body.status;
    if (!["verified","rejected"].includes(status))
      return res.status(400).json({ error: "Décision invalide." });

    if (payment.status !== "pending")
      return res.status(409).json({ error: "Ce paiement a déjà été traité." });

    if (status === "verified" &&
        (payment.approval_status !== "approved" || payment.order_status !== "pending")) {
      return res.status(409).json({
        error: "La commande doit être approuvée et en attente pour vérifier ce paiement."
      });
    }

    db.exec("BEGIN IMMEDIATE");
    transactionStarted = true;

    const paymentUpdate = db.prepare(`
      UPDATE marketplace_payments
      SET status=?,verified_by=?,verified_at=CURRENT_TIMESTAMP
      WHERE id=? AND status='pending'
    `).run(status,req.user.id,payment.id);

    if (Number(paymentUpdate.changes) !== 1)
      throw conflict("Le paiement a été traité entre-temps.");

    if (status === "verified") {
      const orderUpdate = db.prepare(`
        UPDATE marketplace_orders
        SET status='confirmed'
        WHERE id=? AND status='pending' AND approval_status='approved'
      `).run(payment.order_id);

      if (Number(orderUpdate.changes) !== 1)
        throw conflict("La commande ne peut plus être confirmée.");
    }

    db.exec("COMMIT");
    transactionStarted = false;

    res.json({ id:payment.id,status });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec("ROLLBACK");
      } catch (rollbackError) {
        console.error("Marketplace rollback paiement:",rollbackError);
      }
    }

    console.error("Marketplace vérification paiement:",error);
    const statusCode = error.statusCode === 409 ? 409 : 500;
    res.status(statusCode).json({
      error: statusCode === 409
        ? error.message
        : "Vérification impossible."
    });
  }
});

export default router;
