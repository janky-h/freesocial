export const videoSchema = `
CREATE TABLE IF NOT EXISTS video_projects (
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
  cut TEXT NOT NULL CHECK(json_valid(cut)), updated INTEGER NOT NULL,
  PRIMARY KEY(brand,id)
) STRICT;
CREATE TABLE IF NOT EXISTS video_sources (
  brand TEXT NOT NULL, project TEXT NOT NULL, asset TEXT NOT NULL,
  PRIMARY KEY(brand,project,asset),
  FOREIGN KEY(brand,project) REFERENCES video_projects(brand,id) ON DELETE CASCADE,
  FOREIGN KEY(brand,asset) REFERENCES assets(brand,id)
) STRICT;
CREATE INDEX IF NOT EXISTS video_usage ON video_sources(brand,asset);
CREATE TABLE IF NOT EXISTS video_renders (
  brand TEXT NOT NULL, project TEXT NOT NULL, revision INTEGER NOT NULL,
  asset TEXT NOT NULL, cut TEXT NOT NULL CHECK(json_valid(cut)), created INTEGER NOT NULL,
  PRIMARY KEY(brand,asset),
  FOREIGN KEY(brand,project) REFERENCES video_projects(brand,id) ON DELETE CASCADE,
  FOREIGN KEY(brand,asset) REFERENCES assets(brand,id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS video_connections(
 brand TEXT PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, region TEXT NOT NULL CHECK(region IN ('beijing','singapore')), slot TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS video_batches(
 brand TEXT NOT NULL, project TEXT NOT NULL, token TEXT NOT NULL,
 revision INTEGER NOT NULL, items TEXT NOT NULL CHECK(json_valid(items)),
 PRIMARY KEY(brand,project),
 FOREIGN KEY(brand,project) REFERENCES video_projects(brand,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS video_image_requests(
 id TEXT PRIMARY KEY, brand TEXT NOT NULL, project TEXT NOT NULL, revision INTEGER NOT NULL,
 shot INTEGER NOT NULL, region TEXT NOT NULL, created INTEGER NOT NULL,
 UNIQUE(brand,project),
 FOREIGN KEY(brand,project) REFERENCES video_projects(brand,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS video_tasks(
 id TEXT PRIMARY KEY, brand TEXT NOT NULL, project TEXT NOT NULL, revision INTEGER NOT NULL,
 shot INTEGER NOT NULL, region TEXT NOT NULL, prompt TEXT NOT NULL, shape TEXT NOT NULL,
 seconds INTEGER NOT NULL, status TEXT NOT NULL, remote TEXT, asset TEXT, created INTEGER NOT NULL,
 FOREIGN KEY(brand,project) REFERENCES video_projects(brand,id) ON DELETE CASCADE,
 UNIQUE(region,remote)
) STRICT;
CREATE TABLE IF NOT EXISTS video_task_inputs (
  task TEXT PRIMARY KEY REFERENCES video_tasks(id) ON DELETE CASCADE,
  images TEXT NOT NULL CHECK(json_valid(images))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS pending_video ON video_tasks(brand,project,shot)
 WHERE status IN ('unknown','queued','running');
`
