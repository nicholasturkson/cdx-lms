import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  ScanText,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AdmissionApplication,
  ClassCurriculum,
  School,
  SchoolBranch,
  SchoolClass,
  SchoolLevel,
  Student,
  UserRole,
} from '../../../shared/types';
import {apiJson} from '../../lib/api';
import {downloadOfferLetterPdf} from '../../lib/pdfReportCard';

interface AdmissionsPanelProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
  classes: SchoolClass[];
  branches: SchoolBranch[];
  onNavigate: (tab: string) => void;
}

interface EnrolledCredentials {
  applicationId: string;
  studentId: string;
  studentCode: string;
  momoRef: string;
  className: string;
  studentEmail: string;
  parentEmail: string;
  linkedExistingParent: boolean;
  temporaryPortalPassword: string;
}

export const AdminAdmissionsPanel: React.FC<AdmissionsPanelProps> = ({user, school, classes, branches, onNavigate}) => {
  const [applications, setApplications] = useState<AdmissionApplication[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [showWizard, setShowWizard] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [lastCredentials, setLastCredentials] = useState<EnrolledCredentials | null>(null);

  // Form wizard state
  const [branchId, setBranchId] = useState<string>(branches[0]?.id ?? '');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<'M' | 'F'>('F');
  const [dob, setDob] = useState('2013-04-15');
  const [previousSchool, setPreviousSchool] = useState('');
  const [targetLevel, setTargetLevel] = useState<SchoolLevel>('Primary');
  const [targetClassId, setTargetClassId] = useState<string>(classes[0]?.id ?? '');
  const [curriculumPref, setCurriculumPref] = useState<ClassCurriculum>('GES');
  const [programme, setProgramme] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianRel, setGuardianRel] = useState('Mother');
  const [emergName, setEmergName] = useState('');
  const [emergPhone, setEmergPhone] = useState('');
  const [medicalConditions, setMedicalConditions] = useState('None declared');
  const [specialNeeds, setSpecialNeeds] = useState('None');
  const [consentPhoto, setConsentPhoto] = useState(true);
  const [consentData, setConsentData] = useState(true);
  const [consentTrips, setConsentTrips] = useState(false);
  const [consentSignature, setConsentSignature] = useState('');
  const [docBirth, setDocBirth] = useState('Verified Scan');
  const [docResults, setDocResults] = useState('Verified Scan');

  const isCustodian = user.role === 'head_principal' || user.role === 'school_admin';
  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);

  const loadAdmissions = useCallback(async () => {
    try {
      const [apps, stus] = await Promise.all([
        apiJson<AdmissionApplication[]>('/api/admin/admissions', {schoolId: school.id}),
        apiJson<Student[]>('/api/students', {schoolId: school.id}),
      ]);
      setApplications(apps.data);
      setStudents(stus.data);
      if (classes.length > 0 && !targetClassId) setTargetClassId(classes[0].id);
      if (branches.length > 0 && !branchId) setBranchId(branches[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admissions pipeline');
    }
  }, [school.id, classes, branches, targetClassId, branchId]);

  useEffect(() => {
    loadAdmissions();
  }, [loadAdmissions]);

  const handleOcrAutofill = async () => {
    setErrorMsg('');
    setOcrBusy(true);
    try {
      const {data} = await apiJson<{
        firstName: string;
        lastName: string;
        gender: string;
        dob: string;
        previousSchool: string;
        guardianName: string;
        guardianPhone: string;
        medicalNotes: string;
      }>('/api/admin/admissions/ocr-extract', {
        method: 'POST',
        body: {documentText: ocrText},
      });
      if (data.firstName) setFirstName(data.firstName);
      if (data.lastName) setLastName(data.lastName);
      if (data.gender === 'M' || data.gender === 'F') setGender(data.gender);
      if (data.dob) setDob(data.dob);
      if (data.previousSchool) setPreviousSchool(data.previousSchool);
      if (data.guardianName) setGuardianName(data.guardianName);
      if (data.guardianPhone) setGuardianPhone(data.guardianPhone);
      if (data.medicalNotes) setMedicalConditions(data.medicalNotes);
      setFeedback('Document OCR auto-filled applicant details cleanly.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document OCR failed');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleSaveApplication = async (mode: 'draft' | 'submitted') => {
    setErrorMsg('');
    setFeedback('');
    try {
      const {data} = await apiJson<AdmissionApplication>('/api/admin/admissions', {
        method: 'POST',
        body: {
          branchId: branchId || null,
          stepCompleted: wizardStep,
          status: mode,
          firstName,
          lastName,
          gender,
          dob,
          previousSchool,
          targetLevel,
          targetClassId,
          curriculumPreference: curriculumPref,
          programme,
          guardianName,
          guardianPhone,
          guardianEmail,
          guardianRelationship: guardianRel,
          emergencyContactName: emergName || guardianName,
          emergencyContactPhone: emergPhone || guardianPhone,
          medicalConditions,
          specialNeeds,
          documents: {birthCert: docBirth, idCard: 'Pending', previousResults: docResults, passportPhoto: 'Uploaded'},
          registrationFeeGhs: 250,
          consentPhoto,
          consentData,
          consentTrips,
          consentSignature: consentSignature || guardianName,
        },
      });
      setFeedback(
        data.status === 'waitlisted'
          ? `Application ${data.applicationNo} placed on Waitlist (requested class is at capacity).`
          : `Application ${data.applicationNo} saved as ${data.status}.`,
      );
      setFirstName('');
      setLastName('');
      setGuardianName('');
      setGuardianPhone('');
      setGuardianEmail('');
      setShowWizard(false);
      setWizardStep(1);
      await loadAdmissions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save application');
    }
  };

  const handleUpdateApplication = async (id: string, patch: Record<string, unknown>, message: string) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/admissions/${id}`, {method: 'PATCH', body: patch});
      setFeedback(message);
      await loadAdmissions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update application');
    }
  };

  const handlePayRegistrationFee = async (id: string, channel: 'MTN MoMo' | 'Bank Transfer' | 'Visa / Mastercard') => {
    setErrorMsg('');
    try {
      const {data} = await apiJson<{feeReceiptNo: string}>(`/api/admin/admissions/${id}/pay-fee`, {
        method: 'POST',
        body: {channel},
      });
      setFeedback(`Registration fee paid via ${channel}. Receipt: ${data.feeReceiptNo}`);
      await loadAdmissions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const handleEnrolApplicant = async (app: AdmissionApplication) => {
    setErrorMsg('');
    setFeedback('');
    try {
      const {data} = await apiJson<EnrolledCredentials>(`/api/admin/admissions/${app.id}/enrol`, {
        method: 'POST',
        body: {
          classId: app.targetClassId || classes[0]?.id,
          house: 'Nkrumah House',
          tuitionDueGhs: 1750,
        },
      });
      setLastCredentials(data);
      setFeedback(`Enrolled ${app.firstName} ${app.lastName} as ${data.studentCode} and auto-provisioned portals.`);
      await loadAdmissions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to enrol applicant');
    }
  };

  const handleExportAdmissionsCsv = () => {
    const rows = [
      ['App No', 'First Name', 'Last Name', 'Level', 'Class', 'Status', 'Guardian', 'Phone', 'Fee Status', 'Duplicate Warning'],
      ...applications.map((a) => [
        a.applicationNo,
        a.firstName,
        a.lastName,
        a.targetLevel,
        a.targetClassName,
        a.status,
        a.guardianName,
        a.guardianPhone,
        a.feePaymentStatus,
        a.duplicateWarning,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admissions-pipeline-${school.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = applications.filter((a) => statusFilter === 'all' || a.status === statusFilter);

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="all">All Applications ({applications.length})</option>
            <option value="draft">Drafts ({applications.filter((a) => a.status === 'draft').length})</option>
            <option value="submitted">Submitted ({applications.filter((a) => a.status === 'submitted').length})</option>
            <option value="interview_scheduled">Interviewing ({applications.filter((a) => a.status === 'interview_scheduled').length})</option>
            <option value="offered">Offered ({applications.filter((a) => a.status === 'offered').length})</option>
            <option value="waitlisted">Waitlisted ({applications.filter((a) => a.status === 'waitlisted').length})</option>
            <option value="enrolled">Enrolled ({applications.filter((a) => a.status === 'enrolled').length})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Bulk Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportAdmissionsCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Pipeline
          </button>
          <button
            type="button"
            onClick={() => setShowWizard((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            {showWizard ? 'Hide Application Form' : 'New Online Application'}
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

      {/* Welcome Pack Credentials Box after Enrolment */}
      {lastCredentials && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Auto-Provisioned Portal Welcome Pack — {lastCredentials.className}
            </div>
            <button type="button" onClick={() => setLastCredentials(null)} className="text-[11px] underline text-slate-600 dark:text-slate-300">
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px]">
            <div>Learner ID: <strong>{lastCredentials.studentCode}</strong> · MoMo: {lastCredentials.momoRef}</div>
            <div>Learner Login: <strong>{lastCredentials.studentEmail}</strong></div>
            <div>
              Parent Login: <strong>{lastCredentials.parentEmail}</strong>{' '}
              {lastCredentials.linkedExistingParent ? '(Linked existing multi-child parent)' : `(Temp pass: ${lastCredentials.temporaryPortalPassword})`}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Step Online Application Wizard */}
      {showWizard && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Multi-Step Learner Application Portal</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Supports save-and-resume, Gemini document OCR auto-fill, duplicate checks, and Act 843 digital consent.</p>
            </div>
            <div className="flex gap-1.5">
              {([1, 2, 3, 4] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => setWizardStep(step)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    wizardStep === step ? 'bg-blue-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Step {step}
                </button>
              ))}
            </div>
          </div>

          {wizardStep === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3 space-y-2">
                <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <ScanText className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  Document OCR Auto-Fill (Birth Certificate / Transcript Text)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={ocrText}
                    onChange={(e) => setOcrText(e.target.value)}
                    placeholder="Paste birth certificate or previous report text to extract fields..."
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={ocrBusy || !ocrText.trim()}
                    onClick={handleOcrAutofill}
                    className="rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-1.5 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {ocrBusy ? 'Extracting...' : 'Extract with Gemini OCR'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">First Name</label>
                <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Last Name</label>
                <input required value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Gender</label>
                  <select value={gender} onChange={(e) => setGender(e.target.value as 'M' | 'F')} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="F">Female</option>
                    <option value="M">Male</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Date of Birth</label>
                  <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Previous School</label>
                <input value={previousSchool} onChange={(e) => setPreviousSchool(e.target.value)} placeholder="Previous institution" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Campus Branch</label>
                <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white">
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Target Class</label>
                <select value={targetClassId} onChange={(e) => setTargetClassId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white">
                  {classes.map((c) => {
                    const count = students.filter((s) => s.classId === c.id).length;
                    return (
                      <option key={c.id} value={c.id}>
                        {c.name} ({count}/{c.capacity ?? 40})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Guardian Full Name</label>
                <input value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Guardian Phone (Multi-child link key)</label>
                <input value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} placeholder="0244..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Guardian Email</label>
                <input type="email" value={guardianEmail} onChange={(e) => setGuardianEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Relationship</label>
                <input value={guardianRel} onChange={(e) => setGuardianRel(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Emergency Contact Name</label>
                <input value={emergName} onChange={(e) => setEmergName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Emergency Contact Phone</label>
                <input value={emergPhone} onChange={(e) => setEmergPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white" />
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Target Level</label>
                <select value={targetLevel} onChange={(e) => setTargetLevel(e.target.value as SchoolLevel)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white">
                  {['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET'].map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Curriculum Track</label>
                <select value={curriculumPref} onChange={(e) => setCurriculumPref(e.target.value as ClassCurriculum)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white">
                  <option value="GES">GES</option>
                  <option value="International">International</option>
                  <option value="TVET/Vocational">TVET/Vocational</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Programme (SHS / TVET)</label>
                <input value={programme} onChange={(e) => setProgramme(e.target.value)} placeholder="e.g. General Science / Welding" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Medical Conditions / Allergies</label>
                <input value={medicalConditions} onChange={(e) => setMedicalConditions(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Special Educational Needs</label>
                <input value={specialNeeds} onChange={(e) => setSpecialNeeds(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Birth Cert</label>
                  <input value={docBirth} onChange={(e) => setDocBirth(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Results</label>
                  <input value={docResults} onChange={(e) => setDocResults(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                </div>
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={consentData} onChange={(e) => setConsentData(e.target.checked)} />
                  <span>Act 843 Data & SMS Consent</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={consentPhoto} onChange={(e) => setConsentPhoto(e.target.checked)} />
                  <span>School Photo & Yearbook Consent</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={consentTrips} onChange={(e) => setConsentTrips(e.target.checked)} />
                  <span>Educational Excursions Consent</span>
                </label>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Guardian Digital Signature</label>
                <input value={consentSignature} onChange={(e) => setConsentSignature(e.target.value)} placeholder="Type guardian full legal name" className="w-full sm:max-w-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white" />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex gap-2">
              {wizardStep > 1 && (
                <button type="button" onClick={() => setWizardStep((s) => (s - 1) as 1 | 2 | 3 | 4)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Back
                </button>
              )}
              {wizardStep < 4 && (
                <button type="button" onClick={() => setWizardStep((s) => (s + 1) as 1 | 2 | 3 | 4)} className="rounded-lg bg-slate-900 dark:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white">
                  Next Step
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!firstName.trim() || !lastName.trim()}
                onClick={() => handleSaveApplication('draft')}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                Save Draft (Resume Later)
              </button>
              <button
                type="button"
                disabled={!firstName.trim() || !lastName.trim()}
                onClick={() => handleSaveApplication('submitted')}
                className="rounded-lg bg-blue-700 hover:bg-blue-800 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Submit Application
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admissions Pipeline Cards */}
      <div className="space-y-3">
        {filtered.map((app) => (
          <div key={app.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400">{app.applicationNo}</span>
                  <span className="text-sm font-bold text-slate-950 dark:text-white">{app.firstName} {app.lastName}</span>
                  <span className={`font-mono text-[11px] font-bold uppercase ${app.status === 'enrolled' ? 'text-emerald-700 dark:text-emerald-400' : app.status === 'waitlisted' ? 'text-amber-700 dark:text-amber-400' : 'text-blue-700 dark:text-blue-400'}`}>
                    {app.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                  {app.branchName} · Target: <strong>{app.targetClassName || app.targetLevel}</strong> ({app.curriculumPreference}{app.programme ? ` / ${app.programme}` : ''}) · Guardian: {app.guardianName} ({app.guardianPhone})
                </div>
              </div>
              <div className="text-right font-mono text-[11px] text-slate-600 dark:text-slate-300">
                <div>Reg Fee: GHS {app.registrationFeeGhs.toFixed(2)} ({app.feePaymentStatus.toUpperCase()})</div>
                {app.feeReceiptNo && <div className="text-emerald-700 dark:text-emerald-400">Receipt: {app.feeReceiptNo}</div>}
              </div>
            </div>

            {app.duplicateWarning && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Duplicate / Sibling Check: {app.duplicateWarning}</span>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isLeadership && app.status !== 'enrolled' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateApplication(
                        app.id,
                        {
                          status: 'interview_scheduled',
                          interviewDate: new Date().toISOString().slice(0, 10),
                          interviewTime: '10:00',
                          interviewVenue: 'Admissions Room 1',
                          assessmentScore: app.assessmentScore ?? 82,
                        },
                        `Scheduled assessment & recorded score for ${app.firstName}.`,
                      )
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Schedule Interview / Score
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateApplication(
                        app.id,
                        {status: 'offered', decisionNote: 'Admissions Board Offer Issued'},
                        `Issued admission offer to ${app.firstName}.`,
                      )
                    }
                    className="rounded-lg border border-blue-300 dark:border-blue-800 px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap shrink-0"
                  >
                    Issue Offer
                  </button>
                </>
              )}

              {(app.status === 'offered' || app.status === 'accepted' || app.status === 'enrolled') && (
                <button
                  type="button"
                  onClick={() => downloadOfferLetterPdf(school, app)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  Offer Letter PDF
                </button>
              )}

              {app.feePaymentStatus === 'unpaid' && (
                <button
                  type="button"
                  onClick={() => handlePayRegistrationFee(app.id, 'MTN MoMo')}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 px-2.5 py-1.5 font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap shrink-0"
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  Pay Reg Fee (MoMo)
                </button>
              )}

              {isCustodian && app.status !== 'enrolled' && (
                <button
                  type="button"
                  onClick={() => handleEnrolApplicant(app)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 font-semibold text-white whitespace-nowrap shrink-0"
                >
                  <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                  Enrol & Auto-Provision Portals
                </button>
              )}
            </div>

            {/* Orientation Checklist */}
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Orientation Checklist:</span>
              {(['uniformIssued', 'booksIssued', 'deviceIssued', 'idCardPrinted'] as const).map((key) => {
                const labelMap = {
                  uniformIssued: 'Uniform Issued',
                  booksIssued: 'Textbooks Collected',
                  deviceIssued: 'Portal / Device Ready',
                  idCardPrinted: 'ID Card Printed',
                };
                return (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isLeadership}
                      checked={app.orientationChecklist[key]}
                      onChange={(e) =>
                        handleUpdateApplication(
                          app.id,
                          {
                            orientationChecklist: {
                              ...app.orientationChecklist,
                              [key]: e.target.checked,
                            },
                          },
                          `Updated orientation checklist for ${app.firstName}.`,
                        )
                      }
                    />
                    <span>{labelMap[key]}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
