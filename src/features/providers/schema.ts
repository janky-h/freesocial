// Existing vault files are named after the profile. Rotations use a fresh slot.
export const upgradeProfiles = `
ALTER TABLE profiles ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN vaultId TEXT;
PRAGMA user_version=4;`
