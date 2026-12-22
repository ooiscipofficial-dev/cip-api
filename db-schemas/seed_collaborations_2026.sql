-- Collaborating councils seed for June–September 2026 initiatives
-- Run after deploying the updated cip-api Worker (which creates initiative_collaborations lazily),
-- or run directly with:
--   npx wrangler d1 execute cip-initiatives --remote --file=db-schemas/seed_collaborations_2026.sql

CREATE TABLE IF NOT EXISTS initiative_collaborations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initiativeId TEXT NOT NULL,
  councilId TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(initiativeId, councilId),
  FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE
);

-- Onam Celebration 2026 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-onam-celebration-2026-jun26', 'media-pr-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-onam-celebration-2026-jun26', 'wellbeing-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-onam-celebration-2026-jun26', 'discipline-council');

-- UNSC Simulation & Global Diplomacy Forum (lead: literary-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('literary-unsc-simulation-2026-jul15', 'academic-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('literary-unsc-simulation-2026-jul15', 'media-pr-council');

-- Literary Council Activities Showcase (lead: literary-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('literary-activities-showcase-2026-jul29', 'media-pr-council');

-- Musical APD Grades 11 & 12 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-musical-apd-11-12-2026-aug12', 'media-pr-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-musical-apd-11-12-2026-aug12', 'discipline-council');

-- APD Assembly & Showcase Grades 9 & 10 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-apd-9-10-showcase-2026-aug05', 'media-pr-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-apd-9-10-showcase-2026-aug05', 'academic-council');

-- Teachers' Day Celebration 2026 (lead: wellbeing-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('wellbeing-teachers-day-2026-sep05', 'cultural-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('wellbeing-teachers-day-2026-sep05', 'media-pr-council');

-- June Corridor, Dispersal & Uniform Check Initiative (lead: discipline-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('discipline-june-duty-protocol-2026-jun24', 'academic-council');

-- Student Council Media Archive — Pictures & Videos (lead: media-pr-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('media-pr-media-archive-2026-sep10', 'cultural-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('media-pr-media-archive-2026-sep10', 'literary-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('media-pr-media-archive-2026-sep10', 'wellbeing-council');
