import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Filter,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';

export interface Select2Option {
  value: string;
  label: string;
  count?: number;
}

export interface Select2DropdownProps {
  label?: string;
  placeholder?: string;
  options: Select2Option[];
  /** Selected values (supports both single-select and multi-select Select2 modes) */
  value: string[];
  onChange: (next: string[]) => void;
  multiple?: boolean;
  className?: string;
  showCounts?: boolean;
}

/**
 * Searchable Select2-style dropdown filter with embedded live search input,
 * option counts, keyboard navigation, clear button, and multi-select chips.
 */
export const Select2Dropdown: React.FC<Select2DropdownProps> = ({
  label,
  placeholder = 'All Options',
  options,
  value,
  onChange,
  multiple = true,
  className = '',
  showCounts = true,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlightIdx(0);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  const selectedMap = useMemo(() => new Set(value), [value]);

  const toggleOption = (optVal: string) => {
    if (multiple) {
      if (selectedMap.has(optVal)) {
        onChange(value.filter((v) => v !== optVal));
      } else {
        onChange([...value, optVal]);
      }
    } else {
      if (selectedMap.has(optVal)) {
        onChange([]);
      } else {
        onChange([optVal]);
      }
      setOpen(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (e.key === 'Enter' && filteredOptions[highlightIdx]) {
      e.preventDefault();
      toggleOption(filteredOptions[highlightIdx].value);
    }
  };

  const resolveLabel = (val: string) =>
    options.find((o) => o.value === val)?.label ?? val;

  return (
    <div ref={containerRef} className={`relative text-xs ${className}`} onKeyDown={handleKeyDown}>
      {label && (
        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#4A5550] mb-1">
          {label}
        </label>
      )}

      {/* Select2 Control Box */}
      <div
        role="combobox"
        aria-expanded={open}
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        className={`min-h-[36px] w-full rounded-xl border bg-white px-2.5 py-1.5 flex items-center justify-between gap-1.5 cursor-pointer transition-all ${
          open
            ? 'border-[#16845B] ring-2 ring-[#16845B]/20 shadow-xs'
            : value.length > 0
            ? 'border-[#16845B]/70 bg-[#EAF6EE]/30'
            : 'border-[#D8DFDC] hover:border-[#9FB0A8]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
          {value.length === 0 ? (
            <span className="text-[#65716B] truncate px-0.5">{placeholder}</span>
          ) : multiple ? (
            <>
              {value.slice(0, 2).map((val) => (
                <span
                  key={val}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOption(val);
                  }}
                  className="inline-flex items-center gap-1 max-w-[140px] px-2 py-0.5 rounded-md bg-[#123D32] text-white text-[11px] font-semibold"
                >
                  <span className="truncate">{resolveLabel(val)}</span>
                  <X className="w-3 h-3 shrink-0 opacity-80 hover:opacity-100" />
                </span>
              ))}
              {value.length > 2 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#E9F6EE] text-[#123D32] text-[10.5px] font-extrabold">
                  +{value.length - 2}
                </span>
              )}
            </>
          ) : (
            <span className="font-semibold text-[#17211D] truncate px-0.5">
              {resolveLabel(value[0])}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {value.length > 0 && (
            <button
              type="button"
              title="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="p-0.5 rounded hover:bg-[#E2E7E4] text-[#65716B] hover:text-[#17211D] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#65716B] transition-transform ${
              open ? 'rotate-180 text-[#16845B]' : ''
            }`}
          />
        </div>
      </div>

      {/* Select2 Dropdown Popover with Live Search */}
      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[220px] rounded-xl bg-white border border-[#D8DFDC] shadow-xl overflow-hidden">
          <div className="p-2 border-b border-[#E2E7E4] bg-[#F6F7F3]/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#65716B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIdx(0);
                }}
                onClick={(e) => e.stopPropagation()}
                placeholder="Search options…"
                className="w-full rounded-lg bg-white border border-[#D8DFDC] focus:border-[#16845B] outline-none pl-8 pr-2.5 py-1.5 text-xs"
              />
            </div>
            {multiple && options.length > 1 && (
              <div className="flex items-center justify-between mt-1.5 px-0.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(filteredOptions.map((o) => o.value));
                  }}
                  className="font-bold text-[#16845B] hover:underline cursor-pointer"
                >
                  Select Matching ({filteredOptions.length})
                </button>
                {value.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange([]);
                    }}
                    className="font-semibold text-[#65716B] hover:text-[#17211D] cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-[#65716B] text-[11px]">
                No matching options found
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = selectedMap.has(opt.value);
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleOption(opt.value);
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#EAF6EE] text-[#123D32] font-bold'
                        : isHighlighted
                        ? 'bg-[#F6F7F3] text-[#17211D]'
                        : 'text-[#17211D] hover:bg-[#F6F7F3]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-[#16845B] border-[#16845B] text-white'
                            : 'border-[#C7D1CD] bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {showCounts && opt.count !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-full bg-white/90 border border-[#E2E7E4] text-[10px] font-bold text-[#65716B] tabular-nums shrink-0">
                        {opt.count}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** Single-select convenience wrapper around Select2Dropdown for forms & quick selectors */
export const Select2Single: React.FC<{
  label?: string;
  placeholder?: string;
  options: Select2Option[];
  value: string;
  onChange: (next: string) => void;
  allowClear?: boolean;
  className?: string;
  showCounts?: boolean;
}> = ({
  label,
  placeholder = 'Select…',
  options,
  value,
  onChange,
  allowClear = true,
  className = '',
  showCounts = false,
}) => (
  <Select2Dropdown
    label={label}
    placeholder={placeholder}
    options={options}
    value={value ? [value] : []}
    onChange={(vals) => {
      if (vals.length === 0) {
        if (allowClear) onChange('');
      } else {
        onChange(vals[vals.length - 1]);
      }
    }}
    multiple={false}
    className={className}
    showCounts={showCounts}
  />
);

export interface DataTableColumn<T> {
  key: string;
  header: string;
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T, index: number) => React.ReactNode;
  /** Value used for sorting & global search */
  accessor?: (row: T) => string | number | boolean | null | undefined;
  /** Additional searchable text for this column */
  searchText?: (row: T) => string;
  sortable?: boolean;
}

export interface DataTableSelect2Filter<T> {
  key: string;
  label: string;
  placeholder?: string;
  /** Extract categorical value(s) from a row to auto-build Select2 options + live counts */
  getValue: (row: T) => string | string[] | null | undefined;
  /** Optional static options order/labels */
  presetOptions?: { value: string; label: string }[];
  multiple?: boolean;
}

export interface AdminDataTableProps<T> {
  title?: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  data: T[];
  rowKey: (row: T, index: number) => string;
  columns: DataTableColumn<T>[];
  select2Filters?: DataTableSelect2Filter<T>[];
  defaultPageSize?: 10 | 25 | 50 | 100;
  searchPlaceholder?: string;
  emptyMessage?: string;
  loading?: boolean;
  exportFilename?: string;
  onRowClick?: (row: T) => void;
  selectedRowKey?: string;
}

/**
 * Full-featured DataTable.js + Select2 Filter component for Super Admin tables:
 * - Searchable Select2 multi/single column dropdown filters with live row counts
 * - DataTables "Show [10/25/50/100] entries" & instant global search bar
 * - Clickable multi-state column sorting (asc / desc / default)
 * - Instant CSV export of filtered rows
 * - Classic DataTables footer ("Showing X to Y of Z entries (filtered from N total)") + pagination
 */
export function AdminDataTable<T>({
  title,
  subtitle,
  headerActions,
  data,
  rowKey,
  columns,
  select2Filters = [],
  defaultPageSize = 10,
  searchPlaceholder = 'Search table records…',
  emptyMessage = 'No matching records found.',
  loading = false,
  exportFilename,
  onRowClick,
  selectedRowKey,
}: AdminDataTableProps<T>) {
  const [globalSearch, setGlobalSearch] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, string[]>>({});
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [page, setPage] = useState<number>(1);

  const normalizeRowFilterVals = (
    raw: string | string[] | null | undefined
  ): string[] => {
    if (raw === null || raw === undefined) return [];
    if (Array.isArray(raw)) {
      return raw.map((x) => String(x).trim()).filter(Boolean);
    }
    const s = String(raw).trim();
    return s ? [s] : [];
  };

  // Compute Select2 options & live counts dynamically for each configured filter
  const computedFilterOptions = useMemo(() => {
    const result: Record<string, Select2Option[]> = {};

    for (const f of select2Filters) {
      const counts = new Map<string, number>();

      // Count against rows matching OTHER active filters + global search so counts stay contextual
      for (const row of data) {
        let passesOtherFilters = true;
        for (const other of select2Filters) {
          if (other.key === f.key) continue;
          const activeVals = filterValues[other.key];
          if (activeVals && activeVals.length > 0) {
            const rowVals = normalizeRowFilterVals(other.getValue(row));
            if (!activeVals.some((av) => rowVals.includes(av))) {
              passesOtherFilters = false;
              break;
            }
          }
        }
        if (!passesOtherFilters) continue;

        const vals = normalizeRowFilterVals(f.getValue(row));
        for (const v of vals) {
          counts.set(v, (counts.get(v) || 0) + 1);
        }
      }

      if (f.presetOptions && f.presetOptions.length > 0) {
        const seen = new Set<string>();
        const opts: Select2Option[] = [];
        for (const p of f.presetOptions) {
          seen.add(p.value);
          opts.push({
            value: p.value,
            label: p.label,
            count: counts.get(p.value) || 0,
          });
        }
        for (const [val, cnt] of Array.from(counts.entries()).sort((a, b) =>
          a[0].localeCompare(b[0])
        )) {
          if (!seen.has(val)) {
            opts.push({ value: val, label: val, count: cnt });
          }
        }
        result[f.key] = opts;
      } else {
        result[f.key] = Array.from(counts.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([val, cnt]) => ({
            value: val,
            label: val,
            count: cnt,
          }));
      }
    }

    return result;
  }, [data, select2Filters, filterValues]);

  // Filter rows by Select2 column filters + global search
  const filteredRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();

    return data.filter((row) => {
      for (const f of select2Filters) {
        const selected = filterValues[f.key];
        if (selected && selected.length > 0) {
          const rowVals = normalizeRowFilterVals(f.getValue(row));
          if (!selected.some((s) => rowVals.includes(s))) {
            return false;
          }
        }
      }

      if (q) {
        const matchesColumn = columns.some((col) => {
          if (col.searchText) {
            if (col.searchText(row).toLowerCase().includes(q)) return true;
          }
          if (col.accessor) {
            const val = col.accessor(row);
            if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
              return true;
            }
          }
          return false;
        });

        if (matchesColumn) return true;

        // Fallback: check primitive properties on row object
        if (row && typeof row === 'object') {
          return Object.values(row as Record<string, unknown>).some(
            (v) =>
              (typeof v === 'string' || typeof v === 'number') &&
              String(v).toLowerCase().includes(q)
          );
        }
        return false;
      }

      return true;
    });
  }, [data, select2Filters, filterValues, globalSearch, columns]);

  // Sort filtered rows
  const sortedRows = useMemo(() => {
    if (!sortKey) return filteredRows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.accessor) return filteredRows;

    const copy = [...filteredRows];
    copy.sort((a, b) => {
      const va = col.accessor!(a);
      const vb = col.accessor!(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;

      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      if (typeof va === 'boolean' && typeof vb === 'boolean') {
        return sortDir === 'asc' ? Number(va) - Number(vb) : Number(vb) - Number(va);
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' })
        : String(vb).localeCompare(String(va), undefined, { numeric: true, sensitivity: 'base' });
    });
    return copy;
  }, [filteredRows, sortKey, sortDir, columns]);

  const totalEntries = data.length;
  const filteredCount = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [globalSearch, filterValues, pageSize]);

  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, safePage, pageSize]);

  const activeFilterCount = useMemo(() => {
    let count = globalSearch.trim() ? 1 : 0;
    for (const vals of Object.values(filterValues)) {
      if (vals && vals.length > 0) count += vals.length;
    }
    return count;
  }, [globalSearch, filterValues]);

  const resetAllFilters = () => {
    setGlobalSearch('');
    setFilterValues({});
    setSortKey(null);
    setPage(1);
  };

  const handleSortClick = (col: DataTableColumn<T>) => {
    if (col.sortable === false || !col.accessor) return;
    if (sortKey !== col.key) {
      setSortKey(col.key);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
    }
  };

  const handleExportCsv = () => {
    const exportCols = columns.filter((c) => c.accessor || c.searchText);
    if (exportCols.length === 0) return;

    const escapeCsv = (val: unknown) => {
      const s = val === null || val === undefined ? '' : String(val);
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const lines = [
      exportCols.map((c) => escapeCsv(c.header)).join(','),
      ...sortedRows.map((row) =>
        exportCols
          .map((c) =>
            escapeCsv(c.accessor ? c.accessor(row) : c.searchText ? c.searchText(row) : '')
          )
          .join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${exportFilename || 'ogalandlord-table'}-${
      new Date().toISOString().split('T')[0]
    }.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const startIndex = filteredCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredCount);

  // Build compact numbered page list
  const pageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push('ellipsis');
      const start = Math.max(2, safePage - 1);
      const end = Math.min(totalPages - 1, safePage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safePage < totalPages - 2) pages.push('ellipsis');
      pages.push(totalPages);
    }
    return pages;
  }, [totalPages, safePage]);

  return (
    <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-visible shadow-2xs">
      {/* Optional Card Header */}
      {(title || subtitle || headerActions) && (
        <div className="p-5 border-b border-[#E2E7E4] flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && <h2 className="font-bold text-base text-[#17211D]">{title}</h2>}
            {subtitle && <p className="text-xs text-[#65716B] mt-0.5">{subtitle}</p>}
          </div>
          {headerActions && <div className="flex flex-wrap items-center gap-2">{headerActions}</div>}
        </div>
      )}

      {/* Select2 Column Filters Bar */}
      {select2Filters.length > 0 && (
        <div className="px-4 py-3.5 bg-[#F6F7F3]/75 border-b border-[#E2E7E4] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#123D32]">
              <Filter className="w-3.5 h-3.5 text-[#16845B]" />
              <span>Select2 Column Filters</span>
              {activeFilterCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#16845B] text-white text-[10px]">
                  {activeFilterCount} Active
                </span>
              )}
            </div>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#C94B4B] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset All Filters
              </button>
            )}
          </div>

          <div
            className={`grid gap-2.5 ${
              select2Filters.length === 1
                ? 'sm:grid-cols-2 lg:grid-cols-3'
                : select2Filters.length === 2
                ? 'sm:grid-cols-2'
                : select2Filters.length === 3
                ? 'sm:grid-cols-3'
                : 'sm:grid-cols-2 lg:grid-cols-4'
            }`}
          >
            {select2Filters.map((f) => (
              <Select2Dropdown
                key={f.key}
                label={f.label}
                placeholder={f.placeholder || `All ${f.label}`}
                options={computedFilterOptions[f.key] || []}
                value={filterValues[f.key] || []}
                multiple={f.multiple !== false}
                onChange={(vals) =>
                  setFilterValues((prev) => ({
                    ...prev,
                    [f.key]: vals,
                  }))
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Classic DataTable.js Top Control Bar: Page Length + Instant Search + CSV */}
      <div className="px-4 py-3 border-b border-[#E2E7E4] flex flex-wrap items-center justify-between gap-3 text-xs bg-white">
        <div className="flex items-center gap-2 text-[#4A5550]">
          <span>Show</span>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="rounded-lg border border-[#D8DFDC] bg-[#F6F7F3]/60 px-2.5 py-1.5 text-xs font-bold text-[#17211D] outline-none focus:border-[#16845B]"
          >
            {[10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <span>entries</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[230px] sm:min-w-[270px]">
            <Search className="w-3.5 h-3.5 text-[#65716B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-xl border border-[#D8DFDC] focus:border-[#16845B] focus:ring-2 focus:ring-[#16845B]/15 outline-none pl-8 pr-7 py-1.5 text-xs"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#65716B] hover:text-[#17211D] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {exportFilename && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-semibold text-[#123D32] cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#16845B]" /> CSV
            </button>
          )}
        </div>
      </div>

      {/* DataTable Body */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="bg-[#F6F7F3] text-[#55625C] uppercase border-b border-[#E2E7E4] select-none">
            <tr>
              {columns.map((col) => {
                const canSort = col.sortable !== false && Boolean(col.accessor);
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    onClick={() => canSort && handleSortClick(col)}
                    className={`p-3.5 font-bold tracking-wider text-[10.5px] ${
                      canSort ? 'cursor-pointer hover:bg-[#EAEFE9] transition-colors' : ''
                    } ${col.headerClassName || ''}`}
                  >
                    <div
                      className={`inline-flex items-center gap-1.5 ${
                        col.headerClassName?.includes('text-right')
                          ? 'justify-end w-full'
                          : col.headerClassName?.includes('text-center')
                          ? 'justify-center w-full'
                          : ''
                      }`}
                    >
                      <span>{col.header}</span>
                      {canSort && (
                        <span className="inline-flex text-[#65716B]">
                          {!isSorted ? (
                            <ArrowUpDown className="w-3 h-3 opacity-45" />
                          ) : sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#16845B]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#16845B]" />
                          )}
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-[#E2E7E4]">
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-[#65716B]">
                  Loading table data…
                </td>
              </tr>
            ) : pagedRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-[#65716B]">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pagedRows.map((row, idx) => {
                const key = rowKey(row, idx);
                const isSelectedRow = selectedRowKey !== undefined && selectedRowKey === key;
                return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`transition-colors ${
                      onRowClick ? 'cursor-pointer' : ''
                    } ${
                      isSelectedRow
                        ? 'bg-[#EAF6EE]/80 hover:bg-[#EAF6EE]'
                        : 'hover:bg-[#F6F7F3]/60'
                    }`}
                  >
                    {columns.map((col) => (
                      <td key={col.key} className={`p-3.5 ${col.cellClassName || ''}`}>
                        {col.render(row, idx)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Classic DataTable.js Footer: Showing X to Y of Z entries + Page Controls */}
      <div className="px-4 py-3 border-t border-[#E2E7E4] bg-[#FAFBF9] rounded-b-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-[#4A5550] tabular-nums">
        <div>
          Showing <strong className="text-[#17211D]">{startIndex}</strong> to{' '}
          <strong className="text-[#17211D]">{endIndex}</strong> of{' '}
          <strong className="text-[#17211D]">{filteredCount}</strong> entries
          {filteredCount !== totalEntries && (
            <span className="text-[#16845B] font-semibold">
              {' '}
              (filtered from {totalEntries} total entries)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage(1)}
            title="First Page"
            className="p-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>

          {pageNumbers.map((pn, i) =>
            pn === 'ellipsis' ? (
              <span key={`el-${i}`} className="px-1.5 text-[#65716B]">
                …
              </span>
            ) : (
              <button
                key={pn}
                type="button"
                onClick={() => setPage(pn)}
                className={`min-w-[30px] py-1 px-2 rounded-lg border font-bold cursor-pointer transition-colors ${
                  pn === safePage
                    ? 'bg-[#123D32] border-[#123D32] text-white'
                    : 'bg-white border-[#D8DFDC] text-[#17211D] hover:bg-[#F6F7F3]'
                }`}
              >
                {pn}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage(totalPages)}
            title="Last Page"
            className="p-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
