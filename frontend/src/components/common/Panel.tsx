import type { ReactNode } from 'react';

export interface PanelProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article' | 'aside';
  variant?: 'primary' | 'secondary';
}

export function Panel({
  children,
  className = '',
  as: Tag = 'section',
  variant = 'primary',
}: PanelProps) {
  const surface = variant === 'secondary' ? 'glass-secondary' : 'glass-primary';
  return <Tag className={`${surface} overflow-hidden ${className}`}>{children}</Tag>;
}

export interface PanelHeaderProps {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PanelHeader({
  eyebrow,
  title,
  description,
  actions,
  className = '',
}: PanelHeaderProps) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-3 border-b border-rule/75 px-5 py-4 sm:px-6 ${className}`}
    >
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h2 className="font-display text-[17px] font-semibold leading-snug text-ink sm:text-[18px]">
          {title}
        </h2>
        {description ? (
          <div className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-2">{description}</div>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
