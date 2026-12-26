import type { ReactNode } from 'react';

export interface PanelProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article' | 'aside';
}

export function Panel({ children, className = '', as: Tag = 'section' }: PanelProps) {
  return <Tag className={`border border-rule bg-paper-2 ${className}`}>{children}</Tag>;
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
      className={`flex flex-wrap items-start justify-between gap-3 border-b border-rule px-4 py-3.5 sm:px-5 ${className}`}
    >
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h2 className="font-display text-base font-bold leading-snug text-ink sm:text-[17px]">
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
