import {jsPDF} from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AdminCommandOverview,
  AdmissionApplication,
  ClassCurriculum,
  FeePaymentRecord,
  GesCompliancePacket,
  PayrollRun,
  PayrollRunItem,
  ProcurementRequisition,
  ProcurementVendor,
  School,
  SchoolBranch,
  StudentRestriction,
} from '../../shared/types';

export interface ReportCardPayload {
  school: School;
  student: {
    id: string;
    studentCode: string;
    momoRef: string;
    firstName: string;
    lastName: string;
    className: string;
    level: string;
    curriculum?: ClassCurriculum;
    house: string;
    guardianName: string;
  };
  attendance: {totalDays: number; presentDays: number};
  grades: Array<{
    subject: string;
    classScore: number;
    examScore: number;
    totalScore: number;
    gradeLetter: string;
    gradeRemark: string;
    teacherRemark: string;
  }>;
  averageScore: number;
  feeBalanceGhs: number;
}

async function imageUrlToDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/png') || url.startsWith('data:image/jpeg')) return url;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 160, 160);
        ctx.drawImage(img, 0, 0, 160, 160);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  const n = Number.parseInt(cleaned, 16);
  if (Number.isNaN(n)) return [20, 83, 45];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export async function downloadReportCardPdf(data: ReportCardPayload): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(data.school.palette.primary);

  // Header brand bar
  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 32, 'F');

  const logoData = await imageUrlToDataUrl(data.school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 5, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 6, 20, 20);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(data.school.name.toUpperCase(), 40, 14);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.text(`"${data.school.motto}"`, 40, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `${data.school.district}, ${data.school.region} Region  |  ${data.school.activeTerm} (${data.school.academicYear})`,
    40,
    26,
  );

  // Title + Curriculum badge
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('TERMINAL ACADEMIC REPORT CARD', 14, 43);

  const isIntl = data.student.curriculum === 'International';
  const isTvet = data.student.curriculum === 'TVET/Vocational';
  const badgeFill: [number, number, number] = isTvet
    ? [255, 251, 235]
    : isIntl
      ? [238, 242, 255]
      : [236, 253, 245];
  const badgeBorder: [number, number, number] = isTvet
    ? [252, 211, 77]
    : isIntl
      ? [165, 180, 252]
      : [110, 231, 183];
  const badgeText: [number, number, number] = isTvet
    ? [120, 53, 15]
    : isIntl
      ? [49, 46, 129]
      : [6, 78, 59];
  const badgeLabel = isTvet
    ? 'TVET / VOCATIONAL TRACK'
    : isIntl
      ? 'INTERNATIONAL CURRICULUM'
      : 'GES CURRICULUM';
  doc.setFillColor(...badgeFill);
  doc.setDrawColor(...badgeBorder);
  doc.roundedRect(142, 36.5, 54, 7.5, 1.5, 1.5, 'FD');
  doc.setTextColor(...badgeText);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(badgeLabel, 169, 41.3, {align: 'center'});

  // Student info box
  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 47, 182, 26, 2, 2, 'FD');
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Pupil: ${data.student.firstName} ${data.student.lastName}`, 18, 54);
  doc.text(`Student Code: ${data.student.studentCode}`, 120, 54);
  doc.setFont('helvetica', 'normal');
  doc.text(`Class / Level: ${data.student.className} (${data.student.level})`, 18, 60);
  doc.text(`House: ${data.student.house}`, 120, 60);
  doc.text(`Guardian: ${data.student.guardianName}`, 18, 66);
  doc.text(`MoMo Fee Ref: ${data.student.momoRef}`, 120, 66);

  // Grades table
  autoTable(doc, {
    startY: 79,
    head: [['Subject', `Class (${data.school.gradingConfig.classWeight}%)`, `Exam (${data.school.gradingConfig.examWeight}%)`, 'Total (%)', 'Grade', 'Remark', 'Teacher Note']],
    body: data.grades.map((g) => [
      g.subject,
      g.classScore.toFixed(1),
      g.examScore.toFixed(1),
      g.totalScore.toFixed(1),
      g.gradeLetter,
      g.gradeRemark,
      g.teacherRemark || '-',
    ]),
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8.5, cellPadding: 2.5},
    alternateRowStyles: {fillColor: [248, 250, 252]},
  });

  const finalY = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 150) + 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Term Average: ${data.averageScore.toFixed(1)}%`, 14, finalY);
  doc.text(
    `Attendance: ${data.attendance.presentDays} / ${Math.max(1, data.attendance.totalDays)} days`,
    80,
    finalY,
  );
  doc.text(`Fee Balance: GHS ${data.feeBalanceGhs.toFixed(2)}`, 145, finalY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Grading Scale: ${data.school.gradingConfig.label}`, 14, finalY + 8);

  // Signature lines
  const sigY = finalY + 26;
  doc.line(14, sigY, 74, sigY);
  doc.line(130, sigY, 194, sigY);
  doc.text('Class Teacher Signature', 14, sigY + 5);
  doc.text('Headteacher Signature & Stamp', 130, sigY + 5);

  doc.save(`${data.student.studentCode}_${data.student.lastName}_Report_Card_${data.school.activeTerm.replace(/\s+/g, '')}.pdf`);
}

export interface TranscriptPayload {
  school: School;
  student: {
    firstName: string;
    lastName: string;
    studentCode: string;
    className: string;
    level: string;
    curriculum?: ClassCurriculum;
    house: string;
  };
  verificationCode: string;
  terms: Array<{
    termKey: string;
    averageScore: number;
    subjects: Array<{subject: string; totalScore: number; gradeLetter: string; gradeRemark: string}>;
  }>;
}

export async function downloadTranscriptPdf(data: TranscriptPayload): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(data.school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');
  const logoData = await imageUrlToDataUrl(data.school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 4, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 5, 20, 20);
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(data.school.name.toUpperCase(), 40, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('OFFICIAL CUMULATIVE ACADEMIC TRANSCRIPT', 40, 20);
  doc.setFontSize(8);
  doc.text(`Verification Code: ${data.verificationCode} · ${data.school.district}, ${data.school.region}`, 40, 26);

  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 36, 182, 20, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Learner: ${data.student.firstName} ${data.student.lastName}`, 18, 43);
  doc.text(`Student Code: ${data.student.studentCode}`, 130, 43);
  doc.setFont('helvetica', 'normal');
  doc.text(`Cohort: ${data.student.className} (${data.student.level}) · Track: ${data.student.curriculum ?? 'GES'}`, 18, 50);
  doc.text(`House: ${data.student.house}`, 130, 50);

  let startY = 63;
  for (const term of data.terms) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...primaryRgb);
    doc.text(`${term.termKey}  —  Term Average: ${term.averageScore.toFixed(1)}%`, 14, startY);
    autoTable(doc, {
      startY: startY + 2.5,
      head: [['Subject', 'Score (%)', 'Grade', 'Remark']],
      body: term.subjects.map((s) => [s.subject, s.totalScore.toFixed(1), s.gradeLetter, s.gradeRemark]),
      headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8},
      styles: {fontSize: 8, cellPadding: 2},
      margin: {left: 14, right: 14},
    });
    startY = (((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? startY + 28) + 8);
    if (startY > 250) {
      doc.addPage();
      startY = 20;
    }
  }

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(8);
  doc.text(`Generated digitally via ${data.school.name} Parent Hub · Verifiable Document ID: ${data.verificationCode}`, 14, 285);
  doc.save(`${data.student.studentCode}_${data.student.lastName}_Official_Transcript.pdf`);
}

export interface CertificatePayload {
  school: School;
  student: {
    firstName: string;
    lastName: string;
    studentCode: string;
    className: string;
    level: string;
    curriculum?: ClassCurriculum;
    house: string;
  };
  attendanceRate: number;
  averageScore: number;
  verificationCode: string;
}

export async function downloadCertificatePdf(data: CertificatePayload): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4', orientation: 'landscape'});
  const primaryRgb = hexToRgbTuple(data.school.palette.primary);
  const secondaryRgb = hexToRgbTuple(data.school.palette.secondary);

  doc.setDrawColor(...primaryRgb);
  doc.setLineWidth(2);
  doc.rect(10, 10, 277, 190);
  doc.setDrawColor(...secondaryRgb);
  doc.setLineWidth(0.6);
  doc.rect(14, 14, 269, 182);

  const logoData = await imageUrlToDataUrl(data.school.logoUrl);
  if (logoData) {
    doc.addImage(logoData, 'PNG', 136, 20, 25, 25);
  }

  doc.setTextColor(...primaryRgb);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(data.school.name.toUpperCase(), 148.5, 55, {align: 'center'});

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.text(`"${data.school.motto}" · ${data.school.district}, ${data.school.region}`, 148.5, 62, {align: 'center'});

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('CERTIFICATE OF ENROLLMENT & GOOD STANDING', 148.5, 80, {align: 'center'});

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text('This certifies that', 148.5, 95, {align: 'center'});

  doc.setTextColor(...primaryRgb);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.text(`${data.student.firstName} ${data.student.lastName}`, 148.5, 108, {align: 'center'});

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.text(
    `Student Code ${data.student.studentCode} · ${data.student.className} (${data.student.level}) · ${data.student.curriculum ?? 'GES'} Track · ${data.student.house}`,
    148.5,
    120,
    {align: 'center'},
  );
  doc.text(
    `is an actively enrolled learner in good academic and pastoral standing for ${data.school.activeTerm} (${data.school.academicYear}).`,
    148.5,
    130,
    {align: 'center'},
  );
  doc.text(
    `Recorded Attendance Rate: ${data.attendanceRate}%   |   Current Term Academic Average: ${data.averageScore.toFixed(1)}%`,
    148.5,
    140,
    {align: 'center'},
  );

  doc.setDrawColor(148, 163, 184);
  doc.line(35, 168, 105, 168);
  doc.line(192, 168, 262, 168);
  doc.setFontSize(9.5);
  doc.text('Head / Principal', 70, 174, {align: 'center'});
  doc.text('Proprietor / School Registrar', 227, 174, {align: 'center'});

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Issued ${new Date().toISOString().slice(0, 10)} · Digital Verification Code: ${data.verificationCode}`, 148.5, 188, {align: 'center'});

  doc.save(`${data.student.studentCode}_${data.student.lastName}_Enrollment_Certificate.pdf`);
}

export interface FeeReceiptPayload {
  school: School;
  student: {
    firstName: string;
    lastName: string;
    studentCode: string;
    className: string;
    momoRef: string;
  };
  invoice: {
    term: string;
    academicYear: string;
    amountDueGhs: number;
    amountPaidGhs: number;
    balanceGhs: number;
    status: string;
  };
  transactions: Array<{
    provider: string;
    externalTxId: string;
    payerPhone: string;
    amountGhs: number;
    receivedAt: string;
  }>;
  verificationCode: string;
}

export async function downloadFeeReceiptPdf(data: FeeReceiptPayload): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(data.school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(data.school.name.toUpperCase(), 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`OFFICIAL FEE STATEMENT & MOMO RECEIPT · ${data.invoice.term} (${data.invoice.academicYear})`, 14, 20);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Pupil: ${data.student.firstName} ${data.student.lastName} (${data.student.studentCode})`, 14, 40);
  doc.setFont('helvetica', 'normal');
  doc.text(`Class: ${data.student.className}   |   Payment Ref: ${data.student.momoRef}`, 14, 46);
  const bankSummaryLine = data.school.bankAccountNumber
    ? `Bank: ${data.school.bankName} · Acct ${data.school.bankAccountNumber} (${data.school.bankBranch || 'Main'})   |   MoMo: ${data.school.momoMerchantCode}`
    : `MoMo Merchant: ${data.school.momoMerchantCode}   |   Verification ID: ${data.verificationCode}`;
  doc.text(bankSummaryLine, 14, 52);
  doc.text(`Verification ID: ${data.verificationCode}   |   Status: ${data.invoice.status.toUpperCase()}`, 14, 57);

  autoTable(doc, {
    startY: 63,
    head: [['Term Summary', 'Amount (GHS)']],
    body: [
      ['Total Term Billed', data.invoice.amountDueGhs.toFixed(2)],
      ['Total Settled via MoMo / Bursary', data.invoice.amountPaidGhs.toFixed(2)],
      ['Current Outstanding Balance', data.invoice.balanceGhs.toFixed(2)],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 9, cellPadding: 3},
  });

  const nextY = (((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 95) + 10);
  doc.setFont('helvetica', 'bold');
  doc.text('Matched Mobile Money Payment History', 14, nextY);
  autoTable(doc, {
    startY: nextY + 3,
    head: [['Date', 'Network', 'Transaction ID', 'Payer Phone', 'Amount (GHS)']],
    body:
      data.transactions.length > 0
        ? data.transactions.map((t) => [
            t.receivedAt.slice(0, 10),
            t.provider,
            t.externalTxId,
            t.payerPhone,
            t.amountGhs.toFixed(2),
          ])
        : [['-', 'No payments recorded yet', '-', '-', '0.00']],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8.5, cellPadding: 2.5},
  });

  doc.save(`${data.student.studentCode}_${data.student.lastName}_Fee_Receipt.pdf`);
}

export async function downloadGesCompliancePdf(school: School, packet: GesCompliancePacket): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');

  const logoData = await imageUrlToDataUrl(school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 4, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 5, 20, 20);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name.toUpperCase(), 40, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('GES / NaCCA TERMLY COMPLIANCE & EMIS RETURN DOSSIER', 40, 19);
  doc.setFontSize(8);
  doc.text(
    `Ref: ${packet.reportRef}  |  ${packet.school.district}, ${packet.school.region} Region  |  ${packet.school.activeTerm} (${packet.school.academicYear})`,
    40,
    25,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Executive Compliance Metrics', 14, 39);

  autoTable(doc, {
    startY: 42,
    head: [['Indicator', 'Value', 'Benchmark / Notes']],
    body: [
      ['Total Active Enrollment', `${packet.summary.totalActiveLearners} learners`, `${packet.summary.maleLearners} Male · ${packet.summary.femaleLearners} Female`],
      ['Teaching Staff & Ratio', `${packet.summary.teachingStaffCount} teachers`, `Pupil-Teacher Ratio: ${packet.summary.pupilTeacherRatio}`],
      ['Term Attendance Rate', `${packet.summary.termAttendanceRate}%`, 'Daily Morning Roll Call Ledger'],
      ['Academic Mean & Pass Rate', `${packet.summary.schoolAverageScore.toFixed(1)}% avg`, `${packet.summary.overallPassRate}% pass (${packet.school.gradingLabel})`],
      ['Data Protection Act 843 Consent', `${packet.summary.dpaSmsConsentPct}% SMS`, `${packet.summary.dpaPhotoConsentPct}% Photo / Yearbook Consent`],
      ['Audit Hash Chain Integrity', packet.summary.auditChainVerified ? 'VERIFIED' : 'REVIEW', 'Tamper-evident ledger check'],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8.5, cellPadding: 2.5},
  });

  const y2 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 100) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Enrollment & Attainment by School Level', 14, y2);

  autoTable(doc, {
    startY: y2 + 3,
    head: [['School Level', 'Classes', 'Male', 'Female', 'Total Enrolled', 'Mean Score (%)']],
    body: packet.levelMatrix.map((row) => [
      row.level,
      String(row.classesCount),
      String(row.maleCount),
      String(row.femaleCount),
      String(row.totalCount),
      row.avgScore > 0 ? `${row.avgScore.toFixed(1)}%` : '-',
    ]),
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8.5, cellPadding: 2.5},
  });

  const y3 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 150) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Regulatory Checklist (GES / NaCCA / CTVET / Act 843)', 14, y3);

  autoTable(doc, {
    startY: y3 + 3,
    head: [['Compliance Requirement', 'Authority', 'Metric', 'Status']],
    body: packet.checklist.map((c) => [c.item, c.authority, c.metric, c.status]),
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8, cellPadding: 2.5},
  });

  const sigY = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 220) + 18;
  if (sigY < 275) {
    doc.setDrawColor(148, 163, 184);
    doc.line(14, sigY, 78, sigY);
    doc.line(128, sigY, 194, sigY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text('Proprietor / School Director Signature', 14, sigY + 5);
    doc.text('District Education Officer / Stamp', 128, sigY + 5);
  }

  doc.save(`${packet.reportRef}_GES_Compliance_Return.pdf`);
}

export async function downloadPayrollRunPdf(school: School, run: PayrollRun): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4', orientation: 'landscape'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name.toUpperCase(), 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `STATUTORY PAYROLL, SSNIT, PENSION & INSURANCE SCHEDULE · ${run.monthLabel} (${run.payPeriod}) · Status: ${run.status.replace(/_/g, ' ').toUpperCase()}`,
    14,
    19,
  );

  autoTable(doc, {
    startY: 32,
    head: [
      [
        'Staff Member',
        'Role',
        'Base + Allow',
        'SSNIT EE (5.5%)',
        'SSNIT ER (13%)',
        'Tier 3 Pension',
        'GRA PAYE',
        'Insurance',
        'Net Pay (GHS)',
        'Channel',
      ],
    ],
    body: run.items.map((item) => [
      item.staffName,
      item.roleTitle,
      (item.baseSalaryGhs + item.allowancesGhs).toFixed(2),
      item.ssnitEmployeeGhs.toFixed(2),
      item.ssnitEmployerGhs.toFixed(2),
      item.tier3PensionGhs.toFixed(2),
      item.payeTaxGhs.toFixed(2),
      item.insuranceDeductionGhs.toFixed(2),
      item.netSalaryGhs.toFixed(2),
      `${item.paymentChannel}`,
    ]),
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 7.5},
    styles: {fontSize: 7.5, cellPadding: 2},
  });

  const finalY = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 110) + 8;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    `Gross: GHS ${run.totalGrossGhs.toFixed(2)}  |  SSNIT EE (5.5%): GHS ${run.totalSsnitEmployeeGhs.toFixed(2)}  |  SSNIT ER (13%): GHS ${run.totalSsnitEmployerGhs.toFixed(2)}  |  Tier 3: GHS ${run.totalTier3PensionGhs.toFixed(2)}  |  PAYE: GHS ${run.totalPayeTaxGhs.toFixed(2)}  |  Insurance: GHS ${run.totalInsuranceGhs.toFixed(2)}`,
    14,
    finalY,
  );
  doc.text(
    `Total Net Pay: GHS ${run.totalNetGhs.toFixed(2)}   |   Total Employer Cost (Gross + 13% SSNIT): GHS ${run.totalEmployerCostGhs.toFixed(2)}`,
    14,
    finalY + 5.5,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const sigY = finalY + 14;
  doc.text(`1. Computed by Accounts / Bursary: ${run.processedBy} (${run.processedAt.slice(0, 10)})`, 14, sigY);
  doc.text(
    `2a. Validated by Head / Principal: ${run.principalValidatedBy ? `${run.principalValidatedBy} (${run.principalValidatedAt?.slice(0, 10)})` : 'PENDING'}`,
    14,
    sigY + 5,
  );
  doc.text(
    `2b. Validated by Admin & IT Office: ${run.adminItValidatedBy ? `${run.adminItValidatedBy} (${run.adminItValidatedAt?.slice(0, 10)})` : 'PENDING'}`,
    14,
    sigY + 10,
  );
  doc.text(
    `3. Proprietor Fund Release Approval: ${run.proprietorApprovedBy ? `${run.proprietorApprovedBy} (${run.proprietorApprovedAt?.slice(0, 10)})` : 'PENDING DUAL VALIDATION / RELEASE'}`,
    14,
    sigY + 15,
  );

  doc.save(`${school.code}_Statutory_Payroll_${run.payPeriod}.pdf`);
}

export async function downloadTeacherPayslipPdf(params: {
  school: School;
  staffName: string;
  staffEmail: string;
  monthLabel: string;
  payPeriod: string;
  runStatus: string;
  paidAt?: string | null;
  item: PayrollRunItem;
}): Promise<void> {
  const {school, staffName, staffEmail, monthLabel, payPeriod, runStatus, paidAt, item} = params;
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');

  const logoData = await imageUrlToDataUrl(school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 4, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 5, 20, 20);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name.toUpperCase(), 40, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`CONFIDENTIAL STAFF STATUTORY PAYSLIP · ${monthLabel.toUpperCase()} (${payPeriod})`, 40, 19);
  doc.setFontSize(8);
  doc.text(`School Code: ${school.code}  |  Status: ${runStatus.replace(/_/g, ' ').toUpperCase()}${paidAt ? `  |  Disbursed: ${paidAt.slice(0, 10)}` : ''}`, 40, 25);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Employee & Disbursement Details', 14, 39);

  autoTable(doc, {
    startY: 42,
    head: [['Staff Member', 'Designation / Department', 'Email', 'Disbursement Channel']],
    body: [
      [
        staffName || item.staffName,
        `${item.roleTitle} · ${item.department}`,
        staffEmail,
        `${item.paymentChannel} (${item.accountRef})`,
      ],
    ],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8.5, cellPadding: 2.8},
  });

  const gross = item.baseSalaryGhs + item.allowancesGhs;
  const y2 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 68) + 8;
  doc.setFont('helvetica', 'bold');
  doc.text('Earnings & Statutory Deductions Breakdown (GHS)', 14, y2);

  autoTable(doc, {
    startY: y2 + 3,
    head: [['Component', 'Classification', 'Amount (GHS)']],
    body: [
      ['Basic Monthly Salary', 'Earnings', item.baseSalaryGhs.toFixed(2)],
      ['Responsibility / Teaching Allowances', 'Earnings', item.allowancesGhs.toFixed(2)],
      ['Gross Monthly Emolument', 'Subtotal', gross.toFixed(2)],
      ['SSNIT Tier 1+2 Employee (5.5%)', 'Statutory Deduction', `-${item.ssnitEmployeeGhs.toFixed(2)}`],
      ['Tier 3 Provident Fund', 'Pension Deduction', `-${item.tier3PensionGhs.toFixed(2)}`],
      ['GRA PAYE Income Tax', 'Statutory Deduction', `-${item.payeTaxGhs.toFixed(2)}`],
      ['Staff Health / Welfare Insurance', 'Insurance Deduction', `-${item.insuranceDeductionGhs.toFixed(2)}`],
      ['Other Authorized Deductions', 'Deduction', `-${item.otherDeductionsGhs.toFixed(2)}`],
      ['NET TAKE-HOME PAY', 'Payable to Staff', `GHS ${item.netSalaryGhs.toFixed(2)}`],
      ['Employer SSNIT Contribution (13%)', 'Employer Statutory Note', item.ssnitEmployerGhs.toFixed(2)],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 9, cellPadding: 3},
  });

  const y3 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 170) + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Generated via School Accounts / Bursary Payroll Schedule and validated by Head / Principal & Admin / IT Office.',
    14,
    y3,
  );

  const safeName = (staffName || item.staffName).replace(/\s+/g, '_');
  doc.save(`${school.code}_Payslip_${safeName}_${payPeriod}.pdf`);
}

export interface StudentProgressDossierPayload {
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    classId: string;
    className: string;
    level: string;
    curriculum: ClassCurriculum;
    gender: string;
    house: string;
    guardianName: string;
    guardianPhone: string;
    momoRef: string;
  };
  grades: Array<{
    id: string;
    subject: string;
    term: string;
    academicYear: string;
    classScore: number;
    examScore: number;
    totalScore: number;
    gradeLetter: string;
    gradeRemark: string;
    teacherRemark: string;
  }>;
  assessments: Array<{
    id: string;
    title: string;
    subject: string;
    assessmentType: string;
    score: number;
    maxScore: number;
    remark: string;
    dueDate: string;
    term: string;
  }>;
  attendanceSummary: {
    totalDays: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    ratePct: number;
    missedLessonsCount: number;
  };
  homeworkStats: {
    assignedCount: number;
    submittedCount: number;
    gradedCount: number;
    avgScorePct: number | null;
  };
  behaviorNotes: Array<{
    id: string;
    category: string;
    title: string;
    note: string;
    recordedBy: string;
    createdAt: string;
  }>;
  activeRestrictions: StudentRestriction[];
}

export async function downloadStudentProgressReportPdf(
  school: School,
  dossier: StudentProgressDossierPayload,
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');

  const logoData = await imageUrlToDataUrl(school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 4, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 5, 20, 20);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name.toUpperCase(), 40, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`INDIVIDUAL LEARNER PROGRESS DOSSIER · ${school.activeTerm} (${school.academicYear})`, 40, 19);
  doc.setFontSize(8);
  doc.text(`${dossier.student.fullName} (${dossier.student.studentCode})  |  ${dossier.student.className} · ${dossier.student.curriculum}`, 40, 25);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('1. Learner & Engagement Summary', 14, 39);

  autoTable(doc, {
    startY: 42,
    head: [['Guardian', 'Attendance Rate', 'Missed Lessons Alerted', 'Homework Avg', 'Clearance']],
    body: [
      [
        `${dossier.student.guardianName} (${dossier.student.guardianPhone})`,
        `${dossier.attendanceSummary.ratePct}% (${dossier.attendanceSummary.present}P/${dossier.attendanceSummary.late}L/${dossier.attendanceSummary.absent}A)`,
        `${dossier.attendanceSummary.missedLessonsCount} alert(s)`,
        dossier.homeworkStats.avgScorePct !== null
          ? `${dossier.homeworkStats.avgScorePct}% (${dossier.homeworkStats.gradedCount}/${dossier.homeworkStats.assignedCount})`
          : `${dossier.homeworkStats.submittedCount}/${dossier.homeworkStats.assignedCount} submitted`,
        dossier.activeRestrictions.length > 0 ? `${dossier.activeRestrictions.length} Hold(s)` : 'Clear',
      ],
    ],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8},
    styles: {fontSize: 8, cellPadding: 2.5},
  });

  const y2 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 72) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. Terminal Subject Report Card Standing', 14, y2);

  autoTable(doc, {
    startY: y2 + 3,
    head: [['Subject', 'Term', 'CA Class', 'Exam', 'Total %', 'Grade', 'Teacher Remark']],
    body:
      dossier.grades.length > 0
        ? dossier.grades.map((g) => [
            g.subject,
            g.term,
            g.classScore.toFixed(1),
            g.examScore.toFixed(1),
            g.totalScore.toFixed(1),
            g.gradeLetter,
            g.teacherRemark || g.gradeRemark,
          ])
        : [['-', '-', '-', '-', '-', '-', 'No terminal grades recorded yet']],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8, cellPadding: 2.5},
  });

  const y3 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 130) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. Itemized Assignment, Quiz & Practical Scores', 14, y3);

  autoTable(doc, {
    startY: y3 + 3,
    head: [['Assessment', 'Subject', 'Type', 'Score', 'Due Date', 'Note']],
    body:
      dossier.assessments.length > 0
        ? dossier.assessments.map((a) => [
            a.title,
            a.subject,
            a.assessmentType.toUpperCase(),
            `${a.score} / ${a.maxScore}`,
            a.dueDate,
            a.remark || '-',
          ])
        : [['-', '-', '-', '-', '-', 'No itemized assessment scores logged yet']],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8},
    styles: {fontSize: 8, cellPadding: 2.3},
  });

  if (dossier.behaviorNotes.length > 0) {
    const y4 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 190) + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('4. Teacher Pastoral & Academic Observations', 14, y4);
    autoTable(doc, {
      startY: y4 + 3,
      head: [['Date', 'Category', 'Title', 'Observation', 'Recorded By']],
      body: dossier.behaviorNotes.map((b) => [
        b.createdAt.slice(0, 10),
        b.category,
        b.title,
        b.note,
        b.recordedBy,
      ]),
      headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8},
      styles: {fontSize: 8, cellPadding: 2.3},
    });
  }

  doc.save(`${dossier.student.studentCode}_Progress_Dossier_${school.code}.pdf`);
}

export async function downloadBursaryFeeReceiptPdf(
  school: School,
  payment: FeePaymentRecord,
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');

  const logoData = await imageUrlToDataUrl(school.logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 4, 22, 22, 2, 2, 'F');
    doc.addImage(logoData, 'PNG', 13, 5, 20, 20);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(school.name.toUpperCase(), 40, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `OFFICIAL BURSARY ${payment.entryType === 'refund' ? 'REFUND VOUCHER' : 'FEE RECEIPT'} · ${school.activeTerm} (${school.academicYear})`,
    40,
    20,
  );
  doc.setFontSize(8);
  const bankSnippet = school.bankAccountNumber ? ` · Bank: ${school.bankName} (${school.bankAccountNumber})` : '';
  doc.text(`${school.district}, ${school.region} Region · MoMo: ${school.momoMerchantCode}${bankSnippet}`, 40, 25.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`Receipt No: ${payment.receiptNumber}`, 14, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Issued: ${new Date(payment.paidAt).toLocaleString()}`, 14, 48);

  autoTable(doc, {
    startY: 54,
    head: [['Field', 'Verified Ledger Detail']],
    body: [
      ['Student / Learner', payment.studentName || payment.studentId],
      ['Class', payment.className || '-'],
      ['Fee Reference', payment.momoRef || payment.invoiceId],
      ['Payment Channel', payment.channel],
      ['External / Bank Ref', payment.referenceCode],
      ['Payer Name / Phone', `${payment.payerName || '-'} (${payment.payerPhone || '-'})`],
      ['Description / Note', payment.reason || 'Tuition & school fees'],
      ['Reconciliation Status', payment.bankReconciled ? 'Verified & Bank Reconciled' : 'Posted to Student Ledger'],
      ['Recorded By', payment.recordedBy],
      [
        payment.entryType === 'refund' ? 'Amount Refunded (GHS)' : 'Amount Paid (GHS)',
        `GHS ${payment.amountGhs.toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
      ],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 9, cellPadding: 3},
    columnStyles: {0: {fontStyle: 'bold', cellWidth: 55}},
  });

  const endY = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 150) + 14;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('This computer-generated bursary receipt is anchored in the school SHA-256 financial audit trail.', 14, endY);
  doc.text(`Authorized Bursar / Accounts Officer: ${payment.recordedBy}`, 14, endY + 7);

  doc.save(`${payment.receiptNumber}_${school.code}.pdf`);
}

export async function downloadPurchaseOrderPdf(
  school: School,
  pr: ProcurementRequisition,
  vendor?: ProcurementVendor,
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${school.name.toUpperCase()} — PURCHASE ORDER`, 14, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`PO #: ${pr.poNumber || pr.prNumber}  |  PR #: ${pr.prNumber}  |  Department: ${pr.department}`, 14, 21);

  doc.setTextColor(15, 23, 42);
  autoTable(doc, {
    startY: 36,
    head: [['Supplier Information', 'Delivery & Order Terms']],
    body: [
      [
        `${vendor?.vendorName || pr.selectedVendorName || 'Approved Vendor'}\nContact: ${vendor?.contactPerson || '-'} (${vendor?.phone || '-'})\nGRA TIN: ${vendor?.tinNumber || '-'}`,
        `Order Date: ${(pr.poIssuedAt || pr.createdAt).slice(0, 10)}\nStatus: ${pr.status.toUpperCase()}\nTerms: ${vendor?.paymentTerms || 'Standard Net 14 Days'}\nApproved By: ${pr.approvedBy || '-'}`,
      ],
    ],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 8.5, cellPadding: 3},
  });

  const y2 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 76) + 8;
  autoTable(doc, {
    startY: y2,
    head: [['Item Description', 'Category', 'Quantity', 'Unit', 'Total Value (GHS)']],
    body: [
      [
        pr.itemName,
        pr.category,
        String(pr.quantity),
        pr.unit,
        `GHS ${pr.estimatedTotalGhs.toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
      ],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 9, cellPadding: 3},
  });

  doc.save(`${pr.poNumber || pr.prNumber}_${school.code}.pdf`);
}

export async function downloadFinancialStatementPdf(
  school: School,
  reportTitle: string,
  columns: string[],
  rows: string[][],
  summaryLines: string[],
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${school.name.toUpperCase()} — ACCOUNTS & AUDIT REPORT`, 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${reportTitle}  |  ${school.activeTerm} (${school.academicYear})`, 14, 20);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.5);
  let y = 35;
  for (const line of summaryLines) {
    doc.text(line, 14, y);
    y += 5;
  }

  autoTable(doc, {
    startY: y + 3,
    head: [columns],
    body: rows.length > 0 ? rows : [columns.map(() => '-')],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 8},
    styles: {fontSize: 7.5, cellPadding: 2.2},
  });

  doc.save(`${reportTitle.replace(/[^a-zA-Z0-9]+/g, '_')}_${school.code}.pdf`);
}

export async function downloadOfferLetterPdf(
  school: School,
  application: AdmissionApplication,
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${school.name.toUpperCase()} — PROVISIONAL ADMISSION OFFER`, 14, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Ref: ${application.applicationNo}  |  ${school.activeTerm} (${school.academicYear})  |  Campus: ${application.branchName || 'Main Campus'}`,
    14,
    22,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(`Dear ${application.guardianName || 'Parent / Guardian'},`, 14, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const intro = `Following a successful admissions review and entrance assessment, the Admissions Board of ${school.name} is pleased to offer ${application.firstName} ${application.lastName} provisional admission for the ${school.academicYear} academic year.`;
  const wrappedIntro = doc.splitTextToSize(intro, 182);
  doc.text(wrappedIntro, 14, 52);

  autoTable(doc, {
    startY: 68,
    head: [['Placement Field', 'Approved Admission Detail']],
    body: [
      ['Applicant Full Name', `${application.firstName} ${application.lastName}`],
      ['Application Reference', application.applicationNo],
      ['Assigned Class / Level', `${application.targetClassName || application.targetLevel} (${application.targetLevel})`],
      ['Curriculum & Programme', `${application.curriculumPreference}${application.programme ? ` — ${application.programme}` : ''}`],
      ['Campus Branch', application.branchName || 'Main Campus'],
      ['Registration Fee Status', `GHS ${application.registrationFeeGhs.toFixed(2)} (${application.feePaymentStatus.toUpperCase()}${application.feeReceiptNo ? ` · ${application.feeReceiptNo}` : ''})`],
      ['Entrance Assessment Score', application.assessmentScore !== null ? `${application.assessmentScore}%` : 'Reviewed & Recommended'],
      ['Enrolled Learner ID / Portal', application.provisionedStudentEmail || 'Issued upon final acceptance'],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 8.5, cellPadding: 3},
    columnStyles: {0: {fontStyle: 'bold', cellWidth: 58}},
  });

  const yAfter = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 145) + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Orientation & Onboarding Checklist:', 14, yAfter);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const checks = [
    `[ ${application.orientationChecklist.uniformIssued ? 'X' : ' '} ] School Uniform & House Kit Issued`,
    `[ ${application.orientationChecklist.booksIssued ? 'X' : ' '} ] Core Textbooks & Curriculum Pack Collected`,
    `[ ${application.orientationChecklist.deviceIssued ? 'X' : ' '} ] Student Portal Login & Tablet/Device Orientation`,
    `[ ${application.orientationChecklist.idCardPrinted ? 'X' : ' '} ] Learner ID Card Printed`,
  ];
  checks.forEach((line, idx) => {
    doc.text(line, 14, yAfter + 7 + idx * 5.5);
  });

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Signed: Office of the Registrar & Head / Principal, ${school.name}`, 14, yAfter + 34);
  doc.text(`Issued: ${(application.offerLetterIssuedAt || application.updatedAt).slice(0, 10)}`, 14, yAfter + 40);

  doc.save(`Offer_Letter_${application.applicationNo}_${school.code}.pdf`);
}

export async function downloadBoardExecutiveReportPdf(
  school: School,
  overview: AdminCommandOverview,
  branches: SchoolBranch[],
): Promise<void> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const primaryRgb = hexToRgbTuple(school.palette.primary);

  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, 210, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(`${school.name.toUpperCase()} — EXECUTIVE BOARD REPORT`, 14, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Generated: ${overview.generatedAt.slice(0, 16).replace('T', ' ')}  |  ${school.activeTerm} (${school.academicYear})`,
    14,
    22,
  );

  doc.setTextColor(15, 23, 42);
  autoTable(doc, {
    startY: 38,
    head: [['School-Wide Operational KPI', 'Current Metric']],
    body: [
      ['Active Enrolled Learners', String(overview.totalEnrolledStudents)],
      ['Admissions Pipeline / Waitlist', `${overview.pendingApplicationsCount} pending · ${overview.waitlistCount} waitlisted`],
      ['Daily Attendance Rate', `${overview.attendanceTodayPct}% (${overview.presentTodayCount}/${overview.markedTodayCount} marked)`],
      ['Fees Collected / Outstanding', `GHS ${overview.feesCollectedGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} (${overview.collectionRatePct}% rate) · GHS ${overview.feesOutstandingGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} due`],
      ['Staff On Duty / Total Workforce', `${overview.staffOnDutyCount} / ${overview.totalStaffCount}`],
      ['Open Tickets & Approvals', `${overview.openTicketsCount} IT/Ops tickets · ${overview.pendingApprovalsCount} approvals`],
      ['Compliance & Risk Indicators', `${overview.timetableClashCount} timetable clashes · ${overview.expiringCertificationsCount} expiring certs · ${overview.openIncidentsCount} open incidents`],
    ],
    headStyles: {fillColor: primaryRgb, textColor: [255, 255, 255], fontSize: 9},
    styles: {fontSize: 8.5, cellPadding: 2.8},
    columnStyles: {0: {fontStyle: 'bold', cellWidth: 72}},
  });

  const y2 = ((doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? 120) + 10;
  autoTable(doc, {
    startY: y2,
    head: [['Branch Code', 'Campus Name', 'Type', 'Branch Head', 'Learners / Cap', 'Staff']],
    body:
      branches.length > 0
        ? branches.map((b) => [
            b.code,
            b.name,
            b.campusType,
            b.headName,
            `${b.studentCount} / ${b.capacity}`,
            String(b.staffCount),
          ])
        : [['MAIN', school.name, 'Main Campus', 'Head / Principal', String(overview.totalEnrolledStudents), String(overview.totalStaffCount)]],
    headStyles: {fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5},
    styles: {fontSize: 8, cellPadding: 2.5},
  });

  doc.save(`Board_Executive_Report_${school.code}_${new Date().toISOString().slice(0, 10)}.pdf`);
}


