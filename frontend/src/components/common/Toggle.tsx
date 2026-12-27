import { useId } from 'react';

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  /** Accessible name; pair with a visible label using aria-labelledby where possible. */
  label: string;
  labelledBy?: string;
}

/** Accessible pill switch control (role="switch"). */
export function Toggle({
  checked,
  onChange,
  disabled = false,
  busy = false,
  label,
  labelledBy,
}: ToggleProps) {
  const id = useId();
  const isDisabled = disabled || busy;
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-busy={busy || undefined}
      disabled={isDisabled}
      onClick={() => onChange(!checked)}
      className={[
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:cursor-not-allowed disabled:opacity-55',
        checked ? 'border-accent bg-accent' : 'border-rule-strong bg-paper-3',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150',
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]',
        ].join(' ')}
      />
    </button>
  );
}
