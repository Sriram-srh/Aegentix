import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

export interface PaginationProps {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  itemLabel?: string;
}

export function Pagination({
  page,
  pages,
  total,
  pageSize,
  onPageChange,
  disabled = false,
  itemLabel = 'results',
}: PaginationProps) {
  const safePages = Math.max(pages, 1);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-rule/75 bg-paper-3/30 px-5 py-3.5 text-sm text-ink-2"
    >
      <p className="num">
        {total === 0 ? (
          <>No {itemLabel}</>
        ) : (
          <>
            Showing <span className="font-semibold text-ink">{from}</span>–
            <span className="font-semibold text-ink">{to}</span> of{' '}
            <span className="font-semibold text-ink">{total}</span> {itemLabel}
          </>
        )}
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          icon={<ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />}
          aria-label="Previous page"
        >
          Prev
        </Button>
        <span className="num px-1.5 text-xs font-medium text-ink-3" aria-live="polite">
          Page {Math.min(page, safePages)} of {safePages}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || page >= safePages}
          onClick={() => onPageChange(page + 1)}
          iconRight={<ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}
          aria-label="Next page"
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
