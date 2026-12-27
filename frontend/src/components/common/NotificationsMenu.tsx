import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { notificationService } from '../../services/notifications';
import { usePolling } from '../../hooks/usePolling';
import type { NotificationOut } from '../../types/passwordReset';
import { formatRelative } from '../../utils/format';

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationOut[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await notificationService.list(20);
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch {
      // Non-critical background poll; fail quietly.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  usePolling(load, 20000, true);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const markRead = async (id: number) => {
    try {
      await notificationService.markRead(id);
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, is_read: true } : item)));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch {
      // Ignore transient errors.
    }
  };

  const markAllRead = async () => {
    try {
      await notificationService.markAllRead();
      setItems((prev) => prev.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Ignore transient errors.
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-rule/80 bg-paper-2/70 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Bell aria-hidden="true" className="h-4 w-4" />
        {unreadCount > 0 ? (
          <span
            aria-label={`${unreadCount} unread notifications`}
            className="num absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 font-display text-[10px] font-bold text-white"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="glass-floating absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-2xl border border-rule sm:w-96 animate-fade-up"
        >
          <div className="flex items-center justify-between gap-2 border-b border-rule/75 px-4 py-3">
            <p className="font-display text-sm font-semibold text-ink">
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
            </p>
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-dark"
              >
                <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
                Mark all read
              </button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-ink-3">No notifications yet.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-rule/70 overflow-y-auto">
              {items.map((item) => (
                <li
                  key={item.id}
                  className={`px-4 py-3 transition-colors ${
                    item.is_read ? 'opacity-75' : 'bg-accent-soft/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-display text-[13px] font-semibold text-ink">{item.title}</p>
                    <span className="shrink-0 text-[11px] text-ink-3">
                      {formatRelative(item.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">{item.message}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {item.link ? (
                      <Link
                        to={item.link}
                        onClick={() => {
                          if (!item.is_read) void markRead(item.id);
                          setOpen(false);
                        }}
                        className="text-xs font-semibold text-accent hover:text-accent-dark"
                      >
                        Open
                      </Link>
                    ) : (
                      <span />
                    )}
                    {!item.is_read ? (
                      <button
                        type="button"
                        onClick={() => void markRead(item.id)}
                        className="text-[11px] font-medium text-ink-3 hover:text-ink"
                      >
                        Mark read
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
