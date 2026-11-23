import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Select } from './ui.jsx';

/**
 * Tabela z sortowaniem i stronicowaniem.
 * columns: [{ key, label, render?, sortValue?, align?: 'right' | 'center', nowrap?, sortable? }]
 */
export function DataTable({ columns, rows, rowKey = (r, i) => r.id ?? i, pageSize: initialPageSize = 15, initialSort, emptyText = 'Brak wierszy.', scroll = false }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialPageSize);

  useEffect(() => setPage(0), [rows, pageSize]);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return rows;
    const get = col.sortValue ?? ((r) => r[col.key]);
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const cmp = typeof va === 'string' ? va.localeCompare(vb, 'pl') : va < vb ? -1 : 1;
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sort, columns]);

  const paginate = pageSize && pageSize !== Infinity;
  const pages = paginate ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const visible = paginate ? sorted.slice(page * pageSize, page * pageSize + pageSize) : sorted;

  const toggleSort = (key) =>
    setSort((s) => (s?.key === key ? (s.dir === 'desc' ? { key, dir: 'asc' } : null) : { key, dir: 'desc' }));

  return (
    <>
      <div className={scroll ? 'table-wrap table-scroll' : 'table-wrap'}>
        <table className="table">
          <thead>
            <tr>
              {columns.map((c) => {
                const sortable = c.sortable !== false;
                const active = sort?.key === c.key;
                const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={c.key}
                    className={[sortable && 'sortable', c.align, c.num && 'num'].filter(Boolean).join(' ')}
                    onClick={sortable ? () => toggleSort(c.key) : undefined}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    style={c.width ? { width: c.width } : undefined}
                  >
                    <span className="th-inner">
                      {c.label}
                      {sortable && <Icon size={12} style={{ opacity: active ? 1 : 0.35 }} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="center subtle" style={{ padding: 28 }}>
                  {emptyText}
                </td>
              </tr>
            ) : (
              visible.map((r, i) => (
                <tr key={rowKey(r, i)}>
                  {columns.map((c) => (
                    <td key={c.key} className={[c.align, c.nowrap && 'nowrap', c.num && 'num'].filter(Boolean).join(' ')}>
                      {c.render ? c.render(r) : r[c.key] ?? '–'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {paginate && sorted.length > 0 && (
        <div className="table-footer no-print">
          <span className="num">
            {page * pageSize + 1}–{Math.min(sorted.length, (page + 1) * pageSize)} z {sorted.length}
          </span>
          <span className="spacer" />
          <span className="hide-sm">Wierszy na stronie</span>
          <Select
            className="select-auto"
            value={pageSize}
            onChange={(v) => setPageSize(Number(v))}
            options={[10, 15, 25, 50, 100].map((n) => ({ value: n, label: String(n) }))}
            style={{ height: 30 }}
            aria-label="Wierszy na stronie"
          />
          <Button size="sm" iconOnly icon={ChevronLeft} disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Poprzednia strona" />
          <span className="num">
            {page + 1} / {pages}
          </span>
          <Button size="sm" iconOnly icon={ChevronRight} disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Następna strona" />
        </div>
      )}
    </>
  );
}
