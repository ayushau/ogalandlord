import React from 'react';
import { ActionButton } from './ActionButton';

export interface PaginationBarProps {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void | Promise<void>;
  onPageSizeChange?: (nextSize: number) => void;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  pageSize,
  totalCount,
  totalPages,
  onPageChange,
  onPageSizeChange,
}) => {
  const startItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(totalCount, page * pageSize);

  const pages: number[] = [];
  const startPage = Math.max(1, page - 2);
  const endPage = Math.min(totalPages, page + 2);
  for (let p = startPage; p <= endPage; p++) {
    pages.push(p);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#F6F7F3] border-t border-[#E2E7E4] text-xs">
      <div className="flex items-center gap-3 text-[#65716B] tabular-nums">
        <span>
          Showing <strong className="text-[#17211D]">{startItem}</strong>–
          <strong className="text-[#17211D]">{endItem}</strong> of{' '}
          <strong className="text-[#17211D]">{totalCount}</strong>
        </span>
        {onPageSizeChange && (
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-lg bg-white border border-[#D8DFDC] px-2 py-1 text-xs text-[#17211D]"
          >
            {[5, 8, 15, 25].map((sz) => (
              <option key={sz} value={sz}>
                {sz} / page
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <ActionButton
          variant="outline"
          size="xs"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ← Prev
        </ActionButton>
        {pages.map((p) => (
          <ActionButton
            key={p}
            variant={p === page ? 'forest' : 'outline'}
            size="xs"
            onClick={() => onPageChange(p)}
          >
            {p}
          </ActionButton>
        ))}
        <ActionButton
          variant="outline"
          size="xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next →
        </ActionButton>
      </div>
    </div>
  );
};
