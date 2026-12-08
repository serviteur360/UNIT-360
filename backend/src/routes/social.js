import express from "express";
import jwt from "jsonwebtoken";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

// STREAMING VIDEO : route protégée par un jeton temporaire.
router.get("/media-stream/:id", (req, res) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(500).end();

    const token = String(req.query.token || "");
    const decoded = jwt.verify(token, secret);

    if (
      decoded.purpose !== "social_media_stream" ||
      String(decoded.mediaId) !== String(req.params.id) ||
      !decoded.id
    ) {
      return res.status(401).end();
    }

    const activeUser = db.prepare(
      "SELECT id, status FROM users WHERE id = ?"
    ).get(decoded.id);

    if (!activeUser || activeUser.status !== "active") {
      return res.status(401).end();
    }

    const media = getAuthorizedMedia(decoded.id, req.params.id);

    if (!media || media.media_type !== "video") {
      return res.status(404).end();
    }

    const filePath = path.resolve(
      uploadDir,
      path.basename(media.stored_name)
    );

    if (!fs.existsSync(filePath)) return res.status(404).end();

    res.setHeader("Content-Type", media.mime_type);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Accept-Ranges", "bytes");

    res.sendFile(filePath, error => {
      if (error && !res.headersSent) {
        console.error("Streaming vidéo :", error);
        res.status(500).end();
      }
    });
  } catch {
    return res.status(401).end();
  }
});

router.use(authenticate);

import { socialUploadDir } from "../db/paths.js";
const uploadDir = socialUploadDir;

const allowedMedia = {
  ".jpg": { mime: "image/jpeg", type: "photo" },
  ".jpeg": { mime: "image/jpeg", type: "photo" },
  ".png": { mime: "image/png", type: "photo" },
  ".webp": { mime: "image/webp", type: "photo" },
  ".mp4": { mime: "video/mp4", type: "video" },
  ".webm": { mime: "video/webm", type: "video" },
  ".mov": { mime: "video/quicktime", type: "video" }
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      cb(null, randomUUID() + path.extname(file.originalname).toLowerCase());
    }
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedMedia[ext] || allowedMedia[ext].mime !== file.mimetype) {
      return cb(new Error("Format photo ou vidéo non autorisé."));
    }
    cb(null, true);
  }
});


const statusUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      cb(null, randomUUID() + path.extname(file.originalname).toLowerCase());
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedMedia[ext] || allowedMedia[ext].mime !== file.mimetype) {
      return cb(new Error("Format photo ou vidéo non autorisé."));
    }
    cb(null, true);
  }
});

function removeFiles(files = []) {
  for (const file of files) {
    try { fs.unlinkSync(file.path); } catch {}
  }
}

function canViewPost(userId, postId) {
  return Boolean(db.prepare(`
    SELECT p.id
    FROM social_posts p
    WHERE p.id = ?
      AND (
        p.author_id = ?
        OR p.visibility = 'public'
        OR (
          p.visibility = 'connections'
          AND EXISTS (
            SELECT 1 FROM connections c
            WHERE c.status = 'accepted'
              AND (
                (c.requester_id = ? AND c.recipient_id = p.author_id)
                OR (c.recipient_id = ? AND c.requester_id = p.author_id)
              )
          )
        )
      )
  `).get(postId, userId, userId, userId));
}


function canViewStatus(userId, statusId) {
  return Boolean(db.prepare(`
    SELECT s.id
    FROM social_statuses s
    WHERE s.id = ?
      AND s.expires_at > CURRENT_TIMESTAMP
      AND (
        s.author_id = ?
        OR EXISTS (
          SELECT 1 FROM connections c
          WHERE c.status = 'accepted'
            AND (
              (c.requester_id = ? AND c.recipient_id = s.author_id)
              OR (c.recipient_id = ? AND c.requester_id = s.author_id)
            )
        )
      )
  `).get(statusId, userId, userId, userId));
}

function cleanupExpiredStatuses() {
  const expired = db.prepare(`
    SELECT stored_name FROM social_statuses
    WHERE expires_at <= CURRENT_TIMESTAMP
      AND stored_name IS NOT NULL
  `).all();

  db.prepare(`
    DELETE FROM social_statuses
    WHERE expires_at <= CURRENT_TIMESTAMP
  `).run();

  for (const item of expired) {
    try {
      fs.unlinkSync(path.join(uploadDir, path.basename(item.stored_name)));
    } catch {}
  }
}

function uploadError(error, res) {
  const message = error.code === "LIMIT_FILE_SIZE"
    ? "Chaque média doit faire au maximum 100 Mo."
    : error.code === "LIMIT_FILE_COUNT"
      ? "Maximum 4 médias par publication."
      : error.message || "Importation impossible.";
  return res.status(400).json({ error: message });
}

// FIL D'ACTUALITE
router.get("/feed", (req, res) => {
  try {
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 20));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const posts = db.prepare(`
      SELECT
        p.id, p.author_id AS authorId, p.content,
        p.visibility, p.shared_post_id AS sharedPostId,
        p.created_at AS createdAt,
        u.username, u.full_name AS fullName,
        pr.avatar_stored_name AS avatarStoredName,
        (SELECT COUNT(*) FROM social_reactions r
          WHERE r.post_id = p.id) AS reactionCount,
        (SELECT COUNT(*) FROM social_comments c
          WHERE c.post_id = p.id) AS commentCount,
        (SELECT COUNT(*) FROM social_shares sh
          WHERE sh.post_id = p.id) AS shareCount,
        (SELECT reaction FROM social_reactions r
          WHERE r.post_id = p.id AND r.user_id = ?) AS myReaction
      FROM social_posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE p.author_id = ?
        OR p.visibility = 'public'
        OR (
          p.visibility = 'connections'
          AND EXISTS (
            SELECT 1 FROM connections c
            WHERE c.status = 'accepted'
              AND (
                (c.requester_id = ? AND c.recipient_id = p.author_id)
                OR (c.recipient_id = ? AND c.requester_id = p.author_id)
              )
          )
        )
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ? OFFSET ?
    `).all(
      req.user.id, req.user.id,
      req.user.id, req.user.id,
      limit, offset
    );

    const mediaQuery = db.prepare(`
      SELECT id, original_name AS originalName,
        mime_type AS mimeType, media_type AS mediaType,
        file_size AS fileSize, allow_download AS allowDownload
      FROM social_media
      WHERE post_id = ?
      ORDER BY created_at ASC
    `);

    for (const post of posts) {
      post.avatarUrl = post.avatarStoredName
        ? `/api/profile/avatar/${post.authorId}` : null;
      delete post.avatarStoredName;

      post.media = mediaQuery.all(post.id).map(media => ({
        ...media,
        url: `/api/social/media/${media.id}`,
        downloadUrl: media.allowDownload
          ? `/api/social/media/${media.id}/download`
          : null
      }));
    }

    res.json({ posts, limit, offset });
  } catch (error) {
    console.error("Erreur fil social :", error);
    res.status(500).json({ error: "Impossible de charger le fil d'actualité." });
  }
});

// CREER UNE PUBLICATION
router.post("/posts", (req, res) => {
  upload.array("media", 4)(req, res, error => {
    if (error) return uploadError(error, res);

    const files = req.files || [];
    let started = false;

    try {
      const content = String(req.body.content || "").trim();
      const visibility = String(req.body.visibility || "connections");

      if (!["public", "connections"].includes(visibility)) {
        removeFiles(files);
        return res.status(400).json({ error: "Visibilité invalide." });
      }

      if (content.length > 5000) {
        removeFiles(files);
        return res.status(400).json({ error: "Maximum 5000 caractères." });
      }

      if (!content && files.length === 0) {
        return res.status(400).json({ error: "Ajoutez un texte ou un média." });
      }

      const postId = randomUUID();

      db.exec("BEGIN IMMEDIATE");
      started = true;

      db.prepare(`
        INSERT INTO social_posts (id, author_id, content, visibility)
        VALUES (?, ?, ?, ?)
      `).run(postId, req.user.id, content, visibility);

      const insertMedia = db.prepare(`
        INSERT INTO social_media (
          id, post_id, uploaded_by, original_name,
          stored_name, mime_type, media_type, file_size
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const file of files) {
        const ext = path.extname(file.originalname).toLowerCase();
        const info = allowedMedia[ext];

        insertMedia.run(
          randomUUID(), postId, req.user.id,
          path.basename(file.originalname).slice(0, 240),
          file.filename, file.mimetype, info.type, file.size
        );
      }

      db.exec("COMMIT");
      started = false;

      res.status(201).json({
        message: "Publication créée.",
        postId
      });
    } catch (error) {
      if (started) {
        try { db.exec("ROLLBACK"); } catch {}
      }
      removeFiles(files);
      console.error("Création publication :", error);
      res.status(500).json({ error: "Impossible d'enregistrer la publication." });
    }
  });
});

// SUPPRIMER SA PUBLICATION
router.delete("/posts/:id", (req, res) => {
  try {
    const post = db.prepare(`
      SELECT id, author_id FROM social_posts WHERE id = ?
    `).get(req.params.id);

    if (!post) return res.status(404).json({ error: "Publication introuvable." });

    if (post.author_id !== req.user.id) {
      return res.status(403).json({ error: "Seul l'auteur peut supprimer cette publication." });
    }

    const media = db.prepare(`
      SELECT stored_name FROM social_media WHERE post_id = ?
    `).all(post.id);

    db.prepare("DELETE FROM social_posts WHERE id = ?").run(post.id);

    for (const item of media) {
      try { fs.unlinkSync(path.join(uploadDir, item.stored_name)); } catch {}
    }

    res.json({ message: "Publication supprimée." });
  } catch (error) {
    console.error("Suppression publication :", error);
    res.status(500).json({ error: "Suppression impossible." });
  }
});

// AJOUTER OU MODIFIER UNE REACTION
router.post("/posts/:id/reactions", (req, res) => {
  try {
    const postId = req.params.id;
    const reaction = String(req.body.reaction || "like");

    if (!canViewPost(req.user.id, postId)) {
      return res.status(404).json({ error: "Publication introuvable ou inaccessible." });
    }

    if (!["like", "love", "support", "insightful"].includes(reaction)) {
      return res.status(400).json({ error: "Réaction invalide." });
    }

    db.prepare(`
      INSERT INTO social_reactions (id, post_id, user_id, reaction)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(post_id, user_id)
      DO UPDATE SET reaction = excluded.reaction, created_at = CURRENT_TIMESTAMP
    `).run(randomUUID(), postId, req.user.id, reaction);

    res.json({ message: "Réaction enregistrée.", reaction });
  } catch (error) {
    console.error("Réaction sociale :", error);
    res.status(500).json({ error: "Impossible d'enregistrer la réaction." });
  }
});

// RETIRER SA REACTION
router.delete("/posts/:id/reactions", (req, res) => {
  try {
    if (!canViewPost(req.user.id, req.params.id)) {
      return res.status(404).json({ error: "Publication introuvable ou inaccessible." });
    }

    db.prepare(`
      DELETE FROM social_reactions WHERE post_id = ? AND user_id = ?
    `).run(req.params.id, req.user.id);

    res.json({ message: "Réaction retirée." });
  } catch (error) {
    console.error("Retrait réaction :", error);
    res.status(500).json({ error: "Impossible de retirer la réaction." });
  }
});

// LIRE LES COMMENTAIRES
router.get("/posts/:id/comments", (req, res) => {
  try {
    if (!canViewPost(req.user.id, req.params.id)) {
      return res.status(404).json({ error: "Publication introuvable ou inaccessible." });
    }

    const comments = db.prepare(`
      SELECT c.id, c.content, c.created_at AS createdAt,
        c.author_id AS authorId, u.username,
        u.full_name AS fullName,
        pr.avatar_stored_name AS avatarStoredName
      FROM social_comments c
      JOIN users u ON u.id = c.author_id
      LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
      LIMIT 200
    `).all(req.params.id);

    for (const comment of comments) {
      comment.avatarUrl = comment.avatarStoredName
        ? `/api/profile/avatar/${comment.authorId}` : null;
      delete comment.avatarStoredName;
    }

    res.json({ comments });
  } catch (error) {
    console.error("Lecture commentaires :", error);
    res.status(500).json({ error: "Impossible de charger les commentaires." });
  }
});

// AJOUTER UN COMMENTAIRE
router.post("/posts/:id/comments", (req, res) => {
  try {
    if (!canViewPost(req.user.id, req.params.id)) {
      return res.status(404).json({ error: "Publication introuvable ou inaccessible." });
    }

    const content = String(req.body.content || "").trim();

    if (!content || content.length > 3000) {
      return res.status(400).json({ error: "Le commentaire doit contenir entre 1 et 3000 caractères." });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO social_comments (id, post_id, author_id, content)
      VALUES (?, ?, ?, ?)
    `).run(id, req.params.id, req.user.id, content);

    res.status(201).json({ message: "Commentaire ajouté.", commentId: id });
  } catch (error) {
    console.error("Ajout commentaire :", error);
    res.status(500).json({ error: "Impossible d'ajouter le commentaire." });
  }
});

// SUPPRIMER UN COMMENTAIRE : AUTEUR DU COMMENTAIRE OU DU POST
router.delete("/comments/:id", (req, res) => {
  try {
    const comment = db.prepare(`
      SELECT c.id, c.author_id, p.author_id AS postAuthorId
      FROM social_comments c
      JOIN social_posts p ON p.id = c.post_id
      WHERE c.id = ?
    `).get(req.params.id);

    if (!comment) {
      return res.status(404).json({ error: "Commentaire introuvable." });
    }

    if (comment.author_id !== req.user.id &&
        comment.postAuthorId !== req.user.id) {
      return res.status(403).json({ error: "Suppression non autorisée." });
    }

    db.prepare("DELETE FROM social_comments WHERE id = ?").run(req.params.id);
    res.json({ message: "Commentaire supprimé." });
  } catch (error) {
    console.error("Suppression commentaire :", error);
    res.status(500).json({ error: "Impossible de supprimer le commentaire." });
  }
});

// PARTAGER UNE PUBLICATION
router.post("/posts/:id/share", (req, res) => {
  try {
    const sourceId = req.params.id;

    if (!canViewPost(req.user.id, sourceId)) {
      return res.status(404).json({ error: "Publication introuvable ou inaccessible." });
    }

    const content = String(req.body.content || "").trim();
    const visibility = String(req.body.visibility || "connections");

    if (content.length > 2000) {
      return res.status(400).json({ error: "Maximum 2000 caractères." });
    }

    if (!["public", "connections"].includes(visibility)) {
      return res.status(400).json({ error: "Visibilité invalide." });
    }

    const shareId = randomUUID();

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        INSERT INTO social_posts (id, author_id, content, visibility, shared_post_id)
        VALUES (?, ?, ?, ?, ?)
      `).run(shareId, req.user.id, content, visibility, sourceId);

      db.prepare(`
        INSERT INTO social_shares (id, post_id, user_id)
        VALUES (?, ?, ?)
      `).run(randomUUID(), sourceId, req.user.id);

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    res.status(201).json({ message: "Publication partagée.", postId: shareId });
  } catch (error) {
    console.error("Partage publication :", error);
    res.status(500).json({ error: "Impossible de partager cette publication." });
  }
});

// OBTENIR UN MEDIA APRES VERIFICATION DES DROITS
function getAuthorizedMedia(userId, mediaId) {
  const media = db.prepare(`
    SELECT m.*, p.visibility
    FROM social_media m
    JOIN social_posts p ON p.id = m.post_id
    WHERE m.id = ?
  `).get(mediaId);

  if (!media || !canViewPost(userId, media.post_id)) return null;
  return media;
}

// GENERER UN LIEN DE STREAMING TEMPORAIRE
router.get("/media/:id/stream-token", (req, res) => {
  try {
    const media = getAuthorizedMedia(req.user.id, req.params.id);

    if (!media || media.media_type !== "video") {
      return res.status(404).json({ error: "Vidéo introuvable ou inaccessible." });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: "Configuration de sécurité indisponible." });
    }

    const token = jwt.sign({
      id: req.user.id,
      mediaId: String(media.id),
      purpose: "social_media_stream"
    }, secret, { expiresIn: "15m" });

    res.json({
      url: `/api/social/media-stream/${media.id}?token=${encodeURIComponent(token)}`
    });
  } catch (error) {
    console.error("Jeton streaming :", error);
    res.status(500).json({ error: "Impossible de préparer la lecture vidéo." });
  }
});

// AFFICHER UNE PHOTO OU VIDEO
router.get("/media/:id", (req, res) => {
  try {
    const media = getAuthorizedMedia(req.user.id, req.params.id);

    if (!media) {
      return res.status(404).json({ error: "Média introuvable ou inaccessible." });
    }

    const filePath = path.resolve(uploadDir, path.basename(media.stored_name));

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Fichier média indisponible." });
    }

    res.setHeader("Content-Type", media.mime_type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");

    res.sendFile(filePath, error => {
      if (error && !res.headersSent) {
        console.error("Lecture média :", error);
        res.status(500).end();
      }
    });
  } catch (error) {
    console.error("Accès média :", error);
    res.status(500).json({ error: "Impossible d'afficher ce média." });
  }
});

// TELECHARGER UN MEDIA SI AUTORISE
router.get("/media/:id/download", (req, res) => {
  try {
    const media = getAuthorizedMedia(req.user.id, req.params.id);

    if (!media) {
      return res.status(404).json({ error: "Média introuvable ou inaccessible." });
    }

    if (!media.allow_download) {
      return res.status(403).json({ error: "Téléchargement non autorisé par l'auteur." });
    }

    const filePath = path.resolve(uploadDir, path.basename(media.stored_name));

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Fichier média indisponible." });
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.download(filePath, path.basename(media.original_name), error => {
      if (error && !res.headersSent) {
        console.error("Téléchargement média :", error);
        res.status(500).end();
      }
    });
  } catch (error) {
    console.error("Téléchargement média :", error);
    res.status(500).json({ error: "Téléchargement impossible." });
  }
});



// STATUTS : publication avec expiration après 24 heures.
router.post("/statuses", (req, res) => {
  statusUpload.single("media")(req, res, error => {
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    const file = req.file;
    const content = String(req.body?.content || "").trim();

    try {
      if (!content && !file) {
        removeFiles(file ? [file] : []);
        return res.status(400).json({
          error: "Ajoutez un texte, une photo ou une vidéo."
        });
      }

      if (content.length > 1000) {
        removeFiles(file ? [file] : []);
        return res.status(400).json({
          error: "Le texte du statut ne peut dépasser 1000 caractères."
        });
      }

      const id = randomUUID();
      const media = file
        ? allowedMedia[path.extname(file.originalname).toLowerCase()]
        : null;

      db.prepare(`
        INSERT INTO social_statuses (
          id, author_id, content, stored_name, original_name,
          mime_type, media_type, file_size, expires_at
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          datetime('now', '+24 hours')
        )
      `).run(
        id,
        req.user.id,
        content,
        file?.filename || null,
        file?.originalname || null,
        file?.mimetype || null,
        media?.type || null,
        file?.size || null
      );

      const status = db.prepare(`
        SELECT id, content, created_at AS createdAt,
               expires_at AS expiresAt
        FROM social_statuses
        WHERE id = ?
      `).get(id);

      res.status(201).json({
        message: "Statut publié. Il expirera dans 24 heures.",
        status
      });
    } catch (err) {
      removeFiles(file ? [file] : []);
      console.error("[SOCIAL-STATUSES][CREATE]", err);
      res.status(500).json({
        error: "Impossible de publier le statut."
      });
    }
  });
});

// STATUTS : consultation des statuts de 24 heures.
router.get("/statuses", (req, res) => {
  try {
    cleanupExpiredStatuses();

    const statuses = db.prepare(`
      SELECT
        s.id,
        s.author_id AS authorId,
        s.content,
        s.original_name AS originalName,
        s.mime_type AS mimeType,
        s.media_type AS mediaType,
        s.file_size AS fileSize,
        s.created_at AS createdAt,
        s.expires_at AS expiresAt,
        s.stored_name AS storedName,
        u.username,
        u.full_name AS fullName,
        pr.avatar_stored_name AS avatarStoredName
      FROM social_statuses s
      JOIN users u ON u.id = s.author_id
      LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE s.expires_at > CURRENT_TIMESTAMP
        AND (
          s.author_id = ?
          OR EXISTS (
            SELECT 1 FROM connections c
            WHERE c.status = 'accepted'
              AND (
                (c.requester_id = ? AND c.recipient_id = s.author_id)
                OR (c.recipient_id = ? AND c.requester_id = s.author_id)
              )
          )
        )
      ORDER BY s.created_at DESC
    `).all(req.user.id, req.user.id, req.user.id);

    const result = statuses.map(status => {
      const item = {
        ...status,
        isMine: status.authorId === req.user.id,
        mediaUrl: status.storedName
          ? `/api/social/statuses/${status.id}/media`
          : null,
        avatarUrl: status.avatarStoredName
          ? `/api/profile/avatar/${status.authorId}`
          : null
      };
      delete item.storedName;
      delete item.avatarStoredName;
      return item;
    });

    res.json({ statuses: result });
  } catch (error) {
    console.error("[SOCIAL-STATUSES][LIST]", error);
    res.status(500).json({ error: "Impossible de charger les statuts." });
  }
});


// STATUTS : suppression réservée à leur auteur.
router.delete("/statuses/:id", (req, res) => {
  try {
    const status = db.prepare(`
      SELECT id, stored_name
      FROM social_statuses
      WHERE id = ? AND author_id = ?
    `).get(req.params.id, req.user.id);

    if (!status) {
      return res.status(404).json({
        error: "Statut introuvable ou accès refusé."
      });
    }

    db.prepare(`
      DELETE FROM social_statuses
      WHERE id = ? AND author_id = ?
    `).run(status.id, req.user.id);

    if (status.stored_name) {
      try {
        fs.unlinkSync(
          path.join(uploadDir, path.basename(status.stored_name))
        );
      } catch (error) {
        console.error("[SOCIAL-STATUSES][DELETE-FILE]", error);
      }
    }

    res.json({ message: "Statut supprimé." });
  } catch (error) {
    console.error("[SOCIAL-STATUSES][DELETE]", error);
    res.status(500).json({
      error: "Impossible de supprimer le statut."
    });
  }
});


// STATUTS : accès authentifié aux médias privés.
router.get("/statuses/:id/media", (req, res) => {
  try {
    if (!canViewStatus(req.user.id, req.params.id)) {
      return res.status(403).json({
        error: "Accès à ce statut refusé ou statut expiré."
      });
    }

    const status = db.prepare(`
      SELECT stored_name, mime_type
      FROM social_statuses
      WHERE id = ? AND expires_at > CURRENT_TIMESTAMP
    `).get(req.params.id);

    if (!status || !status.stored_name) {
      return res.status(404).json({
        error: "Média introuvable."
      });
    }

    const filename = path.basename(status.stored_name);
    const filePath = path.join(uploadDir, filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: "Fichier média indisponible."
      });
    }

    res.setHeader("Content-Type", status.mime_type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(filePath);
  } catch (error) {
    console.error("[SOCIAL-STATUSES][MEDIA]", error);
    res.status(500).json({
      error: "Impossible de charger le média."
    });
  }
});

export default router;
