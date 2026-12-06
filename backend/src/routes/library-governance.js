import express from "express";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();
router.use(authenticate);

function isManager(id) {
  return !!db.prepare(
    "SELECT 1 FROM library_staff WHERE user_id=? AND role='manager' AND status='active'"
  ).get(id);
}

router.get("/staff", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Accès réservé au manager." });

  const staff = db.prepare(`
    SELECT s.user_id,u.full_name,s.role,s.status,s.created_at
    FROM library_staff s JOIN users u ON u.id=s.user_id
    ORDER BY s.created_at
  `).all();

  res.json({ staff });
});

router.post("/staff", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Accès réservé au manager." });

  const { user_id, role } = req.body || {};
  if (!user_id || !["editor", "reviewer"].includes(role))
    return res.status(400).json({ error: "Utilisateur ou rôle invalide." });

  const user = db.prepare(
    "SELECT id FROM users WHERE id=? AND status='active'"
  ).get(user_id);

  if (!user)
    return res.status(404).json({ error: "Utilisateur actif introuvable." });

  const exists = db.prepare(
    "SELECT user_id FROM library_staff WHERE user_id=?"
  ).get(user_id);

  if (exists)
    return res.status(409).json({ error: "Une habilitation existe déjà." });

  db.prepare(
    "INSERT INTO library_staff(user_id,role,assigned_by) VALUES(?,?,?)"
  ).run(user_id, role, req.user.id);

  res.status(201).json({ message: "Habilitation attribuée." });
});

// Révoquer une habilitation éditoriale
router.patch("/staff/:userId/revoke", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Accès réservé au manager." });

  if (req.params.userId === req.user.id)
    return res.status(409).json({ error: "Auto-révocation interdite." });

  const result = db.prepare(`
    UPDATE library_staff SET status='inactive'
    WHERE user_id=? AND role IN ('editor','reviewer') AND status='active'
  `).run(req.params.userId);

  if (!result.changes)
    return res.status(404).json({ error: "Habilitation active introuvable." });

  res.json({ message: "Habilitation révoquée." });
});

// Déclaration des droits par l'auteur principal
router.post("/publications/:id/rights", (req, res) => {
  const p = db.prepare(
    "SELECT * FROM publications WHERE id=? AND created_by=?"
  ).get(req.params.id, req.user.id);

  if (!p)
    return res.status(404).json({ error: "Manuscrit introuvable." });

  if (!["draft","revision_requested"].includes(p.status))
    return res.status(409).json({ error: "Déclaration impossible à ce stade." });

  const b = req.body || {};
  const holder = typeof b.rights_holder === "string" ? b.rights_holder.trim() : "";
  const basis = typeof b.rights_basis === "string" ? b.rights_basis.trim() : "";
  const sub = b.subscription_allowed === true;
  const sale = b.individual_sale_allowed === true;

  if (!holder || holder.length > 250 || !basis || basis.length > 2000)
    return res.status(400).json({ error: "Titulaire et fondement des droits requis." });

  if (["subscription","both"].includes(p.access_model) && !sub)
    return res.status(400).json({ error: "Autorisation d'abonnement requise." });

  if (["purchase","both"].includes(p.access_model) && !sale)
    return res.status(400).json({ error: "Autorisation de vente requise." });

  db.prepare(`
    UPDATE publications SET rights_holder=?,rights_basis=?,
    rights_confirmed=1,subscription_allowed=?,individual_sale_allowed=?,
    rights_confirmed_at=CURRENT_TIMESTAMP WHERE id=?
  `).run(holder,basis,Number(sub),Number(sale),p.id);

  db.prepare(`
    UPDATE publication_authors SET rights_confirmed=1,
    consent_subscription=?,consent_sale=?,consent_at=CURRENT_TIMESTAMP
    WHERE publication_id=? AND user_id=?
  `).run(Number(sub),Number(sale),p.id,req.user.id);

  res.json({ message: "Déclaration des droits enregistrée." });
});

// Confirmation des droits par chaque coauteur
router.post("/publications/:id/consent", (req, res) => {
  const p = db.prepare(
    "SELECT status,access_model FROM publications WHERE id=?"
  ).get(req.params.id);

  if (!p)
    return res.status(404).json({ error: "Manuscrit introuvable." });

  if (!["draft","revision_requested"].includes(p.status))
    return res.status(409).json({ error: "Confirmation impossible à ce stade." });

  const author = db.prepare(`
    SELECT id FROM publication_authors
    WHERE publication_id=? AND user_id=?
  `).get(req.params.id,req.user.id);

  if (!author)
    return res.status(403).json({ error: "Vous n'êtes pas coauteur." });

  const sub = req.body?.subscription_allowed === true;
  const sale = req.body?.individual_sale_allowed === true;

  if (["subscription","both"].includes(p.access_model) && !sub)
    return res.status(400).json({ error: "Consentement abonnement requis." });

  if (["purchase","both"].includes(p.access_model) && !sale)
    return res.status(400).json({ error: "Consentement vente requis." });

  db.prepare(`
    UPDATE publication_authors SET rights_confirmed=1,
    consent_subscription=?,consent_sale=?,consent_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).run(Number(sub),Number(sale),author.id);

  res.json({ message: "Consentement enregistré." });
});

// Validation finale de publication par le manager
router.post("/publications/:id/publish", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Publication réservée au manager." });

  const p = db.prepare(
    "SELECT * FROM publications WHERE id=?"
  ).get(req.params.id);

  if (!p)
    return res.status(404).json({ error: "Manuscrit introuvable." });

  if (!["submitted","under_review"].includes(p.status))
    return res.status(409).json({ error: "Statut éditorial incompatible." });

  if (!p.rights_confirmed || !p.rights_holder || !p.rights_basis)
    return res.status(409).json({ error: "Déclaration des droits absente." });

  const authors = db.prepare(
    "SELECT * FROM publication_authors WHERE publication_id=?"
  ).all(p.id);

  if (!authors.length || authors.some(a =>
    !a.rights_confirmed ||
    (["subscription","both"].includes(p.access_model) && !a.consent_subscription) ||
    (["purchase","both"].includes(p.access_model) && !a.consent_sale)
  ))
    return res.status(409).json({ error: "Consentement de tous les auteurs requis." });

  const reviews = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN decision IS NULL OR decision = '' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN decision = 'recommend_accept' THEN 1 ELSE 0 END) AS accepted,
      SUM(CASE WHEN decision = 'recommend_revision' THEN 1 ELSE 0 END) AS revisions,
      SUM(CASE WHEN decision = 'recommend_reject' THEN 1 ELSE 0 END) AS rejected
    FROM editorial_reviews
    WHERE publication_id=? AND review_round=?
  `).get(p.id, p.review_round);

  if (!reviews.total || reviews.pending || !reviews.accepted ||
      reviews.revisions || reviews.rejected)
    return res.status(409).json({
      error: "Validation éditoriale incomplète ou défavorable.",
      evaluations: reviews
    });

  db.prepare(`
    UPDATE publications SET status='published',
    published_at=CURRENT_TIMESTAMP WHERE id=?
  `).run(p.id);

  res.json({ message: "Publication autorisée." });
});

export default router;
