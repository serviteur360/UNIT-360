import fs from "node:fs";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = fileURLToPath(
  new URL("../../", import.meta.url)
);

dotenv.config({ path: path.join(backendDir, ".env") });

export const dataDir = path.resolve(
  process.env.UNIT360_DATA_DIR ||
  (process.env.RENDER ? "/var/data" : backendDir)
);

export const databasePath = path.join(
  dataDir,
  "database.sqlite"
);

export const socialUploadDir = path.join(
  dataDir,
  "social_uploads"
);

export const privateUploadDir = path.join(
  dataDir,
  "private_uploads"
);

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(socialUploadDir, { recursive: true });
fs.mkdirSync(privateUploadDir, { recursive: true });
