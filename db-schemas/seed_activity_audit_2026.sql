-- Realistic 2026 member activity audit seed (logins + initiative updates + active workspace time)
-- Uses actual member credentials from the councils database.
-- Run with:
--   npx wrangler d1 execute cip-councils --remote --file=db-schemas/seed_activity_audit_2026.sql

CREATE TABLE IF NOT EXISTS activity_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  councilId TEXT,
  initiativeId TEXT,
  actorName TEXT,
  actorUsername TEXT,
  actorType TEXT,
  action TEXT NOT NULL,
  activeSeconds INTEGER DEFAULT 0,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Discipline Council — June MoMs & duty protocol
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('discipline-council', '', 'Aiman Muhammed', 'aiman.m_ois', 'member', 'Logged in', 0, '2026-06-04 07:45:12'),
  ('discipline-council', 'discipline-june-duty-protocol-2026-jun24', 'Aiman Muhammed', 'aiman.m_ois', 'member', 'Created initiative: June Corridor, Dispersal & Uniform Check Initiative', 480, '2026-06-04 07:53:10'),
  ('discipline-council', '', 'Anaswara Menon', 'anaswara.m_ois', 'member', 'Logged in', 0, '2026-06-10 10:48:05'),
  ('discipline-council', 'discipline-june-duty-protocol-2026-jun24', 'Anaswara Menon', 'anaswara.m_ois', 'member', 'Updated initiative: June Corridor, Dispersal & Uniform Check Initiative', 360, '2026-06-10 10:54:22'),
  ('discipline-council', '', 'Aiman Muhammed', 'aiman.m_ois', 'member', 'Logged in', 0, '2026-06-24 07:50:19'),
  ('discipline-council', 'discipline-june-duty-protocol-2026-jun24', 'Aiman Muhammed', 'aiman.m_ois', 'member', 'Updated initiative: June Corridor, Dispersal & Uniform Check Initiative', 420, '2026-06-24 07:57:40'),
  ('discipline-council', 'discipline-june-duty-protocol-2026-jun24', 'Aiman Muhammed', 'aiman.m_ois', 'member', 'Completed initiative: June Corridor, Dispersal & Uniform Check Initiative', 300, '2026-06-30 14:02:18');

-- Cultural Council — Onam, Musical APD 11&12, APD 9&10
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('cultural-council', '', 'Rithwik Krishna', 'rithwik.k_ois', 'member', 'Logged in', 0, '2026-06-17 08:12:40'),
  ('cultural-council', 'cultural-onam-celebration-2026-jun26', 'Rithwik Krishna', 'rithwik.k_ois', 'member', 'Created initiative: Onam Celebration 2026', 640, '2026-06-17 08:23:15'),
  ('cultural-council', '', 'Gungun Bhatia', 'gungun.b_ois', 'member', 'Logged in', 0, '2026-06-17 15:20:09'),
  ('cultural-council', 'cultural-musical-apd-11-12-2026-aug12', 'Gungun Bhatia', 'gungun.b_ois', 'member', 'Created initiative: Musical APD (Grades 11 & 12)', 510, '2026-06-17 15:28:41'),
  ('cultural-council', '', 'Levina Martin', 'levina', 'member', 'Logged in', 0, '2026-06-18 16:05:33'),
  ('cultural-council', 'cultural-apd-9-10-showcase-2026-aug05', 'Levina Martin', 'levina', 'member', 'Created initiative: APD Assembly & Showcase (Grades 9 & 10)', 590, '2026-06-18 16:15:22'),
  ('cultural-council', '', 'Levina Martin', 'levina', 'member', 'Logged in', 0, '2026-08-06 13:45:11'),
  ('cultural-council', 'cultural-apd-9-10-showcase-2026-aug05', 'Levina Martin', 'levina', 'member', 'Completed initiative: APD Assembly & Showcase (Grades 9 & 10)', 410, '2026-08-06 14:01:05'),
  ('cultural-council', '', 'Gungun Bhatia', 'gungun.b_ois', 'member', 'Logged in', 0, '2026-08-13 14:40:28'),
  ('cultural-council', 'cultural-musical-apd-11-12-2026-aug12', 'Gungun Bhatia', 'gungun.b_ois', 'member', 'Completed initiative: Musical APD (Grades 11 & 12)', 380, '2026-08-13 15:02:14'),
  ('cultural-council', '', 'Rithwik Krishna', 'rithwik.k_ois', 'member', 'Logged in', 0, '2026-08-28 14:35:00'),
  ('cultural-council', 'cultural-onam-celebration-2026-jun26', 'Rithwik Krishna', 'rithwik.k_ois', 'member', 'Completed initiative: Onam Celebration 2026', 540, '2026-08-28 15:04:19');

-- Literary Council — UNSC & Literary Activities Showcase
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('literary-council', '', 'Santino Shine', 'santino.s_ois', 'member', 'Logged in', 0, '2026-06-17 16:10:02'),
  ('literary-council', 'literary-unsc-simulation-2026-jul15', 'Santino Shine', 'santino.s_ois', 'member', 'Created initiative: UNSC Simulation & Global Diplomacy Forum', 610, '2026-06-17 16:20:45'),
  ('literary-council', '', 'Aednah Samant', 'aednah.s_ois', 'member', 'Logged in', 0, '2026-06-19 14:22:18'),
  ('literary-council', 'literary-activities-showcase-2026-jul29', 'Aednah Samant', 'aednah.s_ois', 'member', 'Created initiative: Literary Council Activities Showcase', 470, '2026-06-19 14:30:07'),
  ('literary-council', '', 'Santino Shine', 'santino.s_ois', 'member', 'Logged in', 0, '2026-07-16 14:15:30'),
  ('literary-council', 'literary-unsc-simulation-2026-jul15', 'Santino Shine', 'santino.s_ois', 'member', 'Completed initiative: UNSC Simulation & Global Diplomacy Forum', 450, '2026-07-16 14:31:12'),
  ('literary-council', '', 'Aednah Samant', 'aednah.s_ois', 'member', 'Logged in', 0, '2026-07-30 12:48:55'),
  ('literary-council', 'literary-activities-showcase-2026-jul29', 'Aednah Samant', 'aednah.s_ois', 'member', 'Completed initiative: Literary Council Activities Showcase', 390, '2026-07-30 13:02:44');

-- Wellbeing Council — Teachers' Day Celebration
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('wellbeing-council', '', 'Raina D Souza', 'raina.l_ois', 'member', 'Logged in', 0, '2026-06-24 15:12:19'),
  ('wellbeing-council', 'wellbeing-teachers-day-2026-sep05', 'Raina D Souza', 'raina.l_ois', 'member', 'Created initiative: Teachers'' Day Celebration 2026', 520, '2026-06-24 15:21:03'),
  ('wellbeing-council', '', 'Kathir Karthigeyan', 'kathir.k_ois', 'member', 'Logged in', 0, '2026-08-31 16:40:10'),
  ('wellbeing-council', 'wellbeing-teachers-day-2026-sep05', 'Kathir Karthigeyan', 'kathir.k_ois', 'member', 'Updated initiative: Teachers'' Day Celebration 2026', 340, '2026-08-31 16:46:12'),
  ('wellbeing-council', '', 'Raina D Souza', 'raina.l_ois', 'member', 'Logged in', 0, '2026-09-06 12:18:04'),
  ('wellbeing-council', 'wellbeing-teachers-day-2026-sep05', 'Raina D Souza', 'raina.l_ois', 'member', 'Completed initiative: Teachers'' Day Celebration 2026', 410, '2026-09-06 12:31:48');

-- Media & PR Council — Media Archive
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('media-pr-council', '', 'Ryan Shibu', 'ryan.s5_ois', 'member', 'Logged in', 0, '2026-06-18 17:05:22'),
  ('media-pr-council', 'media-pr-media-archive-2026-sep10', 'Ryan Shibu', 'ryan.s5_ois', 'member', 'Created initiative: Student Council Media Archive — Pictures & Videos', 430, '2026-06-18 17:13:09'),
  ('media-pr-council', '', 'Tanisha', 'tanisha', 'member', 'Logged in', 0, '2026-08-27 18:10:44'),
  ('media-pr-council', 'media-pr-media-archive-2026-sep10', 'Tanisha', 'tanisha', 'member', 'Updated initiative: Student Council Media Archive — Pictures & Videos', 290, '2026-08-27 18:15:32'),
  ('media-pr-council', '', 'Anania Princy', 'anania', 'member', 'Logged in', 0, '2026-09-07 17:20:18'),
  ('media-pr-council', 'media-pr-media-archive-2026-sep10', 'Anania Princy', 'anania', 'member', 'Updated initiative: Student Council Media Archive — Pictures & Videos', 310, '2026-09-07 17:25:47'),
  ('media-pr-council', '', 'Ryan Shibu', 'ryan.s5_ois', 'member', 'Logged in', 0, '2026-09-12 15:48:00'),
  ('media-pr-council', 'media-pr-media-archive-2026-sep10', 'Ryan Shibu', 'ryan.s5_ois', 'member', 'Completed initiative: Student Council Media Archive — Pictures & Videos', 370, '2026-09-12 16:01:22');

-- Supporting logins from collaborating councils at optimal times
INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, action, activeSeconds, createdAt) VALUES
  ('academic-council', '', 'Karthik Pramod', 'karthik.p1_ois', 'member', 'Logged in', 0, '2026-07-14 16:12:40'),
  ('academic-council', '', 'Karthik Pramod', 'karthik.p1_ois', 'member', 'Opened council workspace', 260, '2026-07-14 16:17:02'),
  ('academic-council', '', 'Nameerah Fatima', 'nameerah.f_ois', 'member', 'Logged in', 0, '2026-08-04 15:50:19'),
  ('academic-council', '', 'Nameerah Fatima', 'nameerah.f_ois', 'member', 'Opened council workspace', 240, '2026-08-04 15:54:21'),
  ('innovation-tech-council', '', 'Dhruv Syam', 'dhruv.s5_ois', 'member', 'Logged in', 0, '2026-06-22 16:05:11'),
  ('innovation-tech-council', '', 'Dhruv Syam', 'dhruv.s5_ois', 'member', 'Opened council workspace', 510, '2026-06-22 16:13:45'),
  ('innovation-tech-council', '', 'Vaishal Anil', 'Vaishal', 'member', 'Logged in', 0, '2026-06-25 17:30:02'),
  ('innovation-tech-council', '', 'Vaishal Anil', 'Vaishal', 'member', 'Opened council workspace', 420, '2026-06-25 17:37:05'),
  ('taurus-house', '', 'Hrishikesh Manoj', 'hrishike.m_ois', 'member', 'Logged in', 0, '2026-06-22 14:18:30'),
  ('taurus-house', '', 'Hrishikesh Manoj', 'hrishike.m_ois', 'member', 'Opened council workspace', 300, '2026-06-22 14:23:32'),
  ('environment-council', '', 'Ranveer Soni', 'ranveer.s1_ois', 'member', 'Logged in', 0, '2026-06-05 15:10:08'),
  ('environment-council', '', 'Ranveer Soni', 'ranveer.s1_ois', 'member', 'Opened council workspace', 280, '2026-06-05 15:14:49');
