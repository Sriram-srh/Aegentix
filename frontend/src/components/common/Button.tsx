import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'subtle'
  | 'danger'
  | 'danger-solid';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
  fullWidth?: boolean;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border-transparent btn-orange-gradient focus-visible:ring-accent',
  secondary:
    'border-white/75 bg-paper-2/70 text-ink shadow-glass-sm backdrop-blur-md hover:bg-paper-2/95 hover:border-rule-strong dark:border-white/15 dark:bg-paper-2/70 dark:hover:bg-paper-3/85 focus-visible:ring-accent',
  outline:
    'border-rule-strong bg-transparent text-ink hover:bg-paper-2/60 hover:border-ink-3 focus-visible:ring-accent',
  ghost:
    'border-transparent bg-transparent text-ink-2 hover:bg-paper-2/65 hover:text-ink focus-visible:ring-accent',
  subtle:
    'border-rule bg-paper-3/70 text-ink hover:border-rule-strong hover:bg-paper-3 focus-visible:ring-accent',
  danger:
    'border-danger/55 bg-danger-soft/45 text-danger hover:border-danger hover:bg-danger hover:text-white focus-visible:ring-danger',
  'danger-solid':
    'border-danger bg-danger text-white shadow-sm hover:bg-danger/90 focus-visible:ring-danger',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-xl',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-11 px-5 text-[15px] gap-2 rounded-xl',
  icon: 'h-9 w-9 p-0 text-sm gap-0 rounded-xl',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    icon,
    iconRight,
    fullWidth = false,
    className = '',
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[
        'inline-flex select-none items-center justify-center whitespace-nowrap border font-display font-semibold tracking-[0.01em] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:cursor-not-allowed disabled:opacity-55',
        VARIANTS[variant],
        SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {loading ? (
        <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
      ) : (
        (icon ?? null)
      )}
      {children}
      {iconRight}
    </button>
  );
});
