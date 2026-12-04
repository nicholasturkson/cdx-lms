import React from 'react';
import type {
  ClassAcademicSummary,
  ClassRevenueBreakdown,
  EnrollmentSnapshotPoint,
} from '../../shared/types';

export const RevenueCollectionChart: React.FC<{
  rows: ClassRevenueBreakdown[];
}> = ({rows}) => {
  if (rows.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        No class billing data available yet.
      </div>
    );
  }

  const maxBilled = Math.max(...rows.map((r) => Math.max(r.billedGhs, r.collectedGhs + r.outstandingGhs)), 1);

  return (
    <div className="space-y-3.5">
      {rows.map((row) => {
        const collectedWidth = Math.round((row.collectedGhs / maxBilled) * 100);
        const outstandingWidth = Math.round((row.outstandingGhs / maxBilled) * 100);
        return (
          <div key={row.classId} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-900 dark:text-white truncate">{row.className}</span>
                <span className="text-slate-500 dark:text-slate-400 font-mono">
                  {row.level} · {row.studentCount} pupil{row.studentCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  GHS {row.collectedGhs.toLocaleString()}
                </span>
                <span className="text-slate-400 dark:text-slate-500 mx-1">/</span>
                <span>{row.billedGhs.toLocaleString()}</span>
                <span className="ml-2 text-slate-500 dark:text-slate-400">({row.collectionRate}%)</span>
              </div>
            </div>
            <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div
                className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                style={{width: `${collectedWidth}%`}}
                title={`Collected: GHS ${row.collectedGhs.toFixed(2)}`}
              />
              {row.outstandingGhs > 0 && (
                <div
                  className="h-full bg-amber-400 transition-all"
                  style={{width: `${outstandingWidth}%`}}
                  title={`Outstanding: GHS ${row.outstandingGhs.toFixed(2)}`}
                />
              )}
            </div>
          </div>
        );
      })}
      <div className="pt-2 flex flex-wrap items-center gap-5 text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500 inline-block" aria-hidden="true" />
          Collected Tuition
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" aria-hidden="true" />
          Outstanding Arrears
        </span>
      </div>
    </div>
  );
};

export const ClassAcademicBarChart: React.FC<{
  rows: ClassAcademicSummary[];
}> = ({rows}) => {
  if (rows.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        No class assessment records available yet.
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {rows.map((row) => {
        const scoreWidth = Math.max(0, Math.min(100, Math.round(row.averageScore)));
        const barColor =
          row.gradedEntries === 0
            ? 'bg-slate-300 dark:bg-slate-700'
            : row.averageScore >= 70
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : row.averageScore >= 55
                ? 'bg-blue-600 dark:bg-blue-500'
                : 'bg-amber-500';
        return (
          <div key={row.classId} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-900 dark:text-white truncate">{row.className}</span>
                <span className="text-slate-500 dark:text-slate-400 font-mono">
                  {row.curriculum} · Att {row.attendanceRate}%
                </span>
              </div>
              <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200 shrink-0">
                {row.gradedEntries > 0 ? (
                  <>
                    <span className="font-bold">{row.averageScore.toFixed(1)}%</span>
                    <span className="text-slate-500 dark:text-slate-400 ml-2">Pass {row.passRate}%</span>
                  </>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">No term marks</span>
                )}
              </div>
            </div>
            <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${barColor}`}
                style={{width: `${row.gradedEntries > 0 ? scoreWidth : 0}%`}}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const EnrollmentTrendChart: React.FC<{
  points: EnrollmentSnapshotPoint[];
}> = ({points}) => {
  if (points.length === 0) {
    return (
      <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
        No multi-term enrollment snapshots recorded.
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padL = 42;
  const padR = 24;
  const padT = 20;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxY = Math.max(...points.map((p) => Math.max(p.totalEnrolled, p.targetCapacity)), 5);
  const ceilY = Math.ceil(maxY * 1.15);

  const xPos = (idx: number) =>
    points.length === 1 ? padL + innerW / 2 : padL + (idx / (points.length - 1)) * innerW;
  const yPos = (val: number) => padT + innerH - (val / ceilY) * innerH;

  const enrolledPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xPos(idx).toFixed(1)} ${yPos(p.totalEnrolled).toFixed(1)}`)
    .join(' ');

  const areaPath =
    enrolledPath +
    ` L ${xPos(points.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xPos(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const capPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xPos(idx).toFixed(1)} ${yPos(p.targetCapacity).toFixed(1)}`)
    .join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-48 min-w-[320px]"
        role="img"
        aria-label="Term-over-term student enrollment trend compared against capacity"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padT + innerH - frac * innerH;
          const label = Math.round(frac * ceilY);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--ui-border)" strokeDasharray="3 3" />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="var(--ui-text-muted)"
                fontFamily="monospace"
              >
                {label}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="var(--ui-accent-link)" fillOpacity="0.14" />
        <path d={capPath} fill="none" stroke="var(--ui-text-muted)" strokeWidth="1.75" strokeDasharray="5 4" />
        <path
          d={enrolledPath}
          fill="none"
          stroke="var(--ui-accent-link)"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((p, idx) => {
          const cx = xPos(idx);
          const cy = yPos(p.totalEnrolled);
          return (
            <g key={p.id}>
              <circle
                cx={cx}
                cy={cy}
                r="5"
                fill="var(--ui-surface)"
                stroke="var(--ui-accent-link)"
                strokeWidth="2.5"
              />
              <text
                x={cx}
                y={cy - 10}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="var(--ui-text)"
                fontFamily="monospace"
              >
                {p.totalEnrolled}
              </text>
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ui-text-muted)"
                fontFamily="monospace"
              >
                {p.termLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
