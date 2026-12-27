import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle } from 'lucide-react';

interface FieldChromeProps {
  id: string;
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: ReactNode;
}

function FieldChrome({ id, label, hideLabel, hint, error, optional, children }: FieldChromeProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'field-label'}>
        {label}
        {optional ? (
          <span className="ml-1.5 font-normal text-ink-3">(optional)</span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(
  id: string,
  error?: string | null,
  hint?: ReactNode,
  extra?: string,
): string | undefined {
  const parts: string[] = [];
  if (extra) parts.push(extra);
  if (error) parts.push(`${id}-error`);
  else if (hint) parts.push(`${id}-hint`);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { label, hideLabel, hint, error, optional, leading, trailing, id, className = '', ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldChrome
      id={inputId}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
    >
      <div className="relative">
        {leading ? (
          <div className="pointer-events-none absolute inset-y-0 left-3.5 z-10 flex items-center text-ink-2">
            {leading}
          </div>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={`field-input ${leading ? 'pl-10' : ''} ${trailing ? 'pr-11' : ''} ${className}`}
          {...rest}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-1.5 z-10 flex items-center">{trailing}</div>
        ) : null}
      </div>
    </FieldChrome>
  );
});

export interface SelectInputProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: ReactNode;
}

export const SelectInput = forwardRef<HTMLSelectElement, SelectInputProps>(function SelectInput(
  { label, hideLabel, hint, error, optional, children, id, className = '', ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldChrome
      id={inputId}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
    >
      <select
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(inputId, error, hint)}
        className={`field-input cursor-pointer pr-8 ${className}`}
        {...rest}
      >
        {children}
      </select>
    </FieldChrome>
  );
});

export interface TextAreaInputProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  counter?: ReactNode;
}

export const TextAreaInput = forwardRef<HTMLTextAreaElement, TextAreaInputProps>(
  function TextAreaInput(
    { label, hideLabel, hint, error, optional, counter, id, className = '', ...rest },
    ref,
  ) {
    const autoId = useId();
    const inputId = id ?? autoId;
    return (
      <FieldChrome
        id={inputId}
        label={label}
        hideLabel={hideLabel}
        hint={hint}
        error={error}
        optional={optional}
      >
        <textarea
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={`field-input resize-y leading-relaxed ${className}`}
          {...rest}
        />
        {counter ? <div className="mt-1 text-right text-xs text-ink-3 num">{counter}</div> : null}
      </FieldChrome>
    );
  },
);
