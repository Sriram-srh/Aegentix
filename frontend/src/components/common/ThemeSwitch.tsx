import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

export interface ThemeSwitchProps {
  className?: string;
}

/** Pill-style light/dark theme toggle matching the AEGENTIX glassmorphism shell. */
export function ThemeSwitch({ className = '' }: ThemeSwitchProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={`glass-secondary inline-flex h-9 items-center gap-1 rounded-full p-1 text-ink-2 transition-all duration-150 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${className}`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
          !isDark ? 'bg-paper-2 text-accent shadow-sm' : 'text-ink-3'
        }`}
      >
        <Sun className="h-3.5 w-3.5" />
      </span>
      <span
        aria-hidden="true"
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
          isDark ? 'bg-paper-2 text-accent shadow-sm' : 'text-ink-3'
        }`}
      >
        <Moon className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
