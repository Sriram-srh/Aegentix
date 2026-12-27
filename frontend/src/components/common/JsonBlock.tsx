import { CopyButton } from './CopyButton';
import { formatJson } from '../../utils/format';

export interface JsonBlockProps {
  value: unknown;
  label?: string;
  copyable?: boolean;
  copyValue?: string;
  maxHeightClass?: string;
  className?: string;
  tone?: 'plain' | 'sealed';
}

/** Pretty-printed JSON rendered as text (never injected as HTML). */
export function JsonBlock({
  value,
  label,
  copyable = false,
  copyValue,
  maxHeightClass = 'max-h-72',
  className = '',
  tone = 'plain',
}: JsonBlockProps) {
  const text = formatJson(value);
  return (
    <div
      className={`${tone === 'sealed' ? 'sealed-block' : 'overflow-hidden rounded-xl border border-rule bg-paper-2/65'} ${className}`}
    >
      {label || copyable ? (
        <div className="flex items-center justify-between gap-2 border-b border-rule/75 bg-paper-3/45 px-3.5 py-2">
          {label ? <span className="eyebrow">{label}</span> : <span />}
          {copyable ? <CopyButton value={copyValue ?? text} label="Copy JSON" /> : null}
        </div>
      ) : null}
      <pre
        className={`overflow-auto px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-ink whitespace-pre ${maxHeightClass}`}
        tabIndex={0}
        aria-label={label ? `${label} (JSON)` : 'JSON data'}
      >
        {text}
      </pre>
    </div>
  );
}
