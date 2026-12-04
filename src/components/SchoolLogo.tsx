import React, {useEffect, useState} from 'react';
import {Wrench} from 'lucide-react';

function getSchoolMonogram(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['and', 'of', 'the', '&'].includes(w.toLowerCase()));
  if (words.length === 0) return 'SC';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export const SchoolLogo: React.FC<{
  logoUrl: string;
  schoolName: string;
  sizeClass?: string;
  isTvet?: boolean;
}> = ({logoUrl, schoolName, sizeClass = 'w-9 h-9', isTvet = false}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  if (!logoUrl || failed) {
    return (
      <div
        className={`${sizeClass} rounded-lg flex flex-col items-center justify-center shrink-0 border font-bold tracking-tight text-xs select-none ${
          isTvet
            ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-300'
            : 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
        }`}
        aria-label={`${schoolName} emblem`}
      >
        {isTvet && <Wrench className="w-3 h-3 mb-0.5 shrink-0" aria-hidden="true" />}
        <span>{getSchoolMonogram(schoolName)}</span>
      </div>
    );
  }

  return (
    <img
      src={logoUrl}
      alt={`${schoolName} crest`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-lg object-contain bg-white p-0.5 border border-slate-200 dark:border-slate-700 shrink-0`}
    />
  );
};
