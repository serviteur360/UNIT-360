import express from "express";
import { authenticate } from "../middleware/authenticate.js";
import { db } from "../db/connection.js";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const router = express.Router();

const routeDir = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(routeDir, "../../social_uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `avatar-${randomUUID()}${ext}`);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = {
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
      "image/webp": [".webp"]
    };
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed[file.mimetype]?.includes(ext)) return cb(null, true);
    cb(new Error("Format accepté : JPG, PNG ou WebP."));
  }
});

// TABLE DES PROFILS
db.exec(`
  CREATE TABLE IF NOT EXISTS profiles (
    user_id TEXT PRIMARY KEY,
    bio TEXT DEFAULT '',
    location TEXT DEFAULT '',
    profession TEXT DEFAULT '',
    organization TEXT DEFAULT '',
    experience TEXT DEFAULT '',
    skills_json TEXT DEFAULT '[]',
    website TEXT DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// MIGRATION COMPATIBLE DES PHOTOS DE PROFIL
const profileColumns = db.prepare("PRAGMA table_info(profiles)").all();

if (!profileColumns.some(c => c.name === "avatar_stored_name")) {
  db.exec("ALTER TABLE profiles ADD COLUMN avatar_stored_name TEXT");
}

if (!profileColumns.some(c => c.name === "avatar_mime_type")) {
  db.exec("ALTER TABLE profiles ADD COLUMN avatar_mime_type TEXT");
}

// FORMAT DU PROFIL
function formatProfile(user, profile) {
  let skills = [];

  try {
    skills = JSON.parse(profile?.skills_json || "[]");
  } catch {
    skills = [];
  }

  return {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    bio: profile?.bio || "",
    location: profile?.location || "",
    profession: profile?.profession || "",
    organization: profile?.organization || "",
    experience: profile?.experience || "",
    skills,
    website: profile?.website || "",
    avatarUrl: profile?.avatar_stored_name ? `/api/profile/avatar/${user.id}` : null,
    updatedAt: profile?.updated_at || null
  };
}


// IMPORTER OU REMPLACER SA PHOTO DE PROFIL
router.post("/me/avatar", authenticate, (req, res) => {
  avatarUpload.single("avatar")(req, res, (error) => {
    if (error) {
      return res.status(400).json({ error: error.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Aucune photo reçue." });
    }

    try {
      const user = db.prepare(
        "SELECT id FROM users WHERE id = ? AND status = 'active'"
      ).get(req.user.id);

      if (!user) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: "Utilisateur introuvable." });
      }

      const previous = db.prepare(
        "SELECT avatar_stored_name FROM profiles WHERE user_id = ?"
      ).get(user.id);

      db.prepare(`
        INSERT INTO profiles (user_id, avatar_stored_name, avatar_mime_type)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          avatar_stored_name = excluded.avatar_stored_name,
          avatar_mime_type = excluded.avatar_mime_type,
          updated_at = CURRENT_TIMESTAMP
      `).run(user.id, req.file.filename, req.file.mimetype);

      if (previous?.avatar_stored_name) {
        const oldPath = path.join(uploadDir, path.basename(previous.avatar_stored_name));
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }

      return res.json({
        message: "Photo de profil mise à jour.",
        avatarUrl: `/api/profile/avatar/${user.id}`
      });
    } catch (err) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      console.error("Erreur photo profil :", err.message);
      return res.status(500).json({ error: "Impossible d'enregistrer la photo." });
    }
  });
});

// AFFICHER UNE PHOTO DE PROFIL AUX UTILISATEURS AUTHENTIFIÉS
router.get("/avatar/:userId", authenticate, (req, res) => {
  try {
    const profile = db.prepare(`
      SELECT p.avatar_stored_name, p.avatar_mime_type
      FROM profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.user_id = ? AND u.status = 'active'
    `).get(req.params.userId);

    if (!profile?.avatar_stored_name) {
      return res.status(404).json({ error: "Photo introuvable." });
    }

    const filename = path.basename(profile.avatar_stored_name);
    const filePath = path.join(uploadDir, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Fichier photo introuvable." });
    }

    res.setHeader("Content-Type", profile.avatar_mime_type || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.sendFile(filePath);
  } catch (err) {
    console.error("Erreur lecture photo :", err.message);
    return res.status(500).json({ error: "Impossible de charger la photo." });
  }
});

// SUPPRIMER SA PHOTO DE PROFIL
router.delete("/me/avatar", authenticate, (req, res) => {
  try {
    const previous = db.prepare(
      "SELECT avatar_stored_name FROM profiles WHERE user_id = ?"
    ).get(req.user.id);

    db.prepare(`
      UPDATE profiles SET avatar_stored_name = NULL,
      avatar_mime_type = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(req.user.id);

    if (previous?.avatar_stored_name) {
      const filePath = path.join(uploadDir, path.basename(previous.avatar_stored_name));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    return res.json({ message: "Photo de profil supprimée." });
  } catch (err) {
    console.error("Erreur suppression photo :", err.message);
    return res.status(500).json({ error: "Impossible de supprimer la photo." });
  }
});

// CONSULTER SON PROPRE PROFIL
router.get("/me", authenticate, (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, username, full_name
      FROM users
      WHERE id = ? AND status = 'active'
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({
        error: "Utilisateur introuvable."
      });
    }

    const profile = db.prepare(`
      SELECT * FROM profiles WHERE user_id = ?
    `).get(user.id);

    return res.json({
      profile: formatProfile(user, profile)
    });

  } catch (error) {
    console.error("Erreur lecture profil :", error.message);

    return res.status(500).json({
      error: "Impossible de charger le profil."
    });
  }
});

// MODIFIER SON PROPRE PROFIL
router.put("/me", authenticate, (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, username, full_name
      FROM users
      WHERE id = ? AND status = 'active'
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({
        error: "Utilisateur introuvable."
      });
    }

    const body = req.body || {};

    const fields = [
      "bio",
      "location",
      "profession",
      "organization",
      "experience",
      "website"
    ];

    const values = {};

    for (const field of fields) {
      const value = body[field] ?? "";

      if (typeof value !== "string") {
        return res.status(400).json({
          error: `Le champ ${field} doit être un texte.`
        });
      }

      if (value.length > 2000) {
        return res.status(400).json({
          error: `Le champ ${field} est trop long.`
        });
      }

      values[field] = value.trim();
    }

    let skills = body.skills ?? [];

    if (
      !Array.isArray(skills) ||
      skills.length > 30 ||
      !skills.every(skill =>
        typeof skill === "string" && skill.trim().length <= 60
      )
    ) {
      return res.status(400).json({
        error: "La liste des compétences est invalide."
      });
    }

    skills = [...new Set(
      skills.map(skill => skill.trim()).filter(Boolean)
    )];

    db.prepare(`
      INSERT INTO profiles (
        user_id, bio, location, profession,
        organization, experience, skills_json,
        website, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)

      ON CONFLICT(user_id) DO UPDATE SET
        bio = excluded.bio,
        location = excluded.location,
        profession = excluded.profession,
        organization = excluded.organization,
        experience = excluded.experience,
        skills_json = excluded.skills_json,
        website = excluded.website,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      user.id,
      values.bio,
      values.location,
      values.profession,
      values.organization,
      values.experience,
      JSON.stringify(skills),
      values.website
    );

    const profile = db.prepare(`
      SELECT * FROM profiles WHERE user_id = ?
    `).get(user.id);

    return res.json({
      message: "Profil mis à jour avec succès.",
      profile: formatProfile(user, profile)
    });

  } catch (error) {
    console.error("Erreur modification profil :", error.message);

    return res.status(500).json({
      error: "Impossible de mettre à jour le profil."
    });
  }
});

// CONSULTER UN PROFIL PUBLIC PAR NOM D'UTILISATEUR
router.get("/:username", (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, username, full_name
      FROM users
      WHERE lower(username) = lower(?)
      AND status = 'active'
    `).get(req.params.username);

    if (!user) {
      return res.status(404).json({
        error: "Profil introuvable."
      });
    }

    const profile = db.prepare(`
      SELECT * FROM profiles WHERE user_id = ?
    `).get(user.id);

    return res.json({
      profile: formatProfile(user, profile)
    });

  } catch (error) {
    console.error("Erreur profil public :", error.message);

    return res.status(500).json({
      error: "Impossible de consulter ce profil."
    });
  }
});

export default router;
