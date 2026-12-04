import React, {useEffect, useMemo, useState} from 'react';
import {ArrowDownRight, ArrowRight, ArrowUpRight, Minus, TrendingUp} from 'lucide-react';
import type {ParentProgressTrendsData} from '../../shared/types';

interface ChartPoint {
  termKey: string;
  shortLabel: string;
  score: number;
  deltaFromPrev: number | null;
  gradeLetter?: string;
  highestSubject?: string | null;
  lowestSubject?: string | null;
}

function formatShortTerm(academicYear: string, term: string): string {
  const shortYear = academicYear.includes('/')
    ? `${academicYear.slice(2, 4)}/${academicYear.slice(7, 9)}`
    : academicYear;
  return `${shortYear} · ${term}`;
}

export const ProgressTrendChart: React.FC<{
  trends: ParentProgressTrendsData | null;
  targetThreshold?: number;
  compact?: boolean;
  onOpenFullTrends?: () => void;
}> = ({trends, targetThreshold = 70, compact = false, onOpenFullTrends}) => {
  const [mode, setMode] = useState<'overall' | 'subject'>('overall');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [focusedIdx, setFocusedIdx] = useState<number>(0);

  useEffect(() => {
    if (!trends) return;
    setFocusedIdx(Math.max(0, trends.terms.length - 1));
    if (trends.subjects.length > 0) {
      setSelectedSubject((prev) => (prev && trends.subjects.includes(prev) ? prev : trends.subjects[0]));
    }
  }, [trends]);

  const points: ChartPoint[] = useMemo(() => {
    if (!trends || trends.terms.length === 0) return [];
    if (mode === 'overall') {
      return trends.terms.map((t) => ({
        termKey: t.termKey,
        shortLabel: formatShortTerm(t.academicYear, t.term),
        score: t.averageScore,
        deltaFromPrev: t.deltaFromPrev,
        highestSubject: t.highestSubject,
        lowestSubject: t.lowestSubject,
      }));
    }

    const subjPoints: ChartPoint[] = [];
    for (let i = 0; i < trends.terms.length; i++) {
      const t = trends.terms[i];
      const match = t.subjects.find((s) => s.subject === selectedSubject);
      if (!match) continue;
      const prevScore = subjPoints.length > 0 ? subjPoints[subjPoints.length - 1].score : null;
      subjPoints.push({
        termKey: t.termKey,
        shortLabel: formatShortTerm(t.academicYear, t.term),
        score: match.totalScore,
        deltaFromPrev: prevScore !== null ? Math.round((match.totalScore - prevScore) * 10) / 10 : null,
        gradeLetter: match.gradeLetter,
      });
    }
    return subjPoints;
  }, [trends, mode, selectedSubject]);

  const activePoint = points[Math.min(focusedIdx, Math.max(0, points.length - 1))] ?? null;

  if (!trends || trends.terms.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 text-center space-y-2">
        <TrendingUp className="w-7 h-7 text-slate-400 dark:text-slate-500 mx-auto" aria-hidden="true" />
        <h3 className="text-sm font-bold text-slate-950 dark:text-white">Progress Trend Chart Ready</h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Term-over-term performance trajectories appear here as soon as assessments across one or more terms are recorded.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = compact ? 196 : 232;
  const padLeft = 40;
  const padRight = 28;
  const padTop = 24;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yMin = 30;
  const yMax = 100;
  const mapY = (score: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, score));
    return padTop + ((yMax - clamped) / (yMax - yMin)) * plotH;
  };
  const mapX = (index: number, count: number) => {
    if (count <= 1) return padLeft + plotW / 2;
    return padLeft + (index / (count - 1)) * plotW;
  };

  const coords = points.map((p, idx) => ({
    x: mapX(idx, points.length),
    y: mapY(p.score),
    point: p,
    idx,
  }));

  let linePath = '';
  let areaPath = '';
  if (coords.length > 0) {
    linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const midX = (prev.x + curr.x) / 2;
      linePath += ` C ${midX.toFixed(1)} ${prev.y.toFixed(1)}, ${midX.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    const baseY = (padTop + plotH).toFixed(1);
    areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;
  }

  const thresholdY = mapY(targetThreshold);
  const overallDelta = trends.overallDelta;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              {mode === 'overall' ? 'Term-over-Term Academic Trajectory' : `${selectedSubject} Trajectory`}
            </h2>
            {overallDelta !== null && mode === 'overall' && (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold font-mono tabular-nums ${
                  overallDelta > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : overallDelta < 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {overallDelta > 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : overallDelta < 0 ? (
                  <ArrowDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                {overallDelta > 0 ? `+${overallDelta.toFixed(1)}%` : `${overallDelta.toFixed(1)}%`} vs prior term
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {trends.terms.length} academic term{trends.terms.length === 1 ? '' : 's'} tracked · Click any term node to inspect subjects
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMode('overall')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
                mode === 'overall'
                  ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Overall Average
            </button>
            <button
              type="button"
              onClick={() => setMode('subject')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
                mode === 'subject'
                  ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              By Subject
            </button>
          </div>

          {mode === 'subject' && trends.subjects.length > 0 && (
            <select
              aria-label="Select subject trend"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[34px]"
            >
              {trends.subjects.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          )}

          {compact && onOpenFullTrends && (
            <button
              type="button"
              onClick={onOpenFullTrends}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Subject Breakdown
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Term-over-term academic progress line chart"
          className="w-full h-auto min-w-[440px]"
        >
          <defs>
            <linearGradient id="codexTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ui-accent-link)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--ui-accent-link)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Y-axis subtle gridlines */}
          {[40, 60, 80, 100].map((tick) => {
            const y = mapY(tick);
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="var(--ui-border)" strokeWidth="1" />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--ui-text-muted)"
                  fontSize="10.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Alert Target Benchmark Line */}
          <line
            x1={padLeft}
            y1={thresholdY}
            x2={width - padRight}
            y2={thresholdY}
            stroke="var(--ui-warm)"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <text
            x={width - padRight}
            y={thresholdY - 5}
            textAnchor="end"
            fill="var(--ui-warm)"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            Target {targetThreshold}%
          </text>

          {/* Area & Smooth Curve */}
          {coords.length > 1 && <path d={areaPath} fill="url(#codexTrendFill)" />}
          {coords.length > 1 && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--ui-accent-link)"
              strokeWidth="2.75"
              strokeLinecap="round"
            />
          )}

          {/* Term Data Nodes */}
          {coords.map(({x, y, point, idx}) => {
            const isSelected = idx === Math.min(focusedIdx, coords.length - 1);
            return (
              <g
                key={point.termKey}
                onClick={() => setFocusedIdx(idx)}
                onMouseEnter={() => setFocusedIdx(idx)}
                className="cursor-pointer"
              >
                <line
                  x1={x}
                  y1={y}
                  x2={x}
                  y2={padTop + plotH}
                  stroke={isSelected ? 'var(--ui-text-muted)' : 'transparent'}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={x}
                  cy={y}
                  r={isSelected ? 7 : 5}
                  fill={isSelected ? 'var(--ui-accent-link)' : 'var(--ui-surface)'}
                  stroke="var(--ui-accent-link)"
                  strokeWidth="2.5"
                />
                <text
                  x={x}
                  y={y - 12}
                  textAnchor="middle"
                  fill="var(--ui-text)"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {point.score.toFixed(1)}%
                </text>
                <text
                  x={x}
                  y={height - 12}
                  textAnchor="middle"
                  fill={isSelected ? 'var(--ui-text)' : 'var(--ui-text-muted)'}
                  fontSize="11"
                  fontWeight={isSelected ? '700' : '500'}
                >
                  {point.shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Term Summary Strip */}
      {activePoint && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-slate-950 dark:text-white">{activePoint.termKey}</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              Score: <strong>{activePoint.score.toFixed(1)}%</strong>
              {activePoint.gradeLetter ? ` (Grade ${activePoint.gradeLetter})` : ''}
            </span>
            <span
              className={`font-semibold ${
                activePoint.deltaFromPrev === null
                  ? 'text-slate-500 dark:text-slate-400'
                  : activePoint.deltaFromPrev > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : activePoint.deltaFromPrev < 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {activePoint.deltaFromPrev === null
                ? 'Baseline term'
                : activePoint.deltaFromPrev > 0
                  ? `Improved +${activePoint.deltaFromPrev.toFixed(1)}% vs prior term`
                  : activePoint.deltaFromPrev < 0
                    ? `Declined ${activePoint.deltaFromPrev.toFixed(1)}% · Needs review`
                    : 'Unchanged vs prior term'}
            </span>
          </div>

          {activePoint.highestSubject && activePoint.lowestSubject && (
            <div className="text-slate-600 dark:text-slate-400">
              Strongest: <strong className="text-slate-950 dark:text-white">{activePoint.highestSubject}</strong> · Watch:{' '}
              <strong className="text-slate-950 dark:text-white">{activePoint.lowestSubject}</strong>
            </div>
          )}
        </div>
      )}

      {/* Full Subject-by-Subject Delta Comparison */}
      {!compact && trends.subjectDeltas.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-950 dark:text-white">Subject-by-Subject Term Momentum</span>
            <span className="text-slate-500 dark:text-slate-400">Click any subject to isolate its trend curve</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 px-3 text-right">Prior Term</th>
                  <th className="py-2 px-3 text-right">Latest Term</th>
                  <th className="py-2 px-3 text-right">Grade</th>
                  <th className="py-2 pl-3 text-right">Term Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {trends.subjectDeltas.map((sd) => {
                  const isUp = (sd.delta ?? 0) > 0;
                  const isDown = (sd.delta ?? 0) < 0;
                  const activeRow = mode === 'subject' && selectedSubject === sd.subject;
                  return (
                    <tr
                      key={sd.subject}
                      onClick={() => {
                        setSelectedSubject(sd.subject);
                        setMode('subject');
                      }}
                      className={`cursor-pointer transition-colors ${
                        activeRow
                          ? 'bg-slate-50 dark:bg-slate-800/80'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-semibold text-slate-950 dark:text-white">{sd.subject}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {sd.previousScore !== null ? `${sd.previousScore.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-950 dark:text-white">
                        {sd.latestScore.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                        {sd.latestGrade}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold">
                        {sd.delta === null ? (
                          <span className="text-slate-500 dark:text-slate-400">New</span>
                        ) : (
                          <span
                            className={`inline-flex items-center justify-end gap-1 ${
                              isUp
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isDown
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {isUp ? (
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : isDown ? (
                              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {isUp ? `+${sd.delta.toFixed(1)}%` : `${sd.delta.toFixed(1)}%`}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
