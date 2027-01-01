export const contentSchema = `
CREATE TABLE IF NOT EXISTS content_sources(
 id TEXT PRIMARY KEY,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('folder','file')),
 path TEXT NOT NULL,
 name TEXT NOT NULL,
 added_at INTEGER NOT NULL,
 UNIQUE(brand,path)
) STRICT;`
