
import messagesRoutes from "./routes/messages.js";
import socialRoutes from "./routes/social.js";
import authRoutes from "./routes/auth.js";
import profileRoutes from "./routes/profile.js";
import searchRoutes from "./routes/search.js";
import connectionsRoutes from "./routes/connections.js";
import pmeRoutes from "./routes/pme.js";
import pmeDiagnosticsRoutes from "./routes/pme-diagnostics.js";
import intelligenceRoutes from "./routes/intelligence.js";
import organizationsRoutes from "./routes/organizations.js";
import platformGovernanceRoutes from "./routes/platform-governance.js";
import projectsRoutes from "./routes/projects.js";
import cooperationsRoutes from "./routes/cooperations.js";
import tasksRoutes from "./routes/tasks.js";
import libraryRoutes from "./routes/library.js";
import libraryGovernanceRoutes from "./routes/library-governance.js";
import libraryReaderRoutes from "./routes/library-reader.js";
import marketplaceRoutes from "./routes/marketplace.js";
import billingRoutes from "./routes/billing.js";
import academyRoutes from "./routes/academy.js";
import comptabiliteRoutes from '../../modules/comptabilite/backend/integration-router.cjs';
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { db } from "./db/connection.js";

dotenv.config();

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET manquant : configurez la variable dans backend/.env ou Render.");
}
const app = express();

const PORT = process.env.PORT || 5000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDist = path.resolve(__dirname, "../../frontend/dist");

// ============================================
// DONNÉES PARTAGÉES
// ============================================
// ============================================
// MIDDLEWARE
// ============================================
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      frameSrc: ["'self'", "blob:"]
    }
  }
}));
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'https://unite360global.com',
    'https://www.unite360global.com'
  ],
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/connections", connectionsRoutes);
app.use("/api/messages", messagesRoutes);
app.use("/api/social", socialRoutes);
app.use("/api/pme/diagnostics", pmeDiagnosticsRoutes);
app.use("/api/pme", pmeRoutes);
app.use("/api/intelligence", intelligenceRoutes);
app.use("/api/organizations", organizationsRoutes);
app.use("/api/platform-governance", platformGovernanceRoutes);
app.use("/api/projects", projectsRoutes);
app.use("/api/cooperations", cooperationsRoutes);
app.use("/api/tasks", tasksRoutes);
app.use("/api/library", libraryRoutes);
app.use("/api/library", libraryGovernanceRoutes);
app.use("/api/library", libraryReaderRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/academy", academyRoutes);
app.use('/api/comptabilite', comptabiliteRoutes);

// ============================================
// ROUTES
// ============================================

// Health
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    uptime: process.uptime()
  });
});

// ============================================
// USERS - SOURCE UNIQUE : SQLITE
// ============================================

app.get('/api/users', (req, res) => {
  try {
    const users = db.prepare(`
      SELECT id, username, full_name, created_at
      FROM users
      WHERE status = 'active'
      ORDER BY created_at DESC
    `).all();

    res.json(users.map(user => ({
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: 'user',
      createdAt: user.created_at
    })));
  } catch (error) {
    console.error("Erreur lecture utilisateurs :", error);
    res.status(500).json({ error: "Impossible de charger les utilisateurs." });
  }
});

app.get('/api/users/:id', (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, username, full_name, created_at
      FROM users
      WHERE id = ? AND status = 'active'
    `).get(req.params.id);

    if (!user) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    res.json({
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: 'user',
      createdAt: user.created_at
    });
  } catch (error) {
    console.error("Erreur lecture utilisateur :", error);
    res.status(500).json({ error: "Impossible de charger cet utilisateur." });
  }
});

// ============================================
// MESSAGES : routes sécurisées dans routes/messages.js

// STATS
// ============================================
app.get('/api/stats', (req, res) => {
  res.json({
    users: db.prepare("SELECT COUNT(*) AS total FROM users").get().total,
    projects: db.prepare("SELECT COUNT(*) AS total FROM projects").get().total,
    messages: db.prepare("SELECT COUNT(*) AS total FROM messages").get().total,
    uptime: process.uptime()
  });
});

// ============================================
// DÉMARRAGE
// ============================================


app.use(express.static(frontendDist));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();

  res.sendFile(path.join(frontendDist, "index.html"), err => {
    if (err) next(err);
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 UNITÉ 360 Backend sur http://localhost:${PORT}`);
  console.log(`📡 Health: http://localhost:${PORT}/api/health`);
  console.log(`👥 Users: http://localhost:${PORT}/api/users`);
  console.log(`📂 Projects: http://localhost:${PORT}/api/projects`);
});
