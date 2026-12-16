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


// Liste des évaluateurs actifs pour les responsables éditoriaux
router.get("/reviewers", (req, res) => {
  const access = db.prepare(
    "SELECT role FROM library_staff WHERE user_id=? AND status='active'"
  ).get(req.user.id);

  if (!access || !["manager", "editor"].includes(access.role)) {
    return res.status(403).json({ error: "Accès éditorial refusé." });
  }

  const reviewers = db.prepare(`
    SELECT s.user_id, u.full_name
    FROM library_staff s
    JOIN users u ON u.id=s.user_id
    WHERE s.role='reviewer'
      AND s.status='active'
      AND u.status='active'
    ORDER BY u.full_name
  `).all();

  res.json({ reviewers });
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


// ABONNEMENTS ANNUELS DE LA BIBLIOTHÈQUE — 10 USD
import { randomUUID } from "node:crypto";

router.post("/subscriptions", (req, res) => {
  const active = db.prepare(`
    SELECT id FROM library_subscriptions
    WHERE user_id=? AND status='active'
    AND ends_at > CURRENT_TIMESTAMP
  `).get(req.user.id);

  if (active)
    return res.status(409).json({ error: "Un abonnement est déjà actif." });

  let subscription = db.prepare(`
    SELECT * FROM library_subscriptions
    WHERE user_id=? AND status='pending'
    ORDER BY created_at DESC LIMIT 1
  `).get(req.user.id);

  if (!subscription) {
    const id = randomUUID();
    db.prepare(`
      INSERT INTO library_subscriptions(id,user_id,plan_code,status)
      VALUES(?,?,'ANNUAL_10_USD','pending')
    `).run(id, req.user.id);
    subscription = db.prepare(
      "SELECT * FROM library_subscriptions WHERE id=?"
    ).get(id);
  }

  res.status(201).json({
    subscription,
    amount: 10,
    currency: "USD",
    duration_months: 12
  });
});

router.get("/subscriptions/mine", (req, res) => {
  const subscriptions = db.prepare(`
    SELECT s.*,
      (SELECT json_group_array(json_object(
        'id',p.id,'amount',p.amount,'currency',p.currency,
        'method',p.payment_method,'reference',p.payment_reference,
        'status',p.status,'created_at',p.created_at
      )) FROM subscription_payments p
       WHERE p.subscription_id=s.id) AS payments
    FROM library_subscriptions s
    WHERE s.user_id=?
    ORDER BY s.created_at DESC
  `).all(req.user.id);

  res.json({ subscriptions });
});

router.get("/subscriptions/:id/payment-info", (req, res) => {
  const subscription = db.prepare(`
    SELECT id FROM library_subscriptions
    WHERE id=? AND user_id=? AND status='pending'
  `).get(req.params.id, req.user.id);

  if (!subscription)
    return res.status(404).json({ error: "Demande d'abonnement introuvable." });

  res.json({
    amount: 10,
    currency: "USD",
    whatsapp: process.env.MARKETPLACE_CONTACT_WHATSAPP || null,
    email: process.env.MARKETPLACE_CONTACT_EMAIL || null
  });
});

router.post("/subscriptions/:id/payment", (req, res) => {
  const subscription = db.prepare(`
    SELECT id FROM library_subscriptions
    WHERE id=? AND user_id=? AND status='pending'
  `).get(req.params.id, req.user.id);

  if (!subscription)
    return res.status(404).json({ error: "Abonnement en attente introuvable." });

  const { method, reference } = req.body || {};
  if (!method || !reference)
    return res.status(400).json({ error: "Moyen et référence de paiement obligatoires." });

  const paymentId = randomUUID();
  db.prepare(`
    INSERT INTO subscription_payments
    (id,subscription_id,amount,currency,payment_method,payment_reference,status)
    VALUES(?,?,10,'USD',?,?,'pending')
  `).run(paymentId, subscription.id, String(method).slice(0,80), String(reference).slice(0,200));

  res.status(201).json({
    message: "Paiement déclaré. En attente de vérification.",
    payment_id: paymentId
  });
});

router.get("/subscriptions/admin/queue", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Accès réservé au gestionnaire." });

  const payments = db.prepare(`
    SELECT p.*,s.user_id,u.full_name
    FROM subscription_payments p
    JOIN library_subscriptions s ON s.id=p.subscription_id
    JOIN users u ON u.id=s.user_id
    WHERE p.status='pending'
    ORDER BY p.created_at
  `).all();

  res.json({ payments });
});

router.patch("/subscriptions/payments/:paymentId/verify", (req, res) => {
  if (!isManager(req.user.id))
    return res.status(403).json({ error: "Accès réservé au gestionnaire." });

  const { decision } = req.body || {};
  if (!["verified", "rejected"].includes(decision))
    return res.status(400).json({ error: "Décision invalide." });

  const payment = db.prepare(`
    SELECT p.*,s.status AS subscription_status
    FROM subscription_payments p
    JOIN library_subscriptions s ON s.id=p.subscription_id
    WHERE p.id=?
  `).get(req.params.paymentId);

  if (!payment || payment.status !== "pending")
    return res.status(404).json({ error: "Paiement en attente introuvable." });

  if (payment.subscription_status !== "pending")
    return res.status(409).json({ error: "Demande d'abonnement non disponible." });

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      UPDATE subscription_payments
      SET status=?,verified_by=?,verified_at=CURRENT_TIMESTAMP
      WHERE id=?
    `).run(decision, req.user.id, payment.id);

    if (decision === "verified") {
      db.prepare(`
        UPDATE library_subscriptions
        SET status='active',
            starts_at=CURRENT_TIMESTAMP,
            ends_at=datetime(CURRENT_TIMESTAMP,'+12 months')
        WHERE id=?
      `).run(payment.subscription_id);
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  res.json({
    message: decision === "verified"
      ? "Paiement vérifié. Abonnement activé pour 12 mois."
      : "Paiement refusé."
  });
});


// ACHATS INDIVIDUELS DE PUBLICATIONS

// Créer une demande d'achat.
router.post("/publications/:id/purchase", (req, res) => {
  const publication = db.prepare(`
    SELECT id, title, access_model, individual_sale_allowed, sale_price
    FROM publications
    WHERE id=? AND status='published'
  `).get(req.params.id);

  if (!publication ||
      !["purchase", "both"].includes(publication.access_model) ||
      publication.individual_sale_allowed !== 1) {
    return res.status(404).json({ error: "Livre indisponible à la vente." });
  }

  if (!Number.isFinite(publication.sale_price) || publication.sale_price <= 0) {
    return res.status(409).json({ error: "Prix de vente non configuré." });
  }

  const existing = db.prepare(`
    SELECT id, payment_status FROM publication_purchases
    WHERE user_id=? AND publication_id=?
  `).get(req.user.id, publication.id);

  if (existing && existing.payment_status === "verified") {
    return res.status(409).json({ error: "Ce livre est déjà acheté." });
  }

  if (existing && existing.payment_status === "pending") {
    return res.status(409).json({
      error: "Une demande d'achat est déjà en attente.",
      purchase_id: existing.id
    });
  }

  const id = existing?.id || randomUUID();

  if (existing) {
    db.prepare(`
      UPDATE publication_purchases
      SET amount=?, currency='USD', payment_status='pending',
          payment_method=NULL, payment_reference=NULL,
          verified_by=NULL, verified_at=NULL, access_granted_at=NULL
      WHERE id=? AND user_id=?
    `).run(publication.sale_price, id, req.user.id);
  } else {
    db.prepare(`
      INSERT INTO publication_purchases
      (id,user_id,publication_id,amount,currency,payment_status)
      VALUES(?,?,?,?,'USD','pending')
    `).run(id, req.user.id, publication.id, publication.sale_price);
  }

  res.status(201).json({
    message: "Demande d'achat créée. Déclarez votre paiement pour vérification.",
    purchase_id: id,
    title: publication.title,
    amount: publication.sale_price,
    currency: "USD"
  });
});

// Déclarer le paiement d'un achat.
router.post("/purchases/:id/payment", (req, res) => {
  const purchase = db.prepare(`
    SELECT id, payment_status FROM publication_purchases
    WHERE id=? AND user_id=?
  `).get(req.params.id, req.user.id);

  if (!purchase || purchase.payment_status !== "pending") {
    return res.status(404).json({ error: "Demande d'achat en attente introuvable." });
  }

  const method = typeof req.body?.method === "string" ? req.body.method.trim() : "";
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";

  if (!method || method.length > 80 || !reference || reference.length > 200) {
    return res.status(400).json({ error: "Moyen et référence de paiement obligatoires." });
  }

  db.prepare(`
    UPDATE publication_purchases
    SET payment_method=?, payment_reference=?
    WHERE id=? AND user_id=? AND payment_status='pending'
  `).run(method, reference, purchase.id, req.user.id);

  res.json({ message: "Paiement déclaré. En attente de vérification." });
});

// Consulter ses achats.
router.get("/purchases/mine", (req, res) => {
  const purchases = db.prepare(`
    SELECT pp.id, pp.publication_id, pp.amount, pp.currency,
           pp.payment_status, pp.access_granted_at, pp.created_at,
           pp.download_count, p.title, p.subtitle
    FROM publication_purchases pp
    JOIN publications p ON p.id=pp.publication_id
    WHERE pp.user_id=?
    ORDER BY pp.created_at DESC
  `).all(req.user.id);

  res.json({ purchases });
});

// File des achats à vérifier.
router.get("/purchases/admin/queue", (req, res) => {
  if (!isManager(req.user.id)) {
    return res.status(403).json({ error: "Accès réservé au gestionnaire." });
  }

  const purchases = db.prepare(`
    SELECT pp.*, u.full_name, u.email, p.title
    FROM publication_purchases pp
    JOIN users u ON u.id=pp.user_id
    JOIN publications p ON p.id=pp.publication_id
    WHERE pp.payment_status='pending'
    ORDER BY pp.created_at
  `).all();

  res.json({ purchases });
});

// Vérifier ou refuser un paiement.
router.patch("/purchases/:id/verify", (req, res) => {
  if (!isManager(req.user.id)) {
    return res.status(403).json({ error: "Accès réservé au gestionnaire." });
  }

  const decision = req.body?.decision;
  if (!["verified", "rejected"].includes(decision)) {
    return res.status(400).json({ error: "Décision invalide." });
  }

  const purchase = db.prepare(`
    SELECT id, payment_status
    FROM publication_purchases
    WHERE id=?
  `).get(req.params.id);

  if (!purchase || purchase.payment_status !== "pending") {
    return res.status(404).json({ error: "Paiement en attente introuvable." });
  }

  const result = db.prepare(`
    UPDATE publication_purchases
    SET payment_status=?,
        verified_by=?,
        verified_at=CURRENT_TIMESTAMP,
        access_granted_at=CASE
          WHEN ?='verified' THEN CURRENT_TIMESTAMP
          ELSE NULL
        END
    WHERE id=? AND payment_status='pending'
  `).run(decision, req.user.id, decision, purchase.id);

  if (!result.changes) {
    return res.status(409).json({ error: "Cette demande a déjà été traitée." });
  }

  res.json({
    message: decision === "verified"
      ? "Paiement vérifié. Le téléchargement est désormais autorisé."
      : "Paiement refusé. Aucun accès au téléchargement n'est accordé."
  });
});

export default router;
