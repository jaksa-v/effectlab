CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('received', 'done', 'failed')),
  width INTEGER,
  height INTEGER,
  error TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX jobs_status_updated_at ON jobs (status, updated_at);
