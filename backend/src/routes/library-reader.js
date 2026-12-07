import express from "express";
import multer from "multer";
import { randomUUID, createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();
router.use(authenticate);

const directory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../private_uploads/library"
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    const valid = file.mimetype === "application/pdf" &&
      path.extname(file.originalname).toLowerCase() === ".pdf";
    cb(valid ? null : new Error("Seuls les fichiers PDF sont acceptés."), valid);
  }
});

function receivePdf(req, res, next) {
  upload.single("manuscript")(req, res, error => {
    if (error) {
      return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
        .json({ error: error.message || "Fichier invalide." });
    }
    next();
  });
}

function canRead(userId, publication) {
  if (publication.access_model === "free") return true;

  const subscription = ["subscription", "both"].includes(publication.access_model) &&
    publication.subscription_allowed === 1 &&
    !!db.prepare(`
      SELECT 1 FROM library_subscriptions
      WHERE user_id=? AND status='active'
      AND starts_at <= CURRENT_TIMESTAMP
      AND ends_at > CURRENT_TIMESTAMP
      LIMIT 1
    `).get(userId);

  const purchase = ["purchase", "both"].includes(publication.access_model) &&
    publication.individual_sale_allowed === 1 &&
    !!db.prepare(`
      SELECT 1 FROM publication_purchases
      WHERE user_id=? AND publication_id=?
      AND payment_status='verified'
      LIMIT 1
    `).get(userId, publication.id);

  return Boolean(subscription || purchase);
}

// Déposer ou remplacer le manuscrit PDF.
// L'auteur ne peut agir que pendant le brouillon ou la révision.
router.post("/publications/:id/file", receivePdf, async (req, res) => {
  let newPath;
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Sélectionnez un fichier PDF." });
    }

    if (req.file.buffer.subarray(0, 5).toString() !== "%PDF-") {
      return res.status(400).json({ error: "Le fichier n'est pas un PDF valide." });
    }

    const publication = db.prepare(`
      SELECT id,status FROM publications
      WHERE id=? AND created_by=?
    `).get(req.params.id, req.user.id);

    if (!publication) {
      return res.status(404).json({ error: "Manuscrit introuvable." });
    }

    if (!["draft", "revision_requested"].includes(publication.status)) {
      return res.status(409).json({
        error: "Le fichier ne peut être modifié qu'en brouillon ou après demande de révision."
      });
    }

    await fs.promises.mkdir(directory, { recursive: true });

    const filename = `${randomUUID()}.pdf`;
    newPath = path.join(directory, filename);

    await fs.promises.writeFile(newPath, req.file.buffer, { flag: "wx" });

    const checksum = createHash("sha256")
      .update(req.file.buffer)
      .digest("hex");

    const previous = db.prepare(`
      SELECT id,storage_key FROM publication_files
      WHERE publication_id=? AND file_type='manuscript_pdf'
    `).all(publication.id);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        DELETE FROM publication_files
        WHERE publication_id=? AND file_type='manuscript_pdf'
      `).run(publication.id);

      db.prepare(`
        INSERT INTO publication_files
        (id,publication_id,file_type,storage_provider,storage_key,
         mime_type,file_size,checksum,is_public)
        VALUES (?,?,'manuscript_pdf','local_private',?,
                'application/pdf',?,?,0)
      `).run(
        randomUUID(), publication.id, filename,
        req.file.size, checksum
      );

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    for (const old of previous) {
      if (old.storage_key && path.basename(old.storage_key) === old.storage_key) {
        await fs.promises.unlink(path.join(directory, old.storage_key)).catch(() => {});
      }
    }

    res.status(201).json({ message: "Manuscrit PDF déposé en espace privé." });
  } catch (error) {
    if (newPath) await fs.promises.unlink(newPath).catch(() => {});
    console.error("Dépôt manuscrit PDF:", error.message);
    res.status(500).json({ error: "Dépôt du fichier impossible." });
  }
});

// Lecture en ligne : aucun téléchargement direct n'est proposé.
router.get("/publications/:id/read", async (req, res) => {
  try {
    const publication = db.prepare(`
      SELECT id,access_model,subscription_allowed,individual_sale_allowed
      FROM publications
      WHERE id=? AND status='published'
    `).get(req.params.id);

    if (!publication) {
      return res.status(404).json({ error: "Publication indisponible." });
    }

    const file = db.prepare(`
      SELECT storage_key FROM publication_files
      WHERE publication_id=? AND file_type='manuscript_pdf'
      AND storage_provider='local_private' AND is_public=0
      ORDER BY created_at DESC LIMIT 1
    `).get(publication.id);

    if (!file) {
      return res.status(404).json({ error: "Fichier de lecture indisponible." });
    }

    if (!canRead(req.user.id, publication)) {
      db.prepare(`
        INSERT INTO library_access_logs
        (id,user_id,publication_id,access_type,access_result)
        VALUES (?,?,?,'read','denied')
      `).run(randomUUID(), req.user.id, publication.id);

      return res.status(403).json({
        error: "Un abonnement actif ou un achat vérifié est nécessaire."
      });
    }

    if (path.basename(file.storage_key) !== file.storage_key) {
      return res.status(500).json({ error: "Chemin de fichier invalide." });
    }

    const fullPath = path.join(directory, file.storage_key);
    await fs.promises.access(fullPath, fs.constants.R_OK);

    db.prepare(`
      INSERT INTO library_access_logs
      (id,user_id,publication_id,access_type,access_result)
      VALUES (?,?,?,'read','granted')
    `).run(randomUUID(), req.user.id, publication.id);

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin"
    });

    res.sendFile(fullPath);
  } catch (error) {
    console.error("Lecture bibliothèque:", error.message);
    if (!res.headersSent) {
      res.status(404).json({ error: "Document de lecture introuvable." });
    }
  }
});

// Enregistrer la progression du lecteur.
router.put("/publications/:id/progress", (req, res) => {
  try {
    const publication = db.prepare(`
      SELECT id,access_model,subscription_allowed,individual_sale_allowed
      FROM publications WHERE id=? AND status='published'
    `).get(req.params.id);

    if (!publication || !canRead(req.user.id, publication)) {
      return res.status(403).json({ error: "Accès de lecture refusé." });
    }

    const percent = Number(req.body?.progress_percent);
    const position = typeof req.body?.last_position === "string"
      ? req.body.last_position.slice(0, 200)
      : null;

    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      return res.status(400).json({ error: "Progression invalide." });
    }

    db.prepare(`
      INSERT INTO reading_progress
      (id,user_id,publication_id,progress_percent,last_position,updated_at)
      VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(user_id,publication_id) DO UPDATE SET
        progress_percent=excluded.progress_percent,
        last_position=excluded.last_position,
        updated_at=CURRENT_TIMESTAMP
    `).run(randomUUID(), req.user.id, publication.id, percent, position);

    res.json({ message: "Progression enregistrée." });
  } catch (error) {
    console.error("Progression lecture:", error.message);
    res.status(500).json({ error: "Enregistrement impossible." });
  }
});

router.get("/publications/:id/progress", (req, res) => {
  const progress = db.prepare(`
    SELECT progress_percent,last_position,updated_at
    FROM reading_progress
    WHERE user_id=? AND publication_id=?
  `).get(req.user.id, req.params.id);

  res.json({ progress: progress || null });
});


// Téléchargement individuel réservé aux achats vérifiés.
router.get("/publications/:id/download", async (req, res) => {
  try {
    const publication = db.prepare(`
      SELECT id, title, access_model, individual_sale_allowed
      FROM publications
      WHERE id=? AND status='published'
    `).get(req.params.id);

    if (!publication ||
        !["purchase", "both"].includes(publication.access_model) ||
        publication.individual_sale_allowed !== 1) {
      return res.status(404).json({ error: "Livre indisponible au téléchargement." });
    }

    const purchase = db.prepare(`
      SELECT pp.id, u.full_name
      FROM publication_purchases pp
      JOIN users u ON u.id=pp.user_id
      WHERE pp.user_id=? AND pp.publication_id=?
        AND pp.payment_status='verified'
      LIMIT 1
    `).get(req.user.id, publication.id);

    if (!purchase) {
      db.prepare(`
        INSERT INTO library_access_logs
        (id,user_id,publication_id,access_type,access_result)
        VALUES (?,?,?,'download','denied')
      `).run(randomUUID(), req.user.id, publication.id);

      return res.status(403).json({
        error: "Un achat individuel payé et vérifié est nécessaire."
      });
    }

    const file = db.prepare(`
      SELECT storage_key
      FROM publication_files
      WHERE publication_id=? AND file_type='manuscript_pdf'
        AND storage_provider='local_private' AND is_public=0
      ORDER BY created_at DESC LIMIT 1
    `).get(publication.id);

    if (!file || path.basename(file.storage_key) !== file.storage_key) {
      return res.status(404).json({ error: "Fichier PDF indisponible." });
    }

    const fullPath = path.join(directory, file.storage_key);
    const originalBytes = await fs.promises.readFile(fullPath);

    const pdf = await PDFDocument.load(originalBytes);
    const font = await pdf.embedFont(StandardFonts.Helvetica);

    const clean = value => String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7E]/g, "")
      .slice(0, 100);

    const buyer = clean(purchase.full_name) || "Acheteur";
    const reference = clean(purchase.id.slice(0, 12));
    const watermark = `UNITE 360 - ${buyer} - REF ${reference}`;

    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize();
      const size = Math.max(12, Math.min(20, width / 30));

      page.drawText(watermark, {
        x: width * 0.06,
        y: height * 0.48,
        size,
        font,
        color: rgb(0.45, 0.45, 0.45),
        opacity: 0.22,
        rotate: degrees(32)
      });
    }

    const protectedBytes = await pdf.save();

    const update = db.prepare(`
      UPDATE publication_purchases
      SET download_count=download_count+1
      WHERE id=? AND user_id=? AND payment_status='verified'
    `).run(purchase.id, req.user.id);

    if (!update.changes) {
      return res.status(403).json({ error: "Droit de téléchargement non confirmé." });
    }

    db.prepare(`
      INSERT INTO library_access_logs
      (id,user_id,publication_id,access_type,access_result)
      VALUES (?,?,?,'download','granted')
    `).run(randomUUID(), req.user.id, publication.id);

    const filename = clean(publication.title)
      .replace(/[^a-zA-Z0-9 _-]/g, "")
      .trim()
      .replace(/\s+/g, "_") || "livre";

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin"
    });

    res.send(Buffer.from(protectedBytes));
  } catch (error) {
    console.error("Téléchargement bibliothèque:", error.message);
    if (!res.headersSent) {
      res.status(500).json({ error: "Téléchargement impossible pour le moment." });
    }
  }
});

export default router;
