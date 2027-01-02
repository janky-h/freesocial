import type { DatabaseSync } from 'node:sqlite'

// A campaign version owns the document that shares its ID.
export function campaignOwned(db: DatabaseSync, brand: string, doc: string) {
  return !!db.prepare('SELECT 1 FROM campaign_variants WHERE brand=? AND id=?').get(brand, doc)
}
