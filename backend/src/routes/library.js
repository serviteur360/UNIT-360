import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

function staff(userId, roles = []) {
  const row = db.prepare(
    "SELECT role FROM library_staff WHERE user_id=? AND status='active'"
  ).get(userId);
  return row && (!roles.length || roles.includes(row.role)) ? row : null;
}

router.get("/catalog", (req, res) => {
  try {
    const publications = db.prepare(`
      SELECT p.id,p.title,p.subtitle,p.publication_type,p.abstract,
             p.language,p.access_model,p.published_at,p.sale_price,
      p.individual_sale_allowed,p.subscription_allowed,
      EXISTS(
        SELECT 1 FROM publication_files f
        WHERE f.publication_id=p.id AND f.file_type='cover_image'
      ) AS cover_available,
      GROUP_CONCAT(a.author_name, ', ') AS authors
      FROM publications p
      LEFT JOIN publication_authors a ON a.publication_id=p.id
      WHERE p.status='published'
      GROUP BY p.id
      ORDER BY p.published_at DESC
    `).all();
    res.json({ publications });
  } catch (error) {
    console.error("Catalogue bibliothèque:", error.message);
    res.status(500).json({ error: "Catalogue indisponible." });
  }
});

router.use(authenticate);

router.get("/mine", (req, res) => {
  try {
    const publications = db.prepare(`
      SELECT * FROM publications
      WHERE created_by=?
      ORDER BY created_at DESC
    `).all(req.user.id);
    res.json({ publications });
  } catch (error) {
    res.status(500).json({ error: "Impossible de charger vos manuscrits." });
  }
});

router.post("/publications", (req, res) => {
  try {
    const body = req.body || {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const type = typeof body.publication_type === "string" ? body.publication_type.trim() : "";
    const access = body.access_model || "free";
    const salePrice = body.sale_price === undefined ? 10 : Number(body.sale_price);

    if (!title || title.length > 250 || !type || type.length > 50) {
      return res.status(400).json({ error: "Titre ou type de publication invalide." });
    }
    if (!["free", "subscription", "purchase", "both"].includes(access)) {
      return res.status(400).json({ error: "Modèle d'accès invalide." });
    }
    if (!Number.isFinite(salePrice) || salePrice <= 0 || salePrice > 100000) {
      return res.status(400).json({ error: "Prix de vente invalide." });
    }

    const id = randomUUID();
    const user = db.prepare(
      "SELECT full_name FROM users WHERE id=? AND status='active'"
    ).get(req.user.id);
    if (!user) return res.status(401).json({ error: "Utilisateur inactif." });

    db.prepare(`
      INSERT INTO publications
      (id,title,subtitle,publication_type,abstract,language,status,access_model,sale_price,created_by)
      VALUES (?,?,?,?,?,?,'draft',?,?,?)
    `).run(
      id, title,
      typeof body.subtitle === "string" ? body.subtitle.trim().slice(0,250) : null,
      type,
      typeof body.abstract === "string" ? body.abstract.trim().slice(0,10000) : null,
      typeof body.language === "string" ? body.language.trim().slice(0,10) : "fr",
      access, salePrice, req.user.id
    );

    db.prepare(`
      INSERT INTO publication_authors
      (id,publication_id,user_id,author_name,author_order)
      VALUES (?,?,?,?,1)
    `).run(randomUUID(), id, req.user.id, user.full_name);

    res.status(201).json({
      message: "Manuscrit créé en brouillon.",
      publicationId: id
    });
  } catch (error) {
    console.error("Création publication:", error.message);
    res.status(500).json({ error: "Création du manuscrit impossible." });
  }
});

router.patch("/publications/:id", (req, res) => {
  try {
    const publication = db.prepare(
      "SELECT * FROM publications WHERE id=? AND created_by=?"
    ).get(req.params.id, req.user.id);

    if (!publication) return res.status(404).json({ error: "Manuscrit introuvable." });
    if (!["draft", "revision_requested"].includes(publication.status)) {
      return res.status(409).json({ error: "Ce manuscrit ne peut plus être modifié." });
    }

    const body = req.body || {};
    const title = body.title === undefined ? publication.title : body.title;
    const access = body.access_model === undefined ? publication.access_model : body.access_model;
    const salePrice = body.sale_price === undefined ? publication.sale_price : Number(body.sale_price);

    if (typeof title !== "string" || !title.trim() || title.length > 250 ||
        !["free", "subscription", "purchase", "both"].includes(access) || !Number.isFinite(salePrice) || salePrice <= 0 || salePrice > 100000) {
      return res.status(400).json({ error: "Informations invalides." });
    }

    db.prepare(`
      UPDATE publications SET title=?, subtitle=?, abstract=?,
      publication_type=?, language=?, access_model=?, sale_price=? WHERE id=?
    `).run(
      title.trim(),
      body.subtitle === undefined ? publication.subtitle : String(body.subtitle).slice(0,250),
      body.abstract === undefined ? publication.abstract : String(body.abstract).slice(0,10000),
      body.publication_type === undefined ? publication.publication_type : String(body.publication_type).slice(0,50),
      body.language === undefined ? publication.language : String(body.language).slice(0,10),
      access, salePrice, publication.id
    );
    res.json({ message: "Manuscrit mis à jour." });
  } catch (error) {
    console.error("Modification publication:", error.message);
    res.status(500).json({ error: "Modification impossible." });
  }
});

router.post("/publications/:id/submit", (req, res) => {
  try {
    const result = db.prepare(`
      UPDATE publications SET status='submitted', review_round=CASE WHEN status='revision_requested' THEN review_round+1 ELSE review_round END
      WHERE id=? AND created_by=? AND status IN ('draft','revision_requested')
    `).run(req.params.id, req.user.id);

    if (!result.changes) {
      return res.status(409).json({ error: "Manuscrit introuvable ou non soumissible." });
    }
    res.json({ message: "Manuscrit soumis à l'équipe éditoriale." });
  } catch (error) {
    res.status(500).json({ error: "Soumission impossible." });
  }
});

router.get("/editorial/queue", (req, res) => {
  try {
    const member = staff(req.user.id, ["manager", "editor", "reviewer"]);
    if (!member) return res.status(403).json({ error: "Accès éditorial refusé." });

    const publications = member.role === "reviewer"
      ? db.prepare(`
          SELECT p.id,p.title,p.publication_type,p.status,r.id AS review_id
          FROM editorial_reviews r
          JOIN publications p ON p.id=r.publication_id
          WHERE r.reviewer_id=? AND r.review_round=p.review_round AND p.created_by<>?
          ORDER BY r.created_at DESC
        `).all(req.user.id, req.user.id)
      : db.prepare(`
          SELECT id,title,publication_type,status,created_at
          FROM publications
          WHERE status IN ('submitted','under_review','revision_requested')
          ORDER BY created_at ASC
        `).all();

    res.json({ publications, role: member.role });
  } catch (error) {
    res.status(500).json({ error: "File éditoriale indisponible." });
  }
});

router.post("/publications/:id/assign-reviewer", (req, res) => {
  try {
    if (!staff(req.user.id, ["manager", "editor"])) {
      return res.status(403).json({ error: "Droit d'attribution refusé." });
    }

    const publication = db.prepare(
      "SELECT id,created_by,status,review_round FROM publications WHERE id=?"
    ).get(req.params.id);
    if (!publication) return res.status(404).json({ error: "Manuscrit introuvable." });
    if (["submitted","under_review"].includes(publication.status) === false) return res.status(409).json({ error: "Manuscrit non ouvert à l evaluation." });
    if (publication.created_by === req.body.reviewer_id) {
      return res.status(400).json({ error: "Un auteur ne peut pas évaluer son propre manuscrit." });
    }

    const reviewer = staff(req.body.reviewer_id, ["reviewer"]);
    if (!reviewer) return res.status(400).json({ error: "Évaluateur non habilité." });

    const exists = db.prepare(
      "SELECT id FROM editorial_reviews WHERE publication_id=? AND reviewer_id=? AND review_round=?"
    ).get(publication.id, req.body.reviewer_id, publication.review_round);
    if (exists) return res.status(409).json({ error: "Évaluateur déjà attribué." });

    db.prepare(`
      INSERT INTO editorial_reviews (id,publication_id,reviewer_id,review_round)
      VALUES (?,?,?,?)
    `).run(randomUUID(), publication.id, req.body.reviewer_id, publication.review_round);

    db.prepare(
      "UPDATE publications SET status='under_review' WHERE id=? AND status='submitted'"
    ).run(publication.id);

    res.status(201).json({ message: "Évaluateur attribué." });
  } catch (error) {
    console.error("Attribution évaluateur:", error.message);
    res.status(500).json({ error: "Attribution impossible." });
  }
});

router.post("/publications/:id/reviews", (req, res) => {
  try {
    if (!staff(req.user.id, ["reviewer"])) {
      return res.status(403).json({ error: "Réservé aux évaluateurs." });
    }

    const { decision, comments } = req.body || {};
    if (!["recommend_accept", "recommend_revision", "recommend_reject"].includes(decision) ||
        typeof comments !== "string" || comments.trim().length < 5 ||
        comments.length > 10000) {
      return res.status(400).json({ error: "Avis ou commentaire invalide." });
    }

    const result = db.prepare(`
      UPDATE editorial_reviews SET decision=?,comments=?
      WHERE publication_id=? AND reviewer_id=?
      AND (decision IS NULL OR decision = '')
      AND EXISTS (
        SELECT 1 FROM publications p
        WHERE p.id=editorial_reviews.publication_id
        AND p.created_by<>?
        AND p.status='under_review' AND editorial_reviews.review_round=p.review_round
      )
    `).run(decision, comments.trim(), req.params.id, req.user.id, req.user.id);

    if (!result.changes) {
      return res.status(404).json({ error: "Évaluation non attribuée ou non autorisée." });
    }
    const publication = db.prepare(
      "SELECT review_round FROM publications WHERE id=?"
    ).get(req.params.id);

    const summary = db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN decision IS NULL OR decision = '' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN decision = 'recommend_revision' THEN 1 ELSE 0 END) AS revisions,
        SUM(CASE WHEN decision = 'recommend_reject' THEN 1 ELSE 0 END) AS rejected
      FROM editorial_reviews
      WHERE publication_id=? AND review_round=?
    `).get(req.params.id, publication.review_round);

    let nextStatus = "under_review";
    if (summary.total && !summary.pending) {
      if (summary.rejected) nextStatus = "rejected";
      else if (summary.revisions) nextStatus = "revision_requested";

      db.prepare("UPDATE publications SET status=? WHERE id=? AND review_round=?")
        .run(nextStatus, req.params.id, publication.review_round);
    }

    res.json({
      message: "Avis éditorial enregistré.",
      status: nextStatus,
      evaluations_complete: Boolean(summary.total && !summary.pending)
    });
  } catch (error) {
    console.error("Avis éditorial:", error.message);
    res.status(500).json({ error: "Enregistrement de l'avis impossible." });
  }
});

router.get("/publications/:id/feedback", (req, res) => {
  try {
    const publication = db.prepare("SELECT id FROM publications WHERE id=? AND created_by=?").get(req.params.id, req.user.id);
    if (!publication) return res.status(404).json({ error: "Manuscrit introuvable." });
    const reviews = db.prepare("SELECT review_round, decision, comments, created_at FROM editorial_reviews WHERE publication_id=? ORDER BY review_round ASC, created_at ASC").all(publication.id);
    res.json({ reviews });
  } catch (error) {
    console.error("Consultation des avis:", error.message);
    res.status(500).json({ error: "Historique éditorial indisponible." });
  }
});

export default router;
