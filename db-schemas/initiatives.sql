-- initiatives_db: All initiative data & tracking

CREATE TABLE initiatives (
  id TEXT PRIMARY KEY,
  councilId TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  detailsMarkdown TEXT DEFAULT '',
  objectives TEXT,
  expectedOutcomes TEXT,
  registrationFormUrl TEXT,
  initiativeType TEXT,
  executionDate TEXT,
  status TEXT DEFAULT 'pending',
  isSuccessful BOOLEAN DEFAULT 0,
  successVisible BOOLEAN DEFAULT 0,
  executedOnTime BOOLEAN DEFAULT NULL,
  successNote TEXT,
  completedAt DATETIME,
  completedBy TEXT,
  managerNote TEXT,
  reviewedBy TEXT,
  dateReviewed TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE initiative_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  type TEXT DEFAULT 'individual',
  councilName TEXT,
  name TEXT,
  role TEXT,
  class TEXT,
  section TEXT,
  imageUrl TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE initiative_lead_students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  name TEXT,
  role TEXT,
  class TEXT,
  section TEXT,
  imageUrl TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE initiative_contributors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  name TEXT,
  role TEXT,
  class TEXT,
  section TEXT,
  imageUrl TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE progress_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  content TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE manager_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  comment TEXT NOT NULL,
  createdBy TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE initiative_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  oldStatus TEXT,
  newStatus TEXT,
  changedBy TEXT,
  reason TEXT,
  changedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS initiative_collaborations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  councilId TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(initiativeId, councilId),
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);
