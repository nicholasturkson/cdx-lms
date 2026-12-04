import React from 'react';
import {Globe, GraduationCap, Landmark, Wrench} from 'lucide-react';
import type {ClassCurriculum, SchoolLevel} from '../../shared/types';
import {formatSchoolLevel} from '../../shared/types';

export const CurriculumBadge: React.FC<{
  curriculum?: ClassCurriculum | null;
  variant?: 'compact' | 'detailed';
  isOverride?: boolean;
}> = ({curriculum = 'GES', variant = 'compact', isOverride = false}) => {
  const isIntl = curriculum === 'International';
  const isTvet = curriculum === 'TVET/Vocational';

  const title = isTvet
    ? 'TVET / Vocational Competency Track (CTVET / Workshop & Technical Trades)'
    : isIntl
      ? 'International Curriculum (Cambridge / British / IB / US)'
      : 'GES Curriculum (NaCCA / BECE / WASSCE)';

  const toneClass = isTvet
    ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-300'
    : isIntl
      ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-300'
      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300';

  const label =
    variant === 'detailed'
      ? isTvet
        ? 'TVET / Vocational Track'
        : isIntl
          ? 'International Curriculum'
          : 'GES Curriculum'
      : isTvet
        ? 'TVET/Vocational'
        : isIntl
          ? 'International'
          : 'GES';

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap shrink-0 ${toneClass}`}
    >
      {isTvet ? (
        <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : isIntl ? (
        <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <Landmark className="w-3 h-3 shrink-0" aria-hidden="true" />
      )}
      <span>
        {label}
        {isOverride ? ' · Custom' : ''}
      </span>
    </span>
  );
};

export const SchoolLevelBadge: React.FC<{
  level?: SchoolLevel | string | null;
}> = ({level}) => {
  if (!level) return null;
  const isTvet = level === 'TVET';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
        isTvet
          ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-300'
          : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
      }`}
    >
      {isTvet ? (
        <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <GraduationCap className="w-3 h-3 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
      )}
      <span>{formatSchoolLevel(level)}</span>
    </span>
  );
};
