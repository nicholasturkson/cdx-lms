import React, {useState} from 'react';
import {Building2, Check, Globe, Landmark, Plus, Upload, Wrench} from 'lucide-react';
import {
  SCHOOL_LEVEL_OPTIONS,
  type ClassCurriculum,
  type CurriculumTrack,
  type School,
  type SchoolClass,
  type SchoolLevel,
} from '../../shared/types';
import {GHANA_REGIONS, getDistrictsForRegion} from '../../shared/ghanaRegions';
import {apiJson} from '../lib/api';
import {getCampusBrandIconography} from '../lib/autoBrand';
import {CurriculumBadge, SchoolLevelBadge} from '../components/CurriculumBadge';
import {SchoolLogo} from '../components/SchoolLogo';

const CURRICULUM_TRACKS: CurriculumTrack[] = [
  'Cambridge International (Checkpoint / IGCSE / A-Level)',
  'British National (EYFS / Key Stages)',
  'IB Continuum (PYP / MYP / DP)',
  'American / AP Curriculum',
  'Dual Track (Ghana + International)',
  'Ghana National (NaCCA / BECE / WASSCE)',
  'TVET / Technical & Vocational',
];

export const SchoolBrandingView: React.FC<{
  school: School;
  classes: SchoolClass[];
  canEdit: boolean;
  onSchoolUpdated: (school: School) => void;
  onClassesChanged: () => void;
}> = ({school, classes, canEdit, onSchoolUpdated, onClassesChanged}) => {
  const [name, setName] = useState(school.name);
  const [motto, setMotto] = useState(school.motto);
  const [levels, setLevels] = useState<SchoolLevel[]>(school.levels);
  const [curriculumTrack, setCurriculumTrack] = useState(school.curriculumTrack);
  const [region, setRegion] = useState(school.region);
  const [district, setDistrict] = useState(school.district);
  const [activeTerm, setActiveTerm] = useState(school.activeTerm);
  const [academicYear, setAcademicYear] = useState(school.academicYear);
  const [momoMerchantCode, setMomoMerchantCode] = useState(school.momoMerchantCode);
  const [bankName, setBankName] = useState(school.bankName ?? '');
  const [bankAccountName, setBankAccountName] = useState(school.bankAccountName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(school.bankAccountNumber ?? '');
  const [bankBranch, setBankBranch] = useState(school.bankBranch ?? '');
  const [logoUrl, setLogoUrl] = useState(school.logoUrl);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // New class form
  const [newClassName, setNewClassName] = useState('');
  const [newClassLevel, setNewClassLevel] = useState<SchoolLevel>(school.levels[0] ?? 'Primary');
  const [newClassStream, setNewClassStream] = useState('A');
  const [newClassCurriculum, setNewClassCurriculum] = useState<ClassCurriculum>(
    school.curriculumTrack.startsWith('TVET')
      ? 'TVET/Vocational'
      : school.curriculumTrack.startsWith('Ghana National')
        ? 'GES'
        : 'International',
  );
  const [updatingClassId, setUpdatingClassId] = useState<string | null>(null);

  const regionDistricts = getDistrictsForRegion(region);
  const districtOptions =
    district && !regionDistricts.includes(district) ? [district, ...regionDistricts] : regionDistricts;
  const campusProfile = getCampusBrandIconography(levels, curriculumTrack, classes);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setLogoUrl(String(reader.result));
      setStatusMsg('School crest loaded. Click "Save School Profile & Settings" to apply across headers and PDF report cards.');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    try {
      const {data} = await apiJson<School>('/api/school', {
        method: 'PUT',
        body: {
          name,
          motto,
          levels,
          curriculumTrack,
          region,
          district,
          activeTerm,
          academicYear,
          momoMerchantCode,
          bankName,
          bankAccountName,
          bankAccountNumber,
          bankBranch,
          logoUrl,
        },
      });
      onSchoolUpdated(data);
      setStatusMsg('School profile, crest, bank account, and academic settings saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save school settings');
    } finally {
      setSaving(false);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    await apiJson('/api/classes', {
      method: 'POST',
      body: {name: newClassName, level: newClassLevel, stream: newClassStream, curriculum: newClassCurriculum},
    });
    setNewClassName('');
    setStatusMsg(`Added ${newClassName} (${newClassLevel} · ${newClassCurriculum}).`);
    onClassesChanged();
  };

  const handleFlagClassCurriculum = async (cls: SchoolClass, nextCurriculum: ClassCurriculum) => {
    setUpdatingClassId(cls.id);
    setStatusMsg('');
    try {
      await apiJson(`/api/classes/${cls.id}`, {
        method: 'PATCH',
        body: {
          curriculum: nextCurriculum,
          ...(nextCurriculum === 'TVET/Vocational' && cls.level !== 'TVET' ? {level: 'TVET' as SchoolLevel} : {}),
        },
      });
      setStatusMsg(
        nextCurriculum === 'TVET/Vocational'
          ? `Flagged "${cls.name}" as TVET/Vocational department with CTVET badge.`
          : `Updated "${cls.name}" curriculum badge to ${nextCurriculum}.`,
      );
      onClassesChanged();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to update class curriculum');
    } finally {
      setUpdatingClassId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
          School Profile, Crest &amp; Academic Classes
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Configure campus identity, active term, MoMo merchant reference code, and academic classes or TVET departments.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-4 py-3 text-sm text-blue-950 dark:text-blue-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Campus Curriculum & TVET Classification Banner */}
      <section
        aria-label="Campus Curriculum Classification"
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          campusProfile.hasTvet
            ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/70 dark:bg-amber-950/30'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
              campusProfile.hasTvet
                ? 'border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                : 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
            }`}
          >
            {campusProfile.hasTvet ? (
              <Wrench className="w-5 h-5" aria-hidden="true" />
            ) : campusProfile.iconCategory === 'international_global' ? (
              <Globe className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Landmark className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-950 dark:text-white">{campusProfile.badgeTitle}</h2>
              {campusProfile.hasTvet && <CurriculumBadge curriculum="TVET/Vocational" variant="detailed" />}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{campusProfile.badgeSubtitle}</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <SchoolLogo
              logoUrl={logoUrl}
              schoolName={name}
              sizeClass="w-16 h-16"
              isTvet={campusProfile.hasTvet}
            />
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[40px]">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload School Crest
                <input type="file" accept="image/*" disabled={!canEdit} onChange={handleLogoUpload} className="hidden" />
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Crest is private to <strong className="text-slate-800 dark:text-slate-200">{school.name}</strong> ({school.code}) and rendered on printable report cards.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">School Name</label>
              <input
                type="text"
                disabled={!canEdit}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                School Motto / Slogan
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={motto}
                onChange={(e) => setMotto(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Levels Offered
              </label>
              <div className="flex flex-wrap gap-2">
                {SCHOOL_LEVEL_OPTIONS.map((opt) => {
                  const active = levels.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        setLevels((prev) =>
                          prev.includes(opt.value)
                            ? prev.filter((x) => x !== opt.value)
                            : [...prev, opt.value],
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0 ${
                        active
                          ? opt.value === 'TVET'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-blue-700 dark:bg-blue-600 text-white border-blue-700 dark:border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {opt.value === 'TVET' && <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      <span>{opt.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Curriculum Track
              </label>
              <select
                disabled={!canEdit}
                value={curriculumTrack}
                onChange={(e) => setCurriculumTrack(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              >
                {CURRICULUM_TRACKS.map((track) => (
                  <option key={track} value={track}>
                    {track}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Region</label>
              <select
                disabled={!canEdit}
                value={region}
                onChange={(e) => {
                  const nextRegion = e.target.value;
                  setRegion(nextRegion);
                  const nextDistricts = getDistrictsForRegion(nextRegion);
                  if (nextDistricts.length > 0) {
                    setDistrict(nextDistricts[0]);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              >
                {!GHANA_REGIONS.includes(region as (typeof GHANA_REGIONS)[number]) && region && (
                  <option value={region}>{region}</option>
                )}
                {GHANA_REGIONS.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                District / Municipal / Metro
              </label>
              <select
                disabled={!canEdit}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              >
                {districtOptions.map((mmda) => (
                  <option key={mmda} value={mmda}>
                    {mmda}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                MoMo Merchant ID
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={momoMerchantCode}
                onChange={(e) => setMomoMerchantCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  School Receiving Bank Account (Fee Deposits &amp; Transfers)
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Shown to parents &amp; bursary statements
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  list="school-ghana-banks"
                  disabled={!canEdit}
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. GCB Bank PLC"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Account Name
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={bankAccountName}
                  onChange={(e) => setBankAccountName(e.target.value)}
                  placeholder={name || 'School Official Account Name'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bank Account Number
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  placeholder="e.g. 1041130048921"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bank Branch
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={bankBranch}
                  onChange={(e) => setBankBranch(e.target.value)}
                  placeholder="e.g. High Street Branch, Accra"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
            <datalist id="school-ghana-banks">
              <option value="GCB Bank PLC" />
              <option value="Ecobank Ghana PLC" />
              <option value="Stanbic Bank Ghana" />
              <option value="Fidelity Bank Ghana" />
              <option value="Consolidated Bank Ghana" />
              <option value="Absa Bank Ghana" />
              <option value="CalBank PLC" />
              <option value="Zenith Bank Ghana" />
              <option value="Access Bank Ghana" />
              <option value="Republic Bank Ghana" />
            </datalist>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Active Term</label>
              <select
                disabled={!canEdit}
                value={activeTerm}
                onChange={(e) => setActiveTerm(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
                <option value="Term 3">Term 3</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Academic Year
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
          </div>

          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-5 py-2.5 text-sm font-semibold min-h-[44px] transition-colors"
            >
              <Building2 className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Saving...' : 'Save School Profile & Settings'}
            </button>
          )}
        </form>

        {/* Classes & Departments */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Academic Classes &amp; TVET Departments
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {classes.length} total
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {classes.map((cls) => (
              <div key={cls.id} className="py-3 space-y-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-950 dark:text-white">{cls.name}</span>
                      <SchoolLevelBadge level={cls.level} />
                      <CurriculumBadge curriculum={cls.curriculum} />
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Stream {cls.stream} · {cls.teacherName}
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    {cls.studentCount ?? 0} pupils
                  </span>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Department Track:
                    </label>
                    <select
                      aria-label={`Curriculum track for ${cls.name}`}
                      disabled={updatingClassId === cls.id}
                      value={cls.curriculum}
                      onChange={(e) => handleFlagClassCurriculum(cls, e.target.value as ClassCurriculum)}
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2 py-1 text-xs min-h-[34px]"
                    >
                      <option value="GES">GES Curriculum</option>
                      <option value="International">International</option>
                      <option value="TVET/Vocational">TVET/Vocational</option>
                    </select>
                    {cls.curriculum !== 'TVET/Vocational' && (
                      <button
                        type="button"
                        disabled={updatingClassId === cls.id}
                        onClick={() => handleFlagClassCurriculum(cls, 'TVET/Vocational')}
                        className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-2.5 py-1 text-[11px] font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 min-h-[34px] whitespace-nowrap"
                      >
                        <Wrench className="w-3 h-3" aria-hidden="true" />
                        Flag TVET/Vocational
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {canEdit && (
            <form onSubmit={handleAddClass} className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Add New Class or TVET Department
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="e.g. Electrical Engineering Dept"
                  className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                />
                <select
                  value={newClassLevel}
                  onChange={(e) => {
                    const nextLevel = e.target.value as SchoolLevel;
                    setNewClassLevel(nextLevel);
                    if (nextLevel === 'TVET') {
                      setNewClassCurriculum('TVET/Vocational');
                    }
                  }}
                  aria-label="New Class Level"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2 py-2 text-sm min-h-[42px]"
                >
                  <option value="KG">KG</option>
                  <option value="Primary">Primary</option>
                  <option value="JHS">JHS</option>
                  <option value="SHS">SHS</option>
                  <option value="TVET">TVET / Vocational</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newClassStream}
                  onChange={(e) => setNewClassStream(e.target.value)}
                  placeholder="Stream"
                  className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                />
                <select
                  value={newClassCurriculum}
                  onChange={(e) => setNewClassCurriculum(e.target.value as ClassCurriculum)}
                  aria-label="Class Curriculum"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2.5 py-2 text-sm min-h-[42px]"
                >
                  <option value="GES">GES Curriculum</option>
                  <option value="International">International</option>
                  <option value="TVET/Vocational">TVET/Vocational</option>
                </select>
                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-3 py-2 text-xs font-semibold min-h-[42px] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Class / Dept
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
