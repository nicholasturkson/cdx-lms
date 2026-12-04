import React, {createContext, useContext, useEffect, useState} from 'react';
import {Moon, Sun} from 'lucide-react';

export type InterfaceTone = 'daylight' | 'obsidian';

const TONE_STORAGE_KEY = 'codex_interface_tone';

interface InterfaceThemeContextValue {
  tone: InterfaceTone;
  isDark: boolean;
  setTone: (tone: InterfaceTone) => void;
  toggleTone: () => void;
}

const InterfaceThemeContext = createContext<InterfaceThemeContextValue>({
  tone: 'daylight',
  isDark: false,
  setTone: () => {},
  toggleTone: () => {},
});

function readInitialTone(): InterfaceTone {
  try {
    const saved = localStorage.getItem(TONE_STORAGE_KEY);
    if (saved === 'obsidian' || saved === 'daylight') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'daylight';
}

export const InterfaceThemeProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [tone, setToneState] = useState<InterfaceTone>(() => readInitialTone());

  useEffect(() => {
    const root = document.documentElement;
    const isObsidian = tone === 'obsidian';
    root.classList.toggle('dark', isObsidian);
    root.dataset.tone = tone;
    try {
      localStorage.setItem(TONE_STORAGE_KEY, tone);
    } catch {
      // ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isObsidian ? '#070B14' : '#1D4ED8');
    }
  }, [tone]);

  const setTone = (next: InterfaceTone) => setToneState(next);
  const toggleTone = () => setToneState((prev) => (prev === 'daylight' ? 'obsidian' : 'daylight'));

  return (
    <InterfaceThemeContext.Provider
      value={{
        tone,
        isDark: tone === 'obsidian',
        setTone,
        toggleTone,
      }}
    >
      {children}
    </InterfaceThemeContext.Provider>
  );
};

export function useInterfaceTheme(): InterfaceThemeContextValue {
  return useContext(InterfaceThemeContext);
}

export const ToneToggle: React.FC<{compact?: boolean; className?: string}> = ({
  compact = false,
  className = '',
}) => {
  const {tone, setTone} = useInterfaceTheme();

  return (
    <div
      role="group"
      aria-label="Interface tone switcher"
      className={`inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-100/90 dark:bg-slate-900/90 p-1 gap-1 shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setTone('daylight')}
        aria-pressed={tone === 'daylight'}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 min-h-[32px] ${
          tone === 'daylight'
            ? 'bg-blue-700 text-white shadow-xs'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Light' : 'Daylight Cobalt'}</span>
      </button>
      <button
        type="button"
        onClick={() => setTone('obsidian')}
        aria-pressed={tone === 'obsidian'}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 min-h-[32px] ${
          tone === 'obsidian'
            ? 'bg-amber-400 text-slate-950 shadow-xs'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Obsidian' : 'Midnight Obsidian'}</span>
      </button>
    </div>
  );
};
