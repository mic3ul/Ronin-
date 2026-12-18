CREATE TABLE IF NOT EXISTS music_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  telegram_file_id TEXT NOT NULL UNIQUE,
  source_url TEXT NOT NULL,
  license_label TEXT NOT NULL,
  license_url TEXT NOT NULL,
  uploaded_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_music_catalog_title
  ON music_catalog(title COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_music_catalog_artist
  ON music_catalog(artist COLLATE NOCASE);
