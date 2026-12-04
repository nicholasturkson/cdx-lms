import type {BrandDesignPresetId, BrandPalette, SchoolClass, SchoolLevel} from '../../shared/types';

export interface BrandDesignPreset {
  id: BrandDesignPresetId;
  name: string;
  tagline: string;
  swatches: [string, string, string, string];
  primary: string;
  secondary: string;
  ctaBg: string;
  ctaText: string;
  previewBg: string;
  previewTitleColor: string;
}

export const BRAND_DESIGN_PRESETS: BrandDesignPreset[] = [
  {
    id: 'quantum_indigo',
    name: 'Quantum indigo',
    tagline: 'Tech-forward, global feel',
    swatches: ['#4338CA', '#0EA5E9', '#22D3EE', '#F8FAFC'],
    primary: '#4338CA',
    secondary: '#0EA5E9',
    ctaBg: '#22D3EE',
    ctaText: '#0F172A',
    previewBg: '#F8FAFC',
    previewTitleColor: '#0F172A',
  },
  {
    id: 'solar_coral',
    name: 'Solar coral',
    tagline: 'Warm, energetic, approachable',
    swatches: ['#0F766E', '#FB7185', '#F59E0B', '#FDF8F2'],
    primary: '#0F766E',
    secondary: '#FB7185',
    ctaBg: '#F59E0B',
    ctaText: '#0F172A',
    previewBg: '#FDF8F2',
    previewTitleColor: '#0F766E',
  },
  {
    id: 'emerald_growth',
    name: 'Emerald growth',
    tagline: 'Calm, progress-oriented',
    swatches: ['#065F46', '#84CC16', '#F59E0B', '#F5F8F3'],
    primary: '#065F46',
    secondary: '#84CC16',
    ctaBg: '#84CC16',
    ctaText: '#0F172A',
    previewBg: '#F5F8F3',
    previewTitleColor: '#065F46',
  },
];

export interface CampusBrandIconProfile {
  hasTvet: boolean;
  tvetDepartmentCount: number;
  iconCategory: 'tvet_workshop' | 'international_global' | 'national_academic';
  badgeTitle: string;
  badgeSubtitle: string;
  recommendedPrimary: string;
  recommendedSecondary: string;
}

export function getCampusBrandIconography(
  levels: SchoolLevel[],
  curriculumTrack: string,
  classes: Pick<SchoolClass, 'level' | 'curriculum'>[] = [],
): CampusBrandIconProfile {
  const tvetClasses = classes.filter((c) => c.level === 'TVET' || c.curriculum === 'TVET/Vocational');
  const hasTvet =
    levels.includes('TVET') ||
    curriculumTrack.toLowerCase().includes('tvet') ||
    tvetClasses.length > 0;

  if (hasTvet) {
    return {
      hasTvet: true,
      tvetDepartmentCount: tvetClasses.length,
      iconCategory: 'tvet_workshop',
      badgeTitle: 'TVET & Vocational Branding Active',
      badgeSubtitle:
        tvetClasses.length > 0
          ? `${tvetClasses.length} flagged TVET/Vocational department(s) · Workshop Wrench & CTVET insignia applied`
          : 'Technical & Vocational level enabled · Workshop Wrench & CTVET insignia ready for classes',
      recommendedPrimary: '#92400E',
      recommendedSecondary: '#0F766E',
    };
  }

  if (!curriculumTrack.startsWith('Ghana National')) {
    return {
      hasTvet: false,
      tvetDepartmentCount: 0,
      iconCategory: 'international_global',
      badgeTitle: 'International Campus Iconography',
      badgeSubtitle: 'Global curriculum insignia applied across headers and transcripts',
      recommendedPrimary: '#4338CA',
      recommendedSecondary: '#0EA5E9',
    };
  }

  return {
    hasTvet: false,
    tvetDepartmentCount: 0,
    iconCategory: 'national_academic',
    badgeTitle: 'Ghana National Academic Iconography',
    badgeSubtitle: 'GES / NaCCA / WAEC institutional crest and report badge applied',
    recommendedPrimary: '#065F46',
    recommendedSecondary: '#B45309',
  };
}

export function getBrandPresetById(id?: string): BrandDesignPreset | undefined {
  return BRAND_DESIGN_PRESETS.find((p) => p.id === id);
}

function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const cleaned = hex.replace('#', '');
  const full = cleaned.length === 3 ? cleaned.split('').map((c) => c + c).join('') : cleaned;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return {r: 20, g: 83, b: 45};
  return {r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255};
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function luminance(hex: string): number {
  const {r, g, b} = hexToRgb(hex);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = luminance(hexA);
  const l2 = luminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function buildAccessiblePalette(rawPrimary: string, rawSecondary = '#B45309'): BrandPalette {
  let {r, g, b} = hexToRgb(rawPrimary);
  let primary = rgbToHex(r, g, b);
  let ratio = contrastRatio(primary, '#FFFFFF');
  let guard = 0;

  while (ratio < 4.5 && guard < 20) {
    r = Math.floor(r * 0.85);
    g = Math.floor(g * 0.85);
    b = Math.floor(b * 0.85);
    primary = rgbToHex(r, g, b);
    ratio = contrastRatio(primary, '#FFFFFF');
    guard++;
  }

  const primaryHover = rgbToHex(r * 0.82, g * 0.82, b * 0.82);
  const surfaceTint = rgbToHex(255 - (255 - r) * 0.06, 255 - (255 - g) * 0.06, 255 - (255 - b) * 0.06);
  const borderTint = rgbToHex(255 - (255 - r) * 0.22, 255 - (255 - g) * 0.22, 255 - (255 - b) * 0.22);

  let sec = hexToRgb(rawSecondary);
  let secondary = rgbToHex(sec.r, sec.g, sec.b);
  let secGuard = 0;
  while (contrastRatio(secondary, '#FFFFFF') < 4.5 && secGuard < 16) {
    sec = {r: Math.floor(sec.r * 0.86), g: Math.floor(sec.g * 0.86), b: Math.floor(sec.b * 0.86)};
    secondary = rgbToHex(sec.r, sec.g, sec.b);
    secGuard++;
  }

  return {
    primary,
    primaryHover,
    primaryText: '#FFFFFF',
    secondary,
    surfaceTint,
    borderTint,
    contrastRatio: ratio,
  };
}

export function applySchoolTheme(palette: BrandPalette): void {
  const root = document.documentElement;
  root.style.setProperty('--school-print-primary', palette.primary);
  root.style.setProperty('--school-print-secondary', palette.secondary);
  root.style.setProperty('--school-print-surface', palette.surfaceTint);
  root.style.setProperty('--school-print-border', palette.borderTint);
}

export async function extractPaletteFromLogoUrl(imageSrc: string): Promise<{primary: string; secondary: string; palette: BrandPalette}> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const fallback = buildAccessiblePalette('#14532D', '#B45309');
          resolve({primary: fallback.primary, secondary: fallback.secondary, palette: fallback});
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const buckets = new Map<string, {count: number; r: number; g: number; b: number; sat: number}>();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 160) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          // Skip near-white backgrounds and near-black outlines
          if (max > 238 && min > 220) continue;
          if (max < 25) continue;
          const sat = max === 0 ? 0 : (max - min) / max;
          if (sat < 0.15) continue;

          const key = `${Math.floor(r / 24)}-${Math.floor(g / 24)}-${Math.floor(b / 24)}`;
          const prev = buckets.get(key);
          if (prev) {
            prev.count++;
            prev.r += r;
            prev.g += g;
            prev.b += b;
          } else {
            buckets.set(key, {count: 1, r, g, b, sat});
          }
        }

        const sorted = [...buckets.values()].sort((a, b) => b.count * (0.5 + b.sat) - a.count * (0.5 + a.sat));
        const top1 = sorted[0];
        const top2 = sorted.find(
          (c) =>
            top1 &&
            Math.abs(c.r / c.count - top1.r / top1.count) +
              Math.abs(c.g / c.count - top1.g / top1.count) +
              Math.abs(c.b / c.count - top1.b / top1.count) >
              90,
        );

        const rawPrimary = top1 ? rgbToHex(top1.r / top1.count, top1.g / top1.count, top1.b / top1.count) : '#14532D';
        const rawSecondary = top2 ? rgbToHex(top2.r / top2.count, top2.g / top2.count, top2.b / top2.count) : '#B45309';
        const palette = buildAccessiblePalette(rawPrimary, rawSecondary);
        resolve({primary: palette.primary, secondary: palette.secondary, palette});
      } catch {
        const fallback = buildAccessiblePalette('#14532D', '#B45309');
        resolve({primary: fallback.primary, secondary: fallback.secondary, palette: fallback});
      }
    };
    img.onerror = () => {
      const fallback = buildAccessiblePalette('#14532D', '#B45309');
      resolve({primary: fallback.primary, secondary: fallback.secondary, palette: fallback});
    };
    img.src = imageSrc;
  });
}
