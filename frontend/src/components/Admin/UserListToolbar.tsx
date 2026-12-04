'use client';

import { Download, Loader2, Search, UserPlus } from 'lucide-react';
import { datedFilename, downloadCsv, toCsv } from '@/lib/csv';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm } from '@/utils/sweetalert';
import FilterDropdown from './FilterDropdown';
import { ROLE_OPTIONS, STATUS_OPTIONS, type AdminUser } from './userManagementModel';

export default function UserListToolbar({
  query,
  onQueryChange,
  isFetching,
  roleFilter,
  onRoleFilterChange,
  statusFilter,
  onStatusFilterChange,
  isFiltered,
  onClearFilters,
  users,
  onCreate,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  isFetching: boolean;
  roleFilter: string;
  onRoleFilterChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  isFiltered: boolean;
  onClearFilters: () => void;
  users: AdminUser[];
  onCreate: () => void;
}) {
  const { tr } = useI18n();

  const handleExport = async () => {
    const confirmed = await showConfirm(
      tr('ส่งออกรายชื่อผู้ใช้?', 'Export user list?'),
      tr(
        `จะส่งออก ${users.length} รายการตามตัวกรองที่เห็นอยู่เป็นไฟล์ CSV`,
        `Export ${users.length} filtered user(s) as CSV`,
      ),
    );
    if (!confirmed.isConfirmed) return;

    const table = users as unknown as Array<Record<string, unknown>>;
    const rows = table.map((entry) => [
      String(entry.name ?? ''),
      String(entry.username ?? ''),
      String(entry.email ?? ''),
      String(entry.role ?? ''),
      String(entry.status ?? 'active'),
      String(entry.created_at ?? ''),
    ]);
    downloadCsv(
      datedFilename('users'),
      toCsv(
        [
          tr('ชื่อ', 'Name'),
          tr('ชื่อผู้ใช้', 'Username'),
          tr('อีเมล', 'Email'),
          tr('สิทธิ์', 'Role'),
          tr('สถานะ', 'Status'),
          tr('สร้างเมื่อ', 'Created'),
        ],
        rows,
      ),
    );
  };

  const roleOptions = ROLE_OPTIONS.map((opt) => ({
    ...opt,
    label: tr(opt.label, opt.labelEn ?? opt.label),
  }));

  const statusOptions = STATUS_OPTIONS.map((opt) => ({
    ...opt,
    label: tr(opt.label, opt.labelEn ?? opt.label),
  }));

  return (
    <div className="relative z-20 flex flex-col gap-3 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          {isFetching ? (
            <Loader2
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 animate-spin text-[var(--accent-text)]"
            />
          ) : (
            <Search
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-tertiary)]"
            />
          )}
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={tr('ค้นหาชื่อ อีเมล หรือชื่อผู้ใช้', 'Search name, email, or username')}
            aria-label={tr('ค้นหาผู้ใช้', 'Search users')}
            style={{
              paddingLeft: '2.75rem',
              borderRadius: '9999px',
              minHeight: '42px',
              height: '42px',
            }}
            className="w-full rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] pr-4 text-[13px] font-medium text-[var(--ink)] outline-hidden transition-all placeholder:text-[var(--ink-tertiary)] focus:bg-[var(--surface)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
          <FilterDropdown
            ariaLabel={tr('กรองตามสิทธิ์', 'Filter by role')}
            value={roleFilter}
            onChange={onRoleFilterChange}
            options={roleOptions}
          />
          <FilterDropdown
            ariaLabel={tr('กรองตามสถานะ', 'Filter by status')}
            value={statusFilter}
            onChange={onStatusFilterChange}
            options={statusOptions}
            align="right"
            textOnly
          />
        </div>
        {isFiltered && (
          <button
            type="button"
            onClick={onClearFilters}
            className="sr-only"
            aria-label={tr('ล้างตัวกรอง', 'Clear filters')}
          >
            {tr('ล้างตัวกรอง', 'Clear filters')}
          </button>
        )}
      </div>
      {/* Side by side on every width: stacked full-width buttons pushed the
          member list below the fold on a laptop, and on a phone two short
          actions still fit one row. */}
      <div className="grid grid-cols-2 gap-2 lg:flex lg:items-center">
        <button
          type="button"
          onClick={handleExport}
          disabled={users.length === 0}
          style={{ minHeight: '42px', height: '42px' }}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--surface-grouped)] px-4 text-[13px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip)] active:scale-95 disabled:opacity-40 lg:w-auto lg:px-5"
          title={tr('ส่งออกรายชื่อตามตัวกรองที่เห็นอยู่', 'Export currently filtered users')}
        >
          <Download size={14} aria-hidden="true" />
          <span className="truncate">{tr('ส่งออก CSV', 'Export CSV')}</span>
        </button>
        <button
          onClick={onCreate}
          style={{ minHeight: '42px', height: '42px' }}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 text-[13px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95 lg:w-auto lg:px-5"
        >
          <UserPlus size={14} aria-hidden="true" />
          <span className="truncate">{tr('เพิ่มผู้ใช้', 'Add user')}</span>
        </button>
      </div>
    </div>
  );
}
