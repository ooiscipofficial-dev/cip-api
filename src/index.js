/**
 * CouncilHub Backend — Cloudflare Workers + D1 (3 Separate Databases)
 * Handles syncing for Councils, Initiatives, and Resources.
 */

const corsHeaders = () => ({
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
});

function isTruthyFlag(value) {
  return value === true || value === 1 || value === "1";
}

function clampScore(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function calculateImpactScore(data = {}) {
  const initiatives = data.initiatives || [];
  const weightOf = (i) => (isTruthyFlag(i?.isCollaboration) ? 0.25 : 1.0);
  const approved = data.approvedList || data.approved || initiatives.filter(i => String(i.status || "").toLowerCase() === "approved");
  const successful = data.successfulInitiatives || initiatives.filter(i => isTruthyFlag(i.isSuccessful));
  const rejected = data.rejectedList || data.rejected || initiatives.filter(i => String(i.status || "").toLowerCase() === "rejected");
  const rawBase = Number(data.baseScore ?? data.info?.baseScore ?? 0);
  const base = Number.isFinite(rawBase) ? clampScore(rawBase, 0, 50) : 0;

  const activity = Math.min(initiatives.reduce((sum, i) => sum + 0.5 * weightOf(i), 0), 10);
  const approval = Math.min(approved.reduce((sum, i) => sum + 1.0 * weightOf(i), 0), 10);
  const execution = Math.min(successful.reduce((sum, i) => sum + 3.0 * weightOf(i), 0), 30);
  const rejectionPenalty = Math.min(rejected.filter(i => !isTruthyFlag(i?.isCollaboration)).length * 1.5, 15);

  const today = new Date().toISOString().split("T")[0];
  const overdue = initiatives.filter(i =>
    !isTruthyFlag(i?.isCollaboration) &&
    i.executionDate &&
    i.executionDate < today &&
    !isTruthyFlag(i.isSuccessful)
  ).length * 2;

  const inactivity = initiatives.length === 0 ? 5 : 0;
  const score = base + activity + approval + execution - rejectionPenalty - overdue - inactivity;

  return clampScore(Math.round(score));
}

const INITIATIVE_AUDIT_COLUMNS = {
  detailsMarkdown: "TEXT DEFAULT ''",
  registrationFormUrl: "TEXT",
  executedOnTime: "INTEGER",
  successNote: "TEXT",
  completedAt: "DATETIME",
  completedBy: "TEXT",
  managerNote: "TEXT",
  reviewedBy: "TEXT",
  dateReviewed: "TEXT",
};

let councilFeedbackColumnReady = false;
let councilCardThemeColumnReady = false;
let councilIconColumnReady = false;
let staffCredentialsSchemaReady = false;
let councilBannersSchemaReady = false;
let memberSessionsSchemaReady = false;
let hocSectionsSchemaReady = false;

async function ensureStaffCredentialsSchema(env) {
  if (staffCredentialsSchemaReady) return;
  await env.councils_db.prepare(
    "CREATE TABLE IF NOT EXISTS staff_credentials (id INTEGER PRIMARY KEY AUTOINCREMENT, staffType TEXT NOT NULL, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', createdAt DATETIME DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  staffCredentialsSchemaReady = true;
}

async function ensureCouncilBannersSchema(env) {
  if (councilBannersSchemaReady) return;
  await env.resources_db.prepare(
    "CREATE TABLE IF NOT EXISTS council_banners (id TEXT PRIMARY KEY, councilId TEXT NOT NULL, councilName TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, message TEXT NOT NULL, isSiteWide INTEGER NOT NULL DEFAULT 0, createdBy TEXT NOT NULL DEFAULT '', createdAt DATETIME DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  councilBannersSchemaReady = true;
}

async function ensureMemberSessionsSchema(env) {
  if (memberSessionsSchemaReady) return;
  await env.resources_db.prepare(
    "CREATE TABLE IF NOT EXISTS member_sessions (token TEXT PRIMARY KEY, councilId TEXT NOT NULL, expiresAt DATETIME NOT NULL)"
  ).run();
  memberSessionsSchemaReady = true;
}

async function ensureHocSectionsSchema(env) {
  if (hocSectionsSchemaReady) return;
  await env.councils_db.prepare(
    "CREATE TABLE IF NOT EXISTS hoc_sections (id INTEGER PRIMARY KEY CHECK (id = 1), sections TEXT NOT NULL DEFAULT '[]', updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  hocSectionsSchemaReady = true;
}

async function ensureCouncilFeedbackColumn(env) {
  if (councilFeedbackColumnReady) return;
  const { results = [] } = await env.councils_db.prepare("PRAGMA table_info(councils)").all();
  if (!results.some(column => column.name === "feedbackFormUrl")) {
    await env.councils_db.prepare("ALTER TABLE councils ADD COLUMN feedbackFormUrl TEXT DEFAULT ''").run();
  }
  councilFeedbackColumnReady = true;
}

async function ensureCouncilCardThemeColumn(env) {
  if (councilCardThemeColumnReady) return;
  const { results = [] } = await env.councils_db.prepare("PRAGMA table_info(councils)").all();
  if (!results.some(column => column.name === "cardTheme")) {
    await env.councils_db.prepare("ALTER TABLE councils ADD COLUMN cardTheme TEXT DEFAULT ''").run();
  }
  councilCardThemeColumnReady = true;
}

async function ensureCouncilIconColumn(env) {
  if (councilIconColumnReady) return;
  const { results = [] } = await env.councils_db.prepare("PRAGMA table_info(councils)").all();
  if (!results.some(column => column.name === "iconUrl")) {
    await env.councils_db.prepare("ALTER TABLE councils ADD COLUMN iconUrl TEXT DEFAULT ''").run();
  }
  councilIconColumnReady = true;
}

let initiativeAuditColumnsReady = false;
let initiativePeopleSchemaReady = false;
let initiativeCollaborationSchemaReady = false;

function normalizeCollaboratingCouncils(list, ownerCouncilId) {
  if (!Array.isArray(list)) return [];
  const owner = String(ownerCouncilId || "").trim().toLowerCase();
  return [...new Set(
    list
      .map(item => String(item || "").trim().toLowerCase())
      .filter(cid => cid && cid !== owner)
  )];
}

async function ensureInitiativeCollaborationSchema(env) {
  if (initiativeCollaborationSchemaReady) return;
  await env.initiatives_db.prepare(
    "CREATE TABLE IF NOT EXISTS initiative_collaborations (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
    "initiativeId TEXT NOT NULL, " +
    "councilId TEXT NOT NULL, " +
    "createdAt DATETIME DEFAULT CURRENT_TIMESTAMP, " +
    "UNIQUE(initiativeId, councilId), " +
    "FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE)"
  ).run();
  initiativeCollaborationSchemaReady = true;
}

async function ensureInitiativeAuditColumns(env) {
  if (initiativeAuditColumnsReady) return;

  const { results = [] } = await env.initiatives_db.prepare("PRAGMA table_info(initiatives)").all();
  const existing = new Set(results.map(column => column.name));

  for (const [column, type] of Object.entries(INITIATIVE_AUDIT_COLUMNS)) {
    if (!existing.has(column)) {
      await env.initiatives_db.prepare(`ALTER TABLE initiatives ADD COLUMN ${column} ${type}`).run();
    }
  }

  initiativeAuditColumnsReady = true;
}

async function ensureInitiativePeopleSchema(env) {
  if (initiativePeopleSchemaReady) return;

  const leadColumns = {
    type: "TEXT",
    councilName: "TEXT",
    class: "TEXT",
    section: "TEXT",
    imageUrl: "TEXT",
  };
  const contributorColumns = {
    role: "TEXT",
    class: "TEXT",
    section: "TEXT",
    imageUrl: "TEXT",
  };

  const { results: leadInfo = [] } = await env.initiatives_db.prepare("PRAGMA table_info(initiative_leads)").all();
  const existingLeadColumns = new Set(leadInfo.map(column => column.name));
  for (const [column, type] of Object.entries(leadColumns)) {
    if (!existingLeadColumns.has(column)) {
      await env.initiatives_db.prepare(`ALTER TABLE initiative_leads ADD COLUMN ${column} ${type}`).run();
    }
  }

  const { results: contributorInfo = [] } = await env.initiatives_db.prepare("PRAGMA table_info(initiative_contributors)").all();
  const existingContributorColumns = new Set(contributorInfo.map(column => column.name));
  for (const [column, type] of Object.entries(contributorColumns)) {
    if (!existingContributorColumns.has(column)) {
      await env.initiatives_db.prepare(`ALTER TABLE initiative_contributors ADD COLUMN ${column} ${type}`).run();
    }
  }

  await env.initiatives_db.prepare(
    "CREATE TABLE IF NOT EXISTS initiative_lead_students (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
    "initiativeId TEXT NOT NULL, " +
    "name TEXT, role TEXT, class TEXT, section TEXT, imageUrl TEXT, " +
    "createdAt DATETIME DEFAULT CURRENT_TIMESTAMP, " +
    "FOREIGN KEY (initiativeId) REFERENCES initiatives(id) ON DELETE CASCADE)"
  ).run();

  initiativePeopleSchemaReady = true;
}

function normalizeReviewData(reviewData) {
  if (typeof reviewData === "string") {
    return { note: reviewData, name: "Manager" };
  }

  return {
    note: reviewData?.note || reviewData?.text || reviewData?.reason || "",
    name: reviewData?.name || reviewData?.author || "Manager",
  };
}

function isManagerRequest(request) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  return token.startsWith("mng_");
}

function isHocRequest(request) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  return token.startsWith("hoc_") || token.startsWith("hcs_");
}

async function getHocCouncilId(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token.startsWith("hoc_") && !token.startsWith("hcs_")) return "";
  await ensureMemberSessionsSchema(env);
  const session = await env.resources_db.prepare(
    "SELECT councilId FROM member_sessions WHERE token = ? AND expiresAt > CURRENT_TIMESTAMP"
  ).bind(token).first();
  return session?.councilId === 'head-of-councils' ? session.councilId : "";
}

async function hocOwnsCouncil(request, env, councilId) {
  if (!isHocRequest(request)) return true;
  return (await getHocCouncilId(request, env)) === String(councilId || '').trim();
}

function isTeacherRequest(request) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  return token.startsWith("tch_");
}

async function getMemberCouncilId(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token.startsWith("mbr_")) return "";
  await ensureMemberSessionsSchema(env);
  const session = await env.resources_db.prepare(
    "SELECT councilId FROM member_sessions WHERE token = ? AND expiresAt > CURRENT_TIMESTAMP"
  ).bind(token).first();
  return session?.councilId || "";
}

function isManagerOrTeacherRequest(request) {
  return isManagerRequest(request) || isTeacherRequest(request);
}

function isPrivilegedRequest(request) {
  return isManagerRequest(request) || isHocRequest(request);
}

function initiativeFingerprint(initiative) {
  return [
    String(initiative.title || "").trim().toLowerCase(),
    String(initiative.description || "").trim().toLowerCase(),
    String(initiative.objectives || "").trim().toLowerCase(),
    String(initiative.expectedOutcomes || "").trim().toLowerCase(),
    String(initiative.initiativeType || "").trim().toLowerCase(),
    String(initiative.executionDate || ""),
    String(initiative.status || "pending").trim().toLowerCase()
  ].join("|");
}

// Older versions of the client could submit a new form more than once before
// the first request completed. Keep the most recently updated copy visible,
// while preserving genuinely different initiatives.
function deduplicateInitiatives(initiatives = []) {
  const seen = new Set();
  return [...initiatives]
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
    .filter(initiative => {
      const fingerprint = initiativeFingerprint(initiative);
      if (seen.has(fingerprint)) return false;
      seen.add(fingerprint);
      return true;
    });
}

async function ensureActivityAuditSchema(env) {
  await env.councils_db.prepare(
    "CREATE TABLE IF NOT EXISTS activity_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, councilId TEXT, initiativeId TEXT, actorName TEXT, actorUsername TEXT, actorType TEXT, actorRole TEXT, action TEXT NOT NULL, activeSeconds INTEGER DEFAULT 0, createdAt DATETIME DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  const columns = await env.councils_db.prepare("PRAGMA table_info(activity_audit)").all();
  if (!(columns.results || []).some(column => column.name === "actorRole")) {
    await env.councils_db.prepare("ALTER TABLE activity_audit ADD COLUMN actorRole TEXT").run();
  }
}

async function ensureDriveLinksSchema(env) {
  await env.resources_db.prepare(
    "CREATE TABLE IF NOT EXISTS drive_links (scope TEXT NOT NULL, councilId TEXT NOT NULL DEFAULT '', url TEXT NOT NULL, updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (scope, councilId))"
  ).run();
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });

    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method;

      const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: corsHeaders() });
      const readBody = async () => { try { return await request.json(); } catch { return {}; } };

      // ─── TEST ENDPOINT ──────────────────────────────────────────
      if (path === "/api/test") {
        return json({ status: "Worker is alive", timestamp: Date.now() });
      }

      // ─── 1. AUTH: MEMBER LOGIN ──────────────────────────────────────────
      if (path === "/api/login/member" && method === "POST") {
        const { username, password, id, councilId } = await readBody();
        const targetId = id || councilId;

        // Query councils_db for credentials
        const credResult = await env.councils_db.prepare(
          "SELECT id, name, role FROM credentials WHERE councilId = ? AND username = ? AND password = ?"
        ).bind(targetId, username, password).first();

        if (!credResult) {
          return json({ success: false, error: "Invalid credentials" }, 401);
        }

        // Get council info
        const council = await env.councils_db.prepare(
          "SELECT id, name FROM councils WHERE id = ?"
        ).bind(targetId).first();

        if (!council) {
          return json({ success: false, error: "Council not found" }, 404);
        }

        await ensureActivityAuditSchema(env);
        await env.councils_db.prepare(
          "INSERT INTO activity_audit (councilId, actorName, actorUsername, actorType, actorRole, action) VALUES (?, ?, ?, 'member', ?, 'Logged in')"
        ).bind(targetId, credResult.name || username, username, credResult.role || 'member').run();

        await ensureMemberSessionsSchema(env);
        const memberToken = `mbr_${crypto.randomUUID()}`;
        await env.resources_db.prepare(
          "INSERT INTO member_sessions (token, councilId, expiresAt) VALUES (?, ?, datetime('now', '+30 days'))"
        ).bind(memberToken, targetId).run();

        return json({
          success: true,
          token: memberToken,
          session: {
            type: 'member',
            username,
            name: credResult.name || username,
            role: credResult.role || 'member',
            councilId: targetId
          }
        });
      }

      // ─── 2. AUTH: MANAGER LOGIN ────────────────────────────────────────
      if (path === "/api/login/manager" && method === "POST") {
        const { username, password } = await readBody();

        if (username === "admin" && password === "manager-access-2026") {
          return json({ success: true, token: "mng_" + Date.now() });
        }
        return json({ success: false, error: "Invalid Credentials" }, 401);
      }

      if (path === "/api/login/teacher" && method === "POST") {
        const { username, password } = await readBody();
        await ensureStaffCredentialsSchema(env);
        const teacher = await env.councils_db.prepare(
          "SELECT username, name FROM staff_credentials WHERE staffType = 'teacher' AND username = ? AND password = ?"
        ).bind(String(username || "").trim(), String(password || "")).first();
        if (!teacher) return json({ success: false, error: "Invalid teacher credentials" }, 401);
        return json({ success: true, token: "tch_" + crypto.randomUUID(), session: { type: "teacher", role: "teacher", username: teacher.username, name: teacher.name || teacher.username } });
      }

      // ─── 2.5 AUTH: HEAD OF COUNCILS LOGIN ──────────────────────────────
      if (path === "/api/login/hoc" && method === "POST") {
        const { username, password } = await readBody();
        await ensureStaffCredentialsSchema(env);
        const hoc = await env.councils_db.prepare(
          "SELECT username, name, staffType FROM staff_credentials WHERE staffType IN ('hoc', 'hoc_secretary') AND username = ? AND password = ?"
        ).bind(String(username || "").trim(), String(password || "")).first();
        if (hoc) {
          await env.councils_db.prepare(
            "INSERT INTO councils (id, name, color, mission, achievement, updatedAt) VALUES ('head-of-councils', 'Head of Councils', '#3451b2', 'Coordinating collaboration and shared student initiatives across councils.', 'Council-wide planning and delivery.', CURRENT_TIMESTAMP) ON CONFLICT(id) DO NOTHING"
          ).run();
          const type = hoc.staffType === 'hoc_secretary' ? 'hoc_secretary' : 'hoc';
          const token = `${type === 'hoc' ? 'hoc_' : 'hcs_'}${crypto.randomUUID()}`;
          await ensureMemberSessionsSchema(env);
          await env.resources_db.prepare(
            "INSERT INTO member_sessions (token, councilId, expiresAt) VALUES (?, 'head-of-councils', datetime('now', '+30 days'))"
          ).bind(token).run();
          await ensureActivityAuditSchema(env);
          await env.councils_db.prepare(
            "INSERT INTO activity_audit (councilId, actorName, actorUsername, actorType, action) VALUES ('head-of-councils', ?, ?, ?, 'Logged in')"
          ).bind(hoc.name || hoc.username, hoc.username, type).run();
          return json({ success: true, token, session: { type, role: type, councilId: 'head-of-councils', name: hoc.name || hoc.username, username: hoc.username } });
        }
        return json({ success: false, error: "Invalid Head of Councils Credentials" }, 401);
      }

      if (path === "/api/hoc/credentials" && method === "GET") {
        if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
        await ensureStaffCredentialsSchema(env);
        const { results = [] } = await env.councils_db.prepare(
          "SELECT id, staffType, username, password, name FROM staff_credentials WHERE staffType IN ('hoc', 'hoc_secretary') ORDER BY staffType, id"
        ).all();
        const slots = ['hoc', 'hoc', 'hoc_secretary', 'hoc_secretary'];
        const credentials = slots.map((staffType, index) => {
          const item = results.filter(row => row.staffType === staffType)[index % 2];
          return item || { id: `slot-${staffType}-${index}`, staffType, username: '', password: '', name: '' };
        });
        return json({ credentials });
      }

      if (path === "/api/hoc/credentials" && method === "POST") {
        if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
        const { credentials = [] } = await readBody();
        if (!Array.isArray(credentials)) return json({ error: "INVALID_CREDENTIALS" }, 400);
        const clean = credentials.map(item => ({
          id: Number.isInteger(Number(item?.id)) && !String(item?.id || '').startsWith('slot-') ? Number(item.id) : null,
          staffType: item?.staffType === 'hoc_secretary' ? 'hoc_secretary' : 'hoc',
          username: String(item?.username || '').trim(),
          password: String(item?.password || ''),
          name: String(item?.name || '').trim(),
        })).filter(item => item.name || item.username || item.password);
        if (!clean.length || clean.some(item => !item.username || !item.password || !item.name)) return json({ error: "COMPLETE_AT_LEAST_ONE_HOC_ACCOUNT" }, 400);
        if (new Set(clean.map(item => item.username.toLowerCase())).size !== clean.length) return json({ error: "DUPLICATE_USERNAME" }, 400);
        await ensureStaffCredentialsSchema(env);
        try {
          const statements = [];
          clean.forEach(item => statements.push(item.id
            ? env.councils_db.prepare("UPDATE staff_credentials SET username = ?, password = ?, name = ? WHERE id = ? AND staffType = ?")
                .bind(item.username, item.password, item.name, item.id, item.staffType)
            : env.councils_db.prepare("INSERT INTO staff_credentials (staffType, username, password, name) VALUES (?, ?, ?, ?)")
                .bind(item.staffType, item.username, item.password, item.name)));
          await env.councils_db.batch(statements);
        } catch (error) {
          return json({ error: "HOC_CREDENTIALS_SAVE_FAILED", details: error.message }, 400);
        }
        return json({ success: true });
      }

      if (path === "/api/teacher/credentials" && method === "GET") {
        if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
        await ensureStaffCredentialsSchema(env);
        const { results = [] } = await env.councils_db.prepare(
          "SELECT id, username, password, name FROM staff_credentials WHERE staffType = 'teacher' ORDER BY name COLLATE NOCASE, id"
        ).all();
        return json({ credentials: results });
      }

      if (path === "/api/teacher/credentials" && method === "POST") {
        if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
        const { credentials = [] } = await readBody();
        if (!Array.isArray(credentials)) return json({ error: "INVALID_CREDENTIALS" }, 400);
        const clean = credentials.map(item => ({
          username: String(item?.username || "").trim(),
          password: String(item?.password || ""),
          name: String(item?.name || "").trim(),
        })).filter(item => item.username && item.password);
        if (new Set(clean.map(item => item.username.toLowerCase())).size !== clean.length) return json({ error: "DUPLICATE_USERNAME" }, 400);
        await ensureStaffCredentialsSchema(env);
        const statements = [env.councils_db.prepare("DELETE FROM staff_credentials WHERE staffType = 'teacher'")];
        clean.forEach(item => statements.push(env.councils_db.prepare(
          "INSERT INTO staff_credentials (staffType, username, password, name) VALUES ('teacher', ?, ?, ?)"
        ).bind(item.username, item.password, item.name || item.username)));
        try {
          await env.councils_db.batch(statements);
        } catch (error) {
          return json({ error: "TEACHER_CREDENTIALS_SAVE_FAILED", details: error.message }, 400);
        }
        return json({ success: true, credentials: clean.map(({ username, name }) => ({ username, name })) });
      }

      // ─── 2.6 HEAD OF COUNCILS CUSTOM SECTIONS (EXCLUDED FROM SCORES) ───
      if (path === "/api/hoc/sections" && method === "GET") {
        try {
          if (!isPrivilegedRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          await ensureHocSectionsSchema(env);
          const row = await env.councils_db.prepare("SELECT sections FROM hoc_sections WHERE id = 1").first();
          let sections = [];
          if (row?.sections) {
            try { sections = JSON.parse(row.sections); } catch { sections = []; }
          }
          return json({ sections: Array.isArray(sections) ? sections : [] });
        } catch (err) {
          return json({ error: "HOC_SECTIONS_FETCH_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/hoc/sections" && method === "POST") {
        try {
          if (!isPrivilegedRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          const { sections = [] } = await readBody();
          if (!Array.isArray(sections)) return json({ error: "INVALID_SECTIONS" }, 400);
          await ensureHocSectionsSchema(env);
          await env.councils_db.prepare(
            "INSERT INTO hoc_sections (id, sections, updatedAt) VALUES (1, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET sections = excluded.sections, updatedAt = CURRENT_TIMESTAMP"
          ).bind(JSON.stringify(sections)).run();
          return json({ success: true, sections });
        } catch (err) {
          return json({ error: "HOC_SECTIONS_SAVE_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/public/year-summary" && method === "GET") {
        try {
          const councilId = String(url.searchParams.get("councilId") || "").trim();
          const councilQuery = councilId
            ? "SELECT id, name, mission, achievement FROM councils WHERE id = ? AND id != 'system'"
            : "SELECT id, name, mission, achievement FROM councils WHERE id != 'system' ORDER BY name COLLATE NOCASE";
          const councilResult = councilId
            ? await env.councils_db.prepare(councilQuery).bind(councilId).all()
            : await env.councils_db.prepare(councilQuery).all();
          const councils = councilResult.results || [];
          const allInitiatives = await env.initiatives_db.prepare("SELECT * FROM initiatives ORDER BY councilId, createdAt, title").all();
          const initiatives = allInitiatives.results || [];
          const [leadRows, leadStudentRows, contributorRows, reportRows, collaborationRows] = await Promise.all([
            env.initiatives_db.prepare("SELECT initiativeId, type, councilName, name, role, class, section FROM initiative_leads").all(),
            env.initiatives_db.prepare("SELECT initiativeId, name, role, class, section FROM initiative_lead_students").all(),
            env.initiatives_db.prepare("SELECT initiativeId, name, role, class, section FROM initiative_contributors").all(),
            env.initiatives_db.prepare("SELECT initiativeId, content, createdAt FROM progress_reports ORDER BY createdAt").all(),
            env.initiatives_db.prepare("SELECT initiativeId, councilId FROM initiative_collaborations").all(),
          ]);
          const leads = leadRows.results || [];
          const leadStudents = leadStudentRows.results || [];
          const contributors = contributorRows.results || [];
          const reports = reportRows.results || [];
          const collaborations = collaborationRows.results || [];
          const councilNames = new Map(councils.map(council => [council.id, council.name]));
          const lines = [
            "Council Innovation Platform — public year summary source",
            "Academic year: 2026-27",
            `Generated: ${new Date().toISOString()}`,
            "This is a fresh public-data export. Account credentials and private manager-only comments are excluded.",
            "Head of Councils initiatives are operational records and are never included in council impact-score calculations.",
            "",
          ];
          let platformTotal = 0;
          for (const council of councils) {
            const rows = initiatives.filter(item => item.councilId === council.id);
            platformTotal += rows.length;
            const pending = rows.filter(item => String(item.status || "").toLowerCase() === "pending").length;
            const approved = rows.filter(item => String(item.status || "").toLowerCase() === "approved").length;
            const successful = rows.filter(item => isTruthyFlag(item.isSuccessful)).length;
            const score = council.id === "head-of-councils"
              ? "Not scored"
              : `${calculateImpactScore({ initiatives: rows, pendingList: rows.filter(item => String(item.status || "").toLowerCase() === "pending"), approvedList: rows.filter(item => String(item.status || "").toLowerCase() === "approved"), rejectedList: rows.filter(item => String(item.status || "").toLowerCase() === "rejected"), successfulInitiatives: rows.filter(item => isTruthyFlag(item.isSuccessful)) })}/100`;
            lines.push(`${council.name} | Score: ${score} | Initiatives: ${rows.length} | Pending: ${pending} | Approved: ${approved} | Marked successful: ${successful}`);
            if (council.mission) lines.push(`Mission: ${council.mission}`);
            if (council.achievement) lines.push(`Achievement: ${council.achievement}`);
            rows.forEach(item => {
              lines.push(`INITIATIVE: ${item.title || "Untitled initiative"}`);
              lines.push(`ID: ${item.id} | Status: ${item.status || "Not specified"} | Type: ${item.initiativeType || "Not specified"}`);
              lines.push(`Created: ${item.createdAt || "Not recorded"} | Last updated: ${item.updatedAt || "Not recorded"} | Execution date: ${item.executionDate || item.executedOn || "Not recorded"}`);
              lines.push(`Marked successful: ${isTruthyFlag(item.isSuccessful) ? "Yes" : "No"} | Success visible publicly: ${isTruthyFlag(item.successVisible) ? "Yes" : "No"} | Executed on time: ${item.executedOnTime == null ? "Not recorded" : isTruthyFlag(item.executedOnTime) ? "Yes" : "No"}`);
              for (const [label, value] of [["Description", item.description], ["Details", item.detailsMarkdown], ["Objectives", item.objectives], ["Expected outcomes", item.expectedOutcomes], ["Registration form", item.registrationFormUrl], ["Completion note", item.successNote]]) {
                if (value) lines.push(`${label}: ${String(value).trim()}`);
              }
              leads.filter(lead => lead.initiativeId === item.id).forEach(lead => lines.push(`Lead: ${[lead.name, lead.role, lead.class && `Class ${lead.class}`, lead.section && `Section ${lead.section}`, lead.councilName && `Council: ${lead.councilName}`].filter(Boolean).join(" | ") || lead.type || "Not specified"}`));
              leadStudents.filter(person => person.initiativeId === item.id).forEach(person => lines.push(`Student lead: ${[person.name, person.role, person.class && `Class ${person.class}`, person.section && `Section ${person.section}`].filter(Boolean).join(" | ")}`));
              contributors.filter(person => person.initiativeId === item.id).forEach(person => lines.push(`Contributor: ${[person.name, person.role, person.class && `Class ${person.class}`, person.section && `Section ${person.section}`].filter(Boolean).join(" | ")}`));
              reports.filter(report => report.initiativeId === item.id).forEach(report => lines.push(`Progress update (${report.createdAt || "date not recorded"}): ${String(report.content || "").trim()}`));
              const partners = collaborations.filter(link => link.initiativeId === item.id).map(link => councilNames.get(link.councilId) || link.councilId);
              if (partners.length) lines.push(`Collaborating councils: ${[...new Set(partners)].join(", ")}`);
              lines.push("");
            });
            lines.push("");
          }
          if (!councilId) lines.splice(4, 0, `Platform initiative records: ${platformTotal}`);
          return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-cache, must-revalidate", "Access-Control-Allow-Origin": "*" } });
        } catch (err) {
          return new Response(`Summary unavailable: ${err.message}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" } });
        }
      }

      // HOC sessions are limited to their own council workspace and HOC records.
      if (isHocRequest(request)) {
        if (!await getHocCouncilId(request, env)) return json({ error: "HOC_SESSION_INVALID" }, 401);
        const allowedHocRead = method === "GET" && [
          "/api/councils/all",
          "/api/councils/full",
          "/api/council/data",
          "/api/hoc/sections",
          "/api/activity/monthly",
          "/api/activity/yearly",
          "/api/banners",
        ].includes(path);
        const allowedHocWrite = method === "POST" && [
          "/api/hoc/sections", "/api/council/save", "/api/council/timeline/save", "/api/drive/link",
          "/api/initiatives/save", "/api/initiatives/approve", "/api/initiatives/reject", "/api/initiatives/complete",
          "/api/initiatives/comment", "/api/initiatives/comment/delete", "/api/initiatives/delete", "/api/initiatives/collaborators", "/api/activity/track", "/api/council/analysis/save",
        ].includes(path) || method === "POST" && path === "/api/banners";
        if (!allowedHocRead && !allowedHocWrite) return json({ error: "HOC_READ_ONLY" }, 403);
      }

      if (isTeacherRequest(request)) {
        const managerOnly = [
          "/api/credentials/list",
          "/api/credentials/save",
          "/api/hoc/credentials",
          "/api/teacher/credentials",
          "/api/councils/create",
          "/api/councils/delete",
          "/api/system/wipe",
        ].includes(path) || (path === "/api/system/settings" && method === "POST");
        if (managerOnly) return json({ error: "TEACHER_ACCESS_RESTRICTED" }, 403);
      }

      if (path === "/api/banners" && method === "GET") {
        try {
          await ensureCouncilBannersSchema(env);
          const councilId = String(url.searchParams.get("councilId") || "").trim();
          const query = councilId
            ? "SELECT id, councilId, councilName, title, message, isSiteWide, createdBy, createdAt FROM council_banners WHERE isSiteWide = 1 OR councilId = ? ORDER BY createdAt DESC, rowid DESC LIMIT 20"
            : "SELECT id, councilId, councilName, title, message, isSiteWide, createdBy, createdAt FROM council_banners WHERE isSiteWide = 1 ORDER BY createdAt DESC, rowid DESC LIMIT 20";
          const result = councilId
            ? await env.resources_db.prepare(query).bind(councilId).all()
            : await env.resources_db.prepare(query).all();
          return json({ banners: result.results || [] });
        } catch (err) {
          return json({ error: "BANNERS_FETCH_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/banners" && method === "POST") {
        try {
          const body = await readBody();
          const councilId = String(body.councilId || "").trim();
          const memberCouncilId = await getMemberCouncilId(request, env);
          const hocCouncilId = await getHocCouncilId(request, env);
          const managerOrTeacher = isManagerOrTeacherRequest(request);
          if (!managerOrTeacher && memberCouncilId !== councilId && hocCouncilId !== councilId) return json({ error: "UNAUTHORIZED" }, 401);
          const title = String(body.title || "").trim();
          const message = String(body.message || "").trim();
          if (!councilId || !title || !message) return json({ error: "BANNER_FIELDS_REQUIRED" }, 400);
          if (title.length > 100 || message.length > 600) return json({ error: "BANNER_TOO_LONG" }, 400);
          const council = await env.councils_db.prepare("SELECT name FROM councils WHERE id = ?").bind(councilId).first();
          if (!council) return json({ error: "COUNCIL_NOT_FOUND" }, 404);
          await ensureCouncilBannersSchema(env);
          const banner = {
            id: String(body.id || crypto.randomUUID()).trim(),
            councilId,
            councilName: council.name || councilId,
            title,
            message,
            isSiteWide: body.isSiteWide ? 1 : 0,
            createdBy: String(body.createdBy || "").trim().slice(0, 100),
          };
          const existing = await env.resources_db.prepare("SELECT councilId FROM council_banners WHERE id = ?").bind(banner.id).first();
          if (existing && existing.councilId !== councilId) return json({ error: "BANNER_COUNCIL_MISMATCH" }, 403);
          if (existing) {
            await env.resources_db.prepare(
              "UPDATE council_banners SET title = ?, message = ?, isSiteWide = ?, createdBy = ?, createdAt = CURRENT_TIMESTAMP WHERE id = ? AND councilId = ?"
            ).bind(banner.title, banner.message, banner.isSiteWide, banner.createdBy, banner.id, councilId).run();
          } else {
            await env.resources_db.prepare(
              "INSERT INTO council_banners (id, councilId, councilName, title, message, isSiteWide, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"
            ).bind(banner.id, banner.councilId, banner.councilName, banner.title, banner.message, banner.isSiteWide, banner.createdBy).run();
          }
          const saved = await env.resources_db.prepare(
            "SELECT id, councilId, councilName, title, message, isSiteWide, createdBy, createdAt FROM council_banners WHERE id = ?"
          ).bind(banner.id).first();
          return json({ success: true, banner: saved });
        } catch (err) {
          return json({ error: "BANNER_SAVE_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/banners" && method === "DELETE") {
        try {
          const { id } = await readBody();
          const banner = await env.resources_db.prepare("SELECT councilId FROM council_banners WHERE id = ?").bind(String(id || "")).first();
          if (!banner) return json({ error: "BANNER_NOT_FOUND" }, 404);
          const memberCouncilId = await getMemberCouncilId(request, env);
          const hocCouncilId = await getHocCouncilId(request, env);
          if (!isManagerOrTeacherRequest(request) && memberCouncilId !== banner.councilId && hocCouncilId !== banner.councilId) return json({ error: "UNAUTHORIZED" }, 401);
          await env.resources_db.prepare("DELETE FROM council_banners WHERE id = ?").bind(id).run();
          return json({ success: true });
        } catch (err) {
          return json({ error: "BANNER_DELETE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 3. GET ALL COUNCILS (BASIC) ───────────────────────────────────
      if (path === "/api/councils/all" && method === "GET") {
        try {
          await ensureCouncilFeedbackColumn(env);
          await ensureCouncilCardThemeColumn(env);
          await ensureCouncilIconColumn(env);
          const { results } = await env.councils_db.prepare(
            "SELECT id, name, color, googleEmail, mission, achievement, homepage, feedbackFormUrl, cardTheme, iconUrl FROM councils WHERE id NOT IN ('system', 'head-of-councils')"
          ).all();
          return json(results.reduce((acc, row) => ({ ...acc, [row.id]: row }), {}));
        } catch (err) {
          return json({ error: "QUERY_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/activity/track" && method === "POST") {
        try {
          await ensureActivityAuditSchema(env);
          const { councilId = '', initiativeId = '', actorName = '', actorUsername = '', actorType = 'member', actorRole = '', action, activeSeconds = 0 } = await request.json();
          const hocCouncilId = await getHocCouncilId(request, env);
          if (isHocRequest(request) && councilId !== hocCouncilId) return json({ error: "UNAUTHORIZED" }, 403);
          if (!action) return json({ error: "MISSING_ACTION" }, 400);
          await env.councils_db.prepare(
            "INSERT INTO activity_audit (councilId, initiativeId, actorName, actorUsername, actorType, actorRole, action, activeSeconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          ).bind(councilId, initiativeId, actorName, actorUsername, actorType, actorRole, action, Math.max(0, Math.min(Number(activeSeconds) || 0, 86400))).run();
          return json({ success: true });
        } catch (err) { return json({ error: "ACTIVITY_TRACK_FAILED", details: err.message }, 500); }
      }

      if (path === "/api/activity/list" && method === "GET") {
        try {
          if (!isManagerOrTeacherRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          await ensureActivityAuditSchema(env);
          const { results = [] } = await env.councils_db.prepare(
            "SELECT * FROM activity_audit ORDER BY createdAt DESC, id DESC LIMIT 500"
          ).all();
          return json({ activity: results });
        } catch (err) { return json({ error: "ACTIVITY_LIST_FAILED", details: err.message }, 500); }
      }

      if (path === "/api/activity/monthly" && method === "GET") {
        try {
          const hocCouncilId = await getHocCouncilId(request, env);
          if (!isManagerOrTeacherRequest(request) && !hocCouncilId) return json({ error: "UNAUTHORIZED" }, 401);
          await ensureActivityAuditSchema(env);
          const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(month)) return json({ error: "INVALID_MONTH" }, 400);
          const { results = [] } = await env.councils_db.prepare(
            "SELECT a.*, COALESCE(NULLIF(a.actorRole, ''), c.role, a.actorType, 'Member') AS resolvedPosition, councils.name AS councilName FROM activity_audit a LEFT JOIN credentials c ON c.councilId = a.councilId AND lower(c.username) = lower(a.actorUsername) LEFT JOIN councils ON councils.id = a.councilId WHERE strftime('%Y-%m', a.createdAt) = ? ORDER BY a.createdAt DESC, a.id DESC"
          ).bind(month).all();
          const hocVisible = results.filter(item => !['manager', 'teacher', 'hoc', 'hoc_secretary', 'admin'].includes(String(item.actorType || '').toLowerCase()) && !['manager', 'teacher', 'hoc', 'hoc_secretary', 'admin'].includes(String(item.resolvedPosition || item.actorRole || '').toLowerCase()));
          return json({ activity: hocCouncilId ? hocVisible : results });
        } catch (err) { return json({ error: "ACTIVITY_MONTHLY_FAILED", details: err.message }, 500); }
      }

      if (path === "/api/activity/yearly" && method === "GET") {
        try {
          const hocCouncilId = await getHocCouncilId(request, env);
          if (!isManagerOrTeacherRequest(request) && !hocCouncilId) return json({ error: "UNAUTHORIZED" }, 401);
          await ensureActivityAuditSchema(env);
          const year = url.searchParams.get("year") || new Date().toISOString().slice(0, 4);
          if (!/^\d{4}$/.test(year)) return json({ error: "INVALID_YEAR" }, 400);
          const { results = [] } = await env.councils_db.prepare(
            "SELECT a.*, COALESCE(NULLIF(a.actorRole, ''), c.role, a.actorType, 'Member') AS resolvedPosition, councils.name AS councilName FROM activity_audit a LEFT JOIN credentials c ON c.councilId = a.councilId AND lower(c.username) = lower(a.actorUsername) LEFT JOIN councils ON councils.id = a.councilId WHERE strftime('%Y', a.createdAt) = ? ORDER BY a.createdAt DESC, a.id DESC"
          ).bind(year).all();
          const hocVisible = results.filter(item => !['manager', 'teacher', 'hoc', 'hoc_secretary', 'admin'].includes(String(item.actorType || '').toLowerCase()) && !['manager', 'teacher', 'hoc', 'hoc_secretary', 'admin'].includes(String(item.resolvedPosition || item.actorRole || '').toLowerCase()));
          return json({ activity: hocCouncilId ? hocVisible : results });
        } catch (err) { return json({ error: "ACTIVITY_YEARLY_FAILED", details: err.message }, 500); }
      }

      if (path === "/api/drive/link" && method === "GET") {
        try {
          await ensureDriveLinksSchema(env);
          const scope = url.searchParams.get("scope") === "global" ? "global" : "council";
          const councilId = scope === "global" ? "" : String(url.searchParams.get("councilId") || "").trim();
          if (scope === "council" && !councilId) return json({ error: "MISSING_COUNCIL_ID" }, 400);
          const link = await env.resources_db.prepare("SELECT url FROM drive_links WHERE scope = ? AND councilId = ?").bind(scope, councilId).first();
          return json({ url: link?.url || "" });
        } catch (err) { return json({ error: "DRIVE_LINK_FETCH_FAILED", details: err.message }, 500); }
      }

      if (path === "/api/drive/link" && method === "POST") {
        try {
          await ensureDriveLinksSchema(env);
          const { scope: rawScope, councilId: rawCouncilId, url: driveUrl } = await readBody();
          const scope = rawScope === "global" ? "global" : "council";
          const councilId = scope === "global" ? "" : String(rawCouncilId || "").trim();
          if (scope === "global" && !isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          if (scope === "council" && !councilId) return json({ error: "MISSING_COUNCIL_ID" }, 400);
          if (scope === "council" && !await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          let parsed;
          try { parsed = new URL(String(driveUrl || "")); } catch { return json({ error: "INVALID_DRIVE_URL" }, 400); }
          if (parsed.protocol !== "https:" || !/(^|\.)drive\.google\.com$/i.test(parsed.hostname)) return json({ error: "INVALID_DRIVE_URL" }, 400);
          await env.resources_db.prepare(
            "INSERT INTO drive_links (scope, councilId, url, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(scope, councilId) DO UPDATE SET url = excluded.url, updatedAt = CURRENT_TIMESTAMP"
          ).bind(scope, councilId, parsed.toString()).run();
          return json({ success: true, url: parsed.toString() });
        } catch (err) { return json({ error: "DRIVE_LINK_SAVE_FAILED", details: err.message }, 500); }
      }

      // ─── 4.0 SUPER-AGGREGATE: GET EVERYTHING FOR ALL COUNCILS ──────────
      // This endpoint replaces 14+ individual fetches with a single bulk query
      if (path.endsWith("/api/councils/full") || path.endsWith("/councils/full")) {
        try {
          await ensureCouncilFeedbackColumn(env);
          await ensureCouncilCardThemeColumn(env);
          await ensureCouncilIconColumn(env);
          // 1. Fetch all core councils
          const { results: councils } = await env.councils_db.prepare(
            "SELECT id, name, color, googleEmail, mission, achievement, homepage, feedbackFormUrl, cardTheme, iconUrl FROM councils WHERE id != 'system'"
          ).all();

          // 2. Fetch all related data in BULK (minimizing D1 roundtrips)
          const { results: allInitiatives } = await env.initiatives_db.prepare("SELECT * FROM initiatives").all();
          const { results: allComments } = await env.initiatives_db.prepare("SELECT * FROM manager_comments").all();
          await ensureInitiativePeopleSchema(env);
          await ensureInitiativeCollaborationSchema(env);
          const { results: allLeads } = await env.initiatives_db.prepare("SELECT * FROM initiative_leads").all();
          const { results: allLeadStudents } = await env.initiatives_db.prepare("SELECT * FROM initiative_lead_students").all();
          const { results: allContributors } = await env.initiatives_db.prepare("SELECT * FROM initiative_contributors").all();
          const { results: allReports } = await env.initiatives_db.prepare("SELECT * FROM progress_reports").all();
          const { results: allCollaborations } = await env.initiatives_db.prepare("SELECT * FROM initiative_collaborations").all();
          const { results: allPadlets } = await env.resources_db.prepare("SELECT * FROM padlets").all();
          const { results: allProjects } = await env.resources_db.prepare("SELECT * FROM projects").all();
          const { results: allAnalysis } = await env.resources_db.prepare("SELECT * FROM strategic_analysis").all();
          const { results: allTimelineEvents } = await env.resources_db.prepare("SELECT * FROM timeline_events ORDER BY eventDate ASC").all();
          const collabByInitiative = new Map();
          const collabByCouncil = new Map();
          for (const row of allCollaborations) {
            if (!collabByInitiative.has(row.initiativeId)) collabByInitiative.set(row.initiativeId, []);
            collabByInitiative.get(row.initiativeId).push(row.councilId);
            if (!collabByCouncil.has(row.councilId)) collabByCouncil.set(row.councilId, new Set());
            collabByCouncil.get(row.councilId).add(row.initiativeId);
          }
          const fullData = {};

          for (const c of councils) {
            const id = c.id;
            const collabSet = collabByCouncil.get(id) || new Set();
            const initiatives = deduplicateInitiatives(
              allInitiatives.filter(i => i.councilId === id || collabSet.has(i.id))
            ).map(raw => ({ ...raw }));
            
            // Hydrate initiatives
            for (let init of initiatives) {
              const status = String(init.status || "").toLowerCase();
              init.managerComments = allComments.filter(cm => cm.initiativeId === init.id);
              init.lead = allLeads.find(l => l.initiativeId === init.id) || { type: "individual", name: "Pending", role: "Initiative Lead" };
              init.lead.type = init.lead.type || "individual";
              init.lead.mainStudents = allLeadStudents.filter(student => student.initiativeId === init.id);
              init.contributors = allContributors.filter(con => con.initiativeId === init.id);
              init.progressReports = allReports.filter(r => r.initiativeId === init.id);
              init.collaboratingCouncils = normalizeCollaboratingCouncils(collabByInitiative.get(init.id) || [], init.councilId);
              init.leadCouncilId = init.councilId;
              init.isCollaboration = init.councilId !== id;
              init.execution = [
                { phase: "Planning", note: "Strategy and resource mapping.", status: "Completed" },
                { phase: "Execution", note: "Active deployment.", status: status === 'approved' ? 'Completed' : 'In Progress' },
                { phase: "Feedback", note: "Outcome assessment.", status: status === 'approved' ? 'Completed' : 'Not Started' }
              ];
              init.summary = init.description || "Council-led initiative.";
            }

            const padlets = {};
            allPadlets.filter(p => p.councilId === id).forEach(p => padlets[p.padletType] = p.url);

            const calendarEvents = initiatives.map(i => ({
              date: i.executionDate || i.createdAt,
              title: i.title,
              status: i.status,
              type: isTruthyFlag(i.isSuccessful) ? "Completed" : String(i.status || "").toLowerCase() === "approved" ? "Approved" : "Pending",
              initiativeId: i.id
            }));
            const successfulInitiatives = initiatives.filter(i => isTruthyFlag(i.isSuccessful));

            const councilRecord = {
              id: id,
              info: { ...c },
              initiatives,
              pendingList: initiatives.filter(i => String(i.status || "").toLowerCase() === 'pending'),
              approvedList: initiatives.filter(i => String(i.status || "").toLowerCase() === 'approved'),
              rejectedList: initiatives.filter(i => String(i.status || "").toLowerCase() === 'rejected'),
              successfulInitiatives,
              mainProject: allProjects.find(p => p.councilId === id) || { title: "", progress: 0, status: "Not Started" },
              padlets,
              strategicAnalysis: allAnalysis.find(a => a.councilId === id) || { summary: "Strategic overview pending.", strengths: "[]", risks: "[]", focus: "[]" },
              timelineEvents: allTimelineEvents.filter(e => e.councilId === id),
              calendarEvents
            };
            councilRecord.impactScore = id === 'head-of-councils' ? null : calculateImpactScore(councilRecord);
            if (id === 'head-of-councils') councilRecord.info.mission = 'Coordinating collaboration and shared student initiatives across councils.';
            councilRecord.info.impactScore = councilRecord.impactScore;
            fullData[id] = councilRecord;
          }

          const response = new Response(JSON.stringify(fullData), {
            headers: { ...corsHeaders(), "Content-Type": "application/json", "Cache-Control": "no-store" }
          });
          return response;

        } catch (err) {
          return json({ error: "AGGREGATION_FAILED", details: err.message }, 500);
        }
      }

      // ─── 4.1 GET GLOBAL ACTIVITY ──────────────────────────────────────
      if (path === "/api/system/activity" && method === "GET") {
        try {
          // Get last 10 initiatives
          const { results: initiatives } = await env.initiatives_db.prepare(
            "SELECT i.title, i.councilId, i.status, i.updatedAt as date, c.name as councilName " +
            "FROM initiatives i JOIN councils c ON i.councilId = c.id " +
            "ORDER BY i.updatedAt DESC LIMIT 10"
          ).all();

          const activity = initiatives.map(i => ({
            date: i.date.split(' ')[0],
            tag: i.status === 'approved' ? 'ok' : i.status === 'rejected' ? 'info' : 'event',
            label: i.status,
            msg: `${i.councilName} · ${i.title}`,
            initiativeId: i.id
          }));

          return json({ activity });
        } catch (err) {
          return json({ error: "ACTIVITY_FETCH_FAILED", details: err.message }, 500);
        }
      }

      // ─── 4.2 GET COUNCIL DATA ────────────────────────────────────────────
      if (path === "/api/council/data" && method === "GET") {
        const id = url.searchParams.get("id");
        if (isHocRequest(request) && !await hocOwnsCouncil(request, env, id)) return json({ error: "UNAUTHORIZED" }, 403);

        try {
          await ensureCouncilFeedbackColumn(env);
          await ensureCouncilCardThemeColumn(env);
          await ensureCouncilIconColumn(env);
          const council = await env.councils_db.prepare(
            "SELECT id, name, color, googleEmail, mission, achievement, homepage, feedbackFormUrl, cardTheme, iconUrl FROM councils WHERE id = ?"
          ).bind(id).first();

          if (!council) {
            return json({
              id: id,
              info: { mission: "", achievement: "", homepage: "" },
              initiatives: [],
              pendingList: [],
              approvedList: [],
              rejectedList: [],
              successfulInitiatives: [],
              impactScore: 0,
              mainProject: { title: "", progress: 0, status: "Not Started" },
              padlets: { internal: "", personal: "", showcase: "" }
            });
          }

          await ensureInitiativeCollaborationSchema(env);
          // Get initiatives owned by or collaborated on by this council
          const initiativesResult = await env.initiatives_db.prepare(
            "SELECT DISTINCT i.* FROM initiatives i " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE (i.councilId = ? OR ic.councilId = ?) AND i.status IN ('approved', 'pending', 'rejected')"
          ).bind(id, id).all();

          const initiatives = deduplicateInitiatives(initiativesResult?.results || []);

          // Get manager comments
          const commentsResult = await env.initiatives_db.prepare(
            "SELECT DISTINCT mc.id, mc.initiativeId, mc.comment as text, mc.createdBy as author, mc.createdAt as date " +
            "FROM manager_comments mc JOIN initiatives i ON mc.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();
          
          const allComments = commentsResult?.results || [];
          
          await ensureInitiativePeopleSchema(env);

          // Get leads for all initiatives of this council (owned or collaborated)
          const { results: allLeads } = await env.initiatives_db.prepare(
            "SELECT DISTINCT il.* FROM initiative_leads il JOIN initiatives i ON il.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();

          const { results: allLeadStudents } = await env.initiatives_db.prepare(
            "SELECT DISTINCT ils.* FROM initiative_lead_students ils JOIN initiatives i ON ils.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();

          // Get contributors for all initiatives of this council (owned or collaborated)
          const { results: allContributors } = await env.initiatives_db.prepare(
            "SELECT DISTINCT icn.* FROM initiative_contributors icn JOIN initiatives i ON icn.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();

          // Get progress reports
          const { results: allReports } = await env.initiatives_db.prepare(
            "SELECT DISTINCT pr.* FROM progress_reports pr JOIN initiatives i ON pr.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();

          // Get all collaborations for these initiatives
          const { results: allCollaborations } = await env.initiatives_db.prepare(
            "SELECT DISTINCT ic2.* FROM initiative_collaborations ic2 JOIN initiatives i ON ic2.initiativeId = i.id " +
            "LEFT JOIN initiative_collaborations ic ON ic.initiativeId = i.id " +
            "WHERE i.councilId = ? OR ic.councilId = ?"
          ).bind(id, id).all();

          for (let init of initiatives) {
            const status = String(init.status || "").toLowerCase();
            init.managerComments = allComments.filter(c => c.initiativeId === init.id);
            init.lead = allLeads.find(l => l.initiativeId === init.id) || { type: "individual", name: "Pending", role: "Initiative Lead" };
            init.lead.type = init.lead.type || "individual";
            init.lead.mainStudents = allLeadStudents.filter(student => student.initiativeId === init.id);
            init.contributors = allContributors.filter(c => c.initiativeId === init.id);
            init.progressReports = allReports.filter(r => r.initiativeId === init.id);
            init.collaboratingCouncils = normalizeCollaboratingCouncils(
              allCollaborations.filter(col => col.initiativeId === init.id).map(col => col.councilId),
              init.councilId
            );
            init.leadCouncilId = init.councilId;
            init.isCollaboration = init.councilId !== id;
            
            // Format for frontend expectations
            init.execution = [
              { phase: "Planning", note: "Strategy and resource mapping.", status: "Completed" },
              { phase: "Execution", note: "Active deployment and student engagement.", status: status === 'approved' ? 'Completed' : 'In Progress' },
              { phase: "Feedback", note: "Outcome assessment and teacher review.", status: status === 'approved' ? 'Completed' : 'Not Started' }
            ];
            init.summary = init.description || "Council-led initiative focused on community impact and platform innovation.";
          }

          const pendingList = initiatives.filter(i => String(i.status || "").toLowerCase() === 'pending');
          const approvedList = initiatives.filter(i => String(i.status || "").toLowerCase() === 'approved');
          const rejectedList = initiatives.filter(i => String(i.status || "").toLowerCase() === 'rejected');
          const successfulInitiatives = initiatives.filter(i => isTruthyFlag(i.isSuccessful));

          // Get padlets from resources_db
          const padletsResult = await env.resources_db.prepare(
            "SELECT padletType, url FROM padlets WHERE councilId = ?"
          ).bind(id).all();

          const padlets = {};
          if (padletsResult?.results) {
            padletsResult.results.forEach(p => {
              padlets[p.padletType] = p.url;
            });
          }

          // Get project from resources_db
          const projectResult = await env.resources_db.prepare(
            "SELECT title, progress, status FROM projects WHERE councilId = ? LIMIT 1"
          ).bind(id).first();

          const mainProject = projectResult || { title: "", progress: 0, status: "Not Started" };

          // Get strategic analysis from resources_db
          const analysis = await env.resources_db.prepare(
            "SELECT summary, strengths, risks, focus FROM strategic_analysis WHERE councilId = ?"
          ).bind(id).first();

          // Get timeline events from resources_db
          const timelineResult = await env.resources_db.prepare(
            "SELECT eventDate as date, title, note FROM timeline_events WHERE councilId = ? ORDER BY eventDate ASC"
          ).bind(id).all();
          const timelineEvents = timelineResult?.results || [];
          const calendarEvents = initiatives.map(i => ({
            date: i.executionDate || i.createdAt,
            title: i.title,
            description: i.description || "Active initiative from council operations.",
            type: isTruthyFlag(i.isSuccessful) ? "Completed" : String(i.status || "").toLowerCase() === "approved" ? "Approved" : "Pending",
            status: i.status,
            initiativeId: i.id
          }));
          const impactScore = id === 'head-of-councils' ? null : calculateImpactScore({
            initiatives,
            pendingList,
            approvedList,
            rejectedList,
            successfulInitiatives,
            mainProject,
            calendarEvents
          });

          // Return data with proper info wrapper
          return json({
            id: council.id,
            impactScore,
            info: {
              mission: id === 'head-of-councils' ? 'Coordinating collaboration and shared student initiatives across councils.' : council.mission,
              achievement: council.achievement,
              homepage: council.homepage,
              feedbackFormUrl: council.feedbackFormUrl || '',
              cardTheme: council.cardTheme || '',
              iconUrl: council.iconUrl || '',
              name: council.name,
              color: council.color,
              googleEmail: council.googleEmail,
              impactScore
            },
            initiatives,
            pendingList,
            approvedList,
            rejectedList,
            mainProject,
            padlets,
            successfulInitiatives,
            calendarEvents,
            strategicAnalysis: analysis || { 
              summary: "Strategic overview pending manager analysis.", 
              strengths: "[]", 
              risks: "[]", 
              focus: "[]" 
            },
            timelineEvents
          });
        } catch (err) {
          return json({ error: "FETCH_FAILED", details: err.message }, 500);
        }
      }

      // ─── 4.5 GET SYSTEM SETTINGS ───────────────────────────────────────
      if (path === "/api/system/settings" && method === "GET") {
        try {
          const result = await env.councils_db.prepare(
            "SELECT mission as commonsPadlet FROM councils WHERE id = 'system'"
          ).first();

          // Settings were originally stored as a single Commons URL. Support that
          // legacy value while allowing additional global board links.
          let settings = { commonsPadlet: "", announcementsPadlet: "" };
          if (result?.commonsPadlet) {
            try {
              settings = { ...settings, ...JSON.parse(result.commonsPadlet) };
            } catch {
              settings.commonsPadlet = result.commonsPadlet;
            }
          }

          return json({ settings });
        } catch (err) {
          return json({ error: "SETTINGS_FETCH_FAILED", details: err.message }, 500);
        }
      }

      // ─── 4.6 SAVE SYSTEM SETTINGS ──────────────────────────────────────
      if (path === "/api/system/settings" && method === "POST") {
        try {
          if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          const incoming = await request.json();
          const existing = await env.councils_db.prepare(
            "SELECT mission FROM councils WHERE id = 'system'"
          ).first();
          let currentSettings = { commonsPadlet: "", announcementsPadlet: "" };
          if (existing?.mission) {
            try {
              currentSettings = { ...currentSettings, ...JSON.parse(existing.mission) };
            } catch {
              currentSettings.commonsPadlet = existing.mission;
            }
          }

          const settings = {
            ...currentSettings,
            ...(Object.prototype.hasOwnProperty.call(incoming, "commonsPadlet") ? { commonsPadlet: incoming.commonsPadlet || "" } : {}),
            ...(Object.prototype.hasOwnProperty.call(incoming, "announcementsPadlet") ? { announcementsPadlet: incoming.announcementsPadlet || "" } : {}),
          };
          
          await env.councils_db.prepare(
            "INSERT INTO councils (id, name, mission, updatedAt) VALUES ('system', 'System Settings', ?, CURRENT_TIMESTAMP) " +
            "ON CONFLICT(id) DO UPDATE SET mission = excluded.mission, updatedAt = CURRENT_TIMESTAMP"
          ).bind(JSON.stringify(settings)).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "SETTINGS_SAVE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 5. SAVE COUNCIL INFO ───────────────────────────────────────────
      if (path === "/api/council/save" && method === "POST") {
        try {
          const body = await request.json();
          if (!await hocOwnsCouncil(request, env, body.id)) return json({ error: "UNAUTHORIZED" }, 403);
          await ensureCouncilFeedbackColumn(env);
          await ensureCouncilCardThemeColumn(env);
          await ensureCouncilIconColumn(env);
          const { id, name, mission, achievement, homepage, feedbackFormUrl, cardTheme, iconUrl, color, googleEmail, info, padlets, mainProjectTitle, mainProjectProgress, mainProjectStatus } = body;

          // Extract values from either top-level or info wrapper
          const councilName = name || info?.name || '';
          const councilMission = mission || info?.mission || '';
          const councilAchievement = achievement || info?.achievement || '';
          const councilHomepage = homepage || info?.homepage || '';
          const councilFeedbackFormUrl = feedbackFormUrl || info?.feedbackFormUrl || '';
          const rawCardTheme = cardTheme !== undefined ? cardTheme : info?.cardTheme;
          const councilCardTheme = rawCardTheme
            ? (typeof rawCardTheme === 'string' ? rawCardTheme : JSON.stringify(rawCardTheme))
            : '';
          const councilIconUrl = iconUrl !== undefined ? String(iconUrl || '') : String(info?.iconUrl || '');
          if (councilIconUrl) {
            let parsedIconUrl;
            try { parsedIconUrl = new URL(councilIconUrl); } catch { return json({ error: "INVALID_ICON_URL" }, 400); }
            if (parsedIconUrl.protocol !== "https:") return json({ error: "INVALID_ICON_URL" }, 400);
          }
          if (councilFeedbackFormUrl) {
            const formUrl = new URL(councilFeedbackFormUrl);
            if (formUrl.protocol !== "https:" || !(/(^|\.)google\.com$/i.test(formUrl.hostname) || formUrl.hostname === "forms.gle")) {
              return json({ error: "INVALID_FEEDBACK_FORM_URL" }, 400);
            }
          }
          const councilColor = color || info?.color || '';
          const councilEmail = googleEmail || info?.googleEmail || '';
          
          const title = mainProjectTitle || info?.mainProjectTitle || '';
          const progress = mainProjectProgress ?? info?.mainProjectProgress ?? 0;
          const projStatus = mainProjectStatus || info?.mainProjectStatus || 'Not Started';

          await env.councils_db.prepare(
            "INSERT INTO councils (id, name, color, googleEmail, mission, achievement, homepage, feedbackFormUrl, cardTheme, iconUrl, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) " +
            "ON CONFLICT(id) DO UPDATE SET name = excluded.name, mission = excluded.mission, achievement = excluded.achievement, homepage = excluded.homepage, feedbackFormUrl = excluded.feedbackFormUrl, cardTheme = excluded.cardTheme, iconUrl = excluded.iconUrl, color = excluded.color, googleEmail = excluded.googleEmail, updatedAt = CURRENT_TIMESTAMP"
          ).bind(id, councilName, councilColor, councilEmail, councilMission, councilAchievement, councilHomepage, councilFeedbackFormUrl, councilCardTheme, councilIconUrl).run();

          // Save Main Project
          if (title && title.trim() !== '') {
            // Delete existing main project for council (we only store 1 per council for now)
            await env.resources_db.prepare("DELETE FROM projects WHERE councilId = ?").bind(id).run();
            // Insert the new one
            await env.resources_db.prepare(
              "INSERT INTO projects (councilId, title, progress, status, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)"
            ).bind(id, title, progress, projStatus).run();
          }

          if (padlets) {
            const stmts = Object.entries(padlets).map(([type, url]) => {
              if (url && url.trim() !== '') {
                return env.resources_db.prepare(
                  "INSERT INTO padlets (councilId, padletType, url, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP) " +
                  "ON CONFLICT(councilId, padletType) DO UPDATE SET url = excluded.url, updatedAt = CURRENT_TIMESTAMP"
                ).bind(id, type, url);
              } else {
                return env.resources_db.prepare(
                  "DELETE FROM padlets WHERE councilId = ? AND padletType = ?"
                ).bind(id, type);
              }
            });
            if (stmts.length > 0) {
              await env.resources_db.batch(stmts);
            }
          }

          return json({ success: true });
        } catch (err) {
          return json({ error: "SERVER_ERROR", msg: err.message }, 500);
        }
      }

      // Manager-only council administration, used by Member Credentials.
      if (path === "/api/councils/create" && method === "POST") {
        try {
          if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          const { id, name, color, googleEmail = "" } = await request.json();
          const councilId = String(id || "").trim().toLowerCase();
          const councilName = String(name || "").trim();
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(councilId) || !councilName) {
            return json({ error: "INVALID_COUNCIL" }, 400);
          }

          await env.councils_db.prepare(
            "INSERT INTO councils (id, name, color, googleEmail, createdAt, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
          ).bind(councilId, councilName, color || "#6366f1", googleEmail).run();
          return json({ success: true, council: { id: councilId, name: councilName, color: color || "#6366f1", googleEmail } });
        } catch (err) {
          return json({ error: "COUNCIL_CREATE_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/councils/delete" && method === "POST") {
        try {
          if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          const { councilId } = await request.json();
          if (!councilId || councilId === "system") return json({ error: "INVALID_COUNCIL" }, 400);
          await ensureInitiativePeopleSchema(env);
          await ensureInitiativeCollaborationSchema(env);
          const { results: initiativeRows = [] } = await env.initiatives_db.prepare(
            "SELECT id FROM initiatives WHERE councilId = ?"
          ).bind(councilId).all();
          const initiativeIds = initiativeRows.map(row => row.id);
          const initiativeStatements = initiativeIds.flatMap(id => [
            env.initiatives_db.prepare("DELETE FROM manager_comments WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM progress_reports WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_status_history WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_leads WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_lead_students WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_contributors WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_collaborations WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiatives WHERE id = ?").bind(id),
          ]);
          await env.initiatives_db.prepare("DELETE FROM initiative_collaborations WHERE councilId = ?").bind(councilId).run();
          if (initiativeStatements.length) await env.initiatives_db.batch(initiativeStatements);
          await env.councils_db.batch([
            env.councils_db.prepare("DELETE FROM members WHERE councilId = ?").bind(councilId),
            env.councils_db.prepare("DELETE FROM credentials WHERE councilId = ?").bind(councilId),
            env.councils_db.prepare("DELETE FROM councils WHERE id = ?").bind(councilId),
          ]);
          await env.resources_db.batch([
            env.resources_db.prepare("DELETE FROM padlets WHERE councilId = ?").bind(councilId),
            env.resources_db.prepare("DELETE FROM projects WHERE councilId = ?").bind(councilId),
            env.resources_db.prepare("DELETE FROM strategic_analysis WHERE councilId = ?").bind(councilId),
            env.resources_db.prepare("DELETE FROM timeline_events WHERE councilId = ?").bind(councilId),
          ]);
          return json({ success: true });
        } catch (err) {
          return json({ error: "COUNCIL_DELETE_FAILED", details: err.message }, 500);
        }
      }

      // ─── X. GET/SAVE PADLETS ENDPOINT (PadletSection.jsx) ───────────────
      const padletMatch = path.match(/^\/api\/councils\/([^/]+)\/padlets$/);
      if (padletMatch) {
        const councilId = padletMatch[1];
        
        if (method === "GET") {
          try {
            const padletResults = await env.resources_db.prepare(
              "SELECT padletType, url FROM padlets WHERE councilId = ?"
            ).bind(councilId).all();

            const padlets = {};
            if (padletResults?.results) {
              padletResults.results.forEach(p => {
                padlets[p.padletType] = p.url;
              });
            }
            return json({ padlets });
          } catch (err) {
            return json({ error: "FETCH_FAILED", details: err.message }, 500);
          }
        }
        
        if (method === "POST") {
          try {
            const { padlets } = await request.json();
            if (padlets) {
              const stmts = Object.entries(padlets).map(([type, url]) => {
                if (url && url.trim() !== '') {
                  return env.resources_db.prepare(
                    "INSERT INTO padlets (councilId, padletType, url, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP) " +
                    "ON CONFLICT(councilId, padletType) DO UPDATE SET url = excluded.url, updatedAt = CURRENT_TIMESTAMP"
                  ).bind(councilId, type, url);
                } else {
                   return env.resources_db.prepare(
                    "DELETE FROM padlets WHERE councilId = ? AND padletType = ?"
                  ).bind(councilId, type);
                }
              });
              if (stmts.length > 0) {
                await env.resources_db.batch(stmts);
              }
            }
            return json({ success: true });
          } catch (err) {
            return json({ error: "SAVE_FAILED", details: err.message }, 500);
          }
        }
      }

      // ─── 6. SAVE CREDENTIALS ────────────────────────────────────────────
      if (path === "/api/credentials/list" && method === "GET") {
        try {
          if (!isManagerRequest(request)) {
            return json({ error: "UNAUTHORIZED" }, 401);
          }

          const councilId = url.searchParams.get("councilId");
          if (!councilId) {
            return json({ error: "MISSING_COUNCIL_ID" }, 400);
          }

          const credsResult = await env.councils_db.prepare(
            "SELECT id, username, password, name, role FROM credentials WHERE councilId = ? ORDER BY id ASC"
          ).bind(councilId).all();

          const credentials = {};
          (credsResult?.results || []).forEach((cred) => {
            credentials[`credential_${cred.id}`] = {
              id: cred.id,
              username: cred.username,
              password: cred.password,
              name: cred.name,
              role: cred.role
            };
          });

          return json({ credentials });
        } catch (err) {
          return json({ error: "CREDENTIALS_FETCH_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/credentials/save" && method === "POST") {
        try {
          if (!isManagerRequest(request)) {
            return json({ error: "UNAUTHORIZED" }, 401);
          }

          const { councilId, credentials } = await request.json();

          // Ensure council exists in the councils table (prevent FK constraint error)
          await env.councils_db.prepare(
            "INSERT OR IGNORE INTO councils (id, name, createdAt, updatedAt) VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
          ).bind(councilId, councilId.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')).run();

          // Clear existing credentials for this council
          await env.councils_db.prepare(
            "DELETE FROM credentials WHERE councilId = ?"
          ).bind(councilId).run();

          // Filter out entries with empty usernames to avoid UNIQUE constraint errors
          const validEntries = Object.entries(credentials).filter(
            ([, cred]) => cred.username && cred.username.trim() !== ''
          );

          if (validEntries.length > 0) {
            // Use INSERT OR IGNORE to gracefully handle any remaining duplicates
            const statements = validEntries.map(([key, cred]) => {
              return env.councils_db.prepare(
                "INSERT OR IGNORE INTO credentials (councilId, username, password, name, role, createdAt) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"
              ).bind(councilId, cred.username.trim(), cred.password || '', cred.name || '', cred.role || 'Council Junior');
            });
            await env.councils_db.batch(statements);
          }

          return json({ success: true });
        } catch (err) {
          return json({ error: "DATABASE_ERROR", message: err.message }, 500);
        }
      }

      // ─── 7. SAVE PADLETS ────────────────────────────────────────────────
      if (path.includes("/padlets") && method === "POST") {
        try {
          const pathParts = path.split('/');
          const councilId = pathParts[2] === 'councils' ? pathParts[3] : pathParts[3];
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          const { padlets } = await readBody();

          // Upsert padlets into resources_db
          const statements = Object.entries(padlets).map(([padletType, url]) => {
            return env.resources_db.prepare(
              "INSERT INTO padlets (councilId, padletType, url, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP) " +
              "ON CONFLICT(councilId, padletType) DO UPDATE SET url = excluded.url, updatedAt = CURRENT_TIMESTAMP"
            ).bind(councilId, padletType, url);
          });

          if (statements.length > 0) {
            await env.resources_db.batch(statements);
          }

          return json({ success: true, padlets });
        } catch (err) {
          return json({ error: "PADLET_SAVE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 8. SAVE INITIATIVE ─────────────────────────────────────────────
      if (path === "/api/initiatives/save" && method === "POST") {
        try {
          await ensureInitiativeAuditColumns(env);
          await ensureInitiativePeopleSchema(env);
          await ensureInitiativeCollaborationSchema(env);
          const {
            councilId,
            id,
            title,
            description,
            detailsMarkdown,
            objectives,
            expectedOutcomes,
            registrationFormUrl,
            initiativeType,
            executionDate,
            status,
            isSuccessful,
            successVisible,
            executedOnTime,
            successNote,
            completedAt,
            completedBy,
            managerNote,
            reviewedBy,
            dateReviewed,
            lead,
            contributors = [],
            collaboratingCouncils
          } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);

          const existingRow = await env.initiatives_db.prepare(
            "SELECT councilId FROM initiatives WHERE id = ?"
          ).bind(id).first();
          const ownerCouncilId = existingRow?.councilId || councilId;

          await env.initiatives_db.prepare(
            "INSERT INTO initiatives (id, councilId, title, description, detailsMarkdown, objectives, expectedOutcomes, registrationFormUrl, initiativeType, executionDate, status, isSuccessful, successVisible, executedOnTime, successNote, completedAt, completedBy, managerNote, reviewedBy, dateReviewed, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) " +
            "ON CONFLICT(id) DO UPDATE SET title = excluded.title, description = excluded.description, detailsMarkdown = excluded.detailsMarkdown, objectives = excluded.objectives, expectedOutcomes = excluded.expectedOutcomes, registrationFormUrl = excluded.registrationFormUrl, initiativeType = excluded.initiativeType, executionDate = excluded.executionDate, status = excluded.status, isSuccessful = excluded.isSuccessful, successVisible = excluded.successVisible, executedOnTime = excluded.executedOnTime, successNote = excluded.successNote, completedAt = excluded.completedAt, completedBy = excluded.completedBy, managerNote = excluded.managerNote, reviewedBy = excluded.reviewedBy, dateReviewed = excluded.dateReviewed, updatedAt = CURRENT_TIMESTAMP"
          ).bind(
            id,
            ownerCouncilId,
            title,
            description,
            detailsMarkdown || '',
            objectives,
            expectedOutcomes,
            registrationFormUrl || '',
            initiativeType,
            executionDate,
            String(status || 'pending').toLowerCase(),
            isTruthyFlag(isSuccessful) ? 1 : 0,
            isTruthyFlag(successVisible) ? 1 : 0,
            executedOnTime == null ? null : (isTruthyFlag(executedOnTime) ? 1 : 0),
            successNote || '',
            completedAt || null,
            completedBy || null,
            managerNote || null,
            reviewedBy || null,
            dateReviewed || null
          ).run();

          await env.initiatives_db.batch([
            env.initiatives_db.prepare("DELETE FROM initiative_leads WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_lead_students WHERE initiativeId = ?").bind(id),
            env.initiatives_db.prepare("DELETE FROM initiative_contributors WHERE initiativeId = ?").bind(id),
          ]);

          const normalizedLead = lead || {};
          if (normalizedLead.name || normalizedLead.councilName || normalizedLead.type === "council") {
            await env.initiatives_db.prepare(
              "INSERT INTO initiative_leads (initiativeId, name, role, type, councilName, class, section, imageUrl) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            ).bind(
              id,
              normalizedLead.name || "",
              normalizedLead.role || (normalizedLead.type === "council" ? "Council Initiative Lead" : "Initiative Lead"),
              normalizedLead.type === "council" ? "council" : "individual",
              normalizedLead.councilName || "",
              normalizedLead.class || "",
              normalizedLead.section || "",
              normalizedLead.imageUrl || ""
            ).run();
          }

          const leadStudents = Array.isArray(normalizedLead.mainStudents) ? normalizedLead.mainStudents : [];
          const leadStudentStatements = leadStudents
            .filter(student => student && student.name)
            .map(student => env.initiatives_db.prepare(
              "INSERT INTO initiative_lead_students (initiativeId, name, role, class, section, imageUrl) VALUES (?, ?, ?, ?, ?, ?)"
            ).bind(id, student.name || "", student.role || "Main Student", student.class || "", student.section || "", student.imageUrl || ""));
          if (leadStudentStatements.length) {
            await env.initiatives_db.batch(leadStudentStatements);
          }

          const contributorStatements = (Array.isArray(contributors) ? contributors : [])
            .filter(contributor => contributor && contributor.name)
            .map(contributor => env.initiatives_db.prepare(
              "INSERT INTO initiative_contributors (initiativeId, name, role, class, section, imageUrl) VALUES (?, ?, ?, ?, ?, ?)"
            ).bind(id, contributor.name || "", contributor.role || "", contributor.class || "", contributor.section || "", contributor.imageUrl || ""));
          if (contributorStatements.length) {
            await env.initiatives_db.batch(contributorStatements);
          }

          if (Array.isArray(collaboratingCouncils)) {
            const normalizedCollabs = normalizeCollaboratingCouncils(collaboratingCouncils, ownerCouncilId);
            await env.initiatives_db.prepare("DELETE FROM initiative_collaborations WHERE initiativeId = ?").bind(id).run();
            if (normalizedCollabs.length) {
              await env.initiatives_db.batch(
                normalizedCollabs.map(cid =>
                  env.initiatives_db.prepare(
                    "INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES (?, ?)"
                  ).bind(id, cid)
                )
              );
            }
          }

          return json({ success: true });
        } catch (err) {
          return json({ error: "INITIATIVE_SAVE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 8.5 MANAGER: UPDATE COLLABORATING COUNCILS ───────────────────
      if (path === "/api/initiatives/collaborators" && method === "POST") {
        try {
          if (!isManagerOrTeacherRequest(request) && !isHocRequest(request)) {
            return json({ error: "UNAUTHORIZED" }, 401);
          }
          await ensureInitiativeCollaborationSchema(env);
          const { initiativeId, collaboratingCouncils = [] } = await request.json();
          if (!initiativeId) {
            return json({ error: "MISSING_INITIATIVE_ID" }, 400);
          }
          const existing = await env.initiatives_db.prepare(
            "SELECT id, councilId FROM initiatives WHERE id = ?"
          ).bind(initiativeId).first();
          if (!existing) {
            return json({ error: "INITIATIVE_NOT_FOUND" }, 404);
          }
          if (!await hocOwnsCouncil(request, env, existing.councilId)) return json({ error: "UNAUTHORIZED" }, 403);

          const normalizedCollabs = normalizeCollaboratingCouncils(collaboratingCouncils, existing.councilId);
          await env.initiatives_db.prepare(
            "DELETE FROM initiative_collaborations WHERE initiativeId = ?"
          ).bind(initiativeId).run();

          if (normalizedCollabs.length > 0) {
            await env.initiatives_db.batch(
              normalizedCollabs.map(cid =>
                env.initiatives_db.prepare(
                  "INSERT OR IGNORE INTO initiative_collaborations (initiativeId, councilId) VALUES (?, ?)"
                ).bind(initiativeId, cid)
              )
            );
          }

          await env.initiatives_db.prepare(
            "UPDATE initiatives SET updatedAt = CURRENT_TIMESTAMP WHERE id = ?"
          ).bind(initiativeId).run();

          return json({ success: true, collaboratingCouncils: normalizedCollabs });
        } catch (err) {
          return json({ error: "COLLABORATORS_UPDATE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 9. APPROVE INITIATIVE ──────────────────────────────────────────
      if (path === "/api/initiatives/approve" && method === "POST") {
        try {
          await ensureInitiativeAuditColumns(env);
          const { councilId, initiativeId, reviewData } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          const { note, name } = normalizeReviewData(reviewData);

          const existing = await env.initiatives_db.prepare(
            "SELECT status FROM initiatives WHERE id = ? AND councilId = ?"
          ).bind(initiativeId, councilId).first();

          if (!existing) {
            return json({ error: "INITIATIVE_NOT_FOUND" }, 404);
          }

          // Update initiative status
          await env.initiatives_db.prepare(
            "UPDATE initiatives SET status = 'approved', managerNote = ?, reviewedBy = ?, dateReviewed = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND councilId = ?"
          ).bind(note, name, new Date().toISOString().split("T")[0], initiativeId, councilId).run();

          // Log status change
          await env.initiatives_db.prepare(
            "INSERT INTO initiative_status_history (initiativeId, oldStatus, newStatus, changedBy, reason, changedAt) VALUES (?, ?, 'approved', ?, ?, CURRENT_TIMESTAMP)"
          ).bind(initiativeId, existing.status || 'pending', name, note).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "APPROVE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 10. REJECT INITIATIVE ──────────────────────────────────────────
      if (path === "/api/initiatives/reject" && method === "POST") {
        try {
          await ensureInitiativeAuditColumns(env);
          const { councilId, initiativeId, reason } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          const { note, name } = normalizeReviewData(reason);

          const existing = await env.initiatives_db.prepare(
            "SELECT status FROM initiatives WHERE id = ? AND councilId = ?"
          ).bind(initiativeId, councilId).first();

          if (!existing) {
            return json({ error: "INITIATIVE_NOT_FOUND" }, 404);
          }

          // Update initiative status
          await env.initiatives_db.prepare(
            "UPDATE initiatives SET status = 'rejected', isSuccessful = 0, successVisible = 0, managerNote = ?, reviewedBy = ?, dateReviewed = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND councilId = ?"
          ).bind(note, name, new Date().toISOString().split("T")[0], initiativeId, councilId).run();

          // Log status change
          await env.initiatives_db.prepare(
            "INSERT INTO initiative_status_history (initiativeId, oldStatus, newStatus, changedBy, reason, changedAt) VALUES (?, ?, 'rejected', ?, ?, CURRENT_TIMESTAMP)"
          ).bind(initiativeId, existing.status || 'pending', name, note).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "REJECT_FAILED", details: err.message }, 500);
        }
      }

      // ─── 11. ADD COMMENT ────────────────────────────────────────────────
      if (path === "/api/initiatives/complete" && method === "POST") {
        try {
          await ensureInitiativeAuditColumns(env);
          const { councilId, initiativeId, executedOnTime, successNote, completedBy } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);

          const initiative = await env.initiatives_db.prepare(
            "SELECT * FROM initiatives WHERE id = ? AND councilId = ?"
          ).bind(initiativeId, councilId).first();

          if (!initiative) {
            return json({ error: "INITIATIVE_NOT_FOUND" }, 404);
          }

          if (String(initiative.status || "").toLowerCase() !== "approved") {
            return json({ error: "Only manager-approved initiatives can be marked completed" }, 409);
          }

          await env.initiatives_db.prepare(
            "UPDATE initiatives SET isSuccessful = 1, successVisible = 1, executedOnTime = ?, successNote = ?, completedAt = CURRENT_TIMESTAMP, completedBy = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND councilId = ?"
          ).bind(executedOnTime ? 1 : 0, successNote || "", completedBy || "President", initiativeId, councilId).run();

          await env.initiatives_db.prepare(
            "INSERT INTO initiative_status_history (initiativeId, oldStatus, newStatus, changedBy, reason, changedAt) VALUES (?, 'approved', 'completed', ?, ?, CURRENT_TIMESTAMP)"
          ).bind(initiativeId, completedBy || "President", successNote || "").run();

          const updated = await env.initiatives_db.prepare(
            "SELECT * FROM initiatives WHERE id = ? AND councilId = ?"
          ).bind(initiativeId, councilId).first();

          return json({ success: true, initiative: updated });
        } catch (err) {
          return json({ error: "COMPLETE_FAILED", details: err.message }, 500);
        }
      }

      if (path === "/api/initiatives/comment" && method === "POST") {
        try {
          const { councilId, initiativeId, comment } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          const ownedInitiative = await env.initiatives_db.prepare("SELECT councilId FROM initiatives WHERE id = ?").bind(initiativeId).first();
          if (!ownedInitiative || ownedInitiative.councilId !== councilId) return json({ error: "INITIATIVE_NOT_FOUND" }, 404);

          // comment is either string or object { text, author }
          const commentText = typeof comment === 'string' ? comment : comment.text;
          const author = typeof comment === 'string' ? 'Manager' : (comment.author || 'Manager');

          await env.initiatives_db.prepare(
            "INSERT INTO manager_comments (initiativeId, comment, createdBy, createdAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP)"
          ).bind(initiativeId, commentText, author).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "COMMENT_FAILED", details: err.message }, 500);
        }
      }

      // ─── 11.5 DELETE COMMENT ──────────────────────────────────────────────
      if (path === "/api/initiatives/comment/delete" && method === "POST") {
        try {
          const { commentId } = await request.json();
          if (isHocRequest(request)) {
            const hocCouncilId = await getHocCouncilId(request, env);
            const comment = await env.initiatives_db.prepare("SELECT initiativeId FROM manager_comments WHERE id = ?").bind(commentId).first();
            const initiative = comment ? await env.initiatives_db.prepare("SELECT councilId FROM initiatives WHERE id = ?").bind(comment.initiativeId).first() : null;
            if (!initiative || initiative.councilId !== hocCouncilId) return json({ error: "UNAUTHORIZED" }, 403);
          }

          await env.initiatives_db.prepare(
            "DELETE FROM manager_comments WHERE id = ?"
          ).bind(commentId).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "DELETE_COMMENT_FAILED", details: err.message }, 500);
        }
      }

      // ─── 12. DELETE INITIATIVE ──────────────────────────────────────────
      if (path === "/api/initiatives/delete" && method === "POST") {
        try {
          const { councilId, initiativeId } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);

          // Delete related records first
          await env.initiatives_db.prepare("DELETE FROM manager_comments WHERE initiativeId = ?").bind(initiativeId).run();
          await env.initiatives_db.prepare("DELETE FROM progress_reports WHERE initiativeId = ?").bind(initiativeId).run();
          await env.initiatives_db.prepare("DELETE FROM initiative_leads WHERE initiativeId = ?").bind(initiativeId).run();
          await ensureInitiativePeopleSchema(env);
          await env.initiatives_db.prepare("DELETE FROM initiative_lead_students WHERE initiativeId = ?").bind(initiativeId).run();
          await env.initiatives_db.prepare("DELETE FROM initiative_contributors WHERE initiativeId = ?").bind(initiativeId).run();
          await ensureInitiativeCollaborationSchema(env);
          await env.initiatives_db.prepare("DELETE FROM initiative_collaborations WHERE initiativeId = ?").bind(initiativeId).run();

          // Delete the initiative
          await env.initiatives_db.prepare("DELETE FROM initiatives WHERE id = ?").bind(initiativeId).run();

          return json({ success: true });
        } catch (err) {
          return json({ error: "DELETE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 13. MEMBERS: BULK SYNC ──────────────────────────────────────────
      if (path === "/api/members/sync" && method === "POST") {
        try {
          const { councilId, members } = await request.json();

          // Clear existing members for this council
          await env.councils_db.prepare(
            "DELETE FROM members WHERE councilId = ?"
          ).bind(councilId).run();

          // Insert new members
          const statements = Object.entries(members).map(([key, m]) => {
            return env.councils_db.prepare(
              "INSERT INTO members (councilId, memberKey, name, role, username, password, createdAt) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"
            ).bind(councilId, key, m.name, m.role, m.username, m.password);
          });

          if (statements.length > 0) {
            await env.councils_db.batch(statements);
          }

          return json({ success: true });
        } catch (err) {
          return json({ error: "MEMBERS_SYNC_FAILED", details: err.message }, 500);
        }
      }

      // ─── 14. SYSTEM WIPE ─────────────────────────────────────────────────
      if (path === "/api/system/wipe" && method === "POST") {
        try {
          if (!isManagerRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
          await env.councils_db.prepare("DELETE FROM councils").run();
          await env.councils_db.prepare("DELETE FROM members").run();
          await env.councils_db.prepare("DELETE FROM credentials").run();
          await env.initiatives_db.prepare("DELETE FROM initiatives").run();
          await env.initiatives_db.prepare("DELETE FROM progress_reports").run();
          await env.initiatives_db.prepare("DELETE FROM manager_comments").run();
          await env.initiatives_db.prepare("DELETE FROM initiative_status_history").run();
          await env.initiatives_db.prepare("DELETE FROM initiative_leads").run();
          await ensureInitiativePeopleSchema(env);
          await env.initiatives_db.prepare("DELETE FROM initiative_lead_students").run();
          await env.initiatives_db.prepare("DELETE FROM initiative_contributors").run();
          await ensureInitiativeCollaborationSchema(env);
          await env.initiatives_db.prepare("DELETE FROM initiative_collaborations").run();
          await env.resources_db.prepare("DELETE FROM padlets").run();
          await env.resources_db.prepare("DELETE FROM projects").run();
          await env.resources_db.prepare("DELETE FROM documents").run();
          await env.resources_db.prepare("DELETE FROM strategic_analysis").run();
          await env.resources_db.prepare("DELETE FROM timeline_events").run();

          return json({ success: true, message: "System wiped successfully" });
        } catch (err) {
          return json({ error: "WIPE_FAILED", details: err.message }, 500);
        }
      }

      // ─── 15. SAVE STRATEGIC ANALYSIS ──────────────────────────────────────
      if (path === "/api/council/analysis/save" && method === "POST") {
        try {
          const { councilId, summary, strengths, risks, focus } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          await env.resources_db.prepare(
            "INSERT INTO strategic_analysis (councilId, summary, strengths, risks, focus, updatedAt) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP) " +
            "ON CONFLICT(councilId) DO UPDATE SET summary=excluded.summary, strengths=excluded.strengths, risks=excluded.risks, focus=excluded.focus, updatedAt=excluded.updatedAt"
          ).bind(councilId, summary, JSON.stringify(strengths), JSON.stringify(risks), JSON.stringify(focus)).run();
          return json({ success: true });
        } catch (err) {
          return json({ error: "SAVE_ANALYSIS_FAILED", details: err.message }, 500);
        }
      }

      // ─── 16. SAVE TIMELINE EVENTS ─────────────────────────────────────────
      if (path === "/api/council/timeline/save" && method === "POST") {
        try {
          const { councilId, events } = await request.json();
          if (!await hocOwnsCouncil(request, env, councilId)) return json({ error: "UNAUTHORIZED" }, 403);
          // Clear and replace
          await env.resources_db.prepare("DELETE FROM timeline_events WHERE councilId = ?").bind(councilId).run();
          const statements = events.map(ev => {
            return env.resources_db.prepare(
              "INSERT INTO timeline_events (councilId, eventDate, title, note) VALUES (?, ?, ?, ?)"
            ).bind(councilId, ev.date, ev.title, ev.note);
          });
          if (statements.length > 0) {
            await env.resources_db.batch(statements);
          }
          return json({ success: true });
        } catch (err) {
          return json({ error: "SAVE_TIMELINE_FAILED", details: err.message }, 500);
        }
      }


      return json({ error: "NOT_FOUND" }, 404);
    } catch (err) {
      return new Response(JSON.stringify({ error: "SERVER_ERROR", msg: err.message }), { status: 500, headers: corsHeaders() });
    }
  }
};
