import { useEffect, useRef } from 'react';

/**
 * Run `task` on an interval while `enabled` is true.
 * Polling pauses while the tab is hidden and resumes immediately when visible again.
 */
export function usePolling(
  task: () => void | Promise<void>,
  intervalMs: number,
  enabled = true,
): void {
  const savedTask = useRef(task);

  useEffect(() => {
    savedTask.current = task;
  }, [task]);

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return undefined;
    let timer: ReturnType<typeof setInterval> | null = null;

    const run = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void savedTask.current();
    };

    const start = () => {
      if (timer === null) timer = setInterval(run, intervalMs);
    };

    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        run();
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, intervalMs]);
}
