-- Fair collaborating councils seed for June–September 2026 initiatives
-- Routine photo/video coverage by Media & PR is tracked via its own Media Archive initiative,
-- so Media & PR is not credited as a collaborator on every other council's event.

DELETE FROM initiative_collaborations WHERE initiativeId IN (
  'cultural-onam-celebration-2026-jun26',
  'literary-unsc-simulation-2026-jul15',
  'literary-activities-showcase-2026-jul29',
  'cultural-musical-apd-11-12-2026-aug12',
  'cultural-apd-9-10-showcase-2026-aug05',
  'wellbeing-teachers-day-2026-sep05',
  'discipline-june-duty-protocol-2026-jun24',
  'media-pr-media-archive-2026-sep10'
);

-- Onam Celebration 2026 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-onam-celebration-2026-jun26', 'wellbeing-council');
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-onam-celebration-2026-jun26', 'discipline-council');

-- UNSC Simulation & Global Diplomacy Forum (lead: literary-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('literary-unsc-simulation-2026-jul15', 'academic-council');

-- Musical APD Grades 11 & 12 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-musical-apd-11-12-2026-aug12', 'discipline-council');

-- APD Assembly & Showcase Grades 9 & 10 (lead: cultural-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('cultural-apd-9-10-showcase-2026-aug05', 'academic-council');

-- Teachers' Day Celebration 2026 (lead: wellbeing-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('wellbeing-teachers-day-2026-sep05', 'cultural-council');

-- June Corridor, Dispersal & Uniform Check Initiative (lead: discipline-council)
INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES ('discipline-june-duty-protocol-2026-jun24', 'academic-council');
