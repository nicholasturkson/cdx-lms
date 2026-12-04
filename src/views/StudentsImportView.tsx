import React, {useCallback, useEffect, useState} from 'react';
import {Download, FileSpreadsheet, Lock, Pencil, Plus, Search, ShieldAlert, Unlock, Upload, UserCheck, UserPlus, Wrench, X} from 'lucide-react';
import Papa from 'papaparse';
import {readSheet} from 'read-excel-file/browser';
import {
  formatSchoolLevel,
  type AuthUser,
  type ClassCurriculum,
  type School,
  type SchoolClass,
  type Student,
  type StudentRestriction,
  type StudentRestrictionCategory,
  isLeadershipRole,
} from '../../shared/types';
import {CurriculumBadge, SchoolLevelBadge} from '../components/CurriculumBadge';
import {apiJson} from '../lib/api';

interface ParsedImportRow {
  studentCode: string;
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  className: string;
  guardianName: string;
  guardianPhone: string;
  house?: string;
  curriculum?: ClassCurriculum;
}

function normalizeCurriculumValue(raw: unknown): ClassCurriculum | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (
    s.includes('tvet') ||
    s.includes('vocation') ||
    s.includes('technical') ||
    s.includes('ctvet') ||
    s.includes('cbt') ||
    s.includes('trade')
  ) {
    return 'TVET/Vocational';
  }
  if (s.includes('intl') || s.includes('international') || s.includes('cambridge') || s.includes('british') || s.includes('ib')) {
    return 'International';
  }
  if (s.includes('ges') || s.includes('nacca') || s.includes('ghana')) {
    return 'GES';
  }
  return undefined;
}

export const StudentsImportView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  restrictions?: StudentRestriction[];
  onRestrictionsChanged?: () => void;
  onClassesChanged?: () => void;
}> = ({user, school, classes, restrictions: externalRestrictions, onRestrictionsChanged, onClassesChanged}) => {
  const [students, setStudents] = useState<Student[]>([]);
  const [localRestrictions, setLocalRestrictions] = useState<StudentRestriction[]>([]);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [curriculumFilter, setCurriculumFilter] = useState<'' | ClassCurriculum>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [updatingCurriculum, setUpdatingCurriculum] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [statusMsg, setStatusMsg] = useState('');

  // Add student fields
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [curriculumOverride, setCurriculumOverride] = useState<'' | ClassCurriculum>('');
  const [studentCode, setStudentCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<'M' | 'F'>('F');
  const [house, setHouse] = useState('Nkrumah House');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');

  // Real-time restriction form fields
  const [rstCategory, setRstCategory] = useState<StudentRestrictionCategory>('fees_arrears');
  const [rstReason, setRstReason] = useState('');
  const [rstBlockPortal, setRstBlockPortal] = useState(false);
  const [rstBlockGrades, setRstBlockGrades] = useState(true);
  const [rstBlockLibrary, setRstBlockLibrary] = useState(true);
  const [rstBlockHomework, setRstBlockHomework] = useState(false);
  const [rstBusy, setRstBusy] = useState(false);

  // Inline pupil record edit (name, class, house, guardian details)
  const [editingRecord, setEditingRecord] = useState(false);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editClassId, setEditClassId] = useState('');
  const [editHouse, setEditHouse] = useState('');
  const [editGuardianName, setEditGuardianName] = useState('');
  const [editGuardianPhone, setEditGuardianPhone] = useState('');
  const [savingRecord, setSavingRecord] = useState(false);

  const classMap = new Map(classes.map((c) => [c.id, c]));
  const restrictions = externalRestrictions ?? localRestrictions;

  const loadStudents = useCallback(async () => {
    const [stuRes, rstRes] = await Promise.all([
      apiJson<Student[]>('/api/students', {
        schoolId: school.id,
        cacheKey: 'students',
      }),
      apiJson<StudentRestriction[]>('/api/student-restrictions', {
        schoolId: school.id,
        cacheKey: 'student_restrictions',
      }).catch(() => ({data: [] as StudentRestriction[]})),
    ]);
    setStudents(stuRes.data);
    setLocalRestrictions(rstRes.data);
    setSelectedStudentId((prev) => (prev && stuRes.data.some((s) => s.id === prev) ? prev : stuRes.data[0]?.id ?? null));
  }, [school.id]);

  useEffect(() => {
    loadStudents().catch(() => {});
  }, [loadStudents]);

  const canManage = isLeadershipRole(user.role) || user.role === 'bursar' || user.role === 'teacher';
  const canEditCurriculum = isLeadershipRole(user.role) || user.role === 'teacher';
  const canRestrict = isLeadershipRole(user.role) || user.role === 'bursar' || user.role === 'teacher';

  const resolveStudentCurriculum = (s: Student): ClassCurriculum => {
    if (s.curriculum) return s.curriculum;
    return classMap.get(s.classId)?.curriculum ?? 'GES';
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    try {
      const {data} = await apiJson<{id: string; momoRef: string}>('/api/students', {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: {
          classId: classId || classes[0]?.id,
          curriculumOverride: curriculumOverride || null,
          studentCode,
          firstName,
          lastName,
          gender,
          house,
          guardianName,
          guardianPhone,
        },
      });
      setStatusMsg(`Enrolled ${firstName} ${lastName} with MoMo Ref ${data.momoRef}.`);
      setShowAdd(false);
      setCurriculumOverride('');
      setStudentCode('');
      setFirstName('');
      setLastName('');
      setGuardianName('');
      setGuardianPhone('');
      setSelectedStudentId(data.id);
      await loadStudents();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to add pupil');
    }
  };

  const handleSpreadsheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let rawRows: Array<Record<string, unknown>> = [];

    if (file.name.toLowerCase().endsWith('.csv')) {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, unknown>>(text, {header: true, skipEmptyLines: true});
      rawRows = parsed.data;
    } else {
      const sheetRows = await readSheet(file);
      if (sheetRows.length > 1) {
        const headers = sheetRows[0].map((h) => String(h ?? '').trim());
        rawRows = sheetRows.slice(1).map((row) => {
          const obj: Record<string, unknown> = {};
          headers.forEach((h, idx) => {
            obj[h] = row[idx];
          });
          return obj;
        });
      }
    }

    const mapped: ParsedImportRow[] = rawRows
      .map((r) => ({
        studentCode: String(r.studentCode ?? r['Student Code'] ?? r.code ?? '').trim(),
        firstName: String(r.firstName ?? r['First Name'] ?? '').trim(),
        lastName: String(r.lastName ?? r['Last Name'] ?? '').trim(),
        gender: (String(r.gender ?? r.Gender ?? 'F').toUpperCase().startsWith('M') ? 'M' : 'F') as 'M' | 'F',
        className: String(r.className ?? r.Class ?? classes[0]?.name ?? '').trim(),
        guardianName: String(r.guardianName ?? r['Guardian Name'] ?? '').trim(),
        guardianPhone: String(r.guardianPhone ?? r['Guardian Phone'] ?? '').trim(),
        house: String(r.house ?? r.House ?? 'Unity House').trim(),
        curriculum: normalizeCurriculumValue(r.curriculum ?? r.Curriculum),
      }))
      .filter((r) => r.studentCode && r.firstName && r.lastName);

    setImportRows(mapped);
    setStatusMsg(`Parsed ${mapped.length} valid pupil rows from ${file.name}. Review and commit below.`);
  };

  const handleCommitImport = async () => {
    if (importRows.length === 0) return;
    const {data} = await apiJson<{inserted: number; skipped: Array<{studentCode: string; reason: string}>}>(
      '/api/students/bulk-import',
      {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: {rows: importRows},
      },
    );
    setStatusMsg(`Imported ${data.inserted} pupils (${data.skipped.length} skipped). Unique MoMo references & invoices generated.`);
    setImportRows([]);
    await loadStudents();
  };

  const downloadSampleCsv = () => {
    const firstClass = classes[0];
    const csv = [
      'studentCode,firstName,lastName,gender,className,guardianName,guardianPhone,house,curriculum',
      `0901,Akua,Frimpong,F,${firstClass?.name ?? 'JHS 2A'},Mrs. Mercy Frimpong,0244551100,Nkrumah House,${firstClass?.curriculum ?? 'GES'}`,
      `0902,Kwesi,Mensah,M,${firstClass?.name ?? 'JHS 2A'},Mr. Isaac Mensah,0553889900,Aggrey House,International`,
      `0903,Yaw,Osei,M,${firstClass?.name ?? 'TVET Workshop'},Madam Comfort Osei,0244771122,Technical House,TVET/Vocational`,
    ].join('\n');
    const blob = new Blob([csv], {type: 'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${school.code}_students_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleConsent = async (stu: Student, field: 'sms' | 'photo') => {
    await apiJson(`/api/students/${stu.id}/consent`, {
      method: 'PATCH',
      body: {
        dpaConsentSms: field === 'sms' ? !stu.dpaConsentSms : stu.dpaConsentSms,
        dpaConsentPhoto: field === 'photo' ? !stu.dpaConsentPhoto : stu.dpaConsentPhoto,
      },
    });
    await loadStudents();
  };

  const handleUpdateStudentCurriculum = async (stu: Student, nextOverride: ClassCurriculum | null) => {
    setUpdatingCurriculum(true);
    setStatusMsg('');
    try {
      await apiJson<{ok: boolean; curriculum: ClassCurriculum; curriculumOverride: ClassCurriculum | null}>(
        `/api/students/${stu.id}/curriculum`,
        {
          method: 'PATCH',
          body: {curriculumOverride: nextOverride},
        },
      );
      await loadStudents();
      setStatusMsg(
        nextOverride
          ? `Assigned ${stu.firstName} ${stu.lastName} to custom ${nextOverride} curriculum track.`
          : `Reset ${stu.firstName} ${stu.lastName} to follow ${stu.className}'s class curriculum.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to update pupil curriculum');
    } finally {
      setUpdatingCurriculum(false);
    }
  };

  const handleFlagClassAsTvet = async (targetClass: SchoolClass) => {
    setUpdatingCurriculum(true);
    setStatusMsg('');
    try {
      await apiJson(`/api/classes/${targetClass.id}`, {
        method: 'PATCH',
        body: {
          curriculum: 'TVET/Vocational',
          level: 'TVET',
        },
      });
      await loadStudents();
      onClassesChanged?.();
      setStatusMsg(`Flagged "${targetClass.name}" department as TVET/Vocational across directory, branding, and report cards.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to flag class as TVET/Vocational');
    } finally {
      setUpdatingCurriculum(false);
    }
  };

  const openEditStudent = (stu: Student) => {
    setEditFirstName(stu.firstName);
    setEditLastName(stu.lastName);
    setEditClassId(stu.classId);
    setEditHouse(stu.house);
    setEditGuardianName(stu.guardianName);
    setEditGuardianPhone(stu.guardianPhone);
    setEditingRecord(true);
  };

  const handleSaveStudentEdit = async (e: React.FormEvent, stu: Student) => {
    e.preventDefault();
    setSavingRecord(true);
    setStatusMsg('');
    try {
      await apiJson(`/api/students/${stu.id}`, {
        method: 'PATCH',
        body: {
          firstName: editFirstName,
          lastName: editLastName,
          classId: editClassId,
          house: editHouse,
          guardianName: editGuardianName,
          guardianPhone: editGuardianPhone,
        },
      });
      setEditingRecord(false);
      await loadStudents();
      setStatusMsg(
        `Updated pupil & guardian records for ${editFirstName} ${editLastName}. Parent/Student portal logins are managed by Head / Principal and Admin / IT Office in 7 Sections & Staff.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to update student record');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleExportDsar = async (stu: Student) => {
    const {data} = await apiJson<Record<string, unknown>>(`/api/students/${stu.id}/export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stu.studentCode}_Act843_Export.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyRestriction = async (e: React.FormEvent, stu: Student) => {
    e.preventDefault();
    if (!rstReason.trim()) return;
    setRstBusy(true);
    setStatusMsg('');
    try {
      await apiJson('/api/student-restrictions', {
        method: 'POST',
        body: {
          studentId: stu.id,
          category: rstCategory,
          reason: rstReason.trim(),
          blockPortal: rstBlockPortal,
          blockGrades: rstBlockGrades,
          blockLibrary: rstBlockLibrary,
          blockHomework: rstBlockHomework,
        },
      });
      setRstReason('');
      setStatusMsg(`Applied real-time ${rstCategory.replace('_', ' ')} restriction on ${stu.firstName} ${stu.lastName}.`);
      await loadStudents();
      onRestrictionsChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to apply restriction');
    } finally {
      setRstBusy(false);
    }
  };

  const handleLiftRestriction = async (rst: StudentRestriction) => {
    setRstBusy(true);
    setStatusMsg('');
    try {
      await apiJson(`/api/student-restrictions/${rst.id}`, {
        method: 'PATCH',
        body: {isActive: false},
      });
      setStatusMsg(`Lifted real-time hold for ${rst.studentName ?? 'pupil'}. Student access restored immediately.`);
      await loadStudents();
      onRestrictionsChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to lift restriction');
    } finally {
      setRstBusy(false);
    }
  };

  const filtered = students.filter((s) => {
    if (classFilter && s.classId !== classFilter) return false;
    if (curriculumFilter && resolveStudentCurriculum(s) !== curriculumFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      `${s.firstName} ${s.lastName}`.toLowerCase().includes(q) ||
      s.studentCode.toLowerCase().includes(q) ||
      s.momoRef.toLowerCase().includes(q) ||
      s.guardianPhone.includes(q)
    );
  });

  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? null;
  const selectedEnrollClass = classMap.get(classId || classes[0]?.id || '');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Students, Guardians & Bulk Import</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Each pupil receives a unique MoMo reference, class or custom curriculum badge (GES / International / TVET/Vocational), and Act 843 consent record.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[44px]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Sample CSV
            </button>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] cursor-pointer min-h-[44px]">
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Import CSV / Excel
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleSpreadsheetUpload} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[44px]"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Enroll Pupil
            </button>
          </div>
        )}
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">{statusMsg}</div>
      )}

      {/* Bulk Import Preview */}
      {importRows.length > 0 && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Bulk Import Preview ({importRows.length} pupils)</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setImportRows([])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCommitImport}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Commit Import
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  <th className="py-2">Code</th>
                  <th className="py-2">Name</th>
                  <th className="py-2">Class</th>
                  <th className="py-2">Curriculum</th>
                  <th className="py-2">Guardian</th>
                  <th className="py-2">Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {importRows.map((r, i) => {
                  const matchedCls = classes.find((c) => c.name.toLowerCase() === r.className.toLowerCase()) ?? classes[0];
                  const effectiveCurr = r.curriculum ?? matchedCls?.curriculum ?? 'GES';
                  return (
                    <tr key={i}>
                      <td className="py-2 font-mono">{r.studentCode}</td>
                      <td className="py-2 font-medium">{r.firstName} {r.lastName}</td>
                      <td className="py-2">{r.className}</td>
                      <td className="py-2">
                        <CurriculumBadge curriculum={effectiveCurr} isOverride={Boolean(r.curriculum)} />
                      </td>
                      <td className="py-2">{r.guardianName}</td>
                      <td className="py-2 font-mono">{r.guardianPhone}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Enroll single student */}
      {showAdd && (
        <form onSubmit={handleAddStudent} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Enroll New Pupil</h2>
            {selectedEnrollClass && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>Class Track:</span>
                <CurriculumBadge curriculum={selectedEnrollClass.curriculum} />
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={classId || classes[0]?.id}
              onChange={(e) => setClassId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[44px]"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.level} · {c.curriculum})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Code (e.g. 0110)"
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="First Name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="Last Name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[44px]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as 'M' | 'F')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[44px]"
            >
              <option value="F">Female</option>
              <option value="M">Male</option>
            </select>
            <select
              value={curriculumOverride}
              onChange={(e) => setCurriculumOverride(e.target.value as '' | ClassCurriculum)}
              aria-label="Pupil Curriculum Override"
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[44px]"
            >
              <option value="">Follow Class ({selectedEnrollClass?.curriculum ?? 'GES'})</option>
              <option value="GES">GES Curriculum</option>
              <option value="International">International Curriculum</option>
              <option value="TVET/Vocational">TVET/Vocational Track</option>
            </select>
            <input
              type="text"
              placeholder="House"
              value={house}
              onChange={(e) => setHouse(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="Guardian Full Name"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="Guardian Phone (0244...)"
              value={guardianPhone}
              onChange={(e) => setGuardianPhone(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
            />
          </div>
          <button
            type="submit"
            style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Save Pupil & Generate MoMo Ref
          </button>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3.5" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search pupil name, code, MoMo reference, or guardian phone..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-10 pr-4 py-2.5 text-sm min-h-[44px]"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          aria-label="Filter by Class"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm min-h-[44px]"
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.curriculum})
            </option>
          ))}
        </select>
        <select
          value={curriculumFilter}
          onChange={(e) => setCurriculumFilter(e.target.value as '' | ClassCurriculum)}
          aria-label="Filter by Curriculum"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm min-h-[44px]"
        >
          <option value="">All Curricula</option>
          <option value="GES">GES Curriculum</option>
          <option value="International">International</option>
          <option value="TVET/Vocational">TVET/Vocational</option>
        </select>
      </div>

      {/* Selected Student Profile Display */}
      {selectedStudent && (
        <section
          aria-label="Student Profile Display"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <div
                className="w-11 h-11 rounded-lg flex items-center justify-center text-sm font-bold shrink-0"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              >
                {selectedStudent.firstName.charAt(0)}
                {selectedStudent.lastName.charAt(0)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {selectedStudent.firstName} {selectedStudent.lastName}
                  </h2>
                  <SchoolLevelBadge level={selectedStudent.level} />
                  <CurriculumBadge
                    curriculum={resolveStudentCurriculum(selectedStudent)}
                    variant="detailed"
                    isOverride={Boolean(selectedStudent.curriculumOverride)}
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Code <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{selectedStudent.studentCode}</span> ·{' '}
                  {selectedStudent.className} ({formatSchoolLevel(selectedStudent.level)}) · {selectedStudent.house} ·{' '}
                  {selectedStudent.curriculumOverride
                    ? `Custom pupil override (Class default: ${classMap.get(selectedStudent.classId)?.curriculum ?? 'GES'})`
                    : `Inherited from ${selectedStudent.className}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {canManage && (
                <button
                  type="button"
                  onClick={() => (editingRecord ? setEditingRecord(false) : openEditStudent(selectedStudent))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  {editingRecord ? 'Close Editor' : 'Edit Pupil Record'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(false);
                  setSelectedStudentId(null);
                }}
                aria-label="Close pupil profile"
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-500 dark:text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:bg-[#161F33] hover:text-slate-700 dark:text-slate-200"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {editingRecord && canManage && (
            <form
              onSubmit={(e) => handleSaveStudentEdit(e, selectedStudent)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Update Pupil &amp; Guardian Registration Record
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  Parent &amp; Student portal access custody: Head / Principal &amp; Admin / IT Office
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  placeholder="First Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  required
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  placeholder="Last Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                />
                <select
                  value={editClassId}
                  onChange={(e) => setEditClassId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.curriculum})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={editHouse}
                  onChange={(e) => setEditHouse(e.target.value)}
                  placeholder="House"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  required
                  value={editGuardianName}
                  onChange={(e) => setEditGuardianName(e.target.value)}
                  placeholder="Guardian Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  required
                  value={editGuardianPhone}
                  onChange={(e) => setEditGuardianPhone(e.target.value)}
                  placeholder="Guardian Phone"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-mono min-h-[38px]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={savingRecord}
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px]"
                >
                  {savingRecord ? 'Saving...' : 'Save Pupil Record'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
              <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-medium">Unique MoMo Reference</div>
              <div className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-1">{selectedStudent.momoRef}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
              <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-medium">Primary Guardian</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-1">{selectedStudent.guardianName}</div>
              <div className="font-mono text-slate-600 dark:text-slate-300 mt-0.5">{selectedStudent.guardianPhone}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
              <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-medium">Act 843 Data Consent</div>
              <div className="flex items-center gap-2 mt-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <UserCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  SMS: {selectedStudent.dpaConsentSms ? 'Granted' : 'Withheld'} · Photo:{' '}
                  {selectedStudent.dpaConsentPhoto ? 'Granted' : 'Withheld'}
                </span>
              </div>
            </div>
            {canEditCurriculum && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3 space-y-2">
                <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-medium">Pupil & Department Curriculum Flag</div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      {label: 'Class Default', value: null},
                      {label: 'GES', value: 'GES' as const},
                      {label: 'International', value: 'International' as const},
                      {label: 'TVET/Vocational', value: 'TVET/Vocational' as const},
                    ] as const
                  ).map((opt) => {
                    const isActive =
                      opt.value === null
                        ? !selectedStudent.curriculumOverride
                        : selectedStudent.curriculumOverride === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={updatingCurriculum}
                        onClick={() => handleUpdateStudentCurriculum(selectedStudent, opt.value)}
                        className={`px-2.5 py-1 rounded border text-[11px] font-semibold whitespace-nowrap shrink-0 transition ${
                          isActive
                            ? opt.value === 'TVET/Vocational'
                              ? 'border-amber-900 bg-amber-900 text-white'
                              : 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {isLeadershipRole(user.role) &&
                  (() => {
                    const stuClass = classMap.get(selectedStudent.classId);
                    if (!stuClass || stuClass.curriculum === 'TVET/Vocational') return null;
                    return (
                      <button
                        type="button"
                        disabled={updatingCurriculum}
                        onClick={() => handleFlagClassAsTvet(stuClass)}
                        className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap"
                      >
                        <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
                        Flag {stuClass.name} Dept as TVET/Vocational
                      </button>
                    );
                  })()}
              </div>
            )}
          </div>

          {/* Real-Time Student Restriction Controls */}
          {(() => {
            const stuActiveHolds = restrictions.filter(
              (r) => r.studentId === selectedStudent.id && r.isActive,
            );
            return (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                    <span>Real-Time Student Tab Restrictions</span>
                  </div>
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                    {stuActiveHolds.length > 0 ? `${stuActiveHolds.length} active hold(s)` : 'Clear — full Student Tab access'}
                  </span>
                </div>

                {stuActiveHolds.length > 0 && (
                  <div className="space-y-2">
                    {stuActiveHolds.map((rst) => (
                      <div
                        key={rst.id}
                        className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 text-xs">
                          <div className="font-bold text-red-900 dark:text-red-200 capitalize">
                            <Lock className="w-3.5 h-3.5 inline mr-1.5" aria-hidden="true" />
                            {rst.category.replace('_', ' ')} ·{' '}
                            {[
                              rst.blockPortal ? 'Full Portal' : null,
                              rst.blockGrades ? 'Grades/PDF' : null,
                              rst.blockLibrary ? 'Library' : null,
                              rst.blockHomework ? 'Homework' : null,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                          <div className="text-red-800 dark:text-red-300">{rst.reason}</div>
                          <div className="text-[11px] text-red-700 dark:text-red-400 font-mono">
                            Issued by {rst.restrictedByName}
                          </div>
                        </div>
                        {canRestrict && (
                          <button
                            type="button"
                            disabled={rstBusy}
                            onClick={() => handleLiftRestriction(rst)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-700/80 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0 min-h-[36px]"
                          >
                            <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                            Lift Hold Now
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canRestrict && (
                  <form
                    onSubmit={(e) => handleApplyRestriction(e, selectedStudent)}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={rstCategory}
                        onChange={(e) => setRstCategory(e.target.value as StudentRestrictionCategory)}
                        aria-label="Restriction Category"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-medium min-h-[40px]"
                      >
                        <option value="fees_arrears">Fees Arrears Hold</option>
                        <option value="disciplinary">Disciplinary Hold</option>
                        <option value="library_overdue">Library Overdue Hold</option>
                        <option value="exam_hold">Exam Clearance Hold</option>
                        <option value="portal_locked">Full Portal Lock</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={rstReason}
                        onChange={(e) => setRstReason(e.target.value)}
                        placeholder="Reason displayed live on Student Tab..."
                        className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[40px]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rstBlockPortal}
                            onChange={(e) => setRstBlockPortal(e.target.checked)}
                          />
                          Block Full Portal
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rstBlockGrades}
                            onChange={(e) => setRstBlockGrades(e.target.checked)}
                          />
                          Block Grades & PDF
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rstBlockLibrary}
                            onChange={(e) => setRstBlockLibrary(e.target.checked)}
                          />
                          Block Library
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rstBlockHomework}
                            onChange={(e) => setRstBlockHomework(e.target.checked)}
                          />
                          Block Homework
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={rstBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        Enforce Restriction Live
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* Directory Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="px-4 py-3">Pupil</th>
                <th className="px-4 py-3">Class & Curriculum</th>
                <th className="px-4 py-3">Unique MoMo Ref</th>
                <th className="px-4 py-3">Guardian</th>
                <th className="px-4 py-3">Act 843 Consent</th>
                <th className="px-4 py-3 text-right">Profile & DSAR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No pupils match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const effectiveCurr = resolveStudentCurriculum(s);
                  const isSelected = selectedStudentId === s.id;
                  const activeHold = restrictions.find((r) => r.studentId === s.id && r.isActive);
                  return (
                    <tr
                      key={s.id}
                      className={isSelected ? 'bg-slate-50/90 dark:bg-[#161F33]' : 'hover:bg-slate-50 dark:bg-[#161F33]'}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedStudentId(s.id)}
                          className="text-left group"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900 dark:text-white group-hover:underline">
                              {s.firstName} {s.lastName}
                            </span>
                            {activeHold && (
                              <span className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 dark:text-red-300 whitespace-nowrap">
                                <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                Restricted
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">
                            {s.studentCode} · {s.house}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {s.className} · {formatSchoolLevel(s.level)}
                          </span>
                          <CurriculumBadge
                            curriculum={effectiveCurr}
                            isOverride={Boolean(s.curriculumOverride)}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">{s.momoRef}</td>
                      <td className="px-4 py-3">
                        <div className="text-slate-900 dark:text-white">{s.guardianName}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">{s.guardianPhone}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => handleToggleConsent(s, 'sms')}
                            className={`px-2.5 py-1 rounded border font-medium whitespace-nowrap shrink-0 ${
                              s.dpaConsentSms ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            SMS: {s.dpaConsentSms ? 'Yes' : 'No'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleConsent(s, 'photo')}
                            className={`px-2.5 py-1 rounded border font-medium whitespace-nowrap shrink-0 ${
                              s.dpaConsentPhoto ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            Photo: {s.dpaConsentPhoto ? 'Yes' : 'No'}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedStudentId(s.id)}
                            className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:underline whitespace-nowrap"
                          >
                            {isSelected ? 'Viewing' : 'Profile'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportDsar(s)}
                            className="text-xs font-semibold hover:underline whitespace-nowrap"
                            style={{color: 'var(--ui-accent-link)'}}
                          >
                            Export JSON
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
