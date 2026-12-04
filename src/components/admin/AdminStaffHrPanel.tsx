import React, {useCallback, useEffect, useState} from 'react';
import {AlertCircle, Award, Briefcase, CheckCircle2, Clock, QrCode, UserCheck} from 'lucide-react';
import type {
  RecruitmentCandidate,
  RecruitmentVacancy,
  School,
  SchoolBranch,
  StaffHrProfile,
  StaffPerformanceAppraisal,
  UserRole,
} from '../../../shared/types';
import {apiJson} from '../../lib/api';

interface StaffHrPanelProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
  branches: SchoolBranch[];
  onNavigate: (tab: string) => void;
}

type HrSubTab = 'directory' | 'checklists' | 'recruitment' | 'appraisals';

export const AdminStaffHrPanel: React.FC<StaffHrPanelProps> = ({user, school, branches, onNavigate}) => {
  const [subTab, setSubTab] = useState<HrSubTab>('directory');
  const [profiles, setProfiles] = useState<StaffHrProfile[]>([]);
  const [vacancies, setVacancies] = useState<RecruitmentVacancy[]>([]);
  const [candidates, setCandidates] = useState<RecruitmentCandidate[]>([]);
  const [appraisals, setAppraisals] = useState<StaffPerformanceAppraisal[]>([]);
  const [checkInMethod, setCheckInMethod] = useState<'QR Gate Badge' | 'Geo-Fenced Mobile' | 'Biometric / Office Console'>('QR Gate Badge');
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Vacancy & Candidate forms
  const [vacTitle, setVacTitle] = useState('');
  const [vacDept, setVacDept] = useState('Academics');
  const [vacDesig, setVacDesig] = useState('Teacher / Lecturer');
  const [vacClose, setVacClose] = useState(new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10));

  const [candVacId, setCandVacId] = useState('');
  const [candName, setCandName] = useState('');
  const [candEmail, setCandEmail] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [candQual, setCandQual] = useState('');

  // Appraisal form
  const [aprStaffId, setAprStaffId] = useState('');
  const [aprPeriod, setAprPeriod] = useState(`${school.activeTerm} ${school.academicYear}`);
  const [aprGoals, setAprGoals] = useState('');
  const [aprObs, setAprObs] = useState('');
  const [apr360, setApr360] = useState('');
  const [aprScore, setAprScore] = useState('88');
  const [aprRating, setAprRating] = useState<StaffPerformanceAppraisal['rating']>('Exceeds Expectations');

  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);

  const loadHrData = useCallback(async () => {
    try {
      const [hr, apr] = await Promise.all([
        apiJson<StaffHrProfile[]>('/api/admin/staff-hr', {schoolId: school.id}),
        apiJson<StaffPerformanceAppraisal[]>('/api/admin/appraisals', {schoolId: school.id}),
      ]);
      setProfiles(hr.data);
      setAppraisals(apr.data);
      if (hr.data.length > 0 && !aprStaffId) setAprStaffId(hr.data[0].userId);

      if (isLeadership) {
        const rec = await apiJson<{vacancies: RecruitmentVacancy[]; candidates: RecruitmentCandidate[]}>('/api/admin/recruitment', {
          schoolId: school.id,
        });
        setVacancies(rec.data.vacancies);
        setCandidates(rec.data.candidates);
        if (rec.data.vacancies.length > 0 && !candVacId) setCandVacId(rec.data.vacancies[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load HR profiles');
    }
  }, [school.id, isLeadership, aprStaffId, candVacId]);

  useEffect(() => {
    loadHrData();
  }, [loadHrData]);

  const handleStaffCheckIn = async (targetUserId?: string) => {
    setErrorMsg('');
    try {
      await apiJson('/api/admin/staff-hr/check-in', {
        method: 'POST',
        body: {
          userId: targetUserId,
          method: checkInMethod,
          geoLocation: `${branches[0]?.name || 'Main Campus'} (Verified)`,
        },
      });
      setFeedback(`Attendance check-in recorded via ${checkInMethod}.`);
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Check-in failed');
    }
  };

  const handleToggleChecklist = async (
    profile: StaffHrProfile,
    kind: 'onboardingChecklist' | 'offboardingChecklist',
    idx: number,
  ) => {
    setErrorMsg('');
    const next = profile[kind].map((item, i) => (i === idx ? {...item, completed: !item.completed} : item));
    try {
      await apiJson(`/api/admin/staff-hr/${profile.userId}`, {
        method: 'PATCH',
        body: {[kind]: next},
      });
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update checklist');
    }
  };

  const handleCreateVacancy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/recruitment/vacancies', {
        method: 'POST',
        body: {
          title: vacTitle,
          department: vacDept,
          designation: vacDesig,
          employmentType: 'Full-Time',
          closingDate: vacClose,
        },
      });
      setVacTitle('');
      setFeedback('Vacancy published to recruitment desk.');
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create vacancy');
    }
  };

  const handleAddCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/recruitment/candidates', {
        method: 'POST',
        body: {
          vacancyId: candVacId,
          candidateName: candName,
          email: candEmail,
          phone: candPhone,
          qualificationSummary: candQual,
        },
      });
      setCandName('');
      setCandEmail('');
      setCandPhone('');
      setCandQual('');
      setFeedback('Candidate added to shortlist.');
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register candidate');
    }
  };

  const handleAdvanceCandidate = async (id: string, stage: RecruitmentCandidate['stage'], score?: number) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/recruitment/candidates/${id}`, {
        method: 'PATCH',
        body: {stage, interviewScore: score},
      });
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to advance candidate');
    }
  };

  const handleCreateAppraisal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/appraisals', {
        method: 'POST',
        body: {
          staffUserId: aprStaffId,
          reviewPeriod: aprPeriod,
          goalsSummary: aprGoals,
          observationNotes: aprObs,
          feedback360Summary: apr360,
          overallScore: Number(aprScore) || 85,
          rating: aprRating,
        },
      });
      setAprGoals('');
      setAprObs('');
      setApr360('');
      setFeedback('360° performance appraisal recorded.');
      await loadHrData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record appraisal');
    }
  };

  const cutoffMs = Date.now() + 45 * 86400000;
  const expiringCerts = profiles.flatMap((p) =>
    p.certifications
      .filter((c) => new Date(c.expiryDate).getTime() <= cutoffMs)
      .map((c) => ({staff: p.fullName, ...c})),
  );

  return (
    <div className="space-y-5">
      {/* Staff Check-in & Payroll Integration Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <QrCode className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          <span className="font-semibold text-slate-700 dark:text-slate-200">Staff Duty Check-In:</span>
          <select
            value={checkInMethod}
            onChange={(e) => setCheckInMethod(e.target.value as typeof checkInMethod)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="QR Gate Badge">QR Gate Badge</option>
            <option value="Geo-Fenced Mobile">Geo-Fenced Mobile</option>
            <option value="Biometric / Office Console">Biometric / Office Console</option>
          </select>
          <button
            type="button"
            onClick={() => handleStaffCheckIn()}
            className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            Clock In Now
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('payroll')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Payroll & SSNIT Salaries →
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-2.5 text-xs font-medium text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {expiringCerts.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs space-y-1">
          <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Certification & License Expiry Alerts ({expiringCerts.length} due within 45 days)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[11px] text-amber-800 dark:text-amber-200">
            {expiringCerts.map((c, idx) => (
              <div key={idx}>• {c.staff}: {c.name} ({c.issuer}) — Expires {c.expiryDate}</div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {(
          [
            ['directory', `Staff HR Profiles (${profiles.length})`],
            ['checklists', 'Onboarding & Offboarding'],
            ['recruitment', `Recruitment (${vacancies.length} Open)`],
            ['appraisals', `360° Appraisals (${appraisals.length})`],
          ] as Array<[HrSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === id ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. Directory & Certifications */}
      {subTab === 'directory' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => (
            <div key={p.userId} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-950 dark:text-white">{p.fullName}</div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {p.designation || p.role} · {p.department || 'School-Wide'} · {p.branchName}
                  </div>
                </div>
                <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-blue-400">{p.employeeCode}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div>Contract: <strong>{p.contractType}</strong></div>
                <div>Leave Balance: <strong className="font-mono">{p.annualLeaveBalance} days</strong></div>
                <div>Reports To: <strong>{p.reportsToName || 'Board / Proprietor'}</strong></div>
                <div>2FA: <strong>{p.twoFactorEnabled ? 'Enabled' : 'Standard'}</strong></div>
              </div>
              {p.qualifications && <div className="text-[11px] text-slate-500 dark:text-slate-400">Qualifications: {p.qualifications}</div>}
              {p.certifications.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {p.certifications.map((c, idx) => (
                    <div key={idx} className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-700 dark:text-slate-300">{c.name} ({c.issuer})</span>
                      <span className="text-slate-500 dark:text-slate-400">Exp: {c.expiryDate}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {p.lastCheckInAt ? `Checked in ${p.lastCheckInAt.slice(0, 16).replace('T', ' ')} (${p.lastCheckInMethod})` : 'Not clocked in today'}
                </span>
                {isLeadership && (
                  <button
                    type="button"
                    onClick={() => handleStaffCheckIn(p.userId)}
                    className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    Mark Present
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Onboarding & Offboarding */}
      {subTab === 'checklists' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => (
            <div key={p.userId} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3 text-xs">
              <div className="font-bold text-sm text-slate-950 dark:text-white">{p.fullName} — {p.designation}</div>
              <div className="space-y-1.5">
                <div className="font-semibold text-emerald-700 dark:text-emerald-400 uppercase text-[11px]">Onboarding Steps</div>
                {p.onboardingChecklist.map((item, idx) => (
                  <label key={idx} className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isLeadership}
                      checked={item.completed}
                      onChange={() => handleToggleChecklist(p, 'onboardingChecklist', idx)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="font-semibold text-slate-500 dark:text-slate-400 uppercase text-[11px]">Offboarding / Exit Controls</div>
                {p.offboardingChecklist.map((item, idx) => (
                  <label key={idx} className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isLeadership}
                      checked={item.completed}
                      onChange={() => handleToggleChecklist(p, 'offboardingChecklist', idx)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. Recruitment Module */}
      {subTab === 'recruitment' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {isLeadership && (
            <div className="space-y-4">
              <form onSubmit={handleCreateVacancy} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2.5 text-xs">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  Post Staff Vacancy
                </h3>
                <input required value={vacTitle} onChange={(e) => setVacTitle(e.target.value)} placeholder="Vacancy title" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <input required value={vacDept} onChange={(e) => setVacDept(e.target.value)} placeholder="Department" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <input type="date" value={vacClose} onChange={(e) => setVacClose(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
                </div>
                <input required value={vacDesig} onChange={(e) => setVacDesig(e.target.value)} placeholder="Designation" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-2">
                  Publish Vacancy
                </button>
              </form>

              <form onSubmit={handleAddCandidate} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2.5 text-xs">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Log Applicant</h3>
                <select required value={candVacId} onChange={(e) => setCandVacId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                  {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
                </select>
                <input required value={candName} onChange={(e) => setCandName(e.target.value)} placeholder="Candidate Name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <input required type="email" value={candEmail} onChange={(e) => setCandEmail(e.target.value)} placeholder="Email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <input required value={candPhone} onChange={(e) => setCandPhone(e.target.value)} placeholder="Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
                </div>
                <input value={candQual} onChange={(e) => setCandQual(e.target.value)} placeholder="Qualifications summary" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-semibold py-2">
                  Add Candidate
                </button>
              </form>
            </div>
          )}

          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-4 text-xs">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Active Vacancies & Candidate Pipeline</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {vacancies.map((v) => (
                <div key={v.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="font-bold text-slate-900 dark:text-white">{v.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{v.department} · {v.employmentType} · Closes {v.closingDate}</div>
                  <div className="mt-1 font-mono text-[11px] text-blue-700 dark:text-blue-400">{v.applicantsCount} applicants · {v.status.toUpperCase()}</div>
                </div>
              ))}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {candidates.map((c) => (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{c.candidateName} · <span className="text-blue-700 dark:text-blue-400">{c.vacancyTitle}</span></div>
                    <div className="text-slate-500 dark:text-slate-400">{c.qualificationSummary} · {c.email} · {c.phone}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase text-slate-700 dark:text-slate-200">
                      {c.stage.replace('_', ' ')}{c.interviewScore !== null ? ` (${c.interviewScore}%)` : ''}
                    </span>
                    {isLeadership && c.stage !== 'hired' && (
                      <button
                        type="button"
                        onClick={() => handleAdvanceCandidate(c.id, c.stage === 'applied' ? 'interviewed' : 'offer_sent', c.interviewScore ?? 86)}
                        className="rounded bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        {c.stage === 'applied' ? 'Score Interview' : 'Issue Offer'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. 360° Appraisals */}
      {subTab === 'appraisals' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {isLeadership && (
            <form onSubmit={handleCreateAppraisal} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2.5 text-xs">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Record 360° Appraisal
              </h3>
              <select value={aprStaffId} onChange={(e) => setAprStaffId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                {profiles.map((p) => <option key={p.userId} value={p.userId}>{p.fullName} ({p.designation})</option>)}
              </select>
              <input value={aprPeriod} onChange={(e) => setAprPeriod(e.target.value)} placeholder="Review Period" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              <textarea required rows={2} value={aprGoals} onChange={(e) => setAprGoals(e.target.value)} placeholder="Term goals & KPIs..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              <textarea rows={2} value={aprObs} onChange={(e) => setAprObs(e.target.value)} placeholder="Classroom / operational observation..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              <textarea rows={2} value={apr360} onChange={(e) => setApr360(e.target.value)} placeholder="Peer, HOD & parent 360° feedback..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={0} max={100} value={aprScore} onChange={(e) => setAprScore(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
                <select value={aprRating} onChange={(e) => setAprRating(e.target.value as StaffPerformanceAppraisal['rating'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white">
                  <option value="Outstanding">Outstanding</option>
                  <option value="Exceeds Expectations">Exceeds Expectations</option>
                  <option value="Meets Expectations">Meets Expectations</option>
                  <option value="Needs Support">Needs Support</option>
                </select>
              </div>
              <button type="submit" className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-2">
                Save Appraisal
              </button>
            </form>
          )}

          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3 text-xs">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              Performance Appraisal & CPD Linkage
            </h3>
            {appraisals.map((a) => (
              <div key={a.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900 dark:text-white">{a.staffName} · {a.designation}</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {a.overallScore}% · {a.rating}
                  </div>
                </div>
                <div className="text-slate-600 dark:text-slate-300"><strong>Goals:</strong> {a.goalsSummary}</div>
                {a.observationNotes && <div className="text-slate-600 dark:text-slate-300"><strong>Observations:</strong> {a.observationNotes}</div>}
                {a.feedback360Summary && <div className="text-slate-600 dark:text-slate-300"><strong>360° Feedback:</strong> {a.feedback360Summary}</div>}
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Period: {a.reviewPeriod} · Reviewed by {a.reviewerName} on {a.reviewedAt.slice(0, 10)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
