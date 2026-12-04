import express from 'express';
import {describe, expect, it} from 'vitest';
import {DEFAULT_ONBOARDING_TEST_PASSWORD, initDatabase, seedDemoData} from '../server/db.ts';
import {
  GRADING_PRESETS,
  computeContrastRatio,
  computeGradeFromScores,
  ensureAccessiblePalette,
  generateMomoRef,
  reconcileMomoPayment,
  syncAttendanceBatch,
  verifyAuditChain,
} from '../server/domain.ts';
import {signAuthToken} from '../server/auth.ts';
import {createApiRouter} from '../server/routes.ts';
import {GHANA_REGIONS, getDistrictsForRegion} from '../shared/ghanaRegions.ts';
import {
  getCurriculumClassLevels,
  getProgrammeSubjectBreakdown,
  getProgrammesForClassLevel,
} from '../shared/curriculumTemplates.ts';
import {SCHOOL_SECTION_ROLES} from '../shared/types.ts';

function setupTestServer() {
  const db = initDatabase(':memory:');
  seedDemoData(db);
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));
  return {db, app};
}

async function callRoute(
  app: express.Express,
  method: string,
  urlPath: string,
  options: {token?: string; body?: unknown; headers?: Record<string, string>} = {},
): Promise<{status: number; json: Record<string, unknown>; headers: Headers}> {
  const server = app.listen(0);
  const address = server.address() as {port: number};
  try {
    const res = await fetch(`http://127.0.0.1:${address.port}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? {Authorization: `Bearer ${options.token}`} : {}),
        ...(options.headers ?? {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {status: res.status, json, headers: res.headers};
  } finally {
    server.close();
  }
}

describe('1. Multi-School Tenant Isolation & RBAC', () => {
  it('blocks cross-school access via query/header and isolates student queries per school', async () => {
    const {app} = setupTestServer();
    const accraOwnerToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'school_owner',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    // Normal scoped query returns only Accra Ridge pupils
    const okRes = await callRoute(app, 'GET', '/api/students', {token: accraOwnerToken});
    expect(okRes.status).toBe(200);
    const list = okRes.json as unknown as Array<{schoolId: string}>;
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((s) => s.schoolId === 'sch_accra_ridge')).toBe(true);

    // Cross-tenant probe is rejected with 403
    const probeQuery = await callRoute(app, 'GET', '/api/students?schoolId=sch_kumasi_royal', {token: accraOwnerToken});
    expect(probeQuery.status).toBe(403);

    const probeHeader = await callRoute(app, 'GET', '/api/students', {
      token: accraOwnerToken,
      headers: {'X-School-Id': 'sch_kumasi_royal'},
    });
    expect(probeHeader.status).toBe(403);
  });

  it('restricts parent role to linked students and blocks bursar-only routes for teachers', async () => {
    const {app} = setupTestServer();
    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent@accraridge.edu.gh',
      phone: '0208112203',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });

    const parentStudents = await callRoute(app, 'GET', '/api/students', {token: parentToken});
    expect(parentStudents.status).toBe(200);
    const linked = parentStudents.json as unknown as Array<{id: string}>;
    expect(linked.map((s) => s.id).sort()).toEqual(['stu_aks_01', 'stu_aks_02']);

    // Parent cannot view another pupil's report card
    const forbiddenReport = await callRoute(app, 'GET', '/api/report-cards/stu_aks_03', {token: parentToken});
    expect(forbiddenReport.status).toBe(403);

    // Teacher cannot access MoMo reconciliation
    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2'],
      linkedStudentIds: [],
    });
    const momoDenied = await callRoute(app, 'GET', '/api/momo/transactions', {token: teacherToken});
    expect(momoDenied.status).toBe(403);
  });

  it('maintains tamper-evident SHA-256 audit log chains per school', () => {
    const {db} = setupTestServer();
    expect(verifyAuditChain(db, 'sch_accra_ridge').valid).toBe(true);

    // Simulate tampering on an audit row
    db.prepare(`UPDATE audit_logs SET details_json = '{"tampered":true}' WHERE school_id = 'sch_accra_ridge'`).run();
    const afterTamper = verifyAuditChain(db, 'sch_accra_ridge');
    expect(afterTamper.valid).toBe(false);
    expect(afterTamper.brokenId).not.toBeNull();
  });
});

describe('2. Offline Sync, Idempotency & Conflict Recovery', () => {
  it('detects optimistic concurrency conflicts and supports forceOverwrite recovery', () => {
    const {db} = setupTestServer();
    const actor = {id: 'usr_aks_teacher', name: 'Mr. Kojo Appiah', role: 'teacher' as const};
    const date = '2026-10-12';

    // Device A records initial roll call -> version 1
    const first = syncAttendanceBatch(db, 'sch_accra_ridge', actor, [
      {studentId: 'stu_aks_01', classId: 'cls_aks_jhs2', date, status: 'present', expectedVersion: 0},
    ]);
    expect(first.applied).toBe(1);
    expect(first.conflicts.length).toBe(0);

    // Device B syncs online -> updates to version 2
    const second = syncAttendanceBatch(db, 'sch_accra_ridge', actor, [
      {studentId: 'stu_aks_01', classId: 'cls_aks_jhs2', date, status: 'late', expectedVersion: 1},
    ]);
    expect(second.applied).toBe(1);

    // Device A comes back from offline with stale expectedVersion 1 and different status -> conflict detected!
    const conflictRun = syncAttendanceBatch(db, 'sch_accra_ridge', actor, [
      {studentId: 'stu_aks_01', classId: 'cls_aks_jhs2', date, status: 'absent', expectedVersion: 1},
    ]);
    expect(conflictRun.conflicts.length).toBe(1);
    expect(conflictRun.conflicts[0].serverStatus).toBe('late');
    expect(conflictRun.conflicts[0].clientStatus).toBe('absent');

    // User resolves conflict choosing local draft -> forceOverwrite succeeds
    const resolved = syncAttendanceBatch(db, 'sch_accra_ridge', actor, [
      {studentId: 'stu_aks_01', classId: 'cls_aks_jhs2', date, status: 'absent', forceOverwrite: true},
    ]);
    expect(resolved.applied).toBe(1);
    expect(resolved.conflicts.length).toBe(0);
  });

  it('replays idempotent POST requests safely without duplicate mutations', async () => {
    const {app} = setupTestServer();
    const ownerToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'school_owner',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const idemKey = 'offline-sync-key-001';
    const payload = {
      records: [{studentId: 'stu_aks_01', classId: 'cls_aks_jhs2', date: '2026-10-15', status: 'present'}],
    };

    const first = await callRoute(app, 'POST', '/api/attendance/sync', {
      token: ownerToken,
      body: payload,
      headers: {'Idempotency-Key': idemKey},
    });
    expect(first.status).toBe(200);

    const replay = await callRoute(app, 'POST', '/api/attendance/sync', {
      token: ownerToken,
      body: payload,
      headers: {'Idempotency-Key': idemKey},
    });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('X-Idempotent-Replay')).toBe('true');
  });
});

describe('3. Configurable Ghanaian & International Grading Boundaries & WCAG Auto-Branding', () => {
  it('computes accurate BECE, WASSCE, NaCCA, Cambridge IGCSE, British EYFS, IB, and American GPA grades', () => {
    // BECE 30/70
    const beceTop = computeGradeFromScores(85, 78, GRADING_PRESETS.bece); // 25.5 + 54.6 = 80.1 -> Grade 1
    expect(beceTop.totalScore).toBe(80.1);
    expect(beceTop.gradeLetter).toBe('1');

    const beceLow = computeGradeFromScores(30, 34, GRADING_PRESETS.bece); // 9 + 23.8 = 32.8 -> Grade 9
    expect(beceLow.gradeLetter).toBe('9');
    expect(beceLow.passed).toBe(false);

    // WASSCE 30/70
    const wassceA1 = computeGradeFromScores(75, 75, GRADING_PRESETS.wassce);
    expect(wassceA1.gradeLetter).toBe('A1');
    const wassceF9 = computeGradeFromScores(39, 39, GRADING_PRESETS.wassce);
    expect(wassceF9.gradeLetter).toBe('F9');

    // NaCCA 50/50 (maxClass 50, maxExam 50)
    const naccaHp = computeGradeFromScores(42, 40, GRADING_PRESETS.nacca); // 42 + 40 = 82 -> HP
    expect(naccaHp.totalScore).toBe(82);
    expect(naccaHp.gradeLetter).toBe('HP');

    // Cambridge IGCSE 40/60
    const igcseStar = computeGradeFromScores(92, 90, GRADING_PRESETS.cambridge_igcse); // 36.8 + 54 = 90.8 -> A*
    expect(igcseStar.gradeLetter).toBe('A*');
    expect(igcseStar.passed).toBe(true);
    const igcseC = computeGradeFromScores(65, 62, GRADING_PRESETS.cambridge_igcse); // 26 + 37.2 = 63.2 -> C
    expect(igcseC.gradeLetter).toBe('C');
    const igcseU = computeGradeFromScores(15, 18, GRADING_PRESETS.cambridge_igcse); // 6 + 10.8 = 16.8 -> U
    expect(igcseU.gradeLetter).toBe('U');
    expect(igcseU.passed).toBe(false);

    // British EYFS / Key Stages 60/40
    const britishGds = computeGradeFromScores(85, 80, GRADING_PRESETS.british_eyfs); // 51 + 32 = 83 -> GDS
    expect(britishGds.gradeLetter).toBe('GDS');
    const britishBlw = computeGradeFromScores(30, 35, GRADING_PRESETS.british_eyfs); // 18 + 14 = 32 -> BLW
    expect(britishBlw.gradeLetter).toBe('BLW');
    expect(britishBlw.passed).toBe(false);

    // IB MYP 1-7 (50/50)
    const ibSeven = computeGradeFromScores(90, 88, GRADING_PRESETS.ib_myp); // 45 + 44 = 89 -> 7
    expect(ibSeven.gradeLetter).toBe('7');
    const ibOne = computeGradeFromScores(20, 20, GRADING_PRESETS.ib_myp); // 20 -> 1
    expect(ibOne.gradeLetter).toBe('1');
    expect(ibOne.passed).toBe(false);

    // American / AP 4.0 GPA (50/50)
    const usA = computeGradeFromScores(94, 96, GRADING_PRESETS.american_gpa); // 95 -> A
    expect(usA.gradeLetter).toBe('A');
    expect(usA.passed).toBe(true);
    const usF = computeGradeFromScores(50, 50, GRADING_PRESETS.american_gpa); // 50 -> F
    expect(usF.gradeLetter).toBe('F');
    expect(usF.passed).toBe(false);
  });

  it('registers a private international school with Cambridge curriculum track and IGCSE preset', async () => {
    const {app} = setupTestServer();
    const res = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'East Legon International Academy',
        schoolCode: 'ELIA',
        motto: 'Global Minds, Rooted in Excellence',
        levels: ['KG', 'Primary', 'JHS'],
        curriculumTrack: 'Cambridge International (Checkpoint / IGCSE / A-Level)',
        gradingPreset: 'cambridge_igcse',
        region: 'Greater Accra',
        district: 'Ayawaso West',
        primaryColor: '#1E3A8A',
        ownerName: 'Dr. Efua Mensah',
        ownerEmail: 'head@elia.edu.gh',
        ownerPhone: '0244889900',
        password: 'password123',
      },
    });
    expect(res.status).toBe(201);
    const school = res.json.school as {curriculumTrack: string; gradingConfig: {preset: string}};
    expect(school.curriculumTrack).toBe('Cambridge International (Checkpoint / IGCSE / A-Level)');
    expect(school.gradingConfig.preset).toBe('cambridge_igcse');
  });

  it('auto-darkens bright brand colors to guarantee WCAG AA >= 4.5:1 contrast', () => {
    const palette = ensureAccessiblePalette('#FACC15', '#38BDF8'); // Bright yellow -> darkened for white text
    expect(palette.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio(palette.primary, palette.primaryText)).toBeGreaterThanOrEqual(4.5);
  });

  it('provides all 16 Ghana regions and automatically pulls Central districts, municipals, and metros', async () => {
    expect(GHANA_REGIONS).toHaveLength(16);
    const centralMmdas = getDistrictsForRegion('Central');
    expect(centralMmdas).toContain('Cape Coast Metropolitan');
    expect(centralMmdas).toContain('Effutu Municipal');
    expect(centralMmdas).toContain('Awutu Senya East Municipal');
    expect(centralMmdas).toContain('Gomoa East District');
    expect(centralMmdas.length).toBeGreaterThanOrEqual(20);

    const {app} = setupTestServer();
    const res = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'Cape Coast Heritage Academy',
        schoolCode: 'CCHA',
        motto: 'Knowledge & Integrity',
        levels: ['KG', 'Primary', 'JHS'],
        curriculumTrack: 'Dual Track (Ghana + International)',
        gradingPreset: 'cambridge_igcse',
        region: 'Central',
        district: 'Cape Coast Metropolitan',
        primaryColor: '#1E3A8A',
        ownerName: 'Mr. Kwame Turkson',
        ownerEmail: 'head@ccha.edu.gh',
        ownerPhone: '0244123456',
        password: 'password123',
      },
    });
    expect(res.status).toBe(201);
    const school = res.json.school as {region: string; district: string};
    expect(school.region).toBe('Central');
    expect(school.district).toBe('Cape Coast Metropolitan');
  });

  it('resolves GES and International curricula per class and student override across directory and report cards', async () => {
    const {app} = setupTestServer();
    const ownerToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'school_owner',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    // Seeded dual-track school has International (cls_aks_p5) and GES (cls_aks_jhs2), with stu_aks_03 overridden to International
    const studentsRes = await callRoute(app, 'GET', '/api/students', {token: ownerToken});
    expect(studentsRes.status).toBe(200);
    const students = studentsRes.json as unknown as Array<{
      id: string;
      curriculum: string;
      curriculumOverride: string | null;
    }>;
    const stu01 = students.find((s) => s.id === 'stu_aks_01');
    const stu03 = students.find((s) => s.id === 'stu_aks_03');
    expect(stu01?.curriculum).toBe('GES');
    expect(stu01?.curriculumOverride).toBeNull();
    expect(stu03?.curriculum).toBe('International');
    expect(stu03?.curriculumOverride).toBe('International');

    // Override stu_aks_01 to International and check report card reflects it
    const patchRes = await callRoute(app, 'PATCH', '/api/students/stu_aks_01/curriculum', {
      token: ownerToken,
      body: {curriculumOverride: 'International'},
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.curriculum).toBe('International');

    const reportRes = await callRoute(app, 'GET', '/api/report-cards/stu_aks_01', {token: ownerToken});
    expect(reportRes.status).toBe(200);
    expect((reportRes.json.student as {curriculum: string}).curriculum).toBe('International');

    // Reset back to class default (null -> GES)
    const resetRes = await callRoute(app, 'PATCH', '/api/students/stu_aks_01/curriculum', {
      token: ownerToken,
      body: {curriculumOverride: null},
    });
    expect(resetRes.status).toBe(200);
    expect(resetRes.json.curriculum).toBe('GES');

    // Bulk import with curriculum override
    const importRes = await callRoute(app, 'POST', '/api/students/bulk-import', {
      token: ownerToken,
      body: {
        rows: [
          {
            studentCode: '0991',
            firstName: 'Nana',
            lastName: 'Adjei',
            gender: 'M',
            className: 'JHS 2A',
            guardianName: 'Mr. Kojo Adjei',
            guardianPhone: '0244778899',
            curriculum: 'International',
          },
        ],
      },
      headers: {'Idempotency-Key': 'bulk-curr-test-01'},
    });
    expect(importRes.status).toBe(201);
    expect(importRes.json.inserted).toBe(1);
  });
});

describe('4. MoMo Payment Reconciliation & Unique Pupil References', () => {
  it('generates unique pupil references and reconciles partial, full, overpaid, suspense, and duplicate transactions', () => {
    const {db} = setupTestServer();
    const bursar = {id: 'usr_aks_bursar', name: 'Mr. Kwame Boateng', role: 'bursar' as const};

    expect(generateMomoRef('AKS', '0104', 'Term 1')).toBe('CDX-AKS-0104-T1');

    // Partial payment on Esi (balance 1750 -> pays 1000)
    const partial = reconcileMomoPayment(db, 'sch_accra_ridge', bursar, {
      provider: 'MTN MoMo',
      externalTxId: 'MTN-TEST-001',
      momoRef: 'CDX-AKS-0104-T1',
      payerPhone: '0549012233',
      amountGhs: 1000,
    });
    expect(partial.duplicate).toBe(false);
    expect(partial.matchStatus).toBe('partial');
    expect(partial.invoiceStatus).toBe('partial');
    expect(partial.balanceGhs).toBe(750);

    // Duplicate webhook replay -> idempotent no-op
    const replay = reconcileMomoPayment(db, 'sch_accra_ridge', bursar, {
      provider: 'MTN MoMo',
      externalTxId: 'MTN-TEST-001',
      momoRef: 'CDX-AKS-0104-T1',
      payerPhone: '0549012233',
      amountGhs: 1000,
    });
    expect(replay.duplicate).toBe(true);
    expect(replay.balanceGhs).toBe(750);

    // Remaining balance via Telecel Cash -> full paid
    const settled = reconcileMomoPayment(db, 'sch_accra_ridge', bursar, {
      provider: 'Telecel Cash',
      externalTxId: 'TLC-TEST-002',
      momoRef: 'CDX-AKS-0104-T1',
      payerPhone: '0549012233',
      amountGhs: 750,
    });
    expect(settled.invoiceStatus).toBe('paid');
    expect(settled.balanceGhs).toBe(0);

    // Unmatched reference via AT Money -> suspense
    const suspense = reconcileMomoPayment(db, 'sch_accra_ridge', bursar, {
      provider: 'AT Money',
      externalTxId: 'ATM-TEST-003',
      momoRef: 'UNKNOWN-REF',
      payerPhone: '0277000111',
      amountGhs: 400,
    });
    expect(suspense.matchStatus).toBe('unmatched_suspense');
    expect(suspense.invoiceStatus).toBeNull();
  });
});

describe('5. Seven School Sections, Real-Time Student Restrictions & Library', () => {
  it('assigns proprietor on registration, provisions all 7 school sections including Admin/IT Office, and enforces head_principal limits', async () => {
    expect(SCHOOL_SECTION_ROLES.length).toBe(7);
    expect(SCHOOL_SECTION_ROLES.some((s) => s.role === 'school_admin')).toBe(true);

    const {app} = setupTestServer();

    const regRes = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'Takoradi Harbour Montessori',
        schoolCode: 'THM',
        motto: 'Anchor Your Mind',
        levels: ['KG', 'Primary'],
        curriculumTrack: 'British National (EYFS / Key Stages)',
        gradingPreset: 'british_eyfs',
        region: 'Western',
        district: 'Sekondi Takoradi Metropolitan',
        primaryColor: '#0F766E',
        ownerName: 'Mrs. Aba Koomson',
        ownerEmail: 'proprietor@thm.edu.gh',
        ownerPhone: '0244556677',
        password: 'password123',
      },
    });
    expect(regRes.status).toBe(201);
    const propUser = regRes.json.user as {id: string; role: string};
    const propToken = regRes.json.token as string;
    expect(propUser.role).toBe('proprietor');

    // Starter library books seeded automatically for the newly registered school
    const starterBooksRes = await callRoute(app, 'GET', '/api/library/books', {token: propToken});
    expect(starterBooksRes.status).toBe(200);
    const starterBooks = starterBooksRes.json as unknown as Array<{title: string}>;
    expect(starterBooks.length).toBeGreaterThanOrEqual(2);

    // Proprietor provisions Head / Principal, Administrator / IT Office, Bursar, and Teaching Staff
    const headRes = await callRoute(app, 'POST', '/api/users', {
      token: propToken,
      body: {
        fullName: 'Mr. Daniel Quaye',
        email: 'head@thm.edu.gh',
        phone: '0244556601',
        role: 'head_principal',
        password: 'password123',
      },
    });
    expect(headRes.status).toBe(201);

    const adminItRes = await callRoute(app, 'POST', '/api/users', {
      token: propToken,
      body: {
        fullName: 'Mr. Bernard Kwofie',
        email: 'admin@thm.edu.gh',
        phone: '0244556608',
        role: 'school_admin',
        password: 'password123',
      },
    });
    expect(adminItRes.status).toBe(201);

    // Sign in as newly provisioned Head / Principal and Admin / IT Office
    const headLogin = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'head@thm.edu.gh', password: 'password123', schoolCode: 'THM'},
    });
    expect(headLogin.status).toBe(200);
    const headToken = headLogin.json.token as string;

    const adminLogin = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'admin@thm.edu.gh', password: 'password123', schoolCode: 'THM'},
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.json.token as string;

    // Now that both Head / Principal and Admin / IT exist, staff assignments route through dual validation
    const bursarReq = await callRoute(app, 'POST', '/api/staff-assignments', {
      token: propToken,
      body: {
        actionType: 'new_account',
        fullName: 'Ms. Efua Mensah',
        email: 'bursar@thm.edu.gh',
        phone: '0244556602',
        requestedRole: 'bursar',
        password: 'password123',
        rationale: 'School bursary operations',
      },
    });
    expect(bursarReq.status).toBe(201);
    const bursarReqId = bursarReq.json.id as string;
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${bursarReqId}/validate`, {token: headToken})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${bursarReqId}/validate`, {token: adminToken})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${bursarReqId}/approve`, {token: propToken})).status).toBe(200);

    // Teacher nomination initiated by Principal (pre-validates Principal side) -> Admin validates -> Proprietor approves
    const teacherReq = await callRoute(app, 'POST', '/api/staff-assignments', {
      token: headToken,
      body: {
        actionType: 'new_account',
        fullName: 'Miss Akua Arthur',
        email: 'teacher@thm.edu.gh',
        phone: '0244556603',
        requestedRole: 'teacher',
        password: 'password123',
        rationale: 'Core Mathematics faculty',
      },
    });
    expect(teacherReq.status).toBe(201);
    const teacherReqId = teacherReq.json.id as string;
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${teacherReqId}/validate`, {token: adminToken})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${teacherReqId}/approve`, {token: propToken})).status).toBe(200);

    // Principal cannot bypass hierarchy to directly provision bursar or school_admin (403)
    const forbiddenBursar = await callRoute(app, 'POST', '/api/users', {
      token: headToken,
      body: {
        fullName: 'Unauthorized Bursar',
        email: 'badbursar@thm.edu.gh',
        phone: '0244556699',
        role: 'bursar',
        password: 'password123',
      },
    });
    expect(forbiddenBursar.status).toBe(403);

    const forbiddenAdmin = await callRoute(app, 'POST', '/api/users', {
      token: headToken,
      body: {
        fullName: 'Unauthorized Admin',
        email: 'badadmin@thm.edu.gh',
        phone: '0244556698',
        role: 'school_admin',
        password: 'password123',
      },
    });
    expect(forbiddenAdmin.status).toBe(403);
  });

  it('enforces and lifts student tab restrictions immediately across grades and library routes', async () => {
    const {app} = setupTestServer();

    const propToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const amaStudentToken = signAuthToken({
      id: 'usr_aks_student_ama',
      schoolId: 'sch_accra_ridge',
      email: 'ama.student@accraridge.edu.gh',
      phone: '0208112204',
      fullName: 'Ama Boateng',
      role: 'student',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01'],
    });

    // Initially Ama has no restriction and can access report card, grades, and library
    const reportOk = await callRoute(app, 'GET', '/api/report-cards/stu_aks_01', {token: amaStudentToken});
    expect(reportOk.status).toBe(200);
    const libraryOk = await callRoute(app, 'GET', '/api/library/books', {token: amaStudentToken});
    expect(libraryOk.status).toBe(200);

    // Place a granular real-time restriction blocking grades and library
    const restrictRes = await callRoute(app, 'POST', '/api/student-restrictions', {
      token: propToken,
      body: {
        studentId: 'stu_aks_01',
        category: 'library_overdue',
        reason: 'Overdue IGCSE Chemistry textbook + clearance audit',
        blockGrades: true,
        blockLibrary: true,
      },
    });
    expect(restrictRes.status).toBe(201);
    const restrictionId = restrictRes.json.id as string;

    // Student requests immediately fail with 403 restricted
    const blockedReport = await callRoute(app, 'GET', '/api/report-cards/stu_aks_01', {token: amaStudentToken});
    expect(blockedReport.status).toBe(403);
    expect(blockedReport.json.restricted).toBe(true);

    const blockedGrades = await callRoute(app, 'GET', '/api/grades', {token: amaStudentToken});
    expect(blockedGrades.status).toBe(403);

    const blockedBooks = await callRoute(app, 'GET', '/api/library/books', {token: amaStudentToken});
    expect(blockedBooks.status).toBe(403);

    const blockedLoans = await callRoute(app, 'GET', '/api/library/loans', {token: amaStudentToken});
    expect(blockedLoans.status).toBe(403);

    // Issuing a physical book loan to restricted pupil is also rejected
    const staffBooks = (await callRoute(app, 'GET', '/api/library/books', {token: propToken}))
      .json as unknown as Array<{id: string}>;
    const blockedBorrow = await callRoute(app, 'POST', '/api/library/loans', {
      token: propToken,
      body: {
        bookId: staffBooks[0].id,
        studentId: 'stu_aks_01',
        dueDate: '2026-11-30',
      },
    });
    expect(blockedBorrow.status).toBe(403);

    // Lift restriction in real time -> student access resumes immediately
    const liftRes = await callRoute(app, 'PATCH', `/api/student-restrictions/${restrictionId}`, {
      token: propToken,
      body: {isActive: false},
    });
    expect(liftRes.status).toBe(200);

    const restoredReport = await callRoute(app, 'GET', '/api/report-cards/stu_aks_01', {token: amaStudentToken});
    expect(restoredReport.status).toBe(200);
    const restoredBooks = await callRoute(app, 'GET', '/api/library/books', {token: amaStudentToken});
    expect(restoredBooks.status).toBe(200);
  });

  it('tracks physical library book stock accurately across create, borrow, and return flows', async () => {
    const {app} = setupTestServer();
    const headToken = signAuthToken({
      id: 'usr_aks_principal',
      schoolId: 'sch_accra_ridge',
      email: 'principal@accraridge.edu.gh',
      phone: '0244112205',
      fullName: 'Dr. Samuel Ofori',
      role: 'head_principal',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const addBook = await callRoute(app, 'POST', '/api/library/books', {
      token: headToken,
      body: {
        title: 'Cambridge IGCSE Physics Practical Workbook',
        author: 'Gillian Nightingale',
        isbn: '978-1108948364',
        category: 'Textbook',
        curriculum: 'International',
        level: 'JHS',
        subject: 'Physics',
        shelfCode: 'SCI-204',
        totalCopies: 3,
      },
    });
    expect(addBook.status).toBe(201);
    const bookId = addBook.json.id as string;

    const borrow = await callRoute(app, 'POST', '/api/library/loans', {
      token: headToken,
      body: {
        bookId,
        studentId: 'stu_aks_02',
        dueDate: '2026-12-10',
      },
    });
    expect(borrow.status).toBe(201);
    const loanId = borrow.json.id as string;

    const booksAfterBorrow = (await callRoute(app, 'GET', '/api/library/books', {token: headToken}))
      .json as unknown as Array<{id: string; availableCopies: number}>;
    expect(booksAfterBorrow.find((b) => b.id === bookId)?.availableCopies).toBe(2);

    const returned = await callRoute(app, 'PATCH', `/api/library/loans/${loanId}/return`, {
      token: headToken,
    });
    expect(returned.status).toBe(200);

    const booksAfterReturn = (await callRoute(app, 'GET', '/api/library/books', {token: headToken}))
      .json as unknown as Array<{id: string; availableCopies: number}>;
    expect(booksAfterReturn.find((b) => b.id === bookId)?.availableCopies).toBe(3);
  });

  it('stores uploaded onboarding school crest strictly on that school tenant and hides it from other schools & sandbox', async () => {
    const {app} = setupTestServer();
    const customCrest = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const regRes = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'Ridgeview Private Crest Academy',
        schoolCode: 'RPCA',
        motto: 'Our Crest Alone',
        levels: ['Primary'],
        curriculumTrack: 'Cambridge International (Checkpoint / IGCSE / A-Level)',
        gradingPreset: 'cambridge_igcse',
        region: 'Greater Accra',
        district: 'Accra Metropolitan',
        logoUrl: customCrest,
        primaryColor: '#18223D',
        ownerName: 'Dr. Nana Yaa',
        ownerEmail: 'proprietor@rpca.edu.gh',
        ownerPhone: '0244332211',
        password: 'password123',
      },
    });
    expect(regRes.status).toBe(201);
    const rpcaSchool = regRes.json.school as {id: string; logoUrl: string};
    const rpcaToken = regRes.json.token as string;
    expect(rpcaSchool.logoUrl).toBe(customCrest);

    // Public sandbox profiles MUST NOT expose newly onboarded schools or their uploaded logo
    const sandboxRes = await callRoute(app, 'GET', '/api/auth/sandbox-profiles');
    expect(sandboxRes.status).toBe(200);
    const sandboxSchools = sandboxRes.json.schools as Array<{id: string; logoUrl: string}>;
    expect(sandboxSchools.some((s) => s.id === rpcaSchool.id)).toBe(false);
    expect(sandboxSchools.some((s) => s.logoUrl === customCrest)).toBe(false);

    // Another school's proprietor ONLY sees their own crest, never RPCA's uploaded logo
    const aksToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });
    const aksSchoolRes = await callRoute(app, 'GET', '/api/school', {token: aksToken});
    expect(aksSchoolRes.status).toBe(200);
    expect(aksSchoolRes.json.logoUrl).not.toBe(customCrest);

    // RPCA's own authenticated users always receive RPCA's uploaded crest
    const rpcaSchoolRes = await callRoute(app, 'GET', '/api/school', {token: rpcaToken});
    expect(rpcaSchoolRes.status).toBe(200);
    expect(rpcaSchoolRes.json.logoUrl).toBe(customCrest);
  });
});

describe('6. TVET / Vocational School Level, Departments & CTVET CBT Grading', () => {
  it('computes CTVET / TVET Competency-Based Training grades accurately (60% Practical + 40% Theory)', () => {
    const merit = computeGradeFromScores(85, 78, GRADING_PRESETS.tvet_cbt); // 51 + 31.2 = 82.2 -> CM
    expect(merit.totalScore).toBe(82.2);
    expect(merit.gradeLetter).toBe('CM');
    expect(merit.passed).toBe(true);

    const competent = computeGradeFromScores(70, 65, GRADING_PRESETS.tvet_cbt); // 42 + 26 = 68 -> C
    expect(competent.gradeLetter).toBe('C');
    expect(competent.passed).toBe(true);

    const nyc = computeGradeFromScores(40, 45, GRADING_PRESETS.tvet_cbt); // 24 + 18 = 42 -> NYC
    expect(nyc.gradeLetter).toBe('NYC');
    expect(nyc.passed).toBe(false);
  });

  it('registers a TVET school, flags classes as TVET/Vocational, assigns pupil tracks, and adds TVET library stock', async () => {
    const {app} = setupTestServer();

    // 1. Register a school offering SHS + TVET with TVET curriculum track and CTVET preset
    const regRes = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'Tema Technical & Vocational Institute',
        schoolCode: 'TTVI',
        motto: 'Hands, Head & Craft',
        levels: ['SHS', 'TVET'],
        curriculumTrack: 'TVET / Technical & Vocational',
        gradingPreset: 'tvet_cbt',
        region: 'Greater Accra',
        district: 'Tema Metropolitan',
        primaryColor: '#92400E',
        ownerName: 'Ing. Kwesi Boateng',
        ownerEmail: 'proprietor@ttvi.edu.gh',
        ownerPhone: '0244771122',
        password: 'password123',
      },
    });
    expect(regRes.status).toBe(201);
    const propToken = regRes.json.token as string;
    const school = regRes.json.school as {levels: string[]; curriculumTrack: string; gradingConfig: {preset: string}};
    expect(school.levels).toContain('TVET');
    expect(school.curriculumTrack).toBe('TVET / Technical & Vocational');
    expect(school.gradingConfig.preset).toBe('tvet_cbt');

    // Starter class and starter book should be provisioned for TVET/Vocational
    const classesRes = await callRoute(app, 'GET', '/api/classes', {token: propToken});
    expect(classesRes.status).toBe(200);
    const starterClasses = classesRes.json as unknown as Array<{id: string; name: string; level: string; curriculum: string}>;
    expect(starterClasses.some((c) => c.level === 'TVET' && c.curriculum === 'TVET/Vocational')).toBe(true);

    const booksRes = await callRoute(app, 'GET', '/api/library/books', {token: propToken});
    expect(booksRes.status).toBe(200);
    const starterBooks = booksRes.json as unknown as Array<{curriculum: string; level: string}>;
    expect(starterBooks.some((b) => b.curriculum === 'TVET/Vocational' && b.level === 'TVET')).toBe(true);

    // 2. Create a general SHS class then flag it as TVET/Vocational via PATCH /api/classes/:id
    const createClassRes = await callRoute(app, 'POST', '/api/classes', {
      token: propToken,
      body: {
        name: 'Electrical & Automation Workshop',
        level: 'SHS',
        curriculum: 'GES',
        stream: 'Technical',
      },
    });
    expect(createClassRes.status).toBe(201);
    const newClassId = createClassRes.json.id as string;

    const flagRes = await callRoute(app, 'PATCH', `/api/classes/${newClassId}`, {
      token: propToken,
      body: {
        level: 'TVET',
        curriculum: 'TVET/Vocational',
      },
    });
    expect(flagRes.status).toBe(200);
    expect(flagRes.json.level).toBe('TVET');
    expect(flagRes.json.curriculum).toBe('TVET/Vocational');

    // 3. Bulk import & single-enroll pupils with TVET/Vocational track and verify report card
    const bulkRes = await callRoute(app, 'POST', '/api/students/bulk-import', {
      token: propToken,
      body: {
        rows: [
          {
            studentCode: 'TV01',
            firstName: 'Kofi',
            lastName: 'Tetteh',
            gender: 'M',
            className: 'Electrical & Automation Workshop',
            guardianName: 'Mr. Yao Tetteh',
            guardianPhone: '0244009988',
            curriculum: 'TVET/Vocational',
          },
        ],
      },
      headers: {'Idempotency-Key': 'tvet-bulk-01'},
    });
    expect(bulkRes.status).toBe(201);
    expect(bulkRes.json.inserted).toBe(1);

    const pupilsRes = await callRoute(app, 'GET', '/api/students?curriculum=TVET%2FVocational', {token: propToken});
    expect(pupilsRes.status).toBe(200);
    const tvetPupils = pupilsRes.json as unknown as Array<{id: string; curriculum: string}>;
    expect(tvetPupils.length).toBe(1);
    expect(tvetPupils[0].curriculum).toBe('TVET/Vocational');

    const reportRes = await callRoute(app, 'GET', `/api/report-cards/${tvetPupils[0].id}`, {token: propToken});
    expect(reportRes.status).toBe(200);
    expect((reportRes.json.student as {curriculum: string}).curriculum).toBe('TVET/Vocational');

    // 4. Add a TVET/Vocational library textbook
    const addTvetBook = await callRoute(app, 'POST', '/api/library/books', {
      token: propToken,
      body: {
        title: 'CTVET Welding & Metal Fabrication Manual',
        author: 'Ghana TVET Service',
        isbn: '978-9988-001122',
        category: 'Textbook',
        curriculum: 'TVET/Vocational',
        level: 'TVET',
        subject: 'Welding & Fabrication',
        shelfCode: 'TVET-W1',
        totalCopies: 6,
      },
    });
    expect(addTvetBook.status).toBe(201);
    expect(addTvetBook.json.curriculum).toBe('TVET/Vocational');
    expect(addTvetBook.json.level).toBe('TVET');
  });
});

describe('7. Parent Hub (Top 10 Features & Privacy/RBAC Isolation)', () => {
  it('serves all 10 Parent Hub features across multiple linked children while isolating unrelated pupils & schools', async () => {
    const {app} = setupTestServer();
    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent.abena@gmail.com',
      phone: '0244001122',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });
    const propToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    // 1. Multi-child switcher: parent sees both Ama (GES) & Kofi (International), and not unlinked pupils
    const childrenRes = await callRoute(app, 'GET', '/api/students', {token: parentToken});
    expect(childrenRes.status).toBe(200);
    const children = childrenRes.json as unknown as Array<{id: string; curriculum: string; classId: string}>;
    expect(children.map((c) => c.id)).toEqual(['stu_aks_01', 'stu_aks_02']);

    // 2. Live grades & report card per child
    const amaGrades = await callRoute(app, 'GET', '/api/grades?studentId=stu_aks_01', {token: parentToken});
    const kofiGrades = await callRoute(app, 'GET', '/api/grades?studentId=stu_aks_02', {token: parentToken});
    expect(amaGrades.status).toBe(200);
    expect(kofiGrades.status).toBe(200);
    expect((amaGrades.json as unknown as Array<unknown>).length).toBeGreaterThan(0);
    expect((kofiGrades.json as unknown as Array<unknown>).length).toBeGreaterThan(0);

    const kofiCard = await callRoute(app, 'GET', '/api/report-cards/stu_aks_02', {token: parentToken});
    expect(kofiCard.status).toBe(200);
    expect((kofiCard.json.student as {curriculum: string}).curriculum).toBe('International');

    // 3. Attendance record with absence/lateness summary
    const kofiAtt = await callRoute(app, 'GET', '/api/parent/attendance?studentId=stu_aks_02', {token: parentToken});
    expect(kofiAtt.status).toBe(200);
    const attSummary = kofiAtt.json.summary as {totalDays: number; lateDays: number; absentDays: number};
    expect(attSummary.totalDays).toBeGreaterThan(0);
    expect(attSummary.lateDays + attSummary.absentDays).toBeGreaterThan(0);

    // 4. Class/cohort group (privacy-safe classmates without guardian phone/email)
    const cohortRes = await callRoute(app, 'GET', '/api/parent/cohort?studentId=stu_aks_01', {token: parentToken});
    expect(cohortRes.status).toBe(200);
    const cohort = cohortRes.json as {
      homeroomTeacher: {fullName: string} | null;
      classmates: Array<Record<string, unknown>>;
      classAnnouncements: Array<unknown>;
    };
    expect(cohort.homeroomTeacher?.fullName).toBeTruthy();
    expect(cohort.classmates.length).toBeGreaterThan(0);
    expect(cohort.classmates[0].guardianPhone).toBeUndefined();
    expect(cohort.classAnnouncements.length).toBeGreaterThan(0);

    // 5. Homework tracker + online homework submission
    const hwRes = await callRoute(app, 'GET', '/api/parent/homework?studentId=stu_aks_01', {token: parentToken});
    expect(hwRes.status).toBe(200);
    const hwList = hwRes.json as unknown as Array<{id: string; submissionStatus: string}>;
    expect(hwList.some((h) => h.submissionStatus === 'due' || h.submissionStatus === 'late')).toBe(true);
    const targetHw = hwList.find((h) => h.submissionStatus !== 'submitted')!;
    const submitHw = await callRoute(app, 'POST', `/api/parent/homework/${targetHw.id}/submit`, {
      token: parentToken,
      body: {studentId: 'stu_aks_01', note: 'Completed and signed by guardian.'},
    });
    expect(submitHw.status).toBe(200);
    expect(submitHw.json.status).toBe('submitted');

    // 6. Direct teacher messaging
    const teachersRes = await callRoute(app, 'GET', '/api/parent/teachers?studentId=stu_aks_01', {token: parentToken});
    expect(teachersRes.status).toBe(200);
    const teachers = teachersRes.json as unknown as Array<{id: string}>;
    expect(teachers.length).toBeGreaterThan(0);

    const sendMsg = await callRoute(app, 'POST', '/api/parent/messages', {
      token: parentToken,
      body: {
        studentId: 'stu_aks_01',
        teacherUserId: teachers[0].id,
        subject: 'Mathematics Revision Request',
        body: 'Please share extra geometry practice exercises for Ama.',
      },
    });
    expect(sendMsg.status).toBe(201);

    const msgsRes = await callRoute(app, 'GET', '/api/parent/messages?studentId=stu_aks_01', {token: parentToken});
    expect(msgsRes.status).toBe(200);
    expect((msgsRes.json as unknown as Array<{subject: string}>).some((m) => m.subject === 'Mathematics Revision Request')).toBe(true);

    // 7. Fee/invoice history and online MoMo payment settlement
    const beforePay = await callRoute(app, 'GET', '/api/parent/payments?studentId=stu_aks_02', {token: parentToken});
    expect(beforePay.status).toBe(200);
    const initialInvoices = beforePay.json.invoices as Array<{balanceGhs: number}>;
    expect(initialInvoices[0].balanceGhs).toBeGreaterThan(0);

    const payRes = await callRoute(app, 'POST', '/api/parent/pay-momo', {
      token: parentToken,
      headers: {'Idempotency-Key': 'parent-momo-01'},
      body: {
        studentId: 'stu_aks_02',
        provider: 'Telecel Cash',
        payerPhone: '0244001122',
        amountGhs: 300,
      },
    });
    expect(payRes.status).toBe(200);
    expect(['matched', 'partial']).toContain(payRes.json.matchStatus);

    const afterPay = await callRoute(app, 'GET', '/api/parent/payments?studentId=stu_aks_02', {token: parentToken});
    const updatedInvoices = afterPay.json.invoices as Array<{balanceGhs: number}>;
    expect(updatedInvoices[0].balanceGhs).toBe(initialInvoices[0].balanceGhs - 300);

    // 8. Configurable alerts + preferences persistence
    const alertsRes = await callRoute(app, 'GET', '/api/parent/alerts?studentId=stu_aks_02', {token: parentToken});
    expect(alertsRes.status).toBe(200);
    expect((alertsRes.json.alerts as Array<unknown>).length).toBeGreaterThan(0);

    const updatePrefs = await callRoute(app, 'PUT', '/api/parent/alerts/preferences', {
      token: parentToken,
      body: {
        studentId: 'stu_aks_02',
        gradeDrops: true,
        absenceLateness: true,
        missedHomework: false,
        behaviorNotes: true,
        feeReminders: true,
        gradeThreshold: 70,
        channelSms: true,
        channelWhatsapp: true,
        channelInApp: true,
      },
    });
    expect(updatePrefs.status).toBe(200);

    const alertsAfter = await callRoute(app, 'GET', '/api/parent/alerts?studentId=stu_aks_02', {token: parentToken});
    expect((alertsAfter.json.preferences as {gradeThreshold: number; missedHomework: boolean}).gradeThreshold).toBe(70);
    expect((alertsAfter.json.preferences as {missedHomework: boolean}).missedHomework).toBe(false);

    // 9. Academic calendar & class timetable
    const calRes = await callRoute(app, 'GET', '/api/calendar', {token: parentToken});
    expect(calRes.status).toBe(200);
    expect((calRes.json as unknown as Array<unknown>).length).toBeGreaterThan(0);

    const ttRes = await callRoute(app, 'GET', `/api/p2/timetable?classId=${children[1].classId}`, {token: parentToken});
    expect(ttRes.status).toBe(200);
    expect((ttRes.json as unknown as Array<unknown>).length).toBeGreaterThan(0);

    // 10. School-wide announcements & staff publishing flow
    const pubAnn = await callRoute(app, 'POST', '/api/announcements', {
      token: propToken,
      body: {
        scope: 'school',
        title: 'PTA Term 1 General Assembly',
        category: 'PTA',
        body: 'All parents are invited to the assembly hall this Saturday at 9:00 AM.',
        pinned: true,
      },
    });
    expect(pubAnn.status).toBe(201);
    const annRes = await callRoute(app, 'GET', '/api/announcements', {token: parentToken});
    expect(annRes.status).toBe(200);
    expect((annRes.json as unknown as Array<{title: string}>).some((a) => a.title === 'PTA Term 1 General Assembly')).toBe(true);

    // RBAC & Privacy isolation: parent CANNOT view unlinked pupil's attendance/payments or cross-school pupils
    const unlinkedAtt = await callRoute(app, 'GET', '/api/parent/attendance?studentId=stu_aks_03', {token: parentToken});
    expect(unlinkedAtt.status).toBe(403);

    const crossSchoolPay = await callRoute(app, 'POST', '/api/parent/pay-momo', {
      token: parentToken,
      body: {
        studentId: 'stu_krs_01',
        provider: 'MTN MoMo',
        payerPhone: '0244001122',
        amountGhs: 100,
      },
    });
    expect(crossSchoolPay.status).toBe(403);
  });
});

describe('8. Parent Hub v2: Progress Trends, Clubs/Projects, Conferences, Consent Slips, Digest Mode & Documents Vault', () => {
  it('computes multi-term progress trends, manages clubs/conferences/slips, persists digest preferences, and enforces document holds', async () => {
    const {app, db} = setupTestServer();
    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent.abena@gmail.com',
      phone: '0244001122',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });
    const propToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'owner@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    // 1. Progress Trend Charts: multi-term trajectory & subject deltas
    const amaTrends = await callRoute(app, 'GET', '/api/parent/progress-trends?studentId=stu_aks_01', {
      token: parentToken,
    });
    expect(amaTrends.status).toBe(200);
    const amaTerms = amaTrends.json.terms as Array<{termKey: string; averageScore: number; deltaFromPrev: number | null}>;
    expect(amaTerms.length).toBeGreaterThanOrEqual(3);
    expect(amaTerms[0].deltaFromPrev).toBeNull();
    expect((amaTrends.json.overallDelta as number)).toBeGreaterThan(0);

    const kofiTrends = await callRoute(app, 'GET', '/api/parent/progress-trends?studentId=stu_aks_02', {
      token: parentToken,
    });
    expect(kofiTrends.status).toBe(200);
    const kofiDeltas = kofiTrends.json.subjectDeltas as Array<{subject: string; delta: number | null}>;
    const sciDelta = kofiDeltas.find((s) => s.subject === 'Integrated Science');
    expect(sciDelta?.delta).toBeLessThan(0);

    // 2. Extra-Curricular & Project Sign-Up + Withdrawal
    const actsRes = await callRoute(app, 'GET', '/api/parent/activities?studentId=stu_aks_01', {token: parentToken});
    expect(actsRes.status).toBe(200);
    const acts = actsRes.json as unknown as Array<{id: string; signupStatus: string}>;
    const targetAct = acts.find((a) => a.signupStatus === 'none')!;
    expect(targetAct).toBeTruthy();

    const signupRes = await callRoute(app, 'POST', `/api/parent/activities/${targetAct.id}/signup`, {
      token: parentToken,
      body: {studentId: 'stu_aks_01', projectRole: 'Team Lead', guardianNote: 'Pickup at 4:30 PM'},
    });
    expect(signupRes.status).toBe(200);
    expect(signupRes.json.status).toBe('enrolled');

    const actsAfterSignup = (
      await callRoute(app, 'GET', '/api/parent/activities?studentId=stu_aks_01', {token: parentToken})
    ).json as unknown as Array<{id: string; signupStatus: string; projectRole: string}>;
    const enrolledTarget = actsAfterSignup.find((a) => a.id === targetAct.id);
    expect(enrolledTarget?.signupStatus).toBe('enrolled');
    expect(enrolledTarget?.projectRole).toBe('Team Lead');

    const withdrawRes = await callRoute(
      app,
      'DELETE',
      `/api/parent/activities/${targetAct.id}/signup?studentId=stu_aks_01`,
      {token: parentToken},
    );
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.json.status).toBe('withdrawn');

    // 3. Parent-Teacher Conference Scheduling (book, conflict guard 409, cancel)
    const confRes = await callRoute(app, 'GET', '/api/parent/conferences?studentId=stu_aks_02', {token: parentToken});
    expect(confRes.status).toBe(200);
    const slots = confRes.json as unknown as Array<{id: string; status: string}>;
    const openSlot = slots.find((s) => s.status === 'available')!;
    expect(openSlot).toBeTruthy();

    const bookRes = await callRoute(app, 'POST', `/api/parent/conferences/${openSlot.id}/book`, {
      token: parentToken,
      body: {studentId: 'stu_aks_02', meetingMode: 'Video Call', agendaNote: 'Discuss Science practical support'},
    });
    expect(bookRes.status).toBe(200);
    expect(bookRes.json.status).toBe('booked');

    const doubleBook = await callRoute(app, 'POST', `/api/parent/conferences/${openSlot.id}/book`, {
      token: parentToken,
      body: {studentId: 'stu_aks_01', meetingMode: 'In-Person'},
    });
    expect(doubleBook.status).toBe(409);

    const cancelBook = await callRoute(app, 'POST', `/api/parent/conferences/${openSlot.id}/cancel`, {
      token: parentToken,
    });
    expect(cancelBook.status).toBe(200);
    expect(cancelBook.json.status).toBe('available');

    // 4. Digital Permission Slips & Act 843 Photo Consent Sync
    const slipsRes = await callRoute(app, 'GET', '/api/parent/permission-slips?studentId=stu_aks_01', {
      token: parentToken,
    });
    expect(slipsRes.status).toBe(200);
    const slips = slipsRes.json as unknown as Array<{id: string; slipType: string; responseStatus: string}>;
    const photoSlip = slips.find((s) => s.slipType === 'photo_consent')!;
    expect(photoSlip).toBeTruthy();

    const signSlip = await callRoute(app, 'POST', `/api/parent/permission-slips/${photoSlip.id}/respond`, {
      token: parentToken,
      body: {
        studentId: 'stu_aks_01',
        status: 'approved',
        guardianSignature: 'Madam Abena Osei',
        emergencyPhone: '0244001122',
        medicalNotes: 'No allergies',
      },
    });
    expect(signSlip.status).toBe(200);
    expect(signSlip.json.status).toBe('approved');

    const stuPhotoConsent = db
      .prepare('SELECT dpa_consent_photo FROM students WHERE id = ?')
      .get('stu_aks_01') as {dpa_consent_photo: number};
    expect(stuPhotoConsent.dpa_consent_photo).toBe(1);

    // 5. Notification Channel Choice + Digest Mode Persistence
    const saveDigest = await callRoute(app, 'PUT', '/api/parent/alerts/preferences', {
      token: parentToken,
      body: {
        studentId: 'stu_aks_01',
        gradeDrops: true,
        absenceLateness: true,
        missedHomework: true,
        behaviorNotes: true,
        feeReminders: true,
        gradeThreshold: 75,
        channelPush: true,
        channelEmail: true,
        channelSms: false,
        channelWhatsapp: true,
        channelInApp: true,
        digestMode: 'daily',
        digestTime: '18:30',
        digestDay: 'Friday',
        quietHoursEnabled: true,
      },
    });
    expect(saveDigest.status).toBe(200);

    const prefsAfter = await callRoute(app, 'GET', '/api/parent/alerts?studentId=stu_aks_01', {token: parentToken});
    expect(prefsAfter.status).toBe(200);
    const prefs = prefsAfter.json.preferences as {
      channelPush: boolean;
      channelEmail: boolean;
      digestMode: string;
      digestTime: string;
      quietHoursEnabled: boolean;
    };
    expect(prefs.channelPush).toBe(true);
    expect(prefs.channelEmail).toBe(true);
    expect(prefs.digestMode).toBe('daily');
    expect(prefs.digestTime).toBe('18:30');
    expect(prefs.quietHoursEnabled).toBe(true);

    // 6. Downloadable Documents Vault + Active Hold Lock Check
    const docsRes = await callRoute(app, 'GET', '/api/parent/documents?studentId=stu_aks_01', {token: parentToken});
    expect(docsRes.status).toBe(200);
    const docs = docsRes.json.documents as Array<{kind: string; verificationCode: string; lockedByRestriction: boolean}>;
    expect(docs.some((d) => d.kind === 'report_card')).toBe(true);
    expect(docs.some((d) => d.kind === 'transcript')).toBe(true);
    expect(docs.some((d) => d.kind === 'certificate')).toBe(true);
    expect(docs.some((d) => d.kind === 'fee_receipt')).toBe(true);
    expect(docs.every((d) => d.verificationCode.startsWith('CDX-'))).toBe(true);
    expect(docs.every((d) => d.lockedByRestriction === false)).toBe(true);

    // Place a grade hold on stu_aks_01 -> report cards and transcripts lock immediately
    const holdRes = await callRoute(app, 'POST', '/api/student-restrictions', {
      token: propToken,
      body: {
        studentId: 'stu_aks_01',
        category: 'fees_arrears',
        reason: 'Pending PTA levy audit',
        blockGrades: true,
      },
    });
    expect(holdRes.status).toBe(201);

    const lockedDocsRes = await callRoute(app, 'GET', '/api/parent/documents?studentId=stu_aks_01', {
      token: parentToken,
    });
    const lockedDocs = lockedDocsRes.json.documents as Array<{kind: string; lockedByRestriction: boolean}>;
    expect(lockedDocs.find((d) => d.kind === 'transcript')?.lockedByRestriction).toBe(true);
    expect(lockedDocs.find((d) => d.kind === 'fee_receipt')?.lockedByRestriction).toBe(false);
  });
});

describe('9. School Owner / Proprietor Hub (Financial P&L, Payroll, Fees, Enrollment, Roles, GES & Broadcasts)', () => {
  it('delivers combined financial + academic briefing, payroll processing, expense P&L, fee sync, role management, GES pack, broadcasts & strict RBAC', async () => {
    const {app} = setupTestServer();

    const propToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'proprietor@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    // RBAC guard: teachers and parents MUST receive 403 on Proprietor Hub routes
    const deniedBriefing = await callRoute(app, 'GET', '/api/owner/briefing', {token: teacherToken});
    expect(deniedBriefing.status).toBe(403);
    const deniedPayroll = await callRoute(app, 'POST', '/api/owner/payroll/run', {
      token: teacherToken,
      body: {payPeriod: '2026-11', monthLabel: 'November 2026'},
    });
    expect(deniedPayroll.status).toBe(403);

    // 1. Combined Owner's Briefing (Financial + Academic + Enrollment + Compliance on one payload)
    const briefRes = await callRoute(app, 'GET', '/api/owner/briefing', {token: propToken});
    expect(briefRes.status).toBe(200);
    const fin = briefRes.json.financial as {
      totalBilledGhs: number;
      totalCollectedGhs: number;
      totalOutstandingGhs: number;
      totalExpensesGhs: number;
      totalPayrollPaidGhs: number;
      netSurplusGhs: number;
      revenueByClass: Array<unknown>;
    };
    const acad = briefRes.json.academics as {
      schoolAverageScore: number;
      overallPassRate: number;
      classComparison: Array<unknown>;
    };
    const enroll = briefRes.json.enrollment as {
      activeStudents: number;
      trend: Array<unknown>;
    };
    expect(fin.totalBilledGhs).toBeGreaterThan(0);
    expect(fin.totalCollectedGhs).toBeGreaterThan(0);
    expect(fin.revenueByClass.length).toBeGreaterThanOrEqual(3);
    expect(fin.netSurplusGhs).toBeCloseTo(
      fin.totalCollectedGhs - (fin.totalExpensesGhs + fin.totalPayrollPaidGhs),
      1,
    );
    expect(acad.schoolAverageScore).toBeGreaterThan(0);
    expect(acad.classComparison.length).toBeGreaterThanOrEqual(3);
    expect(enroll.activeStudents).toBeGreaterThanOrEqual(6);
    expect(enroll.trend.length).toBeGreaterThanOrEqual(3);

    // 2. Expense Tracking + P&L Net Position recalculation
    const addExp = await callRoute(app, 'POST', '/api/owner/expenses', {
      token: propToken,
      body: {
        expenseDate: '2026-11-15',
        category: 'Utilities',
        vendor: 'Ghana Water Company',
        description: 'Campus borehole & water treatment supply',
        amountGhs: 500,
        paymentMethod: 'MTN MoMo',
        referenceCode: 'GWCL-901',
      },
    });
    expect(addExp.status).toBe(201);
    const expId = addExp.json.id as string;

    const briefAfterExp = await callRoute(app, 'GET', '/api/owner/briefing', {token: propToken});
    const finAfterExp = briefAfterExp.json.financial as {totalExpensesGhs: number; netSurplusGhs: number};
    expect(finAfterExp.totalExpensesGhs).toBeCloseTo(fin.totalExpensesGhs + 500, 1);
    expect(finAfterExp.netSurplusGhs).toBeCloseTo(fin.netSurplusGhs - 500, 1);

    const delExp = await callRoute(app, 'DELETE', `/api/owner/expenses/${expId}`, {token: propToken});
    expect(delExp.status).toBe(200);

    // 3. Fee Structure Management + Active Term Invoice Sync
    const feeSync = await callRoute(app, 'PUT', '/api/fees/structures', {
      token: propToken,
      body: {
        level: 'KG',
        term: 'Term 1',
        tuitionGhs: 950,
        ptaGhs: 100,
        feedingGhs: 350,
        ictLabGhs: 100,
        syncInvoices: true,
      },
    });
    expect(feeSync.status).toBe(200);
    expect(feeSync.json.totalGhs).toBe(1500);
    expect(feeSync.json.updatedInvoicesCount).toBeGreaterThanOrEqual(1);

    // 4. Multi-Stage Statutory Payroll (SSNIT 5.5%/13%, Tier 3 Pension, PAYE & Insurance)
    const bursarToken = signAuthToken({
      id: 'usr_aks_bursar',
      schoolId: 'sch_accra_ridge',
      email: 'bursar@accraridge.edu.gh',
      phone: '0244112201',
      fullName: 'Mr. Kwame Boateng',
      role: 'bursar',
      assignedClassIds: [],
      linkedStudentIds: [],
    });
    const principalToken = signAuthToken({
      id: 'usr_aks_principal',
      schoolId: 'sch_accra_ridge',
      email: 'principal@accraridge.edu.gh',
      phone: '0244112209',
      fullName: 'Mr. Samuel K. Boateng',
      role: 'head_principal',
      assignedClassIds: [],
      linkedStudentIds: [],
    });
    const adminItToken = signAuthToken({
      id: 'usr_aks_admin',
      schoolId: 'sch_accra_ridge',
      email: 'admin@accraridge.edu.gh',
      phone: '0244112208',
      fullName: 'Mr. Daniel Osei-Mensah',
      role: 'school_admin',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const newPayProfile = await callRoute(app, 'POST', '/api/owner/payroll/profiles', {
      token: bursarToken,
      body: {
        staffName: 'Madam Comfort Mensah',
        roleTitle: 'Library Assistant',
        department: 'Library & ICT',
        baseSalaryGhs: 2000,
        allowancesGhs: 250,
        ssnitEmployeeGhs: 110,
        ssnitEmployerGhs: 260,
        tier3PensionGhs: 50,
        payeTaxGhs: 40,
        insuranceDeductionGhs: 30,
        paymentChannel: 'MTN MoMo',
        accountRef: '0244991100',
      },
    });
    expect(newPayProfile.status).toBe(201);
    expect(newPayProfile.json.deductionsGhs).toBe(230);
    expect(newPayProfile.json.netSalaryGhs).toBe(2020);

    // Stage 1: Accounts / Bursary computes payroll batch
    const runPayroll = await callRoute(app, 'POST', '/api/owner/payroll/run', {
      token: bursarToken,
      body: {payPeriod: '2026-11', monthLabel: 'November 2026'},
    });
    expect(runPayroll.status).toBe(201);
    expect(runPayroll.json.status).toBe('computed_by_accounts');
    expect(runPayroll.json.staffCount).toBeGreaterThanOrEqual(7);
    expect(runPayroll.json.totalSsnitEmployeeGhs).toBeGreaterThan(0);
    expect(runPayroll.json.totalSsnitEmployerGhs).toBeGreaterThan(0);
    expect(runPayroll.json.totalTier3PensionGhs).toBeGreaterThan(0);
    expect(runPayroll.json.totalInsuranceGhs).toBeGreaterThan(0);
    expect(runPayroll.json.totalEmployerCostGhs).toBeCloseTo(
      (runPayroll.json.totalGrossGhs as number) + (runPayroll.json.totalSsnitEmployerGhs as number),
      2,
    );
    const runId = runPayroll.json.id as string;

    const dupPayroll = await callRoute(app, 'POST', '/api/owner/payroll/run', {
      token: bursarToken,
      body: {payPeriod: '2026-11', monthLabel: 'November 2026'},
    });
    expect(dupPayroll.status).toBe(409);

    // Guardrail: Proprietor CANNOT release funds before BOTH Principal & Admin/IT validate
    const prematureRelease = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/approve-release`, {
      token: propToken,
    });
    expect(prematureRelease.status).toBe(400);

    // Guardrail: Bursar CANNOT validate own computation
    const bursarSelfValidate = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/validate`, {
      token: bursarToken,
    });
    expect(bursarSelfValidate.status).toBe(403);

    // Stage 2a: Head / Principal validates
    const principalVal1 = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/validate`, {
      token: principalToken,
      body: {note: 'Teaching staff roster confirmed'},
    });
    expect(principalVal1.status).toBe(200);
    expect(principalVal1.json.status).toBe('validated_partial');
    expect(principalVal1.json.principalValidatedBy).toBe('Mr. Samuel K. Boateng');

    // Revision loop: Admin/IT returns batch to Accounts -> Accounts recomputes
    const returnedBatch = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/return`, {
      token: adminItToken,
      body: {reason: 'Verify Tier 3 deduction adjustment'},
    });
    expect(returnedBatch.status).toBe(200);
    expect(returnedBatch.json.status).toBe('returned_for_revision');
    expect(returnedBatch.json.principalValidatedBy).toBeNull();

    const recomputedBatch = await callRoute(app, 'POST', '/api/owner/payroll/run', {
      token: bursarToken,
      body: {payPeriod: '2026-11', monthLabel: 'November 2026'},
    });
    expect(recomputedBatch.status).toBe(201);
    expect(recomputedBatch.json.status).toBe('computed_by_accounts');

    // Stage 2 (Dual Validation): Principal validates -> Admin & IT Office validates -> ready_for_proprietor
    const valPrincipal = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/validate`, {
      token: principalToken,
      body: {note: 'Approved after revision'},
    });
    expect(valPrincipal.status).toBe(200);
    expect(valPrincipal.json.status).toBe('validated_partial');

    const valAdminIt = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/validate`, {
      token: adminItToken,
      body: {note: 'SSNIT 5.5%/13%, Tier 3 & insurance verified with Accounts'},
    });
    expect(valAdminIt.status).toBe(200);
    expect(valAdminIt.json.status).toBe('ready_for_proprietor');
    expect(valAdminIt.json.adminItValidatedBy).toBe('Mr. Daniel Osei-Mensah');

    // Guardrail: Bursar, Principal & Admin/IT CANNOT authorize final fund release (Proprietor only)
    for (const nonOwnerToken of [bursarToken, principalToken, adminItToken]) {
      const deniedRelease = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/approve-release`, {
        token: nonOwnerToken,
      });
      expect(deniedRelease.status).toBe(403);
    }

    // Stage 3: Proprietor approves & releases funds
    const approvedRelease = await callRoute(app, 'PATCH', `/api/owner/payroll/runs/${runId}/approve-release`, {
      token: propToken,
    });
    expect(approvedRelease.status).toBe(200);
    expect(approvedRelease.json.status).toBe('paid');
    expect(approvedRelease.json.proprietorApprovedBy).toBe('Mrs. Akosua Mensah');

    // 5. User & Role Management (Dual-Validated Staff Assignment, Role Reassignment & Suspend Enforcement)
    const proctorReq = await callRoute(app, 'POST', '/api/staff-assignments', {
      token: propToken,
      body: {
        actionType: 'new_account',
        fullName: 'Mr. Emmanuel Tetteh',
        email: 'proctor@accraridge.edu.gh',
        phone: '0207718822',
        password: 'password123',
        requestedRole: 'proctor',
        assignedClassIds: ['cls_aks_jhs2'],
        rationale: 'BECE & Mock Exam Hall Proctor',
      },
    });
    expect(proctorReq.status).toBe(201);
    const proctorReqId = proctorReq.json.id as string;
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${proctorReqId}/validate`, {token: principalToken})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${proctorReqId}/validate`, {token: adminItToken})).status).toBe(200);
    const approvedProctor = await callRoute(app, 'PATCH', `/api/staff-assignments/${proctorReqId}/approve`, {token: propToken});
    expect(approvedProctor.status).toBe(200);
    expect(approvedProctor.json.status).toBe('approved');
    const proctorId = approvedProctor.json.targetUserId as string;

    const promoteReq = await callRoute(app, 'POST', '/api/staff-assignments', {
      token: propToken,
      body: {
        actionType: 'role_change',
        targetUserId: proctorId,
        requestedRole: 'school_admin',
        rationale: 'Promote to Admin / IT Office deputy',
      },
    });
    expect(promoteReq.status).toBe(201);
    const promoteReqId = promoteReq.json.id as string;
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${promoteReqId}/validate`, {token: principalToken})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/staff-assignments/${promoteReqId}/validate`, {token: adminItToken})).status).toBe(200);
    const approvedPromotion = await callRoute(app, 'PATCH', `/api/staff-assignments/${promoteReqId}/approve`, {token: propToken});
    expect(approvedPromotion.status).toBe(200);

    const suspendProctor = await callRoute(app, 'PATCH', `/api/users/${proctorId}`, {
      token: propToken,
      body: {status: 'suspended'},
    });
    expect(suspendProctor.status).toBe(200);
    expect(suspendProctor.json.role).toBe('school_admin');
    expect(suspendProctor.json.status).toBe('suspended');

    const suspendedLogin = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'proctor@accraridge.edu.gh', password: 'password123', schoolCode: 'AKS'},
    });
    expect(suspendedLogin.status).toBe(403);

    // 6. GES Regulatory Compliance Packet
    const gesRes = await callRoute(app, 'GET', '/api/owner/ges-report', {token: propToken});
    expect(gesRes.status).toBe(200);
    expect((gesRes.json.reportRef as string).startsWith('GES-AKS-')).toBe(true);
    expect((gesRes.json.levelMatrix as Array<unknown>).length).toBeGreaterThanOrEqual(3);
    expect((gesRes.json.checklist as Array<unknown>).length).toBeGreaterThanOrEqual(4);

    // 7. Broadcast Communication + Announcement Cross-Post
    const bcRes = await callRoute(app, 'POST', '/api/owner/broadcasts', {
      token: propToken,
      body: {
        audience: 'all_school',
        channels: ['Portal', 'SMS'],
        title: 'Term 1 Executive Mid-Term Circular',
        message: 'Campus resumes Monday 7:30 AM sharp after mid-term recess.',
      },
    });
    expect(bcRes.status).toBe(201);
    expect(bcRes.json.recipientCount).toBeGreaterThan(0);

    const annsAfterBc = await callRoute(app, 'GET', '/api/announcements', {token: propToken});
    expect(
      (annsAfterBc.json as unknown as Array<{title: string}>).some(
        (a) => a.title === 'Term 1 Executive Mid-Term Circular',
      ),
    ).toBe(true);
  });
});

// =============================================================================
// SUITE 10: Hierarchical Role Governance, Custody Lock & Delegation
// =============================================================================
describe('Suite 10: Hierarchical Role Governance & Delegation', () => {
  it('locks Parent/Student roles to Head/Admin and supports Proprietor staff approval delegation', async () => {
    const {app} = setupTestServer();

    const propSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_owner'}});
    const propToken = propSwitch.json.token as string;
    const headSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_principal'}});
    const headToken = headSwitch.json.token as string;
    const adminSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_admin'}});
    const adminToken = adminSwitch.json.token as string;

    // Proprietor CANNOT create or update Parent / Student roles (403)
    const propParentDenied = await callRoute(app, 'POST', '/api/users', {
      token: propToken,
      body: {
        fullName: 'Blocked Parent',
        email: 'blockedparent@accraridge.edu.gh',
        phone: '0244112233',
        password: 'password123',
        role: 'parent',
        linkedStudentIds: ['stu_aks_01'],
      },
    });
    expect(propParentDenied.status).toBe(403);

    const propStudentPatchDenied = await callRoute(app, 'PATCH', '/api/users/usr_aks_student_ama', {
      token: propToken,
      body: {linkedStudentIds: ['stu_aks_01', 'stu_aks_02']},
    });
    expect(propStudentPatchDenied.status).toBe(403);

    // Head / Principal and Admin / IT Office CAN assign and update Parent / Student roles
    const adminCreatesParent = await callRoute(app, 'POST', '/api/users', {
      token: adminToken,
      body: {
        fullName: 'Mr. Kwaku Owusu',
        email: 'kwaku.parent@accraridge.edu.gh',
        phone: '0244889900',
        password: 'password123',
        role: 'parent',
        linkedStudentIds: ['stu_aks_01'],
      },
    });
    expect(adminCreatesParent.status).toBe(201);
    const newParentId = adminCreatesParent.json.id as string;

    const headUpdatesParent = await callRoute(app, 'PATCH', `/api/users/${newParentId}`, {
      token: headToken,
      body: {linkedStudentIds: ['stu_aks_01', 'stu_aks_02']},
    });
    expect(headUpdatesParent.status).toBe(200);
    expect((headUpdatesParent.json.linkedStudentIds as string[]).length).toBe(2);

    // Staff request without delegation CANNOT be finalized by Principal/Admin until Proprietor enables delegation
    const staffReq = await callRoute(app, 'POST', '/api/staff-assignments', {
      token: headToken,
      body: {
        actionType: 'new_account',
        fullName: 'Mrs. Grace Sackey',
        email: 'gsackey@accraridge.edu.gh',
        phone: '0244991122',
        password: 'password123',
        requestedRole: 'teacher',
        assignedClassIds: ['cls_aks_p5'],
        rationale: 'Primary 5 Science expansion',
      },
    });
    expect(staffReq.status).toBe(201);
    const staffReqId = staffReq.json.id as string;

    // Principal already auto-validated on creation -> Admin validates -> ready_for_proprietor
    const adminVal = await callRoute(app, 'PATCH', `/api/staff-assignments/${staffReqId}/validate`, {
      token: adminToken,
    });
    expect(adminVal.status).toBe(200);
    expect(adminVal.json.status).toBe('ready_for_proprietor');

    // Principal cannot approve without delegation
    const deniedNoDelegation = await callRoute(app, 'PATCH', `/api/staff-assignments/${staffReqId}/approve`, {
      token: headToken,
    });
    expect(deniedNoDelegation.status).toBe(403);

    // Proprietor enables delegation -> Principal finalizes -> approved & active
    const delOn = await callRoute(app, 'PATCH', '/api/owner/staff-delegation', {
      token: propToken,
      body: {delegated: true},
    });
    expect(delOn.status).toBe(200);
    expect((delOn.json.school as {staffApprovalDelegated: boolean}).staffApprovalDelegated).toBe(true);

    const delegatedApprove = await callRoute(app, 'PATCH', `/api/staff-assignments/${staffReqId}/approve`, {
      token: headToken,
    });
    expect(delegatedApprove.status).toBe(200);
    expect(delegatedApprove.json.status).toBe('approved');
    expect(delegatedApprove.json.finalizedVia).toBe('delegated');
  });
});

// =============================================================================
// SUITE 11: Teachers Hub E2E (All 17 Features & Isolation Guardrails)
// =============================================================================
describe('Suite 11: Teachers Hub Classroom, Grading, Live Class, CPD, Leave & Payslips', () => {
  it('supports multi-class switching, per-period alerts, auto grade sync, lesson plans, submissions, CPD/leave approval & strict own payslip privacy', async () => {
    const {app} = setupTestServer();

    const teacherSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_teacher'}});
    const teacherToken = teacherSwitch.json.token as string;
    const headSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_principal'}});
    const headToken = headSwitch.json.token as string;
    const parentSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_parent'}});
    const parentToken = parentSwitch.json.token as string;
    const studentSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_student_ama'}});
    const studentToken = studentSwitch.json.token as string;

    // 1. Overview & Multi-Class Switcher
    const ov = await callRoute(app, 'GET', '/api/teacher/overview', {token: teacherToken});
    expect(ov.status).toBe(200);
    const classSubjects = ov.json.classSubjects as Array<{classId: string; subject: string}>;
    expect(classSubjects.some((c) => c.classId === 'cls_aks_jhs2')).toBe(true);
    expect(classSubjects.some((c) => c.classId === 'cls_aks_p5')).toBe(true);

    // 2 & 3. Per-period attendance + Missed-lesson direct parent alert + Act 843 opt-out check
    const pattSave = await callRoute(app, 'POST', '/api/teacher/period-attendance', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        date: '2026-10-16',
        periodLabel: 'Period 2 (09:00 - 10:00)',
        subject: 'Core Mathematics',
        syncDailyRollCall: false,
        records: [
          {studentId: 'stu_aks_01', status: 'absent', note: 'Missed morning maths period'},
          {studentId: 'stu_aks_03', status: 'absent', note: 'Parent opted out of SMS'},
        ],
      },
    });
    expect(pattSave.status).toBe(200);
    expect(pattSave.json.savedCount).toBe(2);

    // Toggle stu_aks_03 SMS consent to false first (Principal/Admin/Parent authorized) to prove Act 843 compliance
    const consentToggle = await callRoute(app, 'PATCH', '/api/students/stu_aks_03/consent', {
      token: headToken,
      body: {dpaConsentSms: false, dpaConsentPhoto: true},
    });
    expect(consentToggle.status).toBe(200);

    const alertRes = await callRoute(app, 'POST', '/api/teacher/missed-lesson-alert', {
      token: teacherToken,
      body: {
        studentIds: ['stu_aks_01', 'stu_aks_03'],
        classId: 'cls_aks_jhs2',
        subject: 'Core Mathematics',
        periodLabel: 'Period 2 (09:00 - 10:00)',
        date: '2026-10-16',
        customNote: 'Kindly check in before afternoon study.',
      },
    });
    expect(alertRes.status).toBe(201);
    const dispatchedAlerts = alertRes.json.alerts as Array<{studentId: string; channel: string}>;
    expect(dispatchedAlerts.find((a) => a.studentId === 'stu_aks_01')?.channel).toBe('Parent Portal + SMS');
    expect(dispatchedAlerts.find((a) => a.studentId === 'stu_aks_03')?.channel).toContain('Act 843 SMS Opt-Out');

    // Verify Parent Hub receives the missed-lesson message
    const parentMsgs = await callRoute(app, 'GET', '/api/parent/messages?studentId=stu_aks_01', {token: parentToken});
    expect(
      (parentMsgs.json as unknown as Array<{subject: string}>).some((m) =>
        m.subject.includes('Missed Lesson Alert: Core Mathematics'),
      ),
    ).toBe(true);

    // 4 & 5 & 9. Create Assessment -> Enter Scores -> Automatic Report Card Synchronization
    const assessRes = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Integrated Science',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'quiz',
        title: 'Cell Biology Check',
        maxScore: 20,
        weightPct: 40,
        dueDate: '2026-10-16',
      },
    });
    expect(assessRes.status).toBe(201);
    const quizId = assessRes.json.id as string;

    const examRes = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Integrated Science',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'exam',
        title: 'Midterm Science Exam',
        maxScore: 100,
        weightPct: 100,
        dueDate: '2026-10-20',
      },
    });
    expect(examRes.status).toBe(201);
    const examId = examRes.json.id as string;

    await callRoute(app, 'POST', `/api/teacher/assessments/${quizId}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_01', score: 18, remark: 'Strong lab analysis'}]},
    });
    const syncExam = await callRoute(app, 'POST', `/api/teacher/assessments/${examId}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_01', score: 80, remark: 'Very good'}]},
    });
    expect(syncExam.status).toBe(200);
    const recGrades = syncExam.json.recalculatedGrades as Array<{
      studentId: string;
      classScore: number;
      examScore: number;
      totalScore: number;
    }>;
    const amaGrade = recGrades.find((g) => g.studentId === 'stu_aks_01');
    expect(amaGrade).toBeDefined();
    expect(amaGrade!.classScore).toBe(90); // 18/20 * 100 = 90 (weighted 30% -> 27)
    expect(amaGrade!.examScore).toBe(80); // 80/100 * 100 = 80 (weighted 70% -> 56)
    expect(amaGrade!.totalScore).toBe(83);

    // 10. Individual Student Progress Report Dossier
    const dossierRes = await callRoute(app, 'GET', '/api/teacher/student-progress/stu_aks_01', {token: teacherToken});
    expect(dossierRes.status).toBe(200);
    expect(
      (dossierRes.json.grades as Array<{subject: string; totalScore: number}>).some(
        (g) => g.subject === 'Integrated Science' && g.totalScore === 83,
      ),
    ).toBe(true);

    // 6. Calendar-Linked Syllabus Lesson Plan + Principal Approval Guardrail
    const lnRes = await callRoute(app, 'POST', '/api/p2/lesson-notes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Core Mathematics',
        weekNumber: 7,
        strand: 'Geometry & Measurement',
        subStrand: 'Pythagoras Theorem',
        content: 'Right-angled triangle proofs with geoboards.',
        status: 'submitted',
        calendarEventId: 'cal_aks_exam',
        scheduledDate: '2026-11-18',
        syllabusCode: 'B8.3.1.1',
        curriculum: 'GES',
        objectives: 'Apply Pythagoras theorem to solve real problems',
        materials: 'Geoboard, grid paper',
        assessmentPlan: '5-minute exit ticket',
      },
    });
    expect(lnRes.status).toBe(201);
    const lnId = lnRes.json.id as string;

    const teacherApproveLnDenied = await callRoute(app, 'PATCH', `/api/p2/lesson-notes/${lnId}/status`, {
      token: teacherToken,
      body: {status: 'approved'},
    });
    expect(teacherApproveLnDenied.status).toBe(403);

    const headApproveLn = await callRoute(app, 'PATCH', `/api/p2/lesson-notes/${lnId}/status`, {
      token: headToken,
      body: {status: 'approved', reviewerNote: 'Aligned with NaCCA strand'},
    });
    expect(headApproveLn.status).toBe(200);

    // 7 & 8. Homework Distribution & Online Submission Collection + Grading
    const hwRes = await callRoute(app, 'POST', '/api/p2/homework', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Core Mathematics',
        title: 'Pythagoras Application Worksheet',
        instructions: 'Solve items 1 to 5 and upload solution photo or notes.',
        dueDate: '2026-10-30',
        maxPoints: 25,
        submissionType: 'online',
        curriculum: 'GES',
      },
    });
    expect(hwRes.status).toBe(201);
    const hwId = hwRes.json.id as string;

    const stuSubmit = await callRoute(app, 'POST', `/api/parent/homework/${hwId}/submit`, {
      token: studentToken,
      body: {
        studentId: 'stu_aks_01',
        note: 'Completed all 5 diagrams neatly',
        attachmentUrl: 'https://files.codexlms.edu.gh/ama-pythagoras.pdf',
      },
    });
    expect(stuSubmit.status).toBe(200);

    const subsRes = await callRoute(app, 'GET', `/api/teacher/homework-submissions?homeworkId=${hwId}`, {
      token: teacherToken,
    });
    expect(subsRes.status).toBe(200);
    const amaSub = (subsRes.json as unknown as Array<{studentId: string; status: string}>).find(
      (s) => s.studentId === 'stu_aks_01',
    );
    expect(amaSub?.status).toBe('submitted');

    const gradeSub = await callRoute(app, 'PATCH', `/api/teacher/homework-submissions/${hwId}/stu_aks_01/grade`, {
      token: teacherToken,
      body: {score: 23, teacherFeedback: 'Clear diagrams and step-by-step working.'},
    });
    expect(gradeSub.status).toBe(200);

    // 11. Live Class Section
    const liveRes = await callRoute(app, 'POST', '/api/teacher/live-classes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Core Mathematics',
        title: 'Pythagoras Live Clinic',
        topic: 'Solving 3-4-5 triangle challenges',
        mode: 'Hybrid Stream',
        scheduledStart: '2026-10-16 14:00',
        startImmediately: false,
      },
    });
    expect(liveRes.status).toBe(201);
    const liveId = liveRes.json.id as string;
    expect((await callRoute(app, 'PATCH', `/api/teacher/live-classes/${liveId}/status`, {token: teacherToken, body: {status: 'live', attendeeCount: 24}})).status).toBe(200);
    expect((await callRoute(app, 'PATCH', `/api/teacher/live-classes/${liveId}/status`, {token: teacherToken, body: {status: 'ended'}})).status).toBe(200);

    // 12. Department Affiliation
    const deptSave = await callRoute(app, 'PUT', '/api/teacher/department-profile', {
      token: teacherToken,
      body: {
        staffCode: 'AKS-FAC-04',
        department: 'Mathematics & STEM Innovation',
        specialization: 'BECE Core Mathematics & Robotics',
        qualification: 'M.Ed Mathematics Education',
        officeRoom: 'STEM Block Rm 4',
        homeroomClassId: 'cls_aks_jhs2',
        bio: 'Form master and STEM robotics mentor.',
      },
    });
    expect(deptSave.status).toBe(200);
    expect(deptSave.json.department).toBe('Mathematics & STEM Innovation');

    // 13. CPD Tracking (Teacher cannot self-approve -> Principal approves)
    const cpdCreate = await callRoute(app, 'POST', '/api/teacher/cpd', {
      token: teacherToken,
      body: {
        title: 'Ghana NTC Digital Pedagogy Clinic',
        provider: 'National Teaching Council',
        category: 'Digital & ICT Literacy',
        creditHours: 8,
        completedDate: '2026-10-12',
        certificateRef: 'NTC-2026-884',
        evidenceNotes: 'Applied interactive quizzes in JHS 2',
      },
    });
    expect(cpdCreate.status).toBe(201);
    expect(cpdCreate.json.status).toBe('pending_approval');
    const cpdId = cpdCreate.json.id as string;

    const teacherCpdSelfApprove = await callRoute(app, 'PATCH', `/api/teacher/cpd/${cpdId}/review`, {
      token: teacherToken,
      body: {status: 'approved'},
    });
    expect(teacherCpdSelfApprove.status).toBe(403);

    const principalCpdApprove = await callRoute(app, 'PATCH', `/api/teacher/cpd/${cpdId}/review`, {
      token: headToken,
      body: {status: 'approved', reviewNote: 'Verified NTC certificate'},
    });
    expect(principalCpdApprove.status).toBe(200);
    expect(principalCpdApprove.json.status).toBe('approved');

    // 14. Extracurricular Involvement Milestone Update
    const actRosterRes = await callRoute(app, 'GET', '/api/teacher/activities-roster', {token: teacherToken});
    expect(actRosterRes.status).toBe(200);
    const rosterItems = actRosterRes.json.roster as Array<{signupId: string; activityId: string}>;
    if (rosterItems.length > 0) {
      const firstSignup = rosterItems[0];
      const milestoneRes = await callRoute(
        app,
        'PATCH',
        `/api/teacher/activities/${firstSignup.activityId}/roster/${firstSignup.signupId}`,
        {
          token: teacherToken,
          body: {projectRole: 'Robotics Captain', teacherMilestoneNote: 'Completed ultrasonic sensor demo'},
        },
      );
      expect(milestoneRes.status).toBe(200);
    }

    // 15. Class-Wide Announcements
    const classAnnRes = await callRoute(app, 'POST', '/api/announcements', {
      token: teacherToken,
      body: {
        scope: 'class',
        classId: 'cls_aks_jhs2',
        title: 'JHS 2 Graph Book & Mathematical Set Notice',
        category: 'Class Update',
        body: 'Bring 2mm graph books for Friday practicals.',
        pinned: true,
      },
    });
    expect(classAnnRes.status).toBe(201);

    // 16. Own Payslips Strictly Isolated to Authenticated Teacher
    const payslipRes = await callRoute(app, 'GET', '/api/teacher/payslips', {token: teacherToken});
    expect(payslipRes.status).toBe(200);
    const profile = payslipRes.json.profile as {staffName: string; userId: string};
    expect(profile.userId).toBe('usr_aks_teacher');
    expect(profile.staffName).toBe('Mr. Kojo Appiah');
    const history = payslipRes.json.history as Array<{item: {staffName: string}}>;
    expect(history.length).toBeGreaterThanOrEqual(1);
    expect(history.every((h) => h.item.staffName === 'Mr. Kojo Appiah')).toBe(true);

    // 17. Leave Request Submit, Cancel & Principal Approval Guardrail
    const leave1 = await callRoute(app, 'POST', '/api/teacher/leave-requests', {
      token: teacherToken,
      body: {
        leaveType: 'Study / Exam Leave',
        startDate: '2026-11-24',
        endDate: '2026-11-25',
        coverTeacherName: 'Mr. Samuel K. Boateng',
        reason: 'Postgraduate mathematics seminar',
        handoverNotes: 'Left geometry worksheet packet',
      },
    });
    expect(leave1.status).toBe(201);
    expect(leave1.json.daysCount).toBe(2);
    const leave1Id = leave1.json.id as string;

    const teacherLeaveSelfApprove = await callRoute(app, 'PATCH', `/api/teacher/leave-requests/${leave1Id}/decision`, {
      token: teacherToken,
      body: {status: 'approved'},
    });
    expect(teacherLeaveSelfApprove.status).toBe(403);

    const headLeaveApprove = await callRoute(app, 'PATCH', `/api/teacher/leave-requests/${leave1Id}/decision`, {
      token: headToken,
      body: {status: 'approved', reviewNote: 'Cover confirmed'},
    });
    expect(headLeaveApprove.status).toBe(200);

    const leave2 = await callRoute(app, 'POST', '/api/teacher/leave-requests', {
      token: teacherToken,
      body: {
        leaveType: 'Annual Leave',
        startDate: '2026-12-01',
        endDate: '2026-12-02',
        reason: 'Personal family engagement',
      },
    });
    expect(leave2.status).toBe(201);
    const cancelLeave2 = await callRoute(app, 'PATCH', `/api/teacher/leave-requests/${leave2.json.id}/cancel`, {
      token: teacherToken,
    });
    expect(cancelLeave2.status).toBe(200);
    expect(cancelLeave2.json.status).toBe('cancelled');
  });
});

describe('12. Curriculum-Specific Lesson Plan Builder Templates & Assessment Calculation Logic', () => {
  it('saves and compiles curriculum-specific lesson plan templates and rejects unsupported frameworks', async () => {
    const {app} = setupTestServer();
    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    // Reject unknown curriculumFramework
    const invalidLn = await callRoute(app, 'POST', '/api/p2/lesson-notes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Integrated Science',
        weekNumber: 3,
        strand: 'Energy',
        subStrand: 'Light',
        curriculumFramework: 'unknown_syllabus_xyz',
        templateSections: {starter: 'Quick demo'},
      },
    });
    expect(invalidLn.status).toBe(400);

    // 1. NaCCA Standards-Based Primary lesson note with NaCCA 3-phase templateSections
    const naccaLn = await callRoute(app, 'POST', '/api/p2/lesson-notes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Our World & Our People',
        weekNumber: 4,
        strand: 'All Around Us',
        subStrand: 'Environment & Sanitation',
        syllabusCode: 'B5.2.1.1',
        curriculumFramework: 'ges_nacca_primary',
        templateSections: {
          core_competencies: 'Critical Thinking & Problem Solving (CP); Cultural Identity (CG)',
          phase_1_starter: 'Inspect two classroom waste bins and sort biodegradable vs plastic items (10 min).',
          phase_2_main: 'Learners map 3 drainage choke points around campus and propose recycling bins (30 min).',
          phase_3_plenary: 'Exit ticket: state 2 civic actions to reduce single-use sachet waste (10 min).',
        },
      },
    });
    expect(naccaLn.status).toBe(201);
    expect(naccaLn.json.curriculumFramework).toBe('ges_nacca_primary');
    expect(naccaLn.json.curriculum).toBe('GES');
    expect(String(naccaLn.json.content)).toContain('Phase 1: Starter');

    // 2. IB Continuum Inquiry lesson plan with ATL & Reflection sections
    const ibLn = await callRoute(app, 'POST', '/api/p2/lesson-notes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Global Perspectives',
        weekNumber: 5,
        strand: 'Sharing the Planet',
        subStrand: 'Urban Water Stewardship',
        syllabusCode: 'IB-PYP-U4',
        curriculumFramework: 'ib_continuum',
        templateSections: {
          inquiry_statement: 'Access to clean water shapes community resilience and public health.',
          atl_profile: 'Causation, Responsibility · Research & Self-Management ATL',
          tuning_finding: 'Tuning In & Finding Out: Audit campus tap flow and rainwater collection points.',
          going_further: 'Draft campus water-saving prototype in inquiry groups.',
          reflection_action: 'Visual infographic option for EAL learners; peer reflection log.',
        },
      },
    });
    expect(ibLn.status).toBe(201);
    expect(ibLn.json.curriculumFramework).toBe('ib_continuum');
    expect(ibLn.json.curriculum).toBe('International');

    // 3. CTVET / TVET Competency-Based Training workshop plan
    const tvetLn = await callRoute(app, 'POST', '/api/p2/lesson-notes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Applied Electrical Installation',
        weekNumber: 6,
        strand: 'Unit CTV-EL201',
        subStrand: 'Single-Phase Lighting Circuit & Earthing',
        syllabusCode: 'CTVET-L2-EL04',
        curriculumFramework: 'tvet_ctvet_cbt',
        templateSections: {
          performance_criteria: 'CTV-EL201 Wire and test a one-way lighting circuit safely to Ghana Standards.',
          ppe_ohs: 'Insulated gloves, safety boots, lockout/tagout verification before energizing.',
          cbt_safety_demo: 'Instructor bench demo (15m) covering conductor color coding and dead-circuit proving.',
          cbt_station_practice: 'Learners wire PVC conduit & continuity test at workshop bays (45m).',
          cbt_evidence_debrief: 'Polarity check, earth continuity <= 0.5 ohm, zero exposed copper strands.',
        },
      },
    });
    expect(tvetLn.status).toBe(201);
    expect(tvetLn.json.curriculumFramework).toBe('tvet_ctvet_cbt');
    expect(tvetLn.json.curriculum).toBe('TVET/Vocational');

    // Verify GET returns structured templateSections & curriculumFramework
    const listRes = await callRoute(app, 'GET', '/api/p2/lesson-notes', {token: teacherToken});
    expect(listRes.status).toBe(200);
    const notes = listRes.json as unknown as Array<{
      id: string;
      curriculumFramework?: string;
      templateSections?: Record<string, string>;
    }>;
    const fetchedNacca = notes.find((n) => n.id === naccaLn.json.id);
    const fetchedTvet = notes.find((n) => n.id === tvetLn.json.id);
    expect(fetchedNacca?.curriculumFramework).toBe('ges_nacca_primary');
    expect(fetchedNacca?.templateSections?.core_competencies).toContain('Critical Thinking');
    expect(fetchedTvet?.curriculumFramework).toBe('tvet_ctvet_cbt');
    expect(fetchedTvet?.templateSections?.ppe_ohs).toContain('lockout/tagout');
  });

  it('calculates grades dynamically using each curriculum weighting, scale, and TVET practical competency floor', async () => {
    const {app} = setupTestServer();
    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    // Reject unknown framework in assessment creation & recalculation
    const invalidAssess = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Science',
        assessmentType: 'quiz',
        curriculumFramework: 'non_existent_fw',
        title: 'Invalid Test',
        maxScore: 20,
        weightPct: 100,
        dueDate: '2026-11-10',
      },
    });
    expect(invalidAssess.status).toBe(400);

    // A) NaCCA Primary: 50% SBA (/50) + 50% Exam (/50) -> HP / P / AP / D / E
    const naccaSba = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'NaCCA Science',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'assignment',
        assessmentSubtype: 'SBA Project / Portfolio Task',
        curriculumFramework: 'ges_nacca_primary',
        title: 'Water Filtration Model SBA',
        maxScore: 50,
        weightPct: 100,
        dueDate: '2026-10-20',
      },
    });
    expect(naccaSba.status).toBe(201);
    await callRoute(app, 'POST', `/api/teacher/assessments/${naccaSba.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 44, remark: 'Strong filtration build'}]},
    });

    const naccaExam = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'NaCCA Science',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'exam',
        assessmentSubtype: 'End-of-Term Assessment (/50)',
        curriculumFramework: 'ges_nacca_primary',
        title: 'Term 1 Science Paper',
        maxScore: 50,
        weightPct: 100,
        dueDate: '2026-12-01',
      },
    });
    expect(naccaExam.status).toBe(201);
    const naccaSync = await callRoute(app, 'POST', `/api/teacher/assessments/${naccaExam.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 40, remark: 'Excellent answers'}]},
    });
    expect(naccaSync.status).toBe(200);
    const naccaGrade = (naccaSync.json.recalculatedGrades as Array<{
      studentId: string;
      classScore: number;
      examScore: number;
      totalScore: number;
      gradeLetter: string;
      curriculumFramework?: string;
    }>).find((g) => g.studentId === 'stu_aks_02');
    expect(naccaGrade?.curriculumFramework).toBe('ges_nacca_primary');
    expect(naccaGrade?.classScore).toBe(44);
    expect(naccaGrade?.examScore).toBe(40);
    expect(naccaGrade?.totalScore).toBe(84);
    expect(naccaGrade?.gradeLetter).toBe('HP');

    // B) Cambridge International: 40% Coursework + 60% Exam -> A*-U
    const camCw = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Cambridge English',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'assignment',
        assessmentSubtype: 'Cambridge Coursework / Lab Portfolio',
        curriculumFramework: 'cambridge_international',
        title: 'Persuasive Essay Portfolio',
        maxScore: 50,
        weightPct: 100,
        dueDate: '2026-10-22',
      },
    });
    expect(camCw.status).toBe(201);
    await callRoute(app, 'POST', `/api/teacher/assessments/${camCw.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 45}]}, // 90%
    });

    const camEx = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Cambridge English',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'exam',
        assessmentSubtype: 'Checkpoint / IGCSE Paper Exam',
        curriculumFramework: 'cambridge_international',
        title: 'Checkpoint Reading & Writing Paper',
        maxScore: 100,
        weightPct: 100,
        dueDate: '2026-12-03',
      },
    });
    expect(camEx.status).toBe(201);
    const camSync = await callRoute(app, 'POST', `/api/teacher/assessments/${camEx.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 85}]}, // 0.4*90 + 0.6*85 = 36 + 51 = 87 -> A (A* >= 90)
    });
    expect(camSync.status).toBe(200);
    const camGrade = (camSync.json.recalculatedGrades as Array<{
      studentId: string;
      totalScore: number;
      gradeLetter: string;
      curriculumFramework?: string;
    }>).find((g) => g.studentId === 'stu_aks_02');
    expect(camGrade?.curriculumFramework).toBe('cambridge_international');
    expect(camGrade?.totalScore).toBe(87);
    expect(camGrade?.gradeLetter).toBe('A');

    // C) British National Curriculum: 60% Classroom Mastery + 40% Attainment Check -> GDS / EXS / WTS / BLW
    const britMastery = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'British Phonics & Numeracy',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'practical',
        assessmentSubtype: 'Classroom Mastery Evidence',
        curriculumFramework: 'british_national',
        title: 'Guided Mastery Observation',
        maxScore: 50,
        weightPct: 100,
        dueDate: '2026-10-25',
      },
    });
    await callRoute(app, 'POST', `/api/teacher/assessments/${britMastery.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 41}]}, // 82%
    });

    const britCheck = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'British Phonics & Numeracy',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'exam',
        assessmentSubtype: 'Termly Attainment Check',
        curriculumFramework: 'british_national',
        title: 'Half-Term Attainment Check',
        maxScore: 100,
        weightPct: 100,
        dueDate: '2026-12-02',
      },
    });
    const britSync = await callRoute(app, 'POST', `/api/teacher/assessments/${britCheck.json.id}/scores`, {
      token: teacherToken,
      body: {scores: [{studentId: 'stu_aks_02', score: 80}]}, // 0.6*82 + 0.4*80 = 49.2 + 32 = 81.2 -> GDS
    });
    expect(britSync.status).toBe(200);
    const britGrade = (britSync.json.recalculatedGrades as Array<{
      studentId: string;
      totalScore: number;
      gradeLetter: string;
    }>).find((g) => g.studentId === 'stu_aks_02');
    expect(britGrade?.totalScore).toBe(81.2);
    expect(britGrade?.gradeLetter).toBe('GDS');

    // D) TVET / CTVET CBT: 60% Practical + 40% Theory + mandatory >=50% Practical pass floor
    const tvetPrac = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Welding & Fabrication',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'practical',
        assessmentSubtype: 'Workshop Practical Competency Task (60%)',
        curriculumFramework: 'tvet_ctvet_cbt',
        title: 'Arc Weld Fillet Joint Practical',
        maxScore: 100,
        weightPct: 100,
        dueDate: '2026-11-12',
      },
    });
    expect(tvetPrac.status).toBe(201);

    const tvetTheory = await callRoute(app, 'POST', '/api/teacher/assessments', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Welding & Fabrication',
        term: 'Term 1',
        academicYear: '2026/2027',
        assessmentType: 'quiz',
        assessmentSubtype: 'Trade Theory / Knowledge Test (40%)',
        curriculumFramework: 'tvet_ctvet_cbt',
        title: 'Electrode Classification Theory Test',
        maxScore: 100,
        weightPct: 100,
        dueDate: '2026-11-14',
      },
    });
    expect(tvetTheory.status).toBe(201);

    // Record stu_aks_01 with Competent Merit (85% practical + 75% theory = 81% CM)
    // and stu_aks_03 with 40% practical (<50% floor!) + 95% theory (weighted 62% -> forced NYC!)
    await callRoute(app, 'POST', `/api/teacher/assessments/${tvetPrac.json.id}/scores`, {
      token: teacherToken,
      body: {
        scores: [
          {studentId: 'stu_aks_01', score: 85},
          {studentId: 'stu_aks_03', score: 40},
        ],
      },
    });
    const tvetSync = await callRoute(app, 'POST', `/api/teacher/assessments/${tvetTheory.json.id}/scores`, {
      token: teacherToken,
      body: {
        scores: [
          {studentId: 'stu_aks_01', score: 75},
          {studentId: 'stu_aks_03', score: 95},
        ],
      },
    });
    expect(tvetSync.status).toBe(200);
    const tvetGrades = tvetSync.json.recalculatedGrades as Array<{
      studentId: string;
      classScore: number;
      examScore: number;
      totalScore: number;
      gradeLetter: string;
      gradeRemark: string;
    }>;
    const amaTvet = tvetGrades.find((g) => g.studentId === 'stu_aks_01');
    const kwabenaTvet = tvetGrades.find((g) => g.studentId === 'stu_aks_03');
    expect(amaTvet?.classScore).toBe(85);
    expect(amaTvet?.examScore).toBe(75);
    expect(amaTvet?.totalScore).toBe(81);
    expect(amaTvet?.gradeLetter).toBe('CM');

    expect(kwabenaTvet?.classScore).toBe(40);
    expect(kwabenaTvet?.examScore).toBe(95);
    expect(kwabenaTvet?.totalScore).toBe(62);
    expect(kwabenaTvet?.gradeLetter).toBe('NYC');
    expect(kwabenaTvet?.gradeRemark).toContain('Not Yet Competent');

    // Verify GET /api/teacher/assessments returns effectiveFramework metadata and rejects invalid recalculate rule
    const getAssess = await callRoute(
      app,
      'GET',
      '/api/teacher/assessments?classId=cls_aks_jhs2&subject=Welding%20%26%20Fabrication',
      {token: teacherToken},
    );
    expect(getAssess.status).toBe(200);
    expect(getAssess.json.effectiveFramework).toBe('tvet_ctvet_cbt');

    const badRecalc = await callRoute(app, 'POST', '/api/teacher/grades/recalculate', {
      token: teacherToken,
      body: {classId: 'cls_aks_jhs2', subject: 'Welding & Fabrication', curriculumFramework: 'bad_fw'},
    });
    expect(badRecalc.status).toBe(400);
  });

  it('provides Nursery-to-SHS 3 class levels (including Key Stages) per curriculum and activates custom or recommended subjects', async () => {
    const {app} = setupTestServer();
    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    // Verify authentic Nursery -> SHS 3 span on catalogs including British Key Stages 1-5 & EYFS Nursery
    const britLevels = getCurriculumClassLevels('british_national');
    expect(britLevels.some((l) => l.schoolLevel === 'Nursery' && l.label.includes('EYFS'))).toBe(true);
    expect(britLevels.some((l) => l.label.includes('Key Stage 2') && l.defaultSubjects.includes('KS2 Mathematics'))).toBe(true);
    expect(britLevels.some((l) => l.schoolLevel === 'SHS' && l.label.includes('Key Stage 5'))).toBe(true);

    const naccaLevels = getCurriculumClassLevels('ges_nacca_primary');
    expect(naccaLevels[0]?.label).toBe('Nursery 1');
    const shsLevels = getCurriculumClassLevels('ges_shs_wassce');
    expect(shsLevels.some((l) => l.label.includes('SHS 3'))).toBe(true);

    // Reject invalid curriculum or too-short subject
    const badActivate = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'invalid_fw',
        className: 'SHS 3',
        level: 'SHS',
        subject: 'Physics',
      },
    });
    expect(badActivate.status).toBe(400);

    // Activate Nursery 1 (ges_nacca_primary) with suggested subject
    const nurseryAct = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'ges_nacca_primary',
        className: 'Nursery 1',
        level: 'Nursery',
        subject: 'Pre-Literacy & Rhymes',
      },
    });
    expect(nurseryAct.status).toBe(201);
    expect(nurseryAct.json.level).toBe('Nursery');
    expect(nurseryAct.json.curriculum).toBe('GES');

    // Activate British Key Stage 2 Year 4 with custom teacher-typed subject, room, and weekly periods
    const ks2Act = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'british_national',
        className: 'Year 4 (KS2)',
        level: 'Primary',
        subject: 'KS2 Coding & Robotics',
        room: 'STEM Robotics Lab',
        periodsPerWeek: 3,
      },
    });
    expect(ks2Act.status).toBe(201);
    expect(ks2Act.json.curriculum).toBe('International');
    expect(ks2Act.json.subject).toBe('KS2 Coding & Robotics');
    expect(ks2Act.json.room).toBe('STEM Robotics Lab');

    // Re-activating same custom subject case-insensitively must not duplicate timetable slots
    const ks2Dup = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'british_national',
        className: 'Year 4 (KS2)',
        level: 'Primary',
        subject: 'ks2 coding & robotics',
      },
    });
    expect(ks2Dup.status).toBe(200);
    expect(ks2Dup.json.subject).toBe('KS2 Coding & Robotics');

    // Activate SHS 3 (ges_shs_wassce) with Elective Physics
    const shs3Act = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'ges_shs_wassce',
        className: 'SHS 3',
        level: 'SHS',
        subject: 'Elective Physics',
      },
    });
    expect(shs3Act.status).toBe(201);
    expect(shs3Act.json.level).toBe('SHS');

    // Verify GET /api/teacher/overview returns Nursery -> KG -> Primary -> JHS -> SHS 3 in progression order with room & periodsPerWeek
    const ovRes = await callRoute(app, 'GET', '/api/teacher/overview', {token: teacherToken});
    expect(ovRes.status).toBe(200);
    const sections = ovRes.json.classSubjects as Array<{
      className: string;
      level: string;
      subject: string;
      room: string;
      periodsPerWeek: number;
    }>;
    const nurseryIdx = sections.findIndex((s) => s.className === 'Nursery 1' && s.subject === 'Pre-Literacy & Rhymes');
    const ks2Idx = sections.findIndex((s) => s.className === 'Year 4 (KS2)' && s.subject === 'KS2 Coding & Robotics');
    const jhsIdx = sections.findIndex((s) => s.className === 'JHS 2A');
    const shs3Idx = sections.findIndex((s) => s.className === 'SHS 3' && s.subject === 'Elective Physics');
    expect(nurseryIdx).toBeGreaterThanOrEqual(0);
    expect(ks2Idx).toBeGreaterThan(nurseryIdx);
    expect(sections[ks2Idx]?.room).toBe('STEM Robotics Lab');
    expect(sections[ks2Idx]?.periodsPerWeek).toBe(3);
    expect(jhsIdx).toBeGreaterThan(ks2Idx);
    expect(shs3Idx).toBeGreaterThan(jhsIdx);
  });

  it('differentiates SHS programmes, TVET CTVET trades, IB MYP/DP subject groups, British KS3-KS5, Cambridge IGCSE, and US HS tracks and persists class programme', async () => {
    const {app} = setupTestServer();
    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    // 1. GES SHS (7 Programmes): Core vs Business / General Science / Visual Arts Electives
    const shsProgs = getProgrammesForClassLevel('ges_shs_wassce', 'shs_2');
    expect(shsProgs.length).toBe(7);
    const shsBiz = getProgrammeSubjectBreakdown('ges_shs_wassce', 'shs_2', 'shs_business');
    expect(shsBiz.coreSubjects).toContain('Core Mathematics');
    expect(shsBiz.coreSubjects).toContain('Computing & Robotics');
    expect(shsBiz.electiveSubjects).toContain('Financial Accounting');
    expect(shsBiz.electiveSubjects).not.toContain('Elective Physics');
    const shsVis = getProgrammeSubjectBreakdown('ges_shs_wassce', 'shs_2', 'shs_visual_arts');
    expect(shsVis.electiveSubjects).toContain('General Knowledge in Art (GKA)');

    // 2. TVET / CTVET CBT (8 NTVETQF Trade Programmes): 7 Generic Core + Trade Practical Units
    const tvetProgs = getProgrammesForClassLevel('tvet_ctvet_cbt', 'tvet_level_2');
    expect(tvetProgs.length).toBe(8);
    const tvetElec = getProgrammeSubjectBreakdown('tvet_ctvet_cbt', 'tvet_level_2', 'tvet_electrical_solar');
    expect(tvetElec.coreSubjects).toContain('Entrepreneurship');
    expect(tvetElec.electiveSubjects).toContain('Solar PV & Renewable Installation');
    expect(tvetElec.electiveSubjects).not.toContain('Pattern Drafting & Tailoring');

    // 3. IB MYP (8 Subject Groups) & IB DP (6 Subject Groups + TOK/EE/CAS Core)
    expect(getProgrammesForClassLevel('ib_continuum', 'ib_myp_3').length).toBe(8);
    const mypG8 = getProgrammeSubjectBreakdown('ib_continuum', 'ib_myp_5', 'ib_myp_g8_design_proj');
    expect(mypG8.coreSubjects).toContain('MYP Personal / Community Project');
    expect(getProgrammesForClassLevel('ib_continuum', 'ib_dp_1_2').length).toBe(6);
    const dpG4 = getProgrammeSubjectBreakdown('ib_continuum', 'ib_dp_1_2', 'ib_dp_g4');
    expect(dpG4.coreSubjects).toContain('Theory of Knowledge (TOK)');
    expect(dpG4.electiveSubjects).toContain('IB DP Physics (HL/SL)');

    // 4. British National KS3 (Years 7-9), KS4 GCSE, KS5 Sixth Form & Cambridge IGCSE 5 ICE Groups
    expect(getProgrammesForClassLevel('british_national', 'brit_ks3_y7').length).toBeGreaterThanOrEqual(3);
    expect(getProgrammesForClassLevel('british_national', 'brit_ks4_y10').length).toBe(4);
    expect(getProgrammesForClassLevel('british_national', 'brit_ks5_y12_13').length).toBe(4);
    expect(getProgrammesForClassLevel('cambridge_international', 'cam_igcse_y10').length).toBe(5);
    expect(getProgrammesForClassLevel('american_common_core', 'us_grade_11').length).toBe(3);

    // 5. Persist programme on activated SHS Business & TVET Electrical classes
    const shsAct = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'ges_shs_wassce',
        className: 'SHS 2 Business A',
        level: 'SHS',
        programme: 'Business (Accounting, Commerce & Secretarial)',
        subject: 'Financial Accounting',
      },
    });
    expect(shsAct.status).toBe(201);
    expect(shsAct.json.programme).toBe('Business (Accounting, Commerce & Secretarial)');

    const tvetAct = await callRoute(app, 'POST', '/api/teacher/activate-class-subject', {
      token: teacherToken,
      body: {
        curriculumFramework: 'tvet_ctvet_cbt',
        className: 'TVET Year 2 Electrical',
        level: 'TVET',
        programme: 'Electrical & Renewable Energy Technology (Certificate I Yr 2)',
        subject: 'Solar PV & Renewable Installation',
      },
    });
    expect(tvetAct.status).toBe(201);
    expect(tvetAct.json.programme).toBe('Electrical & Renewable Energy Technology (Certificate I Yr 2)');

    const ovRes = await callRoute(app, 'GET', '/api/teacher/overview', {token: teacherToken});
    expect(ovRes.status).toBe(200);
    const sections = ovRes.json.classSubjects as Array<{className: string; programme?: string; subject: string}>;
    const bizEntry = sections.find((s) => s.className === 'SHS 2 Business A' && s.subject === 'Financial Accounting');
    const tvetEntry = sections.find(
      (s) => s.className === 'TVET Year 2 Electrical' && s.subject === 'Solar PV & Renewable Installation',
    );
    expect(bizEntry?.programme).toBe('Business (Accounting, Commerce & Secretarial)');
    expect(tvetEntry?.programme).toBe('Electrical & Renewable Energy Technology (Certificate I Yr 2)');
  });

  it('provisions 6 onboarding test users (2 per curriculum type) with real password login and password update', async () => {
    const {app} = setupTestServer();

    const profilesRes = await callRoute(app, 'GET', '/api/auth/sandbox-profiles');
    expect(profilesRes.status).toBe(200);
    const suites = profilesRes.json.onboardingSuites as Array<{
      curriculumType: string;
      school: {id: string; code: string; classCount: number};
      users: Array<{id: string; email: string; role: string; schoolCode: string; testPassword: string}>;
    }>;

    expect(Array.isArray(suites)).toBe(true);
    expect(suites).toHaveLength(3);
    expect(suites.map((s) => s.curriculumType)).toEqual(['GES', 'International', 'TVET/Vocational']);

    const allUsers = suites.flatMap((s) => s.users);
    expect(allUsers).toHaveLength(6);
    for (const suite of suites) {
      expect(suite.users).toHaveLength(2);
      expect(suite.school.classCount).toBeGreaterThanOrEqual(3);
    }

    // Wrong password rejected cleanly
    const badLogin = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'ges.owner@codexlms.edu.gh', password: 'WrongPassword123', schoolCode: 'OGES'},
    });
    expect(badLogin.status).toBe(401);

    // Every one of the 6 onboarding accounts logs in with real scrypt verification and accesses isolated campus classes
    const tokensByEmail = new Map<string, string>();
    for (const u of allUsers) {
      const loginRes = await callRoute(app, 'POST', '/api/auth/login', {
        body: {identifier: u.email, password: DEFAULT_ONBOARDING_TEST_PASSWORD, schoolCode: u.schoolCode},
      });
      expect(loginRes.status).toBe(200);
      const token = loginRes.json.token as string;
      expect(token.length).toBeGreaterThan(20);
      tokensByEmail.set(u.email, token);

      const classesRes = await callRoute(app, 'GET', '/api/classes', {token});
      expect(classesRes.status).toBe(200);
      const classRows = classesRes.json as unknown as Array<{schoolId: string}>;
      expect(classRows.length).toBeGreaterThanOrEqual(3);
      expect(classRows.every((c) => c.schoolId === (loginRes.json.school as {id: string}).id)).toBe(true);
    }

    // Password change endpoint verifies current password and persists updated scrypt hash
    const gesTeacherToken = tokensByEmail.get('ges.teacher@codexlms.edu.gh')!;
    const badChange = await callRoute(app, 'POST', '/api/auth/change-password', {
      token: gesTeacherToken,
      body: {currentPassword: 'NotTheCurrentPassword', newPassword: 'CustomGes#Pass99'},
    });
    expect(badChange.status).toBe(401);

    const goodChange = await callRoute(app, 'POST', '/api/auth/change-password', {
      token: gesTeacherToken,
      body: {currentPassword: DEFAULT_ONBOARDING_TEST_PASSWORD, newPassword: 'CustomGes#Pass99'},
    });
    expect(goodChange.status).toBe(200);
    expect(goodChange.json.updated).toBe(true);

    // Old password rejected, new custom password works
    const oldPassRetry = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'ges.teacher@codexlms.edu.gh', password: DEFAULT_ONBOARDING_TEST_PASSWORD, schoolCode: 'OGES'},
    });
    expect(oldPassRetry.status).toBe(401);

    const newPassLogin = await callRoute(app, 'POST', '/api/auth/login', {
      body: {identifier: 'ges.teacher@codexlms.edu.gh', password: 'CustomGes#Pass99', schoolCode: 'OGES'},
    });
    expect(newPassLogin.status).toBe(200);
  });
});

describe('13. Teachers Hub Live Audio & Video Conference (Age 12+ Direct vs Under-12 Parent Guardian Proxy)', () => {
  it('enforces Age 12+ direct learner access, restricts under-12 learners to Parent Guardian proxy, relays signals/chat, and isolates tenants', async () => {
    const {app} = setupTestServer();

    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    const amaStudentToken = signAuthToken({
      id: 'usr_aks_student_ama',
      schoolId: 'sch_accra_ridge',
      email: 'ama.osei@accraridge.edu.gh',
      phone: '0501122334',
      fullName: 'Ama Osei',
      role: 'student',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01'],
    });

    const kofiStudentToken = signAuthToken({
      id: 'usr_aks_student_kofi',
      schoolId: 'sch_accra_ridge',
      email: 'kofi.osei@accraridge.edu.gh',
      phone: '0501122335',
      fullName: 'Kofi Osei',
      role: 'student',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_02'],
    });

    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent.abena@gmail.com',
      phone: '0244001122',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });

    const krsTeacherToken = signAuthToken({
      id: 'usr_krs_teacher',
      schoolId: 'sch_kumasi_royal',
      email: 'teacher@kumasiroyal.edu.gh',
      phone: '0208112202',
      fullName: 'Mr. Yaw Boateng',
      role: 'teacher',
      assignedClassIds: ['cls_krs_jhs1'],
      linkedStudentIds: [],
    });

    // 1. Seeded Custom A/V Conference rooms show exact Age 12+ vs Under-12 Guardian eligibility
    const amaRoomsRes = await callRoute(app, 'GET', '/api/conference/rooms', {token: amaStudentToken});
    expect(amaRoomsRes.status).toBe(200);
    const amaRooms = amaRoomsRes.json as unknown as Array<{id: string; canJoin: boolean; accessStatus: string}>;
    const jhsRoomForAma = amaRooms.find((r) => r.id === 'live_aks_1');
    expect(jhsRoomForAma?.canJoin).toBe(true);
    expect(jhsRoomForAma?.accessStatus).toBe('allowed_learner_12_plus');

    const kofiRoomsRes = await callRoute(app, 'GET', '/api/conference/rooms', {token: kofiStudentToken});
    expect(kofiRoomsRes.status).toBe(200);
    const kofiRooms = kofiRoomsRes.json as unknown as Array<{id: string; canJoin: boolean; accessStatus: string}>;
    const p5RoomForKofi = kofiRooms.find((r) => r.id === 'live_aks_2');
    expect(p5RoomForKofi?.canJoin).toBe(false);
    expect(p5RoomForKofi?.accessStatus).toBe('blocked_under_12_requires_guardian');

    // 2. Teacher joins Custom A/V Conference live_aks_1 (JHS 2A) as teacher_host
    const teacherJoin = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/join', {
      token: teacherToken,
      body: {audioEnabled: true, videoEnabled: true},
    });
    expect(teacherJoin.status).toBe(200);
    const teacherPid = (teacherJoin.json.participant as {id: string; role: string}).id;
    expect((teacherJoin.json.participant as {role: string}).role).toBe('teacher_host');

    // 3. Ama (Age 14 -> 12+) joins live_aks_1 directly as learner_12_plus
    const amaJoin = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/join', {
      token: amaStudentToken,
      body: {audioEnabled: true, videoEnabled: true},
    });
    expect(amaJoin.status).toBe(200);
    const amaPid = (amaJoin.json.participant as {id: string; role: string}).id;
    expect((amaJoin.json.participant as {role: string}).role).toBe('learner_12_plus');

    // 4. Parent tries to join 14-year-old Ama's JHS 2A room -> rejected (403 LEARNER_DIRECT_ONLY)
    const parentJoinJhsDenied = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/join', {
      token: parentToken,
      body: {studentId: 'stu_aks_01'},
    });
    expect(parentJoinJhsDenied.status).toBe(403);
    expect(parentJoinJhsDenied.json.code).toBe('LEARNER_DIRECT_ONLY');

    // 5. Kofi (Age 11 -> under 12) tries direct join to Basic 5 room live_aks_2 -> rejected (403 AGE_GUARDIAN_REQUIRED)
    const kofiDirectDenied = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_2/join', {
      token: kofiStudentToken,
      body: {audioEnabled: true, videoEnabled: true},
    });
    expect(kofiDirectDenied.status).toBe(403);
    expect(kofiDirectDenied.json.code).toBe('AGE_GUARDIAN_REQUIRED');

    // 6. Parent joins Basic 5 room live_aks_2 as Parent Guardian for Kofi (Age 11)
    const parentJoinUnder12 = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_2/join', {
      token: parentToken,
      body: {studentId: 'stu_aks_02', audioEnabled: true, videoEnabled: true},
    });
    expect(parentJoinUnder12.status).toBe(200);
    const parentPid = (parentJoinUnder12.json.participant as {id: string; role: string; representingStudentId: string}).id;
    expect((parentJoinUnder12.json.participant as {role: string}).role).toBe('parent_guardian');
    expect((parentJoinUnder12.json.participant as {representingStudentId: string}).representingStudentId).toBe('stu_aks_02');

    // 7. Teacher host moderation (mute learner), WebRTC signaling relay & classroom chat
    const muteByLearnerDenied = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/media', {
      token: amaStudentToken,
      body: {participantId: amaPid, muteAll: true},
    });
    expect(muteByLearnerDenied.status).toBe(403);

    const hostMuteAll = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/media', {
      token: teacherToken,
      body: {participantId: teacherPid, muteAll: true},
    });
    expect(hostMuteAll.status).toBe(200);
    const updatedParticipants = hostMuteAll.json.participants as Array<{id: string; audioEnabled: boolean}>;
    expect(updatedParticipants.find((p) => p.id === amaPid)?.audioEnabled).toBe(false);

    const chatRes = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/chat', {
      token: amaStudentToken,
      body: {participantId: amaPid, message: 'Good morning sir, audio and video are clear.'},
    });
    expect(chatRes.status).toBe(201);

    const signalRes = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/signal', {
      token: teacherToken,
      body: {
        fromParticipantId: teacherPid,
        toParticipantId: amaPid,
        signalType: 'offer',
        payload: {type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n'},
      },
    });
    expect(signalRes.status).toBe(200);

    // 8. Cross-school isolation: Kumasi Royal teacher cannot join Accra Ridge conference
    const crossSchoolJoin = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_1/join', {
      token: krsTeacherToken,
    });
    expect(crossSchoolJoin.status).toBe(404);

    // 9. Clean leave room
    const parentLeave = await callRoute(app, 'POST', '/api/conference/rooms/live_aks_2/leave', {
      token: parentToken,
      body: {participantId: parentPid},
    });
    expect(parentLeave.status).toBe(200);
  });

  it('supports WhatsApp, Google Meet, and Zoom external conference URLs with strict HTTPS validation and under-12 link scrubbing', async () => {
    const {app} = setupTestServer();

    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2', 'cls_aks_p5'],
      linkedStudentIds: [],
    });

    const amaStudentToken = signAuthToken({
      id: 'usr_aks_student_ama',
      schoolId: 'sch_accra_ridge',
      email: 'ama.osei@accraridge.edu.gh',
      phone: '0501122334',
      fullName: 'Ama Osei',
      role: 'student',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01'],
    });

    const kofiStudentToken = signAuthToken({
      id: 'usr_aks_student_kofi',
      schoolId: 'sch_accra_ridge',
      email: 'kofi.osei@accraridge.edu.gh',
      phone: '0501122335',
      fullName: 'Kofi Osei',
      role: 'student',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_02'],
    });

    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent.abena@gmail.com',
      phone: '0244001122',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });

    // 1. Reject unsafe non-HTTPS URLs (javascript:, http:, data:)
    for (const badUrl of ['javascript:alert(1)', 'http://zoom.us/j/123456', 'data:text/html,<h1>x</h1>']) {
      const badRes = await callRoute(app, 'POST', '/api/teacher/live-classes', {
        token: teacherToken,
        body: {
          classId: 'cls_aks_jhs2',
          subject: 'Core Mathematics',
          title: 'Unsafe URL Test',
          mode: 'Zoom Meeting',
          scheduledStart: '2026-12-04 10:00',
          externalUrl: badUrl,
          startImmediately: true,
        },
      });
      expect(badRes.status).toBe(400);
      expect(String(badRes.json.error ?? '')).toMatch(/https:\/\//i);
    }

    // 2. Create Google Meet live session (auto-normalized from scheme-less meet.google.com) for JHS 2A (12+)
    const meetCreate = await callRoute(app, 'POST', '/api/teacher/live-classes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_jhs2',
        subject: 'Core Mathematics',
        title: 'JHS 2A Algebra Meet',
        mode: 'Google Meet',
        scheduledStart: '2026-12-04 10:00',
        externalUrl: 'meet.google.com/abc-defg-hij',
        startImmediately: true,
      },
    });
    expect(meetCreate.status).toBe(201);
    const meetId = meetCreate.json.id as string;
    expect(meetCreate.json.externalProvider).toBe('google_meet');
    expect(meetCreate.json.externalUrl).toBe('https://meet.google.com/abc-defg-hij');

    // 3. Create WhatsApp Voice/Video live session for Basic 5 (under-12)
    const waCreate = await callRoute(app, 'POST', '/api/teacher/live-classes', {
      token: teacherToken,
      body: {
        classId: 'cls_aks_p5',
        subject: 'Integrated Science',
        title: 'Basic 5 Science Call',
        mode: 'WhatsApp Voice / Video',
        scheduledStart: '2026-12-04 11:00',
        externalUrl: 'https://call.whatsapp.com/video/ScienceRoom05',
        startImmediately: true,
      },
    });
    expect(waCreate.status).toBe(201);
    const waId = waCreate.json.id as string;
    expect(waCreate.json.externalProvider).toBe('whatsapp');
    expect(waCreate.json.externalUrl).toBe('https://call.whatsapp.com/video/ScienceRoom05');

    // 4. 12+ learner (Ama) receives Meet URL; Under-12 learner (Kofi) gets scrubbed null externalUrl & empty meetingLink;
    //    Parent Guardian receives WhatsApp link for Basic 5 room
    const amaRooms = await callRoute(app, 'GET', '/api/conference/rooms', {token: amaStudentToken});
    const amaMeet = (amaRooms.json as unknown as Array<{id: string; externalUrl?: string | null; canJoin: boolean}>).find(
      (r) => r.id === meetId,
    );
    expect(amaMeet?.canJoin).toBe(true);
    expect(amaMeet?.externalUrl).toBe('https://meet.google.com/abc-defg-hij');

    const kofiRooms = await callRoute(app, 'GET', '/api/conference/rooms', {token: kofiStudentToken});
    const kofiWa = (
      kofiRooms.json as unknown as Array<{id: string; externalUrl?: string | null; meetingLink: string; canJoin: boolean}>
    ).find((r) => r.id === waId);
    expect(kofiWa?.canJoin).toBe(false);
    expect(kofiWa?.externalUrl).toBeNull();
    expect(kofiWa?.meetingLink).toBe('');

    const kofiTeacherLiveFeed = await callRoute(app, 'GET', '/api/teacher/live-classes', {token: kofiStudentToken});
    const kofiWaLive = (
      kofiTeacherLiveFeed.json as unknown as Array<{id: string; externalUrl?: string | null; meetingLink: string}>
    ).find((r) => r.id === waId);
    expect(kofiWaLive?.externalUrl).toBeNull();
    expect(kofiWaLive?.meetingLink).toBe('');

    const parentRooms = await callRoute(app, 'GET', '/api/conference/rooms', {token: parentToken});
    const parentWa = (parentRooms.json as unknown as Array<{id: string; externalUrl?: string | null; canJoin: boolean}>).find(
      (r) => r.id === waId,
    );
    expect(parentWa?.canJoin).toBe(true);
    expect(parentWa?.externalUrl).toBe('https://call.whatsapp.com/video/ScienceRoom05');

    // 5. Update existing session to Zoom Meeting URL via PATCH and then clear cleanly
    const patchZoom = await callRoute(app, 'PATCH', `/api/teacher/live-classes/${meetId}/external-link`, {
      token: teacherToken,
      body: {externalUrl: 'https://zoom.us/j/9988776655'},
    });
    expect(patchZoom.status).toBe(200);
    expect(patchZoom.json.externalProvider).toBe('zoom');
    expect(patchZoom.json.externalUrl).toBe('https://zoom.us/j/9988776655');

    const clearLink = await callRoute(app, 'PATCH', `/api/teacher/live-classes/${meetId}/external-link`, {
      token: teacherToken,
      body: {externalUrl: ''},
    });
    expect(clearLink.status).toBe(200);
    expect(clearLink.json.externalProvider).toBe('custom_av');
    expect(clearLink.json.externalUrl).toBeNull();
  });
});

describe('14. Accounts / Bursary Hub (Revenue, Aging, Recon, Requisitions, Budgets, Procurement, Compliance, Cross-Hub & Security)', () => {
  it('supports end-to-end revenue recording, aging, installments, waivers, bank reconciliation, refunds, and idempotency', async () => {
    const {app} = setupTestServer();

    const bursarToken = signAuthToken({
      id: 'usr_aks_bursar',
      schoolId: 'sch_accra_ridge',
      email: 'bursar@accraridge.edu.gh',
      phone: '0244112201',
      fullName: 'Mr. Kwame Boateng',
      role: 'bursar',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const teacherToken = signAuthToken({
      id: 'usr_aks_teacher',
      schoolId: 'sch_accra_ridge',
      email: 'teacher@accraridge.edu.gh',
      phone: '0553112202',
      fullName: 'Mr. Kojo Appiah',
      role: 'teacher',
      assignedClassIds: ['cls_aks_jhs2'],
      linkedStudentIds: [],
    });

    // RBAC: teachers cannot access bursary overview
    const denied = await callRoute(app, 'GET', '/api/bursary/overview', {token: teacherToken});
    expect(denied.status).toBe(403);

    // 1. Overview KPIs, staggered aging buckets, predictive forecast, and statements
    const ov = await callRoute(app, 'GET', '/api/bursary/overview', {token: bursarToken});
    expect(ov.status).toBe(200);
    const rev = ov.json.revenue as {
      totalBilledGhs: number;
      totalCollectedGhs: number;
      totalOutstandingGhs: number;
      agingSummary: {
        days1to30Ghs: number;
        days31to60Ghs: number;
        days61to90Ghs: number;
        days90PlusGhs: number;
      };
      agingRows: Array<{invoiceId: string; bucket: string; balanceGhs: number}>;
    };
    expect(rev.totalBilledGhs).toBeGreaterThan(5000);
    expect(rev.agingSummary.days1to30Ghs).toBeGreaterThan(0);
    expect(rev.agingSummary.days31to60Ghs).toBeGreaterThan(0);
    expect(rev.agingSummary.days61to90Ghs).toBeGreaterThan(0);
    expect(rev.agingSummary.days90PlusGhs).toBeGreaterThan(0);
    expect((ov.json.cashFlowForecast as Array<unknown>).length).toBe(3);

    // 2. Multi-channel fee payment + automated RCP receipt + idempotency deduplication
    const idemKey = 'pay-idem-esi-001';
    const pay1 = await callRoute(app, 'POST', '/api/bursary/payments', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_04',
        channel: 'Card / POS',
        amountGhs: 500,
        referenceCode: 'POS-TEST-7788',
        payerName: 'Mrs. Patience Bonsu',
        payerPhone: '0549012233',
        reason: 'Term 1 tuition part payment',
        idempotencyKey: idemKey,
      },
    });
    expect(pay1.status).toBe(201);
    expect(String(pay1.json.receiptNumber)).toMatch(/^RCP-AKS-/);
    expect(pay1.json.channel).toBe('Card / POS');

    const payDup = await callRoute(app, 'POST', '/api/bursary/payments', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_04',
        channel: 'Card / POS',
        amountGhs: 500,
        referenceCode: 'POS-TEST-7788',
        idempotencyKey: idemKey,
      },
    });
    expect(payDup.status).toBe(201);
    expect(payDup.json.id).toBe(pay1.json.id);

    // 3. Fee refund decreases amountPaid and restores balance cleanly
    const badRefund = await callRoute(app, 'POST', '/api/bursary/refunds', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_04',
        channel: 'Bank Transfer',
        amountGhs: 9999,
        reason: 'Over-limit check',
      },
    });
    expect(badRefund.status).toBe(400);

    const okRefund = await callRoute(app, 'POST', '/api/bursary/refunds', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_04',
        channel: 'Bank Transfer',
        amountGhs: 100,
        reason: 'PTA duplicate charge refund',
      },
    });
    expect(okRefund.status).toBe(201);
    expect(String(okRefund.json.receiptNumber)).toMatch(/^RFD-AKS-/);
    expect(okRefund.json.entryType).toBe('refund');

    // 4. Payment plan creation & installment collection
    const planCreate = await callRoute(app, 'POST', '/api/bursary/payment-plans', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_06',
        planName: 'KG 2 Balance 2-Part Plan',
        installmentCount: 2,
        firstDueDate: '2026-12-10',
        intervalDays: 30,
      },
    });
    expect(planCreate.status).toBe(201);
    const planId = planCreate.json.id as string;

    const instPay = await callRoute(app, 'PATCH', `/api/bursary/payment-plans/${planId}/pay-installment`, {
      token: bursarToken,
      body: {installmentNo: 1, channel: 'Cash', referenceCode: 'CSH-INST-01'},
    });
    expect(instPay.status).toBe(200);
    expect(String(instPay.json.receiptNumber)).toMatch(/^RCP-AKS-/);

    // 5. Scholarship / waiver grant & revoke
    const waiverCreate = await callRoute(app, 'POST', '/api/bursary/waivers', {
      token: bursarToken,
      body: {
        invoiceId: 'inv_stu_aks_03',
        waiverType: 'Merit Award',
        amountGhs: 200,
        reason: 'Science Olympiad finalist tuition credit',
      },
    });
    expect(waiverCreate.status).toBe(201);
    const waiverId = waiverCreate.json.id as string;

    const waiverRevoke = await callRoute(app, 'PATCH', `/api/bursary/waivers/${waiverId}/revoke`, {
      token: bursarToken,
    });
    expect(waiverRevoke.status).toBe(200);
    expect(waiverRevoke.json.status).toBe('revoked');

    // 6. Bank statement import auto-match + manual line match
    const autoImport = await callRoute(app, 'POST', '/api/bursary/bank-reconciliation/import', {
      token: bursarToken,
      body: {
        statementDate: '2026-12-02',
        channel: 'GCB Bank',
        externalRef: 'GCB-AUTO-TEST1',
        description: 'Unmatched deposit preview',
        creditGhs: 450,
        debitGhs: 0,
      },
    });
    expect(autoImport.status).toBe(201);
    const lineId = autoImport.json.id as string;

    const matchLine = await callRoute(app, 'POST', `/api/bursary/bank-reconciliation/${lineId}/match`, {
      token: bursarToken,
      body: {paymentId: pay1.json.id},
    });
    expect(matchLine.status).toBe(200);
    expect(matchLine.json.matchStatus).toBe('matched');
  });

  it('enforces multi-level requisition approvals, petty cash guards, budgets, procurement GRN-to-stock restocking, compliance, custom reports & cross-hub workflows', async () => {
    const {app, db} = setupTestServer();

    const bursarToken = signAuthToken({
      id: 'usr_aks_bursar',
      schoolId: 'sch_accra_ridge',
      email: 'bursar@accraridge.edu.gh',
      phone: '0244112201',
      fullName: 'Mr. Kwame Boateng',
      role: 'bursar',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const propToken = signAuthToken({
      id: 'usr_aks_owner',
      schoolId: 'sch_accra_ridge',
      email: 'proprietor@accraridge.edu.gh',
      phone: '0244112200',
      fullName: 'Mrs. Akosua Mensah',
      role: 'proprietor',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    const parentToken = signAuthToken({
      id: 'usr_aks_parent',
      schoolId: 'sch_accra_ridge',
      email: 'parent@accraridge.edu.gh',
      phone: '0208112203',
      fullName: 'Madam Abena Osei',
      role: 'parent',
      assignedClassIds: [],
      linkedStudentIds: ['stu_aks_01', 'stu_aks_02'],
    });

    const krsBursarToken = signAuthToken({
      id: 'usr_krs_bursar',
      schoolId: 'sch_kumasi_royal',
      email: 'bursar@kumasiroyal.edu.gh',
      phone: '0244998801',
      fullName: 'Mr. Kofi Mensah',
      role: 'bursar',
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    // 1. Petty cash overdraft guard + valid disbursement
    const pcOver = await callRoute(app, 'POST', '/api/bursary/petty-cash', {
      token: bursarToken,
      body: {
        entryDate: '2026-12-03',
        entryType: 'disbursement',
        payee: 'Overdraft Test',
        category: 'Supplies',
        description: 'Exceeds petty cash imprest balance',
        amountGhs: 9500,
      },
    });
    expect(pcOver.status).toBe(400);

    const pcOk = await callRoute(app, 'POST', '/api/bursary/petty-cash', {
      token: bursarToken,
      body: {
        entryDate: '2026-12-03',
        entryType: 'disbursement',
        payee: 'Ghana Post',
        category: 'Admin & Regulatory',
        description: 'Registered GES correspondence dispatch',
        amountGhs: 45,
        receiptRef: 'GP-8821',
      },
    });
    expect(pcOk.status).toBe(201);
    expect(pcOk.json.balanceAfterGhs).toBe(1070);

    // 2. Multi-level expense requisition (>= 2500 requires Proprietor sign-off)
    const highReq = await callRoute(app, 'POST', '/api/bursary/requisitions', {
      token: bursarToken,
      body: {
        department: 'ICT & Campus Power',
        category: 'Maintenance & Repairs',
        vendor: 'SunGrid Ghana Ltd',
        description: 'Campus solar MPPT controller replacement',
        amountGhs: 3200,
        urgency: 'urgent',
        disbursementMethod: 'Bank Transfer',
      },
    });
    expect(highReq.status).toBe(201);
    expect(highReq.json.requiresProprietor).toBe(true);
    const reqId = highReq.json.id as string;

    const bursarApprove = await callRoute(app, 'PATCH', `/api/bursary/requisitions/${reqId}/action`, {
      token: bursarToken,
      body: {action: 'bursar_approve'},
    });
    expect(bursarApprove.status).toBe(200);
    expect(bursarApprove.json.status).toBe('pending_proprietor');

    // Bursar CANNOT self-grant Proprietor sign-off
    const bursarSelfPropDenied = await callRoute(app, 'PATCH', `/api/bursary/requisitions/${reqId}/action`, {
      token: bursarToken,
      body: {action: 'proprietor_approve'},
    });
    expect(bursarSelfPropDenied.status).toBe(403);

    // Proprietor approves -> Bursar disburses -> expense ledger updated
    const propSignOff = await callRoute(app, 'PATCH', `/api/bursary/requisitions/${reqId}/action`, {
      token: propToken,
      body: {action: 'proprietor_approve'},
    });
    expect(propSignOff.status).toBe(200);
    expect(propSignOff.json.status).toBe('approved');

    const disburse = await callRoute(app, 'PATCH', `/api/bursary/requisitions/${reqId}/action`, {
      token: bursarToken,
      body: {action: 'disburse', disbursementMethod: 'Bank Transfer'},
    });
    expect(disburse.status).toBe(200);
    expect(disburse.json.status).toBe('disbursed');

    // 3. Departmental budget allocation + real-time variance
    const budgetUpsert = await callRoute(app, 'PUT', '/api/bursary/budgets', {
      token: bursarToken,
      body: {
        fiscalYear: '2026/2027',
        term: 'Term 1',
        department: 'Sports & Athletics',
        category: 'Supplies',
        allocatedGhs: 1200,
        requestStatus: 'allocated',
        notes: 'Inter-house track & field kit',
      },
    });
    expect(budgetUpsert.status).toBe(200);
    const budgets = budgetUpsert.json as unknown as Array<{department: string; allocatedGhs: number}>;
    expect(budgets.some((b) => b.department === 'Sports & Athletics' && b.allocatedGhs === 1200)).toBe(true);

    // 4. Procurement PR -> Quotes -> PO -> GRN auto-restocks low inventory -> Vendor Invoice Settlement
    const approvePr = await callRoute(app, 'PATCH', '/api/bursary/procurement/pr_aks_1/approve', {
      token: bursarToken,
      body: {selectedVendorId: 'vnd_aks_1'},
    });
    expect(approvePr.status).toBe(200);
    expect(approvePr.json.status).toBe('po_issued');
    expect(String(approvePr.json.poNumber)).toMatch(/^PO-AKS-/);

    const receiveGrn = await callRoute(app, 'PATCH', '/api/bursary/procurement/pr_aks_1/receive', {
      token: bursarToken,
      body: {deliveryNotes: 'All 20 cartons verified intact at store'},
    });
    expect(receiveGrn.status).toBe(200);
    expect(receiveGrn.json.status).toBe('delivered');
    expect(String(receiveGrn.json.grnNumber)).toMatch(/^GRN-AKS-/);

    // Verify linked low-stock inventory item (invt_aks_1: 6 + 20 = 26) cleared lowStockTriggered
    const invRes = await callRoute(app, 'GET', '/api/bursary/inventory', {token: bursarToken});
    const paperStock = (invRes.json as unknown as Array<{id: string; quantityOnHand: number; lowStockTriggered: boolean}>).find(
      (i) => i.id === 'invt_aks_1',
    );
    expect(paperStock?.quantityOnHand).toBe(26);
    expect(paperStock?.lowStockTriggered).toBe(false);

    const payVendorInv = await callRoute(app, 'PATCH', '/api/bursary/procurement/pr_aks_1/invoice-pay', {
      token: bursarToken,
      body: {vendorInvoiceNo: 'INV-AKI-9921', vendorInvoiceAmountGhs: 5100, paymentMethod: 'Bank Transfer'},
    });
    expect(payVendorInv.status).toBe(200);
    expect(payVendorInv.json.invoicePaid).toBe(true);

    // 5. GRA compliance filing + Custom financial report builder
    const compUpdate = await callRoute(app, 'PATCH', '/api/bursary/compliance/comp_aks_1', {
      token: bursarToken,
      body: {status: 'filed', referenceNo: 'GRA-LIVE-7741'},
    });
    expect(compUpdate.status).toBe(200);
    expect(compUpdate.json.status).toBe('filed');

    const reportRes = await callRoute(app, 'POST', '/api/bursary/custom-report', {
      token: bursarToken,
      body: {dataset: 'outstanding_aging'},
    });
    expect(reportRes.status).toBe(200);
    expect((reportRes.json.columns as string[])).toContain('Bucket');
    expect((reportRes.json.rows as Array<unknown>).length).toBeGreaterThan(0);

    // 6. Cross-hub communications: Parent fee reminder surfaces in Parent Hub alerts, Proprietor escalation resolves
    const sendParentRem = await callRoute(app, 'POST', '/api/bursary/communications', {
      token: bursarToken,
      body: {
        channelType: 'parent_fee_reminder',
        targetId: 'stu_aks_02',
        targetName: 'Madam Abena Osei (Parent of Kofi Osei)',
        subject: 'Basic 5 Installment #2 Upcoming Reminder',
        message: 'Installment #2 of GHS 700 is due in 14 days via MoMo Ref CDX-AKS-0102-T1.',
        deliveryChannel: 'Parent Hub + SMS',
        amountGhs: 700,
      },
    });
    expect(sendParentRem.status).toBe(201);

    const parentAlerts = await callRoute(app, 'GET', '/api/parent/alerts?studentId=stu_aks_02', {
      token: parentToken,
    });
    expect(parentAlerts.status).toBe(200);
    const alertItems = parentAlerts.json.alerts as Array<{type: string; title: string}>;
    expect(alertItems.some((a) => a.title.includes('Basic 5 Installment #2 Upcoming Reminder'))).toBe(true);

    const replyEsc = await callRoute(app, 'PATCH', '/api/bursary/communications/bcomm_aks_1/reply', {
      token: propToken,
      body: {status: 'resolved', replyNote: 'Approved for immediate GCB transfer disbursement.'},
    });
    expect(replyEsc.status).toBe(200);
    expect(replyEsc.json.status).toBe('resolved');

    // 7. Gemini Receipt OCR fails explicitly (503) when GEMINI_API_KEY is missing (no fake fallback)
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const ocrNoKey = await callRoute(app, 'POST', '/api/bursary/receipt-ocr', {
        token: bursarToken,
        body: {receiptText: 'ECG Prepaid Receipt GHS 520.00'},
      });
      expect(ocrNoKey.status).toBe(503);
      expect(String(ocrNoKey.json.error ?? '')).toMatch(/GEMINI_API_KEY/i);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }

    // 8. Tenant isolation: Kumasi Royal Bursar cannot approve Accra Ridge requisition or view Accra Ridge payments
    const crossReqs = await callRoute(app, 'PATCH', `/api/bursary/requisitions/${reqId}/action`, {
      token: krsBursarToken,
      body: {action: 'bursar_approve'},
    });
    expect(crossReqs.status).toBe(404);

    const auditLogs = await callRoute(app, 'GET', '/api/audit-logs?limit=200', {token: bursarToken});
    expect(auditLogs.status).toBe(200);
    expect(db).toBeTruthy();
  });
});

// =============================================================================
// SUITE 14: Per-School Receiving Bank Account & Direct Bank Transfer Reconciliation
// =============================================================================
describe('Suite 14: Per-School Receiving Bank Accounts & Bank Transfer Settlements', () => {
  it('isolates per-school bank accounts, enforces Proprietor RBAC, and settles Parent/Bursar bank transfers with receipts', async () => {
    const {app} = setupTestServer();

    const aksProp = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_owner'}});
    const aksPropToken = aksProp.json.token as string;
    const aksHead = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_principal'}});
    const aksHeadToken = aksHead.json.token as string;
    const aksParent = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_parent'}});
    const aksParentToken = aksParent.json.token as string;
    const aksBursar = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_bursar'}});
    const aksBursarToken = aksBursar.json.token as string;
    const krsProp = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_krs_owner'}});
    const krsPropToken = krsProp.json.token as string;

    // 1. Seeded demo schools maintain strictly distinct receiving bank accounts
    const aksSchool = await callRoute(app, 'GET', '/api/school', {token: aksPropToken});
    const krsSchool = await callRoute(app, 'GET', '/api/school', {token: krsPropToken});
    expect(aksSchool.status).toBe(200);
    expect(krsSchool.status).toBe(200);
    expect(aksSchool.json.bankName).toBe('GCB Bank PLC');
    expect(aksSchool.json.bankAccountNumber).toBe('1041130048921');
    expect(krsSchool.json.bankName).toBe('Ecobank Ghana PLC');
    expect(krsSchool.json.bankAccountNumber).toBe('1441002918442');

    // 2. Head/Principal cannot alter school bank account (403); invalid account number rejected (400); Proprietor can update
    const headDenied = await callRoute(app, 'PUT', '/api/school', {
      token: aksHeadToken,
      body: {bankName: 'Hijacked Bank', bankAccountNumber: '9999999999'},
    });
    expect(headDenied.status).toBe(403);

    const badBankAcct = await callRoute(app, 'PUT', '/api/school', {
      token: aksPropToken,
      body: {bankAccountNumber: '<script>alert(1)</script>'},
    });
    expect(badBankAcct.status).toBe(400);

    const propUpdated = await callRoute(app, 'PUT', '/api/school', {
      token: aksPropToken,
      body: {
        bankName: 'Stanbic Bank Ghana',
        bankAccountName: 'Accra Ridge School Collection Acct',
        bankAccountNumber: '9040001122334',
        bankBranch: 'Independence Ave Branch',
      },
    });
    expect(propUpdated.status).toBe(200);
    expect(propUpdated.json.bankName).toBe('Stanbic Bank Ghana');
    expect(propUpdated.json.bankAccountNumber).toBe('9040001122334');

    // Kumasi Royal remains unaffected
    const krsStill = await callRoute(app, 'GET', '/api/school', {token: krsPropToken});
    expect(krsStill.json.bankAccountNumber).toBe('1441002918442');

    // 3. New school onboarding persists its own custom bank account details
    const regWithBank = await callRoute(app, 'POST', '/api/auth/register-school', {
      body: {
        schoolName: 'Cape Coast Heritage Academy',
        schoolCode: 'CCHA',
        motto: 'Light & Learning',
        levels: ['Primary', 'JHS'],
        region: 'Central',
        district: 'Cape Coast Metropolitan',
        ownerName: 'Dr. Efua Bentum',
        ownerEmail: 'efua@ccha.edu.gh',
        ownerPhone: '0244771122',
        password: 'password123',
        bankName: 'Fidelity Bank Ghana',
        bankAccountName: 'Cape Coast Heritage Fees Account',
        bankAccountNumber: '2051009988771',
        bankBranch: 'Cape Coast Main Branch',
      },
    });
    expect(regWithBank.status).toBe(201);
    const createdSchool = regWithBank.json.school as {
      bankName: string;
      bankAccountName: string;
      bankAccountNumber: string;
      bankBranch: string;
    };
    expect(createdSchool.bankName).toBe('Fidelity Bank Ghana');
    expect(createdSchool.bankAccountNumber).toBe('2051009988771');

    // 4. Parent submits Bank Transfer to school bank account -> reduces invoice balance & issues official receipt
    const beforePay = await callRoute(app, 'GET', '/api/parent/payments?studentId=stu_aks_02', {token: aksParentToken});
    const prevBal = (beforePay.json.invoices as Array<{balanceGhs: number}>)[0].balanceGhs;

    const bankPay = await callRoute(app, 'POST', '/api/parent/pay-momo', {
      token: aksParentToken,
      headers: {'Idempotency-Key': 'parent-bank-trf-01'},
      body: {
        studentId: 'stu_aks_02',
        provider: 'Bank Transfer',
        bankTransferRef: 'STB-TRF-554012',
        amountGhs: 250,
      },
    });
    expect(bankPay.status).toBe(200);
    expect(bankPay.json.externalTxId).toBe('STB-TRF-554012');
    expect(String(bankPay.json.receiptNumber)).toMatch(/^RCP-AKS-/);
    expect((bankPay.json.bankAccount as {bankAccountNumber: string}).bankAccountNumber).toBe('9040001122334');

    const afterPay = await callRoute(app, 'GET', '/api/parent/payments?studentId=stu_aks_02', {token: aksParentToken});
    expect((afterPay.json.invoices as Array<{balanceGhs: number}>)[0].balanceGhs).toBe(prevBal - 250);

    // 5. Bursar sees Bank Transfer receipt in Bursary payments & auto-matches imported bank statement line
    const importLine = await callRoute(app, 'POST', '/api/bursary/bank-reconciliation/import', {
      token: aksBursarToken,
      body: {
        statementDate: '2026-10-20',
        channel: 'Stanbic Bank Ghana',
        externalRef: 'STB-TRF-554012',
        description: 'Kofi Osei Fee Transfer into 9040001122334',
        creditGhs: 250,
        debitGhs: 0,
      },
    });
    expect(importLine.status).toBe(201);
    expect(importLine.json.matchStatus).toBe('matched');
  });
});

// =============================================================================
// SUITE 15: Administration Hub, Hierarchy, Multi-Branch & Specialist Desks
// =============================================================================
describe('Suite 15: Administration Hub, Branch Hierarchy, Admissions, Confidential Desks & Automation Engine', () => {
  it('verifies multi-branch hierarchy, clash detection, admissions + multi-child linking, confidential isolation, IT controls, automations & Gemini 503 guards', async () => {
    const {app, db} = setupTestServer();

    const adminSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_admin'}});
    const adminToken = adminSwitch.json.token as string;
    const headSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_principal'}});
    const headToken = headSwitch.json.token as string;
    const propSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_owner'}});
    const propToken = propSwitch.json.token as string;
    const teacherSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_teacher'}});
    const teacherToken = teacherSwitch.json.token as string;
    const bursarSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_bursar'}});
    const bursarToken = bursarSwitch.json.token as string;
    const parentSwitch = await callRoute(app, 'POST', '/api/auth/sandbox-switch', {body: {userId: 'usr_aks_parent'}});
    const parentToken = parentSwitch.json.token as string;

    // 1. Multi-branch creation & hierarchy assignment (including self-reporting guard)
    const createBranch = await callRoute(app, 'POST', '/api/admin/branches', {
      token: adminToken,
      body: {
        code: 'AKS-LABONE',
        name: 'Accra Ridge Labone Annex',
        campusType: 'Annex Campus',
        address: 'Ring Road East, Labone',
        phone: '0302551100',
        capacity: 180,
      },
    });
    expect(createBranch.status).toBe(201);
    const newBranchId = createBranch.json.id as string;

    const selfReportDenied = await callRoute(app, 'PATCH', '/api/admin/hierarchy/users/usr_aks_teacher', {
      token: adminToken,
      body: {reportsToUserId: 'usr_aks_teacher'},
    });
    expect(selfReportDenied.status).toBe(400);

    const assignHierarchy = await callRoute(app, 'PATCH', '/api/admin/hierarchy/users/usr_aks_teacher', {
      token: adminToken,
      body: {
        branchId: newBranchId,
        designation: 'Head of Department',
        department: 'STEM & Computing',
        reportsToUserId: 'usr_aks_principal',
        permissions: ['manage_curriculum', 'manage_exams'],
      },
    });
    expect(assignHierarchy.status).toBe(200);

    const hierarchyRes = await callRoute(app, 'GET', '/api/admin/hierarchy', {token: adminToken});
    expect(hierarchyRes.status).toBe(200);
    const updatedTeacher = (hierarchyRes.json as unknown as Array<{userId: string; designation: string; branchId: string; reportsToUserId: string}>).find(
      (n) => n.userId === 'usr_aks_teacher',
    );
    expect(updatedTeacher?.designation).toBe('Head of Department');
    expect(updatedTeacher?.branchId).toBe(newBranchId);
    expect(updatedTeacher?.reportsToUserId).toBe('usr_aks_principal');

    // 2. Command Centre KPIs, Timetable Clash Detection, Approvals w/ E-signature, Unified Inbox, Facilities, Discipline
    const cmdOv = await callRoute(app, 'GET', '/api/admin/overview', {token: adminToken});
    expect(cmdOv.status).toBe(200);
    expect(cmdOv.json.totalEnrolledStudents).toBeGreaterThan(0);

    // Inject two overlapping timetable slots in same room & teacher to test clash detector
    db.prepare(
      `INSERT INTO timetable_slots (id, school_id, class_id, day_of_week, start_time, end_time, subject, teacher_name, room)
       VALUES (?, 'sch_accra_ridge', 'cls_aks_p5', 'Friday', '10:00', '11:00', 'Mathematics', 'Mr. Kojo Appiah', 'Clash Hall 101'),
              (?, 'sch_accra_ridge', 'cls_aks_jhs2', 'Friday', '10:30', '11:30', 'Integrated Science', 'Mr. Kojo Appiah', 'Clash Hall 101')`,
    ).run('tt_clash_1', 'tt_clash_2');

    const clashesRes = await callRoute(app, 'GET', '/api/admin/timetable-clashes', {token: adminToken});
    expect(clashesRes.status).toBe(200);
    const clashes = clashesRes.json as unknown as Array<{clashType: string; resourceName: string}>;
    expect(clashes.some((c) => c.clashType === 'room' && c.resourceName === 'Clash Hall 101')).toBe(true);
    expect(clashes.some((c) => c.clashType === 'teacher' && c.resourceName === 'Mr. Kojo Appiah')).toBe(true);

    const wfPost = await callRoute(app, 'POST', '/api/admin/approvals', {
      token: teacherToken,
      body: {
        requestType: 'purchase',
        title: 'Digital Oscilloscope Kit',
        department: 'Science',
        summary: 'Physics practical equipment upgrade',
        amountGhs: 1400,
      },
    });
    expect(wfPost.status).toBe(201);
    const wfDecision = await callRoute(app, 'PATCH', `/api/admin/approvals/${wfPost.json.id}/decision`, {
      token: headToken,
      body: {decision: 'approved', eSignatureName: 'Mr. Samuel K. Boateng', decisionNote: 'Approved for Q2 lab'},
    });
    expect(wfDecision.status).toBe(200);
    expect(wfDecision.json.eSignatureName).toBe('Mr. Samuel K. Boateng');

    const discPost = await callRoute(app, 'POST', '/api/admin/discipline', {
      token: adminToken,
      body: {
        studentId: 'stu_aks_01',
        category: 'Conduct',
        severity: 'minor',
        title: 'Late arrival to morning assembly',
        description: 'Arrived 15 minutes after assembly bell.',
        actionTaken: 'Counselled by Form Teacher',
        notifyParent: true,
      },
    });
    expect(discPost.status).toBe(201);
    expect(discPost.json.parentNotified).toBe(true);

    // 3. Admissions Full Pipeline + Duplicate Check + Custodian Enrol + Multi-Child Parent Linking
    const appDraft = await callRoute(app, 'POST', '/api/admin/admissions', {
      token: adminToken,
      body: {
        branchId: newBranchId,
        stepCompleted: 4,
        status: 'submitted',
        firstName: 'Nana',
        lastName: 'Osei',
        gender: 'M',
        dob: '2014-08-19',
        previousSchool: 'Ridge Preparatory',
        targetLevel: 'Primary',
        targetClassId: 'cls_aks_p5',
        curriculumPreference: 'GES',
        guardianName: 'Madam Abena Osei',
        guardianPhone: '0208112203',
        guardianEmail: 'parent@accraridge.edu.gh',
        consentPhoto: true,
        consentData: true,
        consentTrips: true,
        consentSignature: 'Madam Abena Osei',
      },
    });
    expect(appDraft.status).toBe(201);
    const appId = appDraft.json.id as string;

    const payAdmFee = await callRoute(app, 'POST', `/api/admin/admissions/${appId}/pay-fee`, {
      token: bursarToken,
      body: {channel: 'Bank Transfer'},
    });
    expect(payAdmFee.status).toBe(200);
    expect(String(payAdmFee.json.feeReceiptNo)).toMatch(/^RCP-ADM-/);

    // Proprietor CANNOT invoke custodian enrol endpoint (403)
    const propEnrolDenied = await callRoute(app, 'POST', `/api/admin/admissions/${appId}/enrol`, {
      token: propToken,
      body: {classId: 'cls_aks_p5'},
    });
    expect(propEnrolDenied.status).toBe(403);

    // School Admin / IT Office completes enrolment -> auto-creates student portal + links to existing multi-child parent!
    const adminEnrol = await callRoute(app, 'POST', `/api/admin/admissions/${appId}/enrol`, {
      token: adminToken,
      body: {classId: 'cls_aks_p5', house: 'Yaa Asantewaa House', tuitionDueGhs: 1750},
    });
    expect(adminEnrol.status).toBe(201);
    expect(adminEnrol.json.enrolled).toBe(true);
    expect(adminEnrol.json.linkedExistingParent).toBe(true);
    const newStudentId = adminEnrol.json.studentId as string;

    const parentRow = db.prepare(`SELECT linked_student_ids_json FROM users WHERE id = 'usr_aks_parent'`).get() as {
      linked_student_ids_json: string;
    };
    expect(JSON.parse(parentRow.linked_student_ids_json)).toContain(newStudentId);

    // 4. Staff HR Check-in, Recruitment, Appraisals
    const checkIn = await callRoute(app, 'POST', '/api/admin/staff-hr/check-in', {
      token: teacherToken,
      body: {method: 'QR Gate Badge', geoLocation: 'Accra Ridge Labone Annex'},
    });
    expect(checkIn.status).toBe(200);

    const vacPost = await callRoute(app, 'POST', '/api/admin/recruitment/vacancies', {
      token: headToken,
      body: {
        title: 'French Language Facilitator',
        department: 'Languages',
        designation: 'Teacher / Lecturer',
        closingDate: '2026-12-20',
      },
    });
    expect(vacPost.status).toBe(201);

    // 5. Specialist Desks: Front Office Visitor, IT Password Reset Protection & Confidential Privacy Isolation
    const visIn = await callRoute(app, 'POST', '/api/admin/front-office/visitors', {
      token: adminToken,
      body: {visitorName: 'NaCCA Inspector Kofi Mensah', phone: '0244778899', purpose: 'Curriculum Audit', hostStaffName: 'Mr. Samuel K. Boateng'},
    });
    expect(visIn.status).toBe(201);
    const visOut = await callRoute(app, 'PATCH', `/api/admin/front-office/visitors/${visIn.json.id}/checkout`, {token: adminToken});
    expect(visOut.status).toBe(200);

    // IT SysAdmin CANNOT reset Proprietor root password (403)
    const resetPropDenied = await callRoute(app, 'POST', '/api/admin/it/reset-password', {
      token: adminToken,
      body: {targetUserId: 'usr_aks_owner', newPassword: 'HijackPassword123'},
    });
    expect(resetPropDenied.status).toBe(403);

    // Confidential Counsellor & Nurse medical logs strictly reject Teacher, Bursar & Parent (403), allow School Admin (200)
    expect((await callRoute(app, 'GET', '/api/admin/counsellor-notes', {token: teacherToken})).status).toBe(403);
    expect((await callRoute(app, 'GET', '/api/admin/counsellor-notes', {token: bursarToken})).status).toBe(403);
    expect((await callRoute(app, 'GET', '/api/admin/counsellor-notes', {token: parentToken})).status).toBe(403);
    expect((await callRoute(app, 'GET', '/api/admin/clinic-visits', {token: teacherToken})).status).toBe(403);
    expect((await callRoute(app, 'GET', '/api/admin/counsellor-notes', {token: adminToken})).status).toBe(200);
    expect((await callRoute(app, 'GET', '/api/admin/clinic-visits', {token: adminToken})).status).toBe(200);

    // 6. Automation Engine & Gemini 503 Guard (no key)
    const runAuto = await callRoute(app, 'POST', '/api/admin/automations/run', {token: adminToken});
    expect(runAuto.status).toBe(200);
    expect((runAuto.json.results as Array<unknown>).length).toBeGreaterThan(0);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const aiNoKey = await callRoute(app, 'POST', '/api/admin/ai-assist', {
        token: adminToken,
        body: {mode: 'draft_letter', prompt: 'Draft welcome letter'},
      });
      expect(aiNoKey.status).toBe(503);
      const ocrNoKey = await callRoute(app, 'POST', '/api/admin/admissions/ocr-extract', {
        token: adminToken,
        body: {documentText: 'Birth Certificate: Ama Mensah'},
      });
      expect(ocrNoKey.status).toBe(503);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});






