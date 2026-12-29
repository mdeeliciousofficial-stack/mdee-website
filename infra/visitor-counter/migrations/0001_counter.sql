CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL CHECK(value BETWEEN 0 AND 9007199254740991));
-- statement-break
INSERT OR IGNORE INTO counter(id,value) VALUES(1,0);
-- statement-break
CREATE TABLE IF NOT EXISTS receipts (digest TEXT PRIMARY KEY CHECK(length(digest)=64), expires_at INTEGER NOT NULL);
-- statement-break
CREATE INDEX IF NOT EXISTS receipts_expiry ON receipts(expires_at, digest);
-- statement-break
CREATE TRIGGER IF NOT EXISTS receipt_increment AFTER INSERT ON receipts BEGIN
 UPDATE counter SET value=value+1 WHERE id=1;
END;
