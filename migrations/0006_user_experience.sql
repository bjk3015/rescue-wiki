ALTER TABLE pdf_generation_jobs ADD COLUMN layout_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE insight_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
INSERT INTO insight_categories VALUES ('technique','구조기술'),('mechanics','구조역학'),('field','현장 노하우'),('safety','안전수칙');
CREATE TABLE insight_posts (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES insight_categories(id),
  title TEXT NOT NULL,
  document TEXT NOT NULL CHECK (json_valid(document)),
  plain_text TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','private','deleted')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0,1)),
  views INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX insight_public_list ON insight_posts(state,pinned DESC,published_at DESC,id);
CREATE TABLE insight_assets (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id),
  post_id TEXT NOT NULL REFERENCES insight_posts(id)
);
CREATE TABLE insight_suggestions (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES insight_categories(id),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'received' CHECK (state IN ('received','review','applied','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
