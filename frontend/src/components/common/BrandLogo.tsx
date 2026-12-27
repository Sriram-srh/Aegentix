export interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  collapsed?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 'md',
  showTagline = false,
  collapsed = false,
  className = '',
}: BrandLogoProps) {
  const boxSize =
    size === 'lg' ? 'h-11 w-11 rounded-xl text-[22px]' : size === 'sm' ? 'h-8 w-8 rounded-lg text-[16px]' : 'h-9 w-9 rounded-xl text-[18px]';
  const dotSize = size === 'lg' ? 'h-2.5 w-2.5 -right-0.5 -top-0.5' : 'h-2 w-2 -right-0.5 -top-0.5';
  const wordSize = size === 'lg' ? 'text-[22px]' : size === 'sm' ? 'text-[17px]' : 'text-[19px]';

  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      <span
        aria-hidden="true"
        className={`relative inline-flex shrink-0 items-center justify-center bg-[#17191F] font-display font-extrabold leading-none text-white shadow-sm dark:border dark:border-white/15 ${boxSize}`}
      >
        A
        <span
          className={`absolute rounded-[3px] bg-[#F4510B] shadow-sm ring-2 ring-white/80 dark:ring-[#17191F] ${dotSize}`}
        />
      </span>
      {!collapsed ? (
        <div className="min-w-0">
          <p
            className={`font-display font-extrabold leading-none tracking-[0.06em] text-ink ${wordSize}`}
          >
            AEGENTIX
          </p>
          {showTagline ? (
            <p className="mt-1 truncate text-[11.5px] font-medium leading-none text-ink-2">
              Intelligent Agents. Secured Actions.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
