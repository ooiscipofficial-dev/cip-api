-- councils_db: Core council & member data

CREATE TABLE councils (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  googleEmail TEXT,
  mission TEXT,
  achievement TEXT,
  homepage TEXT,
  feedbackFormUrl TEXT DEFAULT '',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  councilId TEXT NOT NULL,
  memberKey TEXT,
  name TEXT NOT NULL,
  role TEXT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (councilId) REFERENCES councils(id) ON DELETE CASCADE
);

CREATE TABLE credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  councilId TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT,
  role TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (councilId) REFERENCES councils(id) ON DELETE CASCADE
);

CREATE TABLE staff_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staffType TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE activity_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  councilId TEXT,
  initiativeId TEXT,
  actorName TEXT,
  actorUsername TEXT,
  actorType TEXT,
  actorRole TEXT,
  action TEXT NOT NULL,
  activeSeconds INTEGER DEFAULT 0,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE hoc_sections (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sections TEXT NOT NULL DEFAULT '[]',
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
);
