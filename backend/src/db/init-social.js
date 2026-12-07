import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const databasePath = fileURLToPath(
  new URL("../../database.sqlite", import.meta.url)
);
const db = new DatabaseSync(databasePath);

try {
  db.exec("PRAGMA foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS social_posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES users(id),
      content TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'connections'
        CHECK (visibility IN ('public', 'connections')),
      shared_post_id TEXT REFERENCES social_posts(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS social_media (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
      uploaded_by TEXT NOT NULL REFERENCES users(id),
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video')),
      file_size INTEGER NOT NULL CHECK (file_size > 0),
      allow_download INTEGER NOT NULL DEFAULT 1
        CHECK (allow_download IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS social_reactions (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      reaction TEXT NOT NULL DEFAULT 'like'
        CHECK (reaction IN ('like', 'love', 'support', 'insightful')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS social_comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id),
      content TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 3000),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS social_shares (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS social_statuses (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL DEFAULT '',
      stored_name TEXT,
      original_name TEXT,
      mime_type TEXT,
      media_type TEXT CHECK (media_type IN ('photo', 'video')),
      file_size INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL,
      CHECK (
        length(trim(content)) > 0 OR stored_name IS NOT NULL
      )
    );

    CREATE INDEX IF NOT EXISTS idx_social_statuses_author_expiry
      ON social_statuses(author_id, expires_at);

    CREATE INDEX IF NOT EXISTS idx_social_statuses_expiry
      ON social_statuses(expires_at);

    CREATE INDEX IF NOT EXISTS idx_social_posts_date
      ON social_posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_social_posts_author
      ON social_posts(author_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_social_media_post
      ON social_media(post_id);
    CREATE INDEX IF NOT EXISTS idx_social_comments_post
      ON social_comments(post_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_social_reactions_post
      ON social_reactions(post_id);
    CREATE INDEX IF NOT EXISTS idx_social_shares_post
      ON social_shares(post_id);
  `);

  console.log("Réseau social : schéma initialisé.");
} finally {
  db.close();
}
