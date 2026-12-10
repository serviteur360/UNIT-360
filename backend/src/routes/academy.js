import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { privateUploadDir } from "../db/paths.js";

import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

const id = () => randomUUID();

function isAcademyAdmin(userId) {
  return Boolean(db.prepare(
    "SELECT 1 FROM academy_admins WHERE user_id = ?"
  ).get(userId));
}

function isManager(courseId, userId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM academy_course_managers
    WHERE course_id = ? AND user_id = ?
  `).get(courseId, userId));
}

function isTrainer(courseId, userId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM academy_course_trainers
    WHERE course_id = ? AND user_id = ?
  `).get(courseId, userId));
}

function canManage(courseId, userId) {
  return isAcademyAdmin(userId) || isManager(courseId, userId);
}

function canTeach(courseId, userId) {
  return canManage(courseId, userId) || isTrainer(courseId, userId);
}

function getCourse(courseId) {
  return db.prepare(
    "SELECT * FROM academy_courses WHERE id = ?"
  ).get(courseId);
}

function getEnrollment(courseId, userId) {
  return db.prepare(`
    SELECT * FROM academy_enrollments
    WHERE course_id = ? AND user_id = ?
  `).get(courseId, userId);
}

function hasCourseAccess(enrollment) {
  if (!enrollment || enrollment.status !== "active") return false;

  const course = getCourse(enrollment.course_id);
  if (!course) return false;
  if (course.price <= 0) return true;

  return Boolean(db.prepare(`
    SELECT 1 FROM academy_payments
    WHERE enrollment_id = ? AND status = 'verified'
  `).get(enrollment.id));
}

function audit(userId, action, entityType, entityId, metadata = {}) {
  db.prepare(`
    INSERT INTO audit_logs
      (id, actor_id, action, entity_type, entity_id, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id(), userId, action, entityType, entityId, JSON.stringify(metadata));
}

function errorResponse(res, error, message) {
  console.error("[ACADEMY]", error);
  return res.status(500).json({ message });
}

// CATALOGUE PUBLIC
router.get("/courses", (req, res) => {
  try {
    const courses = db.prepare(`
      SELECT id, title, description, category, price, currency, created_at
      FROM academy_courses
      WHERE status = 'published'
      ORDER BY created_at DESC
    `).all();

    res.json(courses);
  } catch (error) {
    errorResponse(res, error, "Impossible de charger le catalogue.");
  }
});

// AUTHENTIFICATION POUR LES ROUTES SUIVANTES
router.use(authenticate);

// PROFIL ACADEMIE DE L'UTILISATEUR
router.get("/me", (req, res) => {
  try {
    const userId = req.user.id;

    res.json({
      isAcademyAdmin: isAcademyAdmin(userId),
      createdCourses: isAcademyAdmin(userId)
        ? db.prepare(`
            SELECT * FROM academy_courses
            WHERE created_by = ?
            ORDER BY created_at DESC
          `).all(userId)
        : [],
      pendingPayments: isAcademyAdmin(userId)
        ? db.prepare(`
            SELECT p.id AS payment_id, p.reference, p.amount, p.currency,
                   p.submitted_at, e.id AS enrollment_id, e.user_id AS learner_id,
                   c.title AS course_title
            FROM academy_payments p
            JOIN academy_enrollments e ON e.id = p.enrollment_id
            JOIN academy_courses c ON c.id = e.course_id
            WHERE p.status = 'submitted'
            ORDER BY p.submitted_at ASC
          `).all()
        : [],
      managedCourses: db.prepare(`
        SELECT c.id, c.title FROM academy_courses c
        JOIN academy_course_managers m ON m.course_id = c.id
        WHERE m.user_id = ?
      `).all(userId),
      teachingCourses: db.prepare(`
        SELECT c.id, c.title FROM academy_courses c
        JOIN academy_course_trainers t ON t.course_id = c.id
        WHERE t.user_id = ?
      `).all(userId),
      enrollments: db.prepare(`
        SELECT e.*, c.title, c.price, c.currency,
          (SELECT p.status FROM academy_payments p
           WHERE p.enrollment_id = e.id
           ORDER BY p.created_at DESC LIMIT 1) AS payment_status,
          (SELECT p.reference FROM academy_payments p
           WHERE p.enrollment_id = e.id
           ORDER BY p.created_at DESC LIMIT 1) AS payment_reference,
          (SELECT p.rejection_reason FROM academy_payments p
           WHERE p.enrollment_id = e.id
           ORDER BY p.created_at DESC LIMIT 1) AS rejection_reason
        FROM academy_enrollments e
        JOIN academy_courses c ON c.id = e.course_id
        WHERE e.user_id = ?
        ORDER BY e.enrolled_at DESC
      `).all(userId)
    });
  } catch (error) {
    errorResponse(res, error, "Impossible de charger le profil Académie.");
  }
});

// CREER UN COURS
router.post("/courses", (req, res) => {
  try {
    if (!isAcademyAdmin(req.user.id)) {
      return res.status(403).json({ message: "Administrateur Académie requis." });
    }

    const { title, description = null, category = null, price = 0, currency = "USD" } = req.body;

    if (typeof title !== "string" || !title.trim() || title.trim().length > 180) {
      return res.status(400).json({ message: "Titre obligatoire (180 caractères maximum)." });
    }

    if (typeof price !== "number" || !Number.isFinite(price) || price < 0) {
      return res.status(400).json({ message: "Prix invalide." });
    }

    if (currency !== "USD") {
      return res.status(400).json({ message: "La devise autorisée en V1 est USD." });
    }

    const courseId = id();

    db.prepare(`
      INSERT INTO academy_courses
        (id, title, description, category, price, currency, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(courseId, title.trim(), description, category, price, currency, req.user.id);

    audit(req.user.id, "course_created", "academy_course", courseId);

    res.status(201).json(getCourse(courseId));
  } catch (error) {
    errorResponse(res, error, "Impossible de créer le cours.");
  }
});

// MODIFIER UN COURS
router.patch("/courses/:courseId", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Cours introuvable." });

    if (!canManage(course.id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    if (
      (req.body.price !== undefined ||
       req.body.currency !== undefined ||
       req.body.status !== undefined) &&
      !isAcademyAdmin(req.user.id)
    ) {
      return res.status(403).json({
        message: "Seul l'administrateur Académie peut modifier le prix ou le statut."
      });
    }

    const { title, description, category, price, currency, status } = req.body;

    if (title !== undefined &&
        (typeof title !== "string" || !title.trim() || title.trim().length > 180)) {
      return res.status(400).json({ message: "Titre invalide." });
    }

    if (price !== undefined &&
        (typeof price !== "number" || !Number.isFinite(price) || price < 0)) {
      return res.status(400).json({ message: "Prix invalide." });
    }

    if (currency !== undefined && currency !== "USD") {
      return res.status(400).json({ message: "La devise autorisée est USD." });
    }

    if (status !== undefined &&
        !["draft", "published", "archived"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    db.prepare(`
      UPDATE academy_courses
      SET title = ?, description = ?, category = ?, price = ?,
          currency = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      title === undefined ? course.title : title.trim(),
      description === undefined ? course.description : description,
      category === undefined ? course.category : category,
      price === undefined ? course.price : price,
      currency === undefined ? course.currency : currency,
      status === undefined ? course.status : status,
      course.id
    );

    audit(req.user.id, "course_updated", "academy_course", course.id);
    res.json(getCourse(course.id));
  } catch (error) {
    errorResponse(res, error, "Impossible de modifier le cours.");
  }
});

// ATTRIBUER UN RESPONSABLE OU FORMATEUR
router.post("/courses/:courseId/assignments", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Cours introuvable." });

    if (!isAcademyAdmin(req.user.id)) {
      return res.status(403).json({ message: "Administrateur Académie requis." });
    }

    const { userId, role } = req.body;

    if (!userId || !["manager", "trainer"].includes(role)) {
      return res.status(400).json({ message: "Utilisateur ou rôle invalide." });
    }

    const user = db.prepare(
      "SELECT id, status FROM users WHERE id = ?"
    ).get(userId);

    if (!user || user.status !== "active") {
      return res.status(400).json({ message: "Compte utilisateur inactif ou introuvable." });
    }

    const table = role === "manager"
      ? "academy_course_managers"
      : "academy_course_trainers";

    db.prepare(`
      INSERT OR IGNORE INTO ${table}
        (course_id, user_id, assigned_by)
      VALUES (?, ?, ?)
    `).run(course.id, userId, req.user.id);

    audit(req.user.id, "course_assignment_added", "academy_course", course.id, {
      userId, role
    });

    res.status(201).json({ message: "Attribution enregistrée." });
  } catch (error) {
    errorResponse(res, error, "Impossible d'attribuer ce rôle.");
  }
});

// CREER UNE COHORTE
router.post("/courses/:courseId/cohorts", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Cours introuvable." });

    if (!canManage(course.id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const { name, startDate = null, endDate = null } = req.body;

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "Nom de cohorte obligatoire." });
    }

    if (startDate && endDate && startDate > endDate) {
      return res.status(400).json({ message: "Dates de cohorte incohérentes." });
    }

    const cohortId = id();

    db.prepare(`
      INSERT INTO academy_cohorts
        (id, course_id, name, start_date, end_date)
      VALUES (?, ?, ?, ?, ?)
    `).run(cohortId, course.id, name.trim(), startDate, endDate);

    audit(req.user.id, "cohort_created", "academy_cohort", cohortId);
    res.status(201).json(
      db.prepare("SELECT * FROM academy_cohorts WHERE id = ?").get(cohortId)
    );
  } catch (error) {
    errorResponse(res, error, "Impossible de créer la cohorte.");
  }
});


// CONTENU PEDAGOGIQUE D'UNE FORMATION
router.get("/courses/:courseId/content", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Formation introuvable." });

    const teaching = canTeach(course.id, req.user.id);
    const enrollment = getEnrollment(course.id, req.user.id);
    const enrolled = hasCourseAccess(enrollment);

    if (!teaching && !enrolled && course.status !== "published") {
      return res.status(403).json({ message: "Accès refusé." });
    }

    const modules = db.prepare(`
      SELECT id, course_id, title, description, position
      FROM academy_modules
      WHERE course_id = ?
      ORDER BY position, created_at
    `).all(course.id);

    const result = modules.map(module => {
      const lessons = db.prepare(`
        SELECT id, module_id, title, content, visibility, weight,
               position, status, created_at
        FROM academy_lessons
        WHERE module_id = ?
        ORDER BY position, created_at
      `).all(module.id);

      const visibleLessons = lessons.filter(lesson => {
        if (teaching) return true;
        if (lesson.status !== "published") return false;
        if (lesson.visibility === "restricted") return false;
        if (lesson.visibility === "public") return course.status === "published";
        return enrolled;
      }).map(lesson => ({
        ...lesson,
        content: lesson.content,
        resources: academyResourceList(lesson.id)
      }));

      return { ...module, lessons: visibleLessons };
    });

    res.json({ course: {
      id: course.id,
      title: course.title,
      status: course.status
    }, modules: result, canTeach: teaching });
  } catch (error) {
    errorResponse(res, error, "Impossible de charger le contenu pédagogique.");
  }
});

// CREER UN MODULE
router.post("/courses/:courseId/modules", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Cours introuvable." });

    if (!canTeach(course.id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const { title, description = null, position = 0 } = req.body;

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ message: "Titre du module obligatoire." });
    }

    const moduleId = id();

    db.prepare(`
      INSERT INTO academy_modules (id, course_id, title, description, position)
      VALUES (?, ?, ?, ?, ?)
    `).run(moduleId, course.id, title.trim(), description, position);

    audit(req.user.id, "module_created", "academy_module", moduleId);
    res.status(201).json(
      db.prepare("SELECT * FROM academy_modules WHERE id = ?").get(moduleId)
    );
  } catch (error) {
    errorResponse(res, error, "Impossible de créer le module.");
  }
});

// CREER UNE LECON
router.post("/modules/:moduleId/lessons", (req, res) => {
  try {
    const module = db.prepare(
      "SELECT * FROM academy_modules WHERE id = ?"
    ).get(req.params.moduleId);

    if (!module) return res.status(404).json({ message: "Module introuvable." });

    if (!canTeach(module.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const {
      title, content = null, visibility = "enrolled",
      weight = 1, position = 0
    } = req.body;

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ message: "Titre de leçon obligatoire." });
    }

    if (!["public", "enrolled", "restricted"].includes(visibility)) {
      return res.status(400).json({ message: "Visibilité invalide." });
    }

    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) {
      return res.status(400).json({ message: "Le poids doit être supérieur à zéro." });
    }

    const lessonId = id();

    db.prepare(`
      INSERT INTO academy_lessons
        (id, module_id, title, content, visibility, weight, position, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')
    `).run(lessonId, module.id, title.trim(), content, visibility, weight, position);

    audit(req.user.id, "lesson_created", "academy_lesson", lessonId);
    res.status(201).json(
      db.prepare("SELECT * FROM academy_lessons WHERE id = ?").get(lessonId)
    );
  } catch (error) {
    errorResponse(res, error, "Impossible de créer la leçon.");
  }
});

// PUBLIER OU ARCHIVER UNE LECON
router.patch("/lessons/:lessonId", (req, res) => {
  try {
    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id = ?"
    ).get(req.params.lessonId);

    if (!lesson) return res.status(404).json({ message: "Leçon introuvable." });

    const module = db.prepare(
      "SELECT * FROM academy_modules WHERE id = ?"
    ).get(lesson.module_id);

    if (!canTeach(module.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const { title, content, visibility, weight, position, status } = req.body;

    if (visibility !== undefined &&
        !["public", "enrolled", "restricted"].includes(visibility)) {
      return res.status(400).json({ message: "Visibilité invalide." });
    }

    if (weight !== undefined &&
        (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0)) {
      return res.status(400).json({ message: "Poids invalide." });
    }

    if (status !== undefined &&
        !["draft", "published", "archived"].includes(status)) {
      return res.status(400).json({ message: "Statut invalide." });
    }

    db.prepare(`
      UPDATE academy_lessons
      SET title = ?, content = ?, visibility = ?, weight = ?,
          position = ?, status = ?
      WHERE id = ?
    `).run(
      title === undefined ? lesson.title : title.trim(),
      content === undefined ? lesson.content : content,
      visibility === undefined ? lesson.visibility : visibility,
      weight === undefined ? lesson.weight : weight,
      position === undefined ? lesson.position : position,
      status === undefined ? lesson.status : status,
      lesson.id
    );

    audit(req.user.id, "lesson_updated", "academy_lesson", lesson.id);
    res.json(
      db.prepare("SELECT * FROM academy_lessons WHERE id = ?").get(lesson.id)
    );
  } catch (error) {
    errorResponse(res, error, "Impossible de modifier la leçon.");
  }
});

// INSCRIPTION A UN COURS
router.post("/courses/:courseId/enroll", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);

    if (!course || course.status !== "published") {
      return res.status(404).json({ message: "Formation indisponible." });
    }

    const existing = getEnrollment(course.id, req.user.id);

    if (existing) {
      return res.status(409).json({ message: "Vous êtes déjà inscrit ou avez une demande en cours." });
    }

    const enrollmentId = id();
    const status = course.price === 0 ? "active" : "pending";

    db.prepare(`
      INSERT INTO academy_enrollments
        (id, course_id, user_id, status)
      VALUES (?, ?, ?, ?)
    `).run(enrollmentId, course.id, req.user.id, status);

    audit(req.user.id, "course_enrollment_created", "academy_enrollment", enrollmentId);

    res.status(201).json({
      enrollmentId,
      courseId: course.id,
      status,
      paymentRequired: course.price > 0,
      amount: course.price,
      currency: course.currency
    });
  } catch (error) {
    errorResponse(res, error, "Impossible de traiter l'inscription.");
  }
});

// DECLARER UN PAIEMENT
router.post("/enrollments/:enrollmentId/payments", (req, res) => {
  try {
    const enrollment = db.prepare(
      "SELECT * FROM academy_enrollments WHERE id = ?"
    ).get(req.params.enrollmentId);

    if (!enrollment || enrollment.user_id !== req.user.id) {
      return res.status(404).json({ message: "Inscription introuvable." });
    }

    const course = getCourse(enrollment.course_id);

    if (!course || course.price <= 0) {
      return res.status(400).json({ message: "Ce cours ne nécessite pas de paiement." });
    }

    if (enrollment.status !== "pending") {
      return res.status(409).json({
        message: "Cette inscription ne permet plus une nouvelle déclaration de paiement."
      });
    }

    const existingPayment = db.prepare(`
      SELECT id FROM academy_payments
      WHERE enrollment_id = ?
        AND status IN ('pending', 'submitted', 'verified')
      LIMIT 1
    `).get(enrollment.id);

    if (existingPayment) {
      return res.status(409).json({
        message: "Un paiement est déjà en attente ou a déjà été validé pour cette inscription."
      });
    }

    const { reference } = req.body;

    if (typeof reference !== "string" || !reference.trim() || reference.trim().length > 120) {
      return res.status(400).json({ message: "Référence de paiement obligatoire." });
    }

    const paymentId = id();

    db.prepare(`
      INSERT INTO academy_payments
        (id, enrollment_id, reference, amount, currency, status, submitted_at)
      VALUES (?, ?, ?, ?, ?, 'submitted', CURRENT_TIMESTAMP)
    `).run(paymentId, enrollment.id, reference.trim(), course.price, course.currency);

    db.prepare(`
      INSERT INTO academy_payment_events
        (id, payment_id, actor_id, previous_status, new_status, note)
      VALUES (?, ?, ?, 'pending', 'submitted', 'Référence communiquée par l’apprenant')
    `).run(id(), paymentId, req.user.id);

    audit(req.user.id, "payment_submitted", "academy_payment", paymentId);

    res.status(201).json({
      id: paymentId,
      amount: course.price,
      currency: course.currency,
      status: "submitted"
    });
  } catch (error) {
    errorResponse(res, error, "Impossible d'enregistrer le paiement. Vérifiez aussi que la référence n'est pas déjà utilisée.");
  }
});

// VERIFIER OU REJETER UN PAIEMENT
router.patch("/payments/:paymentId/verify", (req, res) => {
  try {
    if (!isAcademyAdmin(req.user.id)) {
      return res.status(403).json({ message: "Administrateur Académie requis." });
    }

    const payment = db.prepare(
      "SELECT * FROM academy_payments WHERE id = ?"
    ).get(req.params.paymentId);

    if (!payment) return res.status(404).json({ message: "Paiement introuvable." });

    if (!["submitted", "pending"].includes(payment.status)) {
      return res.status(409).json({ message: "Ce paiement a déjà été traité." });
    }

    const { decision, reason = null } = req.body;

    if (!["verified", "rejected"].includes(decision)) {
      return res.status(400).json({ message: "Décision invalide." });
    }

    db.exec("BEGIN IMMEDIATE");

    try {
      db.prepare(`
        UPDATE academy_payments
        SET status = ?, verified_by = ?, verified_at = CURRENT_TIMESTAMP,
            rejection_reason = ?
        WHERE id = ?
      `).run(decision, req.user.id, decision === "rejected" ? reason : null, payment.id);

      db.prepare(`
        INSERT INTO academy_payment_events
          (id, payment_id, actor_id, previous_status, new_status, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id(), payment.id, req.user.id, payment.status, decision, reason);

      if (decision === "verified") {
        db.prepare(`
          UPDATE academy_enrollments
          SET status = 'active', updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(payment.enrollment_id);
      }

      audit(req.user.id, "payment_" + decision, "academy_payment", payment.id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    res.json({ id: payment.id, status: decision });
  } catch (error) {
    errorResponse(res, error, "Impossible de traiter le paiement.");
  }
});


// ACADEMY MEDIA V1
const academyMediaDir = path.join(privateUploadDir, "academy");
fs.mkdirSync(academyMediaDir, { recursive: true });

const mediaTypes = {
  ".mp3": ["audio/mpeg"],
  ".wav": ["audio/wav", "audio/x-wav"],
  ".ogg": ["audio/ogg", "application/ogg"],
  ".m4a": ["audio/mp4"],
  ".mp4": ["video/mp4"],
  ".webm": ["video/webm", "audio/webm"],
  ".mov": ["video/quicktime"],
  ".pdf": ["application/pdf"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".ppt": ["application/vnd.ms-powerpoint"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]
};

const academyUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, academyMediaDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, randomUUID() + ext);
    }
  }),
  limits: { fileSize: 250 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!mediaTypes[ext]?.includes(file.mimetype)) {
      return cb(new Error("Format audio, vidéo ou document non autorisé."));
    }
    cb(null, true);
  }
});

function academyLessonAccess(lesson, userId) {
  const module = db.prepare(
    "SELECT * FROM academy_modules WHERE id=?"
  ).get(lesson.module_id);

  if (!module) return null;

  const course = getCourse(module.course_id);
  if (!course) return null;

  const teaching = canTeach(course.id, userId);

  if (teaching) return { module, course, teaching: true };

  if (lesson.status !== "published") return null;

  if (lesson.visibility === "restricted") return null;

  if (lesson.visibility === "public" && course.status === "published") {
    return { module, course, teaching: false };
  }

  const enrollment = getEnrollment(course.id, userId);
  if (!hasCourseAccess(enrollment)) return null;

  return { module, course, teaching: false };
}

function academyResourceList(lessonId) {
  return db.prepare(`
    SELECT id, lesson_id, filename, mime_type, created_at
    FROM academy_lesson_resources
    WHERE lesson_id=?
    ORDER BY created_at
  `).all(lessonId);
}

// IMPORTER UNE RESSOURCE
router.post("/lessons/:lessonId/resources",
  (req, res, next) => {
    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id=?"
    ).get(req.params.lessonId);

    if (!lesson) {
      return res.status(404).json({ message: "Leçon introuvable." });
    }

    const module = db.prepare(
      "SELECT * FROM academy_modules WHERE id=?"
    ).get(lesson.module_id);

    if (!module || !canTeach(module.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    next();
  },
  (req, res) => {
  academyUpload.single("file")(req, res, error => {
    if (error) {
      return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
        .json({ message: error.message || "Import impossible." });
    }

    try {
      const lesson = db.prepare(
        "SELECT * FROM academy_lessons WHERE id=?"
      ).get(req.params.lessonId);

      if (!lesson) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(404).json({ message: "Leçon introuvable." });
      }

      const module = db.prepare(
        "SELECT * FROM academy_modules WHERE id=?"
      ).get(lesson.module_id);

      if (!module || !canTeach(module.course_id, req.user.id)) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(403).json({ message: "Permission refusée." });
      }

      if (!req.file) {
        return res.status(400).json({ message: "Aucun fichier reçu." });
      }

      const resourceId = id();

      db.prepare(`
        INSERT INTO academy_lesson_resources
          (id, lesson_id, filename, mime_type, storage_key, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        resourceId,
        lesson.id,
        path.basename(req.file.originalname),
        req.file.mimetype,
        req.file.filename,
        req.user.id
      );

      audit(req.user.id, "academy_resource_uploaded",
        "academy_lesson_resource", resourceId);

      res.status(201).json({
        id: resourceId,
        lesson_id: lesson.id,
        filename: path.basename(req.file.originalname),
        mime_type: req.file.mimetype
      });
    } catch (error) {
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      errorResponse(res, error, "Impossible d'enregistrer la ressource.");
    }
  });
});

// LISTER LES RESSOURCES D'UNE LECON
router.get("/lessons/:lessonId/resources", (req, res) => {
  try {
    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id=?"
    ).get(req.params.lessonId);

    if (!lesson) return res.status(404).json({ message: "Leçon introuvable." });

    if (!academyLessonAccess(lesson, req.user.id)) {
      return res.status(403).json({ message: "Accès refusé." });
    }

    res.json(academyResourceList(lesson.id));
  } catch (error) {
    errorResponse(res, error, "Impossible de charger les ressources.");
  }
});

// LIRE OU TELECHARGER UNE RESSOURCE AVEC CONTROLE D'ACCES
router.get("/resources/:resourceId", (req, res) => {
  try {
    const resource = db.prepare(`
      SELECT r.*, l.status AS lesson_status, l.visibility,
             l.id AS lesson_id
      FROM academy_lesson_resources r
      JOIN academy_lessons l ON l.id=r.lesson_id
      WHERE r.id=?
    `).get(req.params.resourceId);

    if (!resource) {
      return res.status(404).json({ message: "Ressource introuvable." });
    }

    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id=?"
    ).get(resource.lesson_id);

    if (!academyLessonAccess(lesson, req.user.id)) {
      return res.status(403).json({ message: "Accès refusé." });
    }

    const filename = path.basename(resource.storage_key);
    const fullPath = path.join(academyMediaDir, filename);

    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ message: "Fichier indisponible." });
    }

    res.setHeader("Content-Type", resource.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition",
      "inline; filename*=UTF-8''" + encodeURIComponent(resource.filename));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(fullPath);
  } catch (error) {
    errorResponse(res, error, "Impossible de lire la ressource.");
  }
});

// SUPPRIMER UNE RESSOURCE
router.delete("/resources/:resourceId", (req, res) => {
  try {
    const resource = db.prepare(
      "SELECT * FROM academy_lesson_resources WHERE id=?"
    ).get(req.params.resourceId);

    if (!resource) {
      return res.status(404).json({ message: "Ressource introuvable." });
    }

    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id=?"
    ).get(resource.lesson_id);

    const module = lesson && db.prepare(
      "SELECT * FROM academy_modules WHERE id=?"
    ).get(lesson.module_id);

    if (!module || !canTeach(module.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    db.prepare(
      "DELETE FROM academy_lesson_resources WHERE id=?"
    ).run(resource.id);

    const filename = path.basename(resource.storage_key);
    const fullPath = path.join(academyMediaDir, filename);
    try { fs.unlinkSync(fullPath); } catch {}

    audit(req.user.id, "academy_resource_deleted",
      "academy_lesson_resource", resource.id);

    res.json({ success: true });
  } catch (error) {
    errorResponse(res, error, "Impossible de supprimer la ressource.");
  }
});


// CONSULTER UNE LECON AVEC CONTROLE D'ACCES
router.get("/lessons/:lessonId", (req, res) => {
  try {
    const lesson = db.prepare(
      "SELECT * FROM academy_lessons WHERE id = ?"
    ).get(req.params.lessonId);

    if (!lesson || lesson.status !== "published") {
      return res.status(404).json({ message: "Leçon introuvable." });
    }

    const module = db.prepare(
      "SELECT * FROM academy_modules WHERE id = ?"
    ).get(lesson.module_id);

    const course = getCourse(module.course_id);
    const userId = req.user.id;

    if (lesson.visibility === "public" && course.status === "published") {
      return res.json({
        ...lesson,
        resources: academyResourceList(lesson.id)
      });
    }

    const enrollment = getEnrollment(course.id, userId);

    if (lesson.visibility === "restricted") {
      if (!canTeach(course.id, userId)) {
        return res.status(403).json({ message: "Accès réservé à l'équipe pédagogique." });
      }
    } else if (!hasCourseAccess(enrollment)) {
      return res.status(403).json({ message: "Inscription active et paiement vérifié requis." });
    }

    res.json({
      ...lesson,
      resources: academyResourceList(lesson.id)
    });
  } catch (error) {
    errorResponse(res, error, "Impossible de consulter la leçon.");
  }
});


// SUIVI DE PROGRESSION D'UNE FORMATION
router.get("/enrollments/:enrollmentId/progress", (req, res) => {
  try {
    const enrollment = db.prepare(
      "SELECT * FROM academy_enrollments WHERE id = ?"
    ).get(req.params.enrollmentId);

    if (!enrollment || enrollment.user_id !== req.user.id) {
      return res.status(404).json({ message: "Inscription introuvable." });
    }

    if (!hasCourseAccess(enrollment)) {
      return res.status(403).json({ message: "Accès à la formation non activé." });
    }

    const lessons = db.prepare(`
      SELECT l.id, l.title, l.weight, l.position,
             m.title AS module_title,
             COALESCE(p.status, 'not_started') AS progress_status,
             COALESCE(p.progress_percent, 0) AS progress_percent,
             p.started_at, p.completed_at
      FROM academy_lessons l
      JOIN academy_modules m ON m.id = l.module_id
      LEFT JOIN academy_progress p
        ON p.lesson_id = l.id AND p.enrollment_id = ?
      WHERE m.course_id = ?
        AND l.status = 'published'
        AND l.visibility != 'restricted'
      ORDER BY m.position, l.position
    `).all(enrollment.id, enrollment.course_id);

    const totalWeight = lessons.reduce(
      (sum, lesson) => sum + Number(lesson.weight), 0
    );

    const completedWeight = lessons.reduce(
      (sum, lesson) => sum +
        (lesson.progress_status === "completed" ? Number(lesson.weight) : 0),
      0
    );

    res.json({
      enrollmentId: enrollment.id,
      totalLessons: lessons.length,
      completedLessons: lessons.filter(
        lesson => lesson.progress_status === "completed"
      ).length,
      progressPercent: totalWeight
        ? Math.round(completedWeight / totalWeight * 100)
        : 0,
      lessons
    });
  } catch (error) {
    errorResponse(res, error, "Impossible de charger la progression.");
  }
});

// ENREGISTRER LA PROGRESSION D'UNE LECON
router.post("/lessons/:lessonId/progress", (req, res) => {
  try {
    const lesson = db.prepare(`
      SELECT l.*, m.course_id
      FROM academy_lessons l
      JOIN academy_modules m ON m.id = l.module_id
      WHERE l.id = ?
    `).get(req.params.lessonId);

    if (!lesson || lesson.status !== "published") {
      return res.status(404).json({ message: "Leçon introuvable." });
    }

    if (lesson.visibility === "restricted") {
      return res.status(403).json({ message: "Leçon réservée à l'équipe pédagogique." });
    }

    const enrollment = getEnrollment(lesson.course_id, req.user.id);

    if (!hasCourseAccess(enrollment)) {
      return res.status(403).json({ message: "Accès à la formation non activé." });
    }

    const status = req.body.status;
    const percent = status === "completed"
      ? 100
      : Number(req.body.progress_percent);

    if (
      !["in_progress", "completed"].includes(status) ||
      !Number.isFinite(percent) ||
      percent < 0 || percent > 100 ||
      (status === "completed" && percent !== 100) ||
      (status === "in_progress" && percent >= 100)
    ) {
      return res.status(400).json({ message: "Progression invalide." });
    }

    db.prepare(`
      INSERT INTO academy_progress
        (enrollment_id, lesson_id, status, progress_percent,
         started_at, completed_at, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP,
              CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END,
              CURRENT_TIMESTAMP)
      ON CONFLICT(enrollment_id, lesson_id) DO UPDATE SET
        status = excluded.status,
        progress_percent = excluded.progress_percent,
        started_at = COALESCE(academy_progress.started_at, CURRENT_TIMESTAMP),
        completed_at = CASE
          WHEN excluded.status = 'completed'
            THEN COALESCE(academy_progress.completed_at, CURRENT_TIMESTAMP)
          ELSE NULL
        END,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      enrollment.id, lesson.id, status, percent, status
    );

    audit(req.user.id, "lesson_progress_updated", "academy_lesson", lesson.id, {
      enrollmentId: enrollment.id,
      status,
      progressPercent: percent
    });

    res.json({ lessonId: lesson.id, status, progressPercent: percent });
  } catch (error) {
    errorResponse(res, error, "Impossible d'enregistrer la progression.");
  }
});


// ACADEMY VIRTUAL CLASSES V1

async function createZoomMeeting(session) {
  const { ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET } = process.env;
  if (!ZOOM_ACCOUNT_ID || !ZOOM_CLIENT_ID || !ZOOM_CLIENT_SECRET) {
    throw new Error("ZOOM_NOT_CONFIGURED");
  }

  const credentials = Buffer.from(
    ZOOM_CLIENT_ID + ":" + ZOOM_CLIENT_SECRET
  ).toString("base64");

  const tokenResponse = await fetch(
    "https://zoom.us/oauth/token?grant_type=account_credentials&account_id=" +
    encodeURIComponent(ZOOM_ACCOUNT_ID),
    { method: "POST", headers: { Authorization: "Basic " + credentials } }
  );

  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData.access_token) {
    throw new Error("ZOOM_AUTH_FAILED");
  }

  const response = await fetch("https://api.zoom.us/v2/users/me/meetings", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + tokenData.access_token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      topic: session.title,
      type: 2,
      start_time: new Date(session.starts_at).toISOString(),
      duration: Math.max(1, Math.round(
        (new Date(session.ends_at) - new Date(session.starts_at)) / 60000
      )),
      timezone: session.timezone,
      agenda: session.description || ""
    })
  });

  const data = await response.json();
  if (!response.ok || !data.join_url) {
    console.error("[ACADEMY][ZOOM]", data);
    throw new Error("ZOOM_MEETING_FAILED");
  }

  return {
    meetingId: String(data.id),
    joinUrl: data.join_url,
    hostUrl: data.start_url || null
  };
}

async function createTeamsMeeting(session) {
  const {
    MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET,
    MS_TEAMS_ORGANIZER
  } = process.env;

  if (!MS_TENANT_ID || !MS_CLIENT_ID ||
      !MS_CLIENT_SECRET || !MS_TEAMS_ORGANIZER) {
    throw new Error("TEAMS_NOT_CONFIGURED");
  }

  const tokenResponse = await fetch(
    "https://login.microsoftonline.com/" +
    encodeURIComponent(MS_TENANT_ID) + "/oauth2/v2.0/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: MS_CLIENT_ID,
        client_secret: MS_CLIENT_SECRET,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials"
      })
    }
  );

  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData.access_token) {
    throw new Error("TEAMS_AUTH_FAILED");
  }

  const response = await fetch(
    "https://graph.microsoft.com/v1.0/users/" +
    encodeURIComponent(MS_TEAMS_ORGANIZER) + "/onlineMeetings",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + tokenData.access_token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        subject: session.title,
        startDateTime: new Date(session.starts_at).toISOString(),
        endDateTime: new Date(session.ends_at).toISOString()
      })
    }
  );

  const data = await response.json();
  if (!response.ok || !data.joinWebUrl) {
    console.error("[ACADEMY][TEAMS]", data);
    throw new Error("TEAMS_MEETING_FAILED");
  }

  return {
    meetingId: data.id || null,
    joinUrl: data.joinWebUrl,
    hostUrl: null
  };
}

function getLiveSessionAccess(session, userId) {
  const course = getCourse(session.course_id);
  if (!course) return { allowed: false, teaching: false };

  const teaching = canTeach(course.id, userId);
  if (teaching) return { allowed: true, teaching: true };

  const enrollment = getEnrollment(course.id, userId);
  const allowed = hasCourseAccess(enrollment) &&
    (!session.cohort_id || enrollment.cohort_id === session.cohort_id);

  return { allowed, teaching: false };
}

// Programmer une classe virtuelle
router.post("/courses/:courseId/live-sessions", async (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Formation introuvable." });

    if (!canTeach(course.id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const {
      title, description = null, provider,
      cohortId = null, startsAt, endsAt,
      timezone = "Africa/Lubumbashi", externalUrl = null
    } = req.body;

    if (typeof title !== "string" || !title.trim() ||
        !["zoom", "teams", "external"].includes(provider)) {
      return res.status(400).json({ message: "Titre ou plateforme invalide." });
    }

    const start = Date.parse(startsAt);
    const end = Date.parse(endsAt);

    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return res.status(400).json({ message: "Dates de séance invalides." });
    }

    if (cohortId) {
      const cohort = db.prepare(
        "SELECT id FROM academy_cohorts WHERE id = ? AND course_id = ?"
      ).get(cohortId, course.id);
      if (!cohort) return res.status(400).json({ message: "Cohorte invalide." });
    }

    if (provider === "external") {
      try {
        if (!externalUrl || new URL(externalUrl).protocol !== "https:") {
          throw new Error("URL");
        }
      } catch {
        return res.status(400).json({ message: "Un lien externe HTTPS valide est requis." });
      }
    }

    const session = {
      id: id(),
      course_id: course.id,
      cohort_id: cohortId,
      title: title.trim(),
      description,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(end).toISOString(),
      timezone
    };

    let meeting = { meetingId: null, joinUrl: externalUrl, hostUrl: null };

    if (provider === "zoom") {
      try {
        meeting = await createZoomMeeting(session);
      } catch (error) {
        const messages = {
          ZOOM_NOT_CONFIGURED: "Zoom n'est pas encore configuré.",
          ZOOM_AUTH_FAILED: "Authentification Zoom impossible.",
          ZOOM_MEETING_FAILED: "Zoom n'a pas pu créer la réunion."
        };
        return res.status(502).json({
          message: messages[error.message] || "Erreur de connexion Zoom."
        });
      }
    }

    if (provider === "teams") {
      try {
        meeting = await createTeamsMeeting(session);
      } catch (error) {
        const messages = {
          TEAMS_NOT_CONFIGURED: "Microsoft Teams n'est pas encore configuré.",
          TEAMS_AUTH_FAILED: "Authentification Microsoft impossible.",
          TEAMS_MEETING_FAILED: "Teams n'a pas pu créer la réunion."
        };
        return res.status(502).json({
          message: messages[error.message] || "Erreur de connexion Teams."
        });
      }
    }

    db.prepare(`
      INSERT INTO academy_live_sessions
      (id, course_id, cohort_id, title, description, provider,
       provider_meeting_id, join_url, host_url, starts_at, ends_at,
       timezone, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session.id, course.id, cohortId, session.title, description,
      provider, meeting.meetingId, meeting.joinUrl, meeting.hostUrl,
      session.starts_at, session.ends_at, timezone, req.user.id
    );

    audit(req.user.id, "live_session_created", "academy_live_session", session.id);

    res.status(201).json({
      id: session.id,
      course_id: course.id,
      title: session.title,
      provider,
      join_url: meeting.joinUrl,
      starts_at: session.starts_at,
      ends_at: session.ends_at,
      status: "scheduled"
    });
  } catch (error) {
    errorResponse(res, error, "Impossible de programmer la séance.");
  }
});

// Consulter les séances accessibles
router.get("/courses/:courseId/live-sessions", (req, res) => {
  try {
    const course = getCourse(req.params.courseId);
    if (!course) return res.status(404).json({ message: "Formation introuvable." });

    const teaching = canTeach(course.id, req.user.id);
    const enrollment = teaching ? null : getEnrollment(course.id, req.user.id);

    if (!teaching && !hasCourseAccess(enrollment)) {
      return res.status(403).json({ message: "Accès réservé aux apprenants inscrits." });
    }

    const sessions = db.prepare(`
      SELECT * FROM academy_live_sessions
      WHERE course_id = ?
      AND (? = 1 OR cohort_id IS NULL OR cohort_id = ?)
      ORDER BY starts_at
    `).all(course.id, teaching ? 1 : 0, enrollment?.cohort_id || null);

    res.json(sessions.map(session => {
      const { host_url, ...publicSession } = session;
      return teaching ? session : publicSession;
    }));
  } catch (error) {
    errorResponse(res, error, "Impossible de charger les séances.");
  }
});

// Annuler une séance sans supprimer son historique
router.patch("/live-sessions/:sessionId/cancel", (req, res) => {
  try {
    const session = db.prepare(
      "SELECT * FROM academy_live_sessions WHERE id = ?"
    ).get(req.params.sessionId);

    if (!session) return res.status(404).json({ message: "Séance introuvable." });
    if (!canManage(session.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }
    if (session.status === "cancelled") {
      return res.status(409).json({ message: "Séance déjà annulée." });
    }

    db.prepare(`
      UPDATE academy_live_sessions
      SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(session.id);

    audit(req.user.id, "live_session_cancelled", "academy_live_session", session.id);
    res.json({ id: session.id, status: "cancelled" });
  } catch (error) {
    errorResponse(res, error, "Impossible d'annuler la séance.");
  }
});

// Enregistrer la présence d'un apprenant
router.post("/live-sessions/:sessionId/attendance", (req, res) => {
  try {
    const session = db.prepare(
      "SELECT * FROM academy_live_sessions WHERE id = ?"
    ).get(req.params.sessionId);

    if (!session) return res.status(404).json({ message: "Séance introuvable." });
    if (!canTeach(session.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    const { userId, joinedAt = null, leftAt = null } = req.body;
    const enrollment = getEnrollment(session.course_id, userId);

    if (!enrollment || enrollment.status !== "active" ||
        (session.cohort_id && enrollment.cohort_id !== session.cohort_id)) {
      return res.status(400).json({ message: "Apprenant non admissible à cette séance." });
    }

    const joined = joinedAt ? Date.parse(joinedAt) : NaN;
    const left = leftAt ? Date.parse(leftAt) : NaN;

    if ((joinedAt && !Number.isFinite(joined)) ||
        (leftAt && !Number.isFinite(left)) ||
        (joinedAt && leftAt && left < joined)) {
      return res.status(400).json({ message: "Horaires de présence invalides." });
    }

    const duration = joinedAt && leftAt
      ? Math.floor((left - joined) / 60000) : 0;

    db.prepare(`
      INSERT INTO academy_live_attendance
      (id, session_id, user_id, joined_at, left_at, duration_minutes, source, marked_by)
      VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)
      ON CONFLICT(session_id, user_id) DO UPDATE SET
        joined_at = excluded.joined_at,
        left_at = excluded.left_at,
        duration_minutes = excluded.duration_minutes,
        marked_by = excluded.marked_by
    `).run(
      id(), session.id, userId, joinedAt, leftAt, duration, req.user.id
    );

    audit(req.user.id, "live_attendance_recorded", "academy_live_session", session.id, { userId });
    res.status(201).json({ sessionId: session.id, userId, durationMinutes: duration });
  } catch (error) {
    errorResponse(res, error, "Impossible d'enregistrer la présence.");
  }
});

// Consulter les présences : équipe pédagogique uniquement
router.get("/live-sessions/:sessionId/attendance", (req, res) => {
  try {
    const session = db.prepare(
      "SELECT * FROM academy_live_sessions WHERE id = ?"
    ).get(req.params.sessionId);

    if (!session) return res.status(404).json({ message: "Séance introuvable." });
    if (!canTeach(session.course_id, req.user.id)) {
      return res.status(403).json({ message: "Permission refusée." });
    }

    res.json(db.prepare(`
      SELECT a.*, u.username
      FROM academy_live_attendance a
      JOIN users u ON u.id = a.user_id
      WHERE a.session_id = ?
      ORDER BY a.joined_at
    `).all(session.id));
  } catch (error) {
    errorResponse(res, error, "Impossible de charger les présences.");
  }
});


export default router;
