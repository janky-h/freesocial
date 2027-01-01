// Optional device inventory. Earlier schema-4 builds can ignore this table.
export const agentInventorySchema = `
CREATE TABLE IF NOT EXISTS local_agents (
  id TEXT PRIMARY KEY,
  detected INTEGER NOT NULL CHECK (detected IN (0, 1)),
  locations TEXT NOT NULL CHECK (json_valid(locations)),
  version TEXT,
  checkedAt INTEGER NOT NULL,
  lastSeen INTEGER
) STRICT;`
