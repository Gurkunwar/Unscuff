-- Accounts, Google Drive connections, upload links and what happened to each file.
-- No table holds anything from inside a file.
CREATE TABLE users (
	id TEXT PRIMARY KEY,
	google_id TEXT NOT NULL UNIQUE,
	email TEXT NOT NULL,
	created INTEGER NOT NULL
);
CREATE TABLE sessions (
	id TEXT PRIMARY KEY, -- a hash, so a copy of this table opens nothing
	user_id TEXT NOT NULL REFERENCES users(id),
	expires INTEGER NOT NULL
);
CREATE TABLE drive_connections (
	user_id TEXT PRIMARY KEY REFERENCES users(id),
	token TEXT NOT NULL, -- encrypted
	created INTEGER NOT NULL
);
CREATE TABLE upload_links (
	id TEXT PRIMARY KEY, -- the unguessable part of the address
	user_id TEXT NOT NULL REFERENCES users(id),
	title TEXT NOT NULL,
	owner_name TEXT NOT NULL,
	message TEXT NOT NULL,
	rules TEXT NOT NULL,
	password TEXT, -- a keyed hash
	folder TEXT NOT NULL,
	max_mb INTEGER NOT NULL,
	max_files INTEGER NOT NULL,
	expires INTEGER,
	closed INTEGER NOT NULL DEFAULT 0,
	created INTEGER NOT NULL
);
CREATE INDEX links_by_user ON upload_links(user_id, created);
CREATE TABLE submissions (
	id TEXT PRIMARY KEY,
	link_id TEXT NOT NULL REFERENCES upload_links(id),
	status TEXT NOT NULL CHECK (status IN ('started', 'accepted', 'rejected')),
	sender TEXT NOT NULL,
	file_name TEXT NOT NULL,
	size INTEGER NOT NULL,
	faults TEXT NOT NULL, -- names of the rules that failed, never a value
	created INTEGER NOT NULL
);
CREATE INDEX submissions_by_link ON submissions(link_id, created);
CREATE TABLE hits (
	key TEXT PRIMARY KEY,
	n INTEGER NOT NULL,
	until INTEGER NOT NULL
);
