import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastInput {
  kind?: ToastKind;
  title: string;
  message?: string;
  durationMs?: number;
}

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

export interface ToastContextValue {
  toasts: ToastItem[];
  toast: (input: ToastInput) => number;
  success: (title: string, message?: string) => number;
  error: (title: string, message?: string) => number;
  info: (title: string, message?: string) => number;
  warning: (title: string, message?: string) => number;
  dismiss: (id: number) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
} as const;

const TONES: Record<ToastKind, string> = {
  success: 'border-ok/50 bg-paper text-ink',
  error: 'border-danger/60 bg-paper text-ink',
  info: 'border-rule-strong bg-paper text-ink',
  warning: 'border-warn/60 bg-paper text-ink',
};

const ICON_TONES: Record<ToastKind, string> = {
  success: 'text-ok',
  error: 'text-danger',
  info: 'text-ink-2',
  warning: 'text-warn',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((input: ToastInput): number => {
    const id = nextId.current;
    nextId.current += 1;
    const kind = input.kind ?? 'info';
    const item: ToastItem = { id, kind, title: input.title, message: input.message };
    setToasts((current) => [...current.slice(-3), item]);
    const duration = input.durationMs ?? (kind === 'error' ? 8000 : 5000);
    if (duration > 0) {
      const timer = setTimeout(() => {
        timers.current.delete(id);
        setToasts((current) => current.filter((entry) => entry.id !== id));
      }, duration);
      timers.current.set(id, timer);
    }
    return id;
  }, []);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      toasts,
      toast,
      success: (title, message) => toast({ kind: 'success', title, message }),
      error: (title, message) => toast({ kind: 'error', title, message }),
      info: (title, message) => toast({ kind: 'info', title, message }),
      warning: (title, message) => toast({ kind: 'warning', title, message }),
      dismiss,
    }),
    [toasts, toast, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-end gap-2 p-4 sm:p-6"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((item) => {
          const Icon = ICONS[item.kind];
          return (
            <div
              key={item.id}
              role={item.kind === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 border px-4 py-3 shadow-lift ${TONES[item.kind]} animate-toast-in`}
            >
              <Icon
                aria-hidden="true"
                className={`mt-0.5 h-4 w-4 shrink-0 ${ICON_TONES[item.kind]}`}
              />
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold leading-snug">{item.title}</p>
                {item.message ? (
                  <p className="mt-0.5 text-sm leading-snug text-ink-2 break-words">
                    {item.message}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="rounded-sm p-1 text-ink-3 transition hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Dismiss notification"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
