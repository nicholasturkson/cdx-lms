import React, {useEffect, useState} from 'react';
import {CheckCircle2, FileDown, Lock, Printer, Save, SlidersHorizontal} from 'lucide-react';
import {
  isLeadershipRole,
  type AuthUser,
  type GradeRecord,
  type GradingConfig,
  type GradingPreset,
  type School,
  type SchoolClass,
  type Student,
  type StudentRestriction,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {draftGet, draftSave} from '../lib/offlineStore';
import {type ReportCardPayload, downloadReportCardPdf} from '../lib/pdfReportCard';
import {CurriculumBadge} from '../components/CurriculumBadge';
import {SchoolLogo} from '../components/SchoolLogo';

const PRESET_CONFIGS: Record<Exclude<GradingPreset, 'custom'>, GradingConfig> = {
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

function previewCompute(classScore: number, examScore: number, cfg: GradingConfig) {
  const wc = cfg.maxClassScore > 0 ? (Math.min(cfg.maxClassScore, Math.max(0, classScore)) / cfg.maxClassScore) * cfg.classWeight : 0;
  const we = cfg.maxExamScore > 0 ? (Math.min(cfg.maxExamScore, Math.max(0, examScore)) / cfg.maxExamScore) * cfg.examWeight : 0;
  const total = Math.round((wc + we) * 10) / 10;
  const matched = [...cfg.boundaries].sort((a, b) => b.min - a.min).find((b) => total >= b.min && total <= b.max + 0.05);
  return {total, grade: matched?.grade ?? '-', remark: matched?.remark ?? '-'};
}

export const GradingReportView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  restrictions?: StudentRestriction[];
  onSchoolUpdated: (school: School) => void;
  onOutboxChanged: () => void;
}> = ({user, school, classes, restrictions = [], onSchoolUpdated, onOutboxChanged}) => {
  const [tab, setTab] = useState<'entry' | 'reports' | 'scale'>(
    user.role === 'parent' || user.role === 'student' ? 'reports' : 'entry',
  );
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [subject, setSubject] = useState('Core Mathematics');
  const [students, setStudents] = useState<Student[]>([]);
  const [draftScores, setDraftScores] = useState<Record<string, {classScore: number; examScore: number; remark: string}>>({});
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [reportCard, setReportCard] = useState<ReportCardPayload | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [configDraft, setConfigDraft] = useState<GradingConfig>(school.gradingConfig);

  const activeClassId = classId || classes[0]?.id || '';
  const activeClass = classes.find((c) => c.id === activeClassId);
  const activeClassCurriculum = activeClass?.curriculum ?? 'GES';
  const canEditGrades = isLeadershipRole(user.role) || user.role === 'teacher';
  const activeGradeRestriction =
    user.role === 'student'
      ? restrictions.find(
          (r) =>
            r.isActive &&
            (user.linkedStudentIds.length === 0 || user.linkedStudentIds.includes(r.studentId)) &&
            (r.blockGrades || r.blockPortal),
        )
      : undefined;

  useEffect(() => {
    setConfigDraft(school.gradingConfig);
  }, [school.gradingConfig]);

  useEffect(() => {
    if (!activeClassId) return;
    Promise.all([
      apiJson<Student[]>(`/api/students?classId=${encodeURIComponent(activeClassId)}`, {
        schoolId: school.id,
        cacheKey: `students:${activeClassId}`,
      }),
      activeGradeRestriction
        ? Promise.resolve({data: [] as GradeRecord[], fromCache: false, queuedOffline: false})
        : apiJson<GradeRecord[]>(
            `/api/grades?classId=${encodeURIComponent(activeClassId)}&subject=${encodeURIComponent(subject)}`,
            {
              schoolId: school.id,
              cacheKey: `grades:${activeClassId}:${subject}`,
            },
          ),
      draftGet<Record<string, {classScore: number; examScore: number; remark: string}>>(
        school.id,
        `grades:${activeClassId}:${subject}`,
      ),
    ])
      .then(([stuRes, grdRes, localDraft]) => {
        setStudents(stuRes.data);
        if (!selectedStudentId && stuRes.data[0]) {
          setSelectedStudentId(stuRes.data[0].id);
        }
        const map: Record<string, {classScore: number; examScore: number; remark: string}> = {};
        for (const s of stuRes.data) {
          const g = grdRes.data.find((x) => x.studentId === s.id);
          map[s.id] = {
            classScore: g?.classScore ?? 0,
            examScore: g?.examScore ?? 0,
            remark: g?.teacherRemark ?? '',
          };
        }
        if (localDraft) {
          for (const [k, v] of Object.entries(localDraft.data)) {
            map[k] = v;
          }
        }
        setDraftScores(map);
      })
      .catch(() => {});
  }, [school.id, activeClassId, subject, Boolean(activeGradeRestriction)]);

  useEffect(() => {
    if (activeGradeRestriction) {
      setReportCard(null);
      return;
    }
    const targetId = selectedStudentId || students[0]?.id;
    if (!targetId) return;
    apiJson<ReportCardPayload>(`/api/report-cards/${targetId}`, {
      schoolId: school.id,
      cacheKey: `report_card:${targetId}`,
    })
      .then((res) => setReportCard(res.data))
      .catch(() => setReportCard(null));
  }, [school.id, selectedStudentId, students, tab, Boolean(activeGradeRestriction)]);

  const handleScoreChange = async (studentId: string, field: 'classScore' | 'examScore' | 'remark', val: string | number) => {
    const prev = draftScores[studentId] ?? {classScore: 0, examScore: 0, remark: ''};
    const next = {
      ...draftScores,
      [studentId]: {
        ...prev,
        [field]: field === 'remark' ? String(val) : Number(val),
      },
    };
    setDraftScores(next);
    await draftSave(school.id, `grades:${activeClassId}:${subject}`, next);
  };

  const handleSaveGrades = async () => {
    if (students.length === 0) return;
    const entries = students.map((s) => {
      const d = draftScores[s.id] ?? {classScore: 0, examScore: 0, remark: ''};
      return {
        studentId: s.id,
        classScore: d.classScore,
        examScore: d.examScore,
        teacherRemark: d.remark,
      };
    });
    const res = await apiJson<{saved?: number; queuedOffline?: boolean}>('/api/grades/batch', {
      method: 'POST',
      schoolId: school.id,
      idempotencyKey: crypto.randomUUID(),
      offlineLabel: `Grades ${subject} (${entries.length} pupils)`,
      body: {
        classId: activeClassId,
        subject,
        term: school.activeTerm,
        academicYear: school.academicYear,
        entries,
      },
    });
    if (res.queuedOffline) {
      setStatusMsg('Offline: Grades saved locally & queued for sync.');
      onOutboxChanged();
    } else {
      setStatusMsg(`Saved ${res.data.saved ?? entries.length} subject grades using ${school.gradingConfig.label}.`);
    }
  };

  const handleSaveScale = async () => {
    const {data} = await apiJson<School>('/api/school', {
      method: 'PUT',
      body: {gradingConfig: configDraft},
    });
    onSchoolUpdated(data);
    setStatusMsg(`Updated school grading scale to ${data.gradingConfig.label}.`);
  };

  const handleQueueBatchPdf = async () => {
    const {data} = await apiJson<{jobId: string; studentCount: number}>('/api/report-cards/batch-pdf-job', {
      method: 'POST',
    });
    setStatusMsg(`Queued background PDF compilation for ${data.studentCount} pupils (Job ${data.jobId}).`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4 no-print">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Configurable Grading & PDF Report Cards</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {school.curriculumTrack} · {school.gradingConfig.label} ({school.gradingConfig.classWeight}% Class + {school.gradingConfig.examWeight}% Exam)
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          {canEditGrades && (
            <button
              type="button"
              onClick={() => setTab('entry')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
                tab === 'entry' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Score Entry
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'reports' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Report Cards & PDF
          </button>
          {isLeadershipRole(user.role) && (
            <button
              type="button"
              onClick={() => setTab('scale')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
                tab === 'scale' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Grading Boundaries
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {tab === 'entry' && canEditGrades && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={activeClassId}
                onChange={(e) => setClassId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[44px]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.curriculum})
                  </option>
                ))}
              </select>
              <CurriculumBadge curriculum={activeClassCurriculum} variant="detailed" />
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Core Mathematics">Core Mathematics</option>
                <option value="English Language">English Language</option>
                <option value="Integrated Science">Integrated Science</option>
                <option value="Social Studies">Social Studies</option>
                <option value="Elective Physics">Elective Physics</option>
                <option value="Computing / ICT">Computing / ICT</option>
                <option value="Cambridge IGCSE Mathematics">Cambridge IGCSE Mathematics</option>
                <option value="Cambridge Global Perspectives">Cambridge Global Perspectives</option>
                <option value="Co-ordinated Sciences">Co-ordinated Sciences</option>
                <option value="French (Foreign Language)">French (Foreign Language)</option>
                <option value="Electrical Installation">Electrical Installation</option>
                <option value="Welding & Fabrication">Welding &amp; Fabrication</option>
                <option value="Hospitality & Catering">Hospitality &amp; Catering</option>
                <option value="Fashion & Textile Design">Fashion &amp; Textile Design</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleSaveGrades}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              Save Grades
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">Pupil</th>
                    <th className="px-4 py-3">Class (/{school.gradingConfig.maxClassScore})</th>
                    <th className="px-4 py-3">Exam (/{school.gradingConfig.maxExamScore})</th>
                    <th className="px-4 py-3 text-right">Weighted Total</th>
                    <th className="px-4 py-3">Grade</th>
                    <th className="px-4 py-3">Teacher Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {students.map((s) => {
                    const entry = draftScores[s.id] ?? {classScore: 0, examScore: 0, remark: ''};
                    const computed = previewCompute(entry.classScore, entry.examScore, school.gradingConfig);
                    return (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {s.firstName} {s.lastName}
                            </span>
                            <CurriculumBadge
                              curriculum={s.curriculum ?? activeClassCurriculum}
                              isOverride={Boolean(s.curriculumOverride)}
                            />
                          </div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 mt-0.5">{s.studentCode}</div>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min={0}
                            max={school.gradingConfig.maxClassScore}
                            value={entry.classScore}
                            onChange={(e) => handleScoreChange(s.id, 'classScore', e.target.value)}
                            className="w-24 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-mono text-sm min-h-[40px]"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min={0}
                            max={school.gradingConfig.maxExamScore}
                            value={entry.examScore}
                            onChange={(e) => handleScoreChange(s.id, 'examScore', e.target.value)}
                            className="w-24 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-mono text-sm min-h-[40px]"
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{computed.total.toFixed(1)}%</td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          {computed.grade} · {computed.remark}
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            value={entry.remark}
                            onChange={(e) => handleScoreChange(s.id, 'remark', e.target.value)}
                            placeholder="Conduct / academic note"
                            className="w-full min-w-[160px] rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[40px] dark:bg-slate-900 dark:text-white"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'reports' && activeGradeRestriction && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 p-6 space-y-2">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-base">
            <Lock className="w-5 h-5" aria-hidden="true" />
            <span>Report Card &amp; Grades Restricted in Real Time</span>
          </div>
          <p className="text-sm text-amber-900 dark:text-amber-200">
            Access to terminal grades and PDF report cards is currently placed on hold: <strong>{activeGradeRestriction.reason}</strong>
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-300">
            Hold type: <span className="capitalize">{activeGradeRestriction.category.replace('_', ' ')}</span> · Issued by {activeGradeRestriction.restrictedByName}. Contact Accounts / Bursary or the Head / Principal to restore access.
          </p>
        </div>
      )}

      {tab === 'reports' && !activeGradeRestriction && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 no-print">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedStudentId || students[0]?.id || ''}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-sm min-h-[44px]"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.firstName} {s.lastName} ({s.studentCode})
                  </option>
                ))}
              </select>
              {(() => {
                const selectedStu = students.find((s) => s.id === (selectedStudentId || students[0]?.id));
                const curr = reportCard?.student.curriculum ?? selectedStu?.curriculum ?? activeClassCurriculum;
                return (
                  <CurriculumBadge
                    curriculum={curr}
                    variant="detailed"
                    isOverride={Boolean(selectedStu?.curriculumOverride)}
                  />
                );
              })()}
            </div>

            <div className="flex flex-wrap gap-2">
              {canEditGrades && (
                <button
                  type="button"
                  onClick={handleQueueBatchPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[44px]"
                >
                  Queue Batch PDFs
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[44px]"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print
              </button>
              {reportCard && (
                <button
                  type="button"
                  onClick={() => downloadReportCardPdf(reportCard)}
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[44px]"
                >
                  <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                  Download Branded PDF
                </button>
              )}
            </div>
          </div>

          {reportCard && (
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div
                className="p-6 flex items-center gap-4 text-white"
                style={{backgroundColor: 'var(--brand-primary)'}}
              >
                <SchoolLogo
                  logoUrl={reportCard.school.logoUrl}
                  schoolName={reportCard.school.name}
                  isTvet={
                    reportCard.school.levels.includes('TVET') ||
                    reportCard.student.curriculum === 'TVET/Vocational'
                  }
                  sizeClass="w-16 h-16"
                />
                <div>
                  <h2 className="text-xl font-bold tracking-tight">{reportCard.school.name}</h2>
                  <p className="text-sm opacity-90 italic">“{reportCard.school.motto}”</p>
                  <p className="text-xs opacity-85 mt-1">
                    {reportCard.school.district}, {reportCard.school.region} · {reportCard.school.activeTerm} ({reportCard.school.academicYear})
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 border-b border-slate-200 dark:border-slate-800 pb-4 text-sm">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Pupil Name</div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {reportCard.student.firstName} {reportCard.student.lastName}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Class & House</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {reportCard.student.className} · {reportCard.student.house}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 mb-1">Curriculum Track</div>
                    <CurriculumBadge
                      curriculum={reportCard.student.curriculum ?? activeClassCurriculum}
                      variant="detailed"
                      isOverride={Boolean(
                        students.find((s) => s.id === reportCard.student.id)?.curriculumOverride,
                      )}
                    />
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Student Code & MoMo Ref</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">
                      {reportCard.student.studentCode} · {reportCard.student.momoRef}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        <th className="py-2">Subject</th>
                        <th className="py-2 text-right">Class ({reportCard.school.gradingConfig.classWeight}%)</th>
                        <th className="py-2 text-right">Exam ({reportCard.school.gradingConfig.examWeight}%)</th>
                        <th className="py-2 text-right">Total</th>
                        <th className="py-2">Grade</th>
                        <th className="py-2">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {reportCard.grades.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            No subject grades entered for this pupil yet.
                          </td>
                        </tr>
                      ) : (
                        reportCard.grades.map((g) => (
                          <tr key={g.subject}>
                            <td className="py-2.5 font-medium text-slate-900 dark:text-white">{g.subject}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums">{g.classScore.toFixed(1)}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums">{g.examScore.toFixed(1)}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums font-bold">{g.totalScore.toFixed(1)}%</td>
                            <td className="py-2.5 font-mono font-bold">{g.gradeLetter}</td>
                            <td className="py-2.5 text-slate-700 dark:text-slate-200">{g.gradeRemark}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-4 text-sm font-mono tabular-nums">
                  <div>
                    Term Average: <strong>{reportCard.averageScore.toFixed(1)}%</strong>
                  </div>
                  <div>
                    Attendance: <strong>{reportCard.attendance.presentDays} / {Math.max(1, reportCard.attendance.totalDays)} days</strong>
                  </div>
                  <div>
                    Fee Balance: <strong>GHS {reportCard.feeBalanceGhs.toFixed(2)}</strong>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'scale' && isLeadershipRole(user.role) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">International & Ghanaian Grading Presets</h2>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">International & Foreign Curricula</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      {id: 'cambridge_igcse', label: 'Cambridge IGCSE'},
                      {id: 'british_eyfs', label: 'British EYFS / KS'},
                      {id: 'ib_myp', label: 'IB 1–7 Scale'},
                      {id: 'american_gpa', label: 'American 4.0 GPA'},
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setConfigDraft(PRESET_CONFIGS[item.id])}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold min-h-[38px] ${
                        configDraft.preset === item.id ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600' : 'bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Ghana National &amp; TVET Curricula</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      {id: 'nacca', label: 'NaCCA (KG / Primary)'},
                      {id: 'bece', label: 'BECE 1–9 (JHS)'},
                      {id: 'wassce', label: 'WASSCE A1–F9 (SHS)'},
                      {id: 'tvet_cbt', label: 'CTVET / TVET CBT'},
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setConfigDraft(PRESET_CONFIGS[item.id])}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold min-h-[38px] ${
                        configDraft.preset === item.id ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600' : 'bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Class Weight (%)</label>
              <input
                type="number"
                value={configDraft.classWeight}
                onChange={(e) => setConfigDraft({...configDraft, preset: 'custom', classWeight: Number(e.target.value)})}
                className="w-full rounded border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Exam Weight (%)</label>
              <input
                type="number"
                value={configDraft.examWeight}
                onChange={(e) => setConfigDraft({...configDraft, preset: 'custom', examWeight: Number(e.target.value)})}
                className="w-full rounded border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Max Class Score</label>
              <input
                type="number"
                value={configDraft.maxClassScore}
                onChange={(e) => setConfigDraft({...configDraft, preset: 'custom', maxClassScore: Number(e.target.value)})}
                className="w-full rounded border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Max Exam Score</label>
              <input
                type="number"
                value={configDraft.maxExamScore}
                onChange={(e) => setConfigDraft({...configDraft, preset: 'custom', maxExamScore: Number(e.target.value)})}
                className="w-full rounded border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  <th className="py-2">Min %</th>
                  <th className="py-2">Max %</th>
                  <th className="py-2">Grade</th>
                  <th className="py-2">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {configDraft.boundaries.map((b, idx) => (
                  <tr key={idx}>
                    <td className="py-2 font-mono">{b.min}</td>
                    <td className="py-2 font-mono">{b.max}</td>
                    <td className="py-2 font-mono font-bold">{b.grade}</td>
                    <td className="py-2">{b.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            onClick={handleSaveScale}
            style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
            className="rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
          >
            Apply Grading Configuration
          </button>
        </div>
      )}
    </div>
  );
};
