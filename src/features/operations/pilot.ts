import type { DatabaseSync } from 'node:sqlite'

export function ensurePilotSchema(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS campaign_citations(
   brand TEXT NOT NULL,campaign TEXT NOT NULL,watch TEXT NOT NULL,thread TEXT NOT NULL,digest TEXT NOT NULL,
   PRIMARY KEY(brand,campaign,watch,thread), FOREIGN KEY(brand,campaign) REFERENCES campaigns(brand,id) ON DELETE CASCADE
 ) STRICT;
 CREATE TABLE IF NOT EXISTS sample_scope(
   sample TEXT PRIMARY KEY REFERENCES samples ON DELETE CASCADE, binding TEXT NOT NULL
 ) STRICT;
 CREATE TABLE IF NOT EXISTS approval_attribution(
   delivery TEXT PRIMARY KEY REFERENCES deliveries ON DELETE CASCADE, campaign TEXT, title TEXT, pillar TEXT, format TEXT NOT NULL
 ) STRICT;
 CREATE TRIGGER IF NOT EXISTS capture_approval AFTER INSERT ON deliveries BEGIN
   INSERT INTO approval_attribution(delivery,campaign,title,pillar,format)
   SELECT NEW.id,c.id,c.title,c.pillar,
     CASE WHEN EXISTS(SELECT 1 FROM json_each(r.attachments) j JOIN assets m ON m.brand=r.brand AND m.id=j.value WHERE m.mime LIKE 'video/%') THEN 'video'
       WHEN json_array_length(r.attachments)>0 THEN 'image' ELSE 'text' END
   FROM revisions r LEFT JOIN campaign_variants v ON v.brand=r.brand AND v.id=r.id AND v.account_id=NEW.account
   LEFT JOIN campaigns c ON c.brand=v.brand AND c.id=v.campaign_id
   WHERE r.brand=NEW.brand AND r.id=NEW.doc AND r.revision=NEW.revision;
 END;
 CREATE TABLE IF NOT EXISTS post_receipts(
   delivery TEXT PRIMARY KEY REFERENCES deliveries, watch TEXT NOT NULL REFERENCES watches,
   binding TEXT NOT NULL, verified_at INTEGER NOT NULL, UNIQUE(watch,binding)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS reply_attempts(
   id TEXT PRIMARY KEY, brand TEXT NOT NULL, account TEXT NOT NULL, watch TEXT NOT NULL, url TEXT NOT NULL,
   thread TEXT NOT NULL, binding TEXT NOT NULL, target TEXT NOT NULL, digest TEXT NOT NULL,pending_text TEXT,
   state TEXT NOT NULL CHECK(state IN ('uncertain','verified')), started INTEGER NOT NULL, evidence TEXT,
   UNIQUE(brand,account,url,thread,digest),FOREIGN KEY(brand,account) REFERENCES accounts(brand,id)
 ) STRICT;
 CREATE UNIQUE INDEX IF NOT EXISTS unresolved_thread ON reply_attempts(brand,account,url,thread) WHERE state='uncertain';
 CREATE TABLE IF NOT EXISTS read_grants(
   brand TEXT NOT NULL,account TEXT NOT NULL,binding TEXT NOT NULL,instance TEXT NOT NULL,engine TEXT NOT NULL,identity TEXT NOT NULL,
   grant_id TEXT NOT NULL,paused TEXT,last_run INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(brand,account), FOREIGN KEY(brand,account) REFERENCES accounts(brand,id)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS checkpoints(
   delivery TEXT NOT NULL REFERENCES post_receipts, hours INTEGER NOT NULL, due INTEGER NOT NULL, expires INTEGER NOT NULL,
   state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0, sample TEXT REFERENCES samples,error TEXT,
   PRIMARY KEY(delivery,hours)
 ) STRICT;
 CREATE INDEX IF NOT EXISTS checkpoints_pending ON checkpoints(state,due);
 CREATE TABLE IF NOT EXISTS briefing_plans(
   brand TEXT PRIMARY KEY REFERENCES brands,playbook TEXT NOT NULL REFERENCES operator_playbooks,revision TEXT NOT NULL,engine TEXT NOT NULL,identity TEXT NOT NULL,targets TEXT NOT NULL,time TEXT NOT NULL,zone TEXT NOT NULL
 ) STRICT;
 CREATE TABLE IF NOT EXISTS briefing_runs(
   id TEXT PRIMARY KEY REFERENCES playbook_runs,brand TEXT NOT NULL REFERENCES brands,revision TEXT NOT NULL,day TEXT,started INTEGER NOT NULL,status TEXT NOT NULL,UNIQUE(brand,revision,day)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS briefing_steps(
   run TEXT NOT NULL REFERENCES briefing_runs,account TEXT NOT NULL REFERENCES accounts,step TEXT NOT NULL,status TEXT NOT NULL,error TEXT,at INTEGER,readings INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(run,account,step)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS archived_readings(
   brand TEXT NOT NULL,account TEXT NOT NULL,url TEXT NOT NULL,at INTEGER NOT NULL,metrics TEXT NOT NULL,FOREIGN KEY(brand,account) REFERENCES accounts(brand,id)
 ) STRICT;
 PRAGMA user_version=6;
 `)
}

// The desktop owns recovery only after acquiring the exclusive profile lock.
export function recoverInterrupted(db: DatabaseSync) {
  db.exec(`UPDATE deliveries SET state='blocked',error='canceled' WHERE state='preparing';
 UPDATE playbook_runs SET status='partial' WHERE id IN (SELECT id FROM briefing_runs WHERE status IN ('running','stopping'));
 UPDATE briefing_runs SET status='partial' WHERE status IN ('running','stopping');
 UPDATE briefing_steps SET status='failed',error='canceled' WHERE status IN ('reading','pending');
 UPDATE read_grants SET paused='canceled' WHERE (brand,account) IN (SELECT d.brand,d.account FROM deliveries d JOIN checkpoints p ON p.delivery=d.id WHERE p.state='reading');
 UPDATE checkpoints SET state='paused',error='canceled' WHERE state='reading';`)
}
