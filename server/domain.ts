import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  AttendanceConflict,
  AttendanceStatus,
  BrandPalette,
  GradeBoundary,
  GradingConfig,
  GradingPreset,
  MomoProvider,
  UserRole,
} from '../shared/types.ts';

export const GRADING_PRESETS: Record<Exclude<GradingPreset, 'custom'>, GradingConfig> = {
  nacca: {
    preset: 'nacca',
    label: 'NaCCA Standards-Based (KG / Primary)',
    classWeight: 50,
    examWeight: 50,
    maxClassScore: 50,
    maxExamScore: 50,
    boundaries: [
      {min: 80, max: 100, grade: 'HP', remark: 'Highly Proficient', pass: true},
      {min: 68, max: 79.9, grade: 'P', remark: 'Proficient', pass: true},
      {min: 54, max: 67.9, grade: 'AP', remark: 'Approaching Proficiency', pass: true},
      {min: 40, max: 53.9, grade: 'D', remark: 'Developing', pass: true},
      {min: 0, max: 39.9, grade: 'E', remark: 'Emerging', pass: false},
    ],
  },
  bece: {
    preset: 'bece',
    label: 'GES BECE 1-9 Stanine (JHS)',
    classWeight: 30,
    examWeight: 70,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 80, max: 100, grade: '1', remark: 'Highest', pass: true},
      {min: 70, max: 79.9, grade: '2', remark: 'Higher', pass: true},
      {min: 60, max: 69.9, grade: '3', remark: 'High', pass: true},
      {min: 55, max: 59.9, grade: '4', remark: 'High Average', pass: true},
      {min: 50, max: 54.9, grade: '5', remark: 'Average', pass: true},
      {min: 45, max: 49.9, grade: '6', remark: 'Low Average', pass: true},
      {min: 40, max: 44.9, grade: '7', remark: 'Low', pass: true},
      {min: 35, max: 39.9, grade: '8', remark: 'Lower', pass: false},
      {min: 0, max: 34.9, grade: '9', remark: 'Lowest', pass: false},
    ],
  },
  wassce: {
    preset: 'wassce',
    label: 'WAEC WASSCE A1-F9 (SHS)',
    classWeight: 30,
    examWeight: 70,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 75, max: 100, grade: 'A1', remark: 'Excellent', pass: true},
      {min: 70, max: 74.9, grade: 'B2', remark: 'Very Good', pass: true},
      {min: 65, max: 69.9, grade: 'B3', remark: 'Good', pass: true},
      {min: 60, max: 64.9, grade: 'C4', remark: 'Credit', pass: true},
      {min: 55, max: 59.9, grade: 'C5', remark: 'Credit', pass: true},
      {min: 50, max: 54.9, grade: 'C6', remark: 'Credit', pass: true},
      {min: 45, max: 49.9, grade: 'D7', remark: 'Pass', pass: true},
      {min: 40, max: 44.9, grade: 'E8', remark: 'Pass', pass: true},
      {min: 0, max: 39.9, grade: 'F9', remark: 'Fail', pass: false},
    ],
  },
  cambridge_igcse: {
    preset: 'cambridge_igcse',
    label: 'Cambridge International (IGCSE / Checkpoint A*-G)',
    classWeight: 40,
    examWeight: 60,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 90, max: 100, grade: 'A*', remark: 'Outstanding', pass: true},
      {min: 80, max: 89.9, grade: 'A', remark: 'Very Good', pass: true},
      {min: 70, max: 79.9, grade: 'B', remark: 'Good', pass: true},
      {min: 60, max: 69.9, grade: 'C', remark: 'Credit Pass', pass: true},
      {min: 50, max: 59.9, grade: 'D', remark: 'Satisfactory', pass: true},
      {min: 40, max: 49.9, grade: 'E', remark: 'Pass', pass: true},
      {min: 30, max: 39.9, grade: 'F', remark: 'Below Standard', pass: false},
      {min: 20, max: 29.9, grade: 'G', remark: 'Weak', pass: false},
      {min: 0, max: 19.9, grade: 'U', remark: 'Ungraded', pass: false},
    ],
  },
  british_eyfs: {
    preset: 'british_eyfs',
    label: 'British National Curriculum (EYFS / Key Stages)',
    classWeight: 60,
    examWeight: 40,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 80, max: 100, grade: 'GDS', remark: 'Working at Greater Depth', pass: true},
      {min: 60, max: 79.9, grade: 'EXS', remark: 'Expected Standard', pass: true},
      {min: 40, max: 59.9, grade: 'WTS', remark: 'Working Towards Standard', pass: true},
      {min: 0, max: 39.9, grade: 'BLW', remark: 'Below Expected Standard', pass: false},
    ],
  },
  ib_myp: {
    preset: 'ib_myp',
    label: 'International Baccalaureate (IB 1-7 Scale)',
    classWeight: 50,
    examWeight: 50,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 88, max: 100, grade: '7', remark: 'Consistent Excellence', pass: true},
      {min: 78, max: 87.9, grade: '6', remark: 'Very High Achievement', pass: true},
      {min: 68, max: 77.9, grade: '5', remark: 'Substantial Achievement', pass: true},
      {min: 55, max: 67.9, grade: '4', remark: 'Adequate Achievement', pass: true},
      {min: 42, max: 54.9, grade: '3', remark: 'Limited Achievement', pass: false},
      {min: 25, max: 41.9, grade: '2', remark: 'Very Limited', pass: false},
      {min: 0, max: 24.9, grade: '1', remark: 'Minimal Evidence', pass: false},
    ],
  },
  american_gpa: {
    preset: 'american_gpa',
    label: 'American / AP Curriculum (4.0 GPA Scale)',
    classWeight: 50,
    examWeight: 50,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 93, max: 100, grade: 'A', remark: '4.0 · Honors Distinction', pass: true},
      {min: 90, max: 92.9, grade: 'A-', remark: '3.7 · High Honors', pass: true},
      {min: 87, max: 89.9, grade: 'B+', remark: '3.3 · Above Average', pass: true},
      {min: 83, max: 86.9, grade: 'B', remark: '3.0 · Proficient', pass: true},
      {min: 80, max: 82.9, grade: 'B-', remark: '2.7 · Satisfactory', pass: true},
      {min: 75, max: 79.9, grade: 'C+', remark: '2.3 · Average', pass: true},
      {min: 70, max: 74.9, grade: 'C', remark: '2.0 · Pass', pass: true},
      {min: 60, max: 69.9, grade: 'D', remark: '1.0 · Marginal Pass', pass: true},
      {min: 0, max: 59.9, grade: 'F', remark: '0.0 · No Credit', pass: false},
    ],
  },
  tvet_cbt: {
    preset: 'tvet_cbt',
    label: 'CTVET / TVET Competency-Based Training (60% Practical + 40% Theory)',
    classWeight: 60,
    examWeight: 40,
    maxClassScore: 100,
    maxExamScore: 100,
    boundaries: [
      {min: 80, max: 100, grade: 'CM', remark: 'Competent with Merit', pass: true},
      {min: 65, max: 79.9, grade: 'C', remark: 'Competent', pass: true},
      {min: 50, max: 64.9, grade: 'DC', remark: 'Developing Competency', pass: true},
      {min: 0, max: 49.9, grade: 'NYC', remark: 'Not Yet Competent', pass: false},
    ],
  },
};

export function computeGradeFromScores(
  classScore: number,
  examScore: number,
  config: GradingConfig,
): {totalScore: number; gradeLetter: string; gradeRemark: string; passed: boolean} {
  const safeClass = Math.max(0, Math.min(config.maxClassScore, Number.isFinite(classScore) ? classScore : 0));
  const safeExam = Math.max(0, Math.min(config.maxExamScore, Number.isFinite(examScore) ? examScore : 0));

  const weightedClass = config.maxClassScore > 0 ? (safeClass / config.maxClassScore) * config.classWeight : 0;
  const weightedExam = config.maxExamScore > 0 ? (safeExam / config.maxExamScore) * config.examWeight : 0;
  const totalScore = Math.round((weightedClass + weightedExam) * 10) / 10;

  const sorted: GradeBoundary[] = [...config.boundaries].sort((a, b) => b.min - a.min);
  for (const b of sorted) {
    if (totalScore >= b.min && totalScore <= b.max + 0.05) {
      return {
        totalScore,
        gradeLetter: b.grade,
        gradeRemark: b.remark,
        passed: b.pass,
      };
    }
  }
  const fallback = sorted[sorted.length - 1] ?? {grade: 'F9', remark: 'Fail', pass: false};
  return {
    totalScore,
    gradeLetter: fallback.grade,
    gradeRemark: fallback.remark,
    passed: fallback.pass,
  };
}

export function generateMomoRef(schoolCode: string, studentCode: string, termLabel: string): string {
  const cleanSchool = schoolCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4) || 'SCH';
  const cleanStudent = studentCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || '0000';
  const termMatch = termLabel.match(/(\d+)/);
  const termSuffix = termMatch ? `T${termMatch[1]}` : 'T1';
  return `CDX-${cleanSchool}-${cleanStudent}-${termSuffix}`;
}

function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const cleaned = hex.replace('#', '');
  const full = cleaned.length === 3 ? cleaned.split('').map((c) => c + c).join('') : cleaned;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return {r: 20, g: 83, b: 45};
  return {r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255};
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function relativeLuminance(hex: string): number {
  const {r, g, b} = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function ensureAccessiblePalette(rawPrimaryHex: string, rawSecondaryHex = '#B45309'): BrandPalette {
  let {r, g, b} = hexToRgb(rawPrimaryHex);
  let primary = rgbToHex(r, g, b);
  let whiteContrast = computeContrastRatio(primary, '#FFFFFF');

  // Darken iteratively until WCAG AA >= 4.5:1 against white text
  let guard = 0;
  while (whiteContrast < 4.5 && guard < 20) {
    r = Math.floor(r * 0.85);
    g = Math.floor(g * 0.85);
    b = Math.floor(b * 0.85);
    primary = rgbToHex(r, g, b);
    whiteContrast = computeContrastRatio(primary, '#FFFFFF');
    guard++;
  }

  const hover = rgbToHex(r * 0.82, g * 0.82, b * 0.82);
  // Subtle < 5% tint for structural highlights
  const surfaceTint = rgbToHex(
    255 - (255 - r) * 0.06,
    255 - (255 - g) * 0.06,
    255 - (255 - b) * 0.06,
  );
  const borderTint = rgbToHex(
    255 - (255 - r) * 0.22,
    255 - (255 - g) * 0.22,
    255 - (255 - b) * 0.22,
  );

  // Ensure secondary accent also has >= 4.5:1 against white/light surface
  let sec = hexToRgb(rawSecondaryHex);
  let secondary = rgbToHex(sec.r, sec.g, sec.b);
  let secGuard = 0;
  while (computeContrastRatio(secondary, '#FFFFFF') < 4.5 && secGuard < 16) {
    sec = {r: Math.floor(sec.r * 0.86), g: Math.floor(sec.g * 0.86), b: Math.floor(sec.b * 0.86)};
    secondary = rgbToHex(sec.r, sec.g, sec.b);
    secGuard++;
  }

  return {
    primary,
    primaryHover: hover,
    primaryText: '#FFFFFF',
    secondary,
    surfaceTint,
    borderTint,
    contrastRatio: whiteContrast,
  };
}

export function appendAuditLog(
  db: Database.Database,
  params: {
    schoolId: string;
    actorId: string;
    actorName: string;
    actorRole: UserRole;
    action: string;
    entityType: string;
    entityId: string;
    details: Record<string, unknown>;
  },
): {id: string; entryHash: string} {
  const lastRow = db
    .prepare('SELECT entry_hash FROM audit_logs WHERE school_id = ? ORDER BY rowid DESC LIMIT 1')
    .get(params.schoolId) as {entry_hash: string} | undefined;
  const prevHash = lastRow?.entry_hash ?? 'GENESIS';
  const id = `aud_${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const detailsJson = JSON.stringify(params.details);
  const payload = `${prevHash}|${params.schoolId}|${params.actorId}|${params.action}|${params.entityType}|${params.entityId}|${detailsJson}|${createdAt}`;
  const entryHash = crypto.createHash('sha256').update(payload).digest('hex');

  db.prepare(
    `INSERT INTO audit_logs (id, school_id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    params.schoolId,
    params.actorId,
    params.actorName,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    detailsJson,
    prevHash,
    entryHash,
    createdAt,
  );

  return {id, entryHash};
}

export function verifyAuditChain(db: Database.Database, schoolId: string): {valid: boolean; checkedCount: number; brokenId: string | null} {
  const rows = db
    .prepare(
      `SELECT id, school_id, actor_id, action, entity_type, entity_id, details_json, prev_hash, entry_hash, created_at
       FROM audit_logs WHERE school_id = ? ORDER BY rowid ASC`,
    )
    .all(schoolId) as Array<{
    id: string;
    school_id: string;
    actor_id: string;
    action: string;
    entity_type: string;
    entity_id: string;
    details_json: string;
    prev_hash: string;
    entry_hash: string;
    created_at: string;
  }>;

  let expectedPrev = 'GENESIS';
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {valid: false, checkedCount: rows.length, brokenId: row.id};
    }
    const payload = `${row.prev_hash}|${row.school_id}|${row.actor_id}|${row.action}|${row.entity_type}|${row.entity_id}|${row.details_json}|${row.created_at}`;
    const recomputed = crypto.createHash('sha256').update(payload).digest('hex');
    if (recomputed !== row.entry_hash) {
      return {valid: false, checkedCount: rows.length, brokenId: row.id};
    }
    expectedPrev = row.entry_hash;
  }

  return {valid: true, checkedCount: rows.length, brokenId: null};
}

export function reconcileMomoPayment(
  db: Database.Database,
  schoolId: string,
  actor: {id: string; name: string; role: UserRole},
  input: {
    provider: MomoProvider;
    externalTxId: string;
    momoRef: string;
    payerPhone: string;
    payerName?: string;
    amountGhs: number;
    notes?: string;
  },
): {
  duplicate: boolean;
  transactionId: string;
  matchStatus: string;
  invoiceStatus: string | null;
  balanceGhs: number | null;
  receiptNumber?: string | null;
} {
  const runTx = db.transaction(() => {
    const existing = db
      .prepare('SELECT id, match_status, matched_invoice_id FROM momo_transactions WHERE school_id = ? AND external_tx_id = ?')
      .get(schoolId, input.externalTxId) as {id: string; match_status: string; matched_invoice_id: string | null} | undefined;

    if (existing) {
      const inv = existing.matched_invoice_id
        ? (db.prepare('SELECT status, balance_ghs FROM fee_invoices WHERE id = ? AND school_id = ?').get(existing.matched_invoice_id, schoolId) as
            | {status: string; balance_ghs: number}
            | undefined)
        : undefined;
      return {
        duplicate: true,
        transactionId: existing.id,
        matchStatus: existing.match_status,
        invoiceStatus: inv?.status ?? null,
        balanceGhs: inv?.balance_ghs ?? null,
      };
    }

    const normalizedRef = input.momoRef.trim().toUpperCase();
    const invoice = db
      .prepare('SELECT * FROM fee_invoices WHERE school_id = ? AND UPPER(momo_ref) = ?')
      .get(schoolId, normalizedRef) as
      | {
          id: string;
          student_id: string;
          amount_due_ghs: number;
          amount_paid_ghs: number;
          balance_ghs: number;
          status: string;
        }
      | undefined;

    const txId = `momo_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    if (!invoice) {
      db.prepare(
        `INSERT INTO momo_transactions (id, school_id, provider, external_tx_id, momo_ref, payer_phone, amount_ghs, matched_student_id, matched_invoice_id, match_status, notes, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'unmatched_suspense', ?, ?)`,
      ).run(
        txId,
        schoolId,
        input.provider,
        input.externalTxId,
        normalizedRef,
        input.payerPhone,
        input.amountGhs,
        input.notes ?? 'Reference not matched to an active invoice; placed in suspense.',
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'momo.suspense_recorded',
        entityType: 'momo_transaction',
        entityId: txId,
        details: {provider: input.provider, externalTxId: input.externalTxId, momoRef: normalizedRef, amountGhs: input.amountGhs},
      });

      return {
        duplicate: false,
        transactionId: txId,
        matchStatus: 'unmatched_suspense',
        invoiceStatus: null,
        balanceGhs: null,
      };
    }

    const newPaid = Math.round((invoice.amount_paid_ghs + input.amountGhs) * 100) / 100;
    const newBalance = Math.round((invoice.amount_due_ghs - newPaid) * 100) / 100;
    let invoiceStatus: 'unpaid' | 'partial' | 'paid' | 'overpaid' = 'paid';
    let matchStatus: 'auto_matched' | 'partial' | 'overpaid' = 'auto_matched';

    if (newBalance > 0) {
      invoiceStatus = 'partial';
      matchStatus = 'partial';
    } else if (newBalance < 0) {
      invoiceStatus = 'overpaid';
      matchStatus = 'overpaid';
    }

    db.prepare(
      `UPDATE fee_invoices SET amount_paid_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
    ).run(newPaid, newBalance, invoiceStatus, now, invoice.id, schoolId);

    db.prepare(
      `INSERT INTO momo_transactions (id, school_id, provider, external_tx_id, momo_ref, payer_phone, amount_ghs, matched_student_id, matched_invoice_id, match_status, notes, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      txId,
      schoolId,
      input.provider,
      input.externalTxId,
      normalizedRef,
      input.payerPhone,
      input.amountGhs,
      invoice.student_id,
      invoice.id,
      matchStatus,
      input.notes ?? `Auto-reconciled via ${input.provider}`,
      now,
    );

    let receiptNumber: string | null = null;
    if (input.provider === 'Bank Transfer') {
      const sch = db.prepare('SELECT code, bank_name, bank_account_number FROM schools WHERE id = ?').get(schoolId) as
        | {code: string; bank_name: string; bank_account_number: string}
        | undefined;
      const countRow = db
        .prepare('SELECT COUNT(*) as c FROM fee_payments WHERE school_id = ?')
        .get(schoolId) as {c: number};
      const seq = 1001 + Number(countRow?.c ?? 0);
      const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
      receiptNumber = `RCP-${sch?.code ?? 'SCH'}-${seq}-${suffix}`;
      const payId = `fpay_${crypto.randomUUID().slice(0, 8)}`;
      const bankNote =
        input.notes ??
        (sch?.bank_account_number
          ? `Direct Bank Transfer to ${sch.bank_name} (${sch.bank_account_number})`
          : 'Direct School Bank Transfer');
      db.prepare(
        `INSERT INTO fee_payments (
           id, school_id, invoice_id, student_id, channel, reference_code, receipt_number,
           amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at
         ) VALUES (?, ?, ?, ?, 'Bank Transfer', ?, ?, ?, 'payment', ?, ?, ?, 0, ?, ?)`,
      ).run(
        payId,
        schoolId,
        invoice.id,
        invoice.student_id,
        input.externalTxId,
        receiptNumber,
        Number(input.amountGhs.toFixed(2)),
        bankNote,
        (input.payerName || actor.name).trim(),
        input.payerPhone,
        actor.name,
        now,
      );
    }

    appendAuditLog(db, {
      schoolId,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action: input.provider === 'Bank Transfer' ? 'bank.fee_reconciled' : 'momo.reconciled',
      entityType: 'fee_invoice',
      entityId: invoice.id,
      details: {
        transactionId: txId,
        provider: input.provider,
        externalTxId: input.externalTxId,
        amountGhs: input.amountGhs,
        newPaid,
        newBalance,
        invoiceStatus,
        ...(receiptNumber ? {receiptNumber} : {}),
      },
    });

    return {
      duplicate: false,
      transactionId: txId,
      matchStatus,
      invoiceStatus,
      balanceGhs: newBalance,
      receiptNumber,
    };
  });

  return runTx();
}

export function syncAttendanceBatch(
  db: Database.Database,
  schoolId: string,
  actor: {id: string; name: string; role: UserRole},
  records: Array<{
    studentId: string;
    classId: string;
    date: string;
    status: AttendanceStatus;
    note?: string;
    expectedVersion?: number;
    clientUpdatedAt?: string;
    forceOverwrite?: boolean;
  }>,
): {applied: number; conflicts: AttendanceConflict[]} {
  const runSync = db.transaction(() => {
    let applied = 0;
    const conflicts: AttendanceConflict[] = [];
    const now = new Date().toISOString();

    for (const item of records) {
      const student = db
        .prepare('SELECT id FROM students WHERE id = ? AND school_id = ?')
        .get(item.studentId, schoolId) as {id: string} | undefined;
      if (!student) continue;

      const existing = db
        .prepare('SELECT id, status, version, updated_at FROM attendance WHERE school_id = ? AND student_id = ? AND date = ?')
        .get(schoolId, item.studentId, item.date) as
        | {id: string; status: AttendanceStatus; version: number; updated_at: string}
        | undefined;

      if (!existing) {
        const id = `att_${crypto.randomUUID().slice(0, 12)}`;
        db.prepare(
          `INSERT INTO attendance (id, school_id, student_id, class_id, date, status, note, recorded_by, version, client_updated_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        ).run(id, schoolId, item.studentId, item.classId, item.date, item.status, item.note ?? '', actor.name, item.clientUpdatedAt ?? now, now);
        applied++;
      } else {
        const expected = item.expectedVersion ?? existing.version;
        if (!item.forceOverwrite && existing.version > expected && existing.status !== item.status) {
          conflicts.push({
            studentId: item.studentId,
            date: item.date,
            expectedVersion: expected,
            serverVersion: existing.version,
            serverStatus: existing.status,
            clientStatus: item.status,
            serverUpdatedAt: existing.updated_at,
          });
          continue;
        }
        const nextVersion = existing.version + 1;
        db.prepare(
          `UPDATE attendance SET status = ?, note = ?, recorded_by = ?, version = ?, client_updated_at = ?, updated_at = ?
           WHERE id = ? AND school_id = ?`,
        ).run(item.status, item.note ?? '', actor.name, nextVersion, item.clientUpdatedAt ?? now, now, existing.id, schoolId);
        applied++;
      }
    }

    if (applied > 0) {
      appendAuditLog(db, {
        schoolId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'attendance.batch_synced',
        entityType: 'attendance',
        entityId: records[0]?.classId ?? 'batch',
        details: {applied, conflictCount: conflicts.length, date: records[0]?.date ?? ''},
      });
    }

    return {applied, conflicts};
  });

  return runSync();
}

export function processNextBackgroundJob(db: Database.Database): boolean {
  const job = db
    .prepare(`SELECT * FROM background_jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1`)
    .get() as
    | {
        id: string;
        school_id: string;
        job_type: string;
        payload_json: string;
        attempts: number;
      }
    | undefined;

  if (!job) return false;

  db.prepare(`UPDATE background_jobs SET status = 'processing', attempts = attempts + 1 WHERE id = ?`).run(job.id);
  const now = new Date().toISOString();

  try {
    const payload = JSON.parse(job.payload_json) as Record<string, unknown>;
    if (job.job_type === 'weekly_digest_sms') {
      const reportIds = Array.isArray(payload.reportIds) ? (payload.reportIds as string[]) : [];
      let delivered = 0;
      for (const rid of reportIds) {
        const res = db
          .prepare(`UPDATE weekly_reports SET delivery_status = 'delivered', sent_at = ? WHERE id = ? AND school_id = ?`)
          .run(now, rid, job.school_id);
        delivered += res.changes;
      }
      db.prepare(`UPDATE background_jobs SET status = 'completed', result_summary = ?, completed_at = ? WHERE id = ?`).run(
        `Delivered ${delivered} parent weekly digests`,
        now,
        job.id,
      );
    } else if (job.job_type === 'pdf_report_batch') {
      const count = Number(payload.studentCount ?? 0);
      db.prepare(`UPDATE background_jobs SET status = 'completed', result_summary = ?, completed_at = ? WHERE id = ?`).run(
        `Prepared ${count} terminal report cards for PDF export`,
        now,
        job.id,
      );
    } else {
      db.prepare(`UPDATE background_jobs SET status = 'completed', result_summary = 'Completed job', completed_at = ? WHERE id = ?`).run(
        now,
        job.id,
      );
    }
  } catch (err) {
    db.prepare(`UPDATE background_jobs SET status = 'failed', result_summary = ? WHERE id = ?`).run(
      err instanceof Error ? err.message : 'Job failed',
      job.id,
    );
  }

  return true;
}
