import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || 'data')
fs.mkdirSync(dataDir, { recursive: true })

const dbPath = process.env.DB_PATH || path.join(dataDir, 'md-resume.db')
export const db = new DatabaseSync(dbPath)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS resumes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    markdown TEXT NOT NULL,
    style_json TEXT NOT NULL,
    photo_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_resumes_user_updated
    ON resumes (user_id, updated_at DESC);
`)

// Non-destructive migration for security question columns on existing databases
const userColumns = db.prepare('PRAGMA table_info(users)').all()
const colNames = new Set(userColumns.map((c) => c.name))
if (!colNames.has('security_question')) {
  db.exec('ALTER TABLE users ADD COLUMN security_question TEXT')
}
if (!colNames.has('security_answer_hash')) {
  db.exec('ALTER TABLE users ADD COLUMN security_answer_hash TEXT')
}

export function getDataDir() {
  return dataDir
}
