'use client';

import {
  Clock,
  Loader2,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  User,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  displayLabel,
  formatDateTime,
  remainingLabel,
  type AdminUser,
  type TrashUser,
} from './userManagementModel';

export default function UserTable({
  statusFilter,
  isFetching,
  users,
  filteredTrash,
  filteredPending,
  currentUser,
  deletingId,
  pendingBusyId,
  trashBusyId,
  isFiltered,
  debouncedQuery,
  onRestore,
  onPurge,
  onApprove,
  onReject,
  onEdit,
  onDelete,
}: {
  statusFilter: string;
  isFetching: boolean;
  users: AdminUser[];
  filteredTrash: TrashUser[];
  filteredPending: AdminUser[];
  currentUser?: { id: number } | null;
  deletingId: number | null;
  pendingBusyId: number | null;
  trashBusyId: number | null;
  isFiltered: boolean;
  debouncedQuery: string;
  onRestore: (user: TrashUser) => void;
  onPurge: (user: TrashUser) => void;
  onApprove: (user: AdminUser) => void;
  onReject: (user: AdminUser) => void;
  onEdit: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}) {
  const { locale, tr } = useI18n();
  return (
    <div className="ios-grouped-list min-h-[420px]">
      <div
        className={`h-0.5 w-full bg-[var(--accent)] transition-all duration-300 ${isFetching ? 'opacity-100 animate-pulse' : 'opacity-0'}`}
      />
      <div className="min-h-[340px] md:overflow-x-auto">
        <table className="block w-full text-left text-sm md:table md:whitespace-nowrap">
          <thead className="hidden bg-[var(--surface-subtle)] text-[var(--ink-muted)] text-[12px] font-bold uppercase tracking-wider md:table-header-group">
            <tr>
              <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                {tr('ชื่อผู้ใช้', 'User')}
              </th>
              <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                {tr('สิทธิ์', 'Role')}
              </th>
              {statusFilter === 'trash' ? (
                <>
                  <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                    {tr('ลบเมื่อ', 'Deleted')}
                  </th>
                  <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                    {tr('เหลือเวลา', 'Time left')}
                  </th>
                </>
              ) : (
                <>
                  <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                    {tr('สถานะ', 'Status')}
                  </th>
                  <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)]">
                    {tr('ออนไลน์ / ล่าสุด', 'Online / Last seen')}
                  </th>
                </>
              )}
              <th className="px-3 py-4 sm:px-5 border-b border-[var(--hairline-soft)] text-right">
                {tr('จัดการ', 'Actions')}
              </th>
            </tr>
          </thead>
          <tbody
            className={`block divide-y divide-[var(--hairline)] transition-opacity duration-200 md:table-row-group ${isFetching ? 'opacity-50' : 'opacity-100'}`}
          >
            {statusFilter === 'trash'
              ? filteredTrash.map((t) => (
                  <tr key={t.id} className="block p-4 space-y-2 md:table-row md:p-0 md:space-y-0 hover:bg-[var(--surface-grouped)] transition-colors">
                    <td className="block md:table-cell md:px-5 md:py-4">
                      <div className="font-semibold text-[var(--ink)] text-[14px]">{t.name}</div>
                      <div className="text-[13px] text-[var(--ink-muted)] mt-0.5">
                        {t.email || t.username}
                      </div>
                    </td>
                    <td className="inline-block pr-2 align-middle md:table-cell md:px-5 md:py-4">
                      {t.role === 'admin' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--info-ink)] ring-1 ring-inset ring-[var(--info-soft)]">
                          <ShieldAlert size={11} aria-hidden="true" /> {tr('ผู้ดูแล', 'Admin')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-chip)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink-secondary)] ring-1 ring-inset ring-[var(--hairline-strong)]">
                          <User size={11} aria-hidden="true" /> {tr('ผู้ใช้', 'User')}
                        </span>
                      )}
                    </td>
                    <td className="inline-block pr-2 align-middle md:table-cell md:px-5 md:py-4 text-[13px] font-medium text-[var(--ink-muted)]">
                      {formatDateTime(t.deleted_at)}
                    </td>
                    <td className="inline-block align-middle md:table-cell md:px-5 md:py-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${
                          t.days_remaining <= 3
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)] ring-[var(--danger)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning-ink)] ring-[var(--warning)]'
                        }`}
                      >
                        {remainingLabel(t.days_remaining, locale)}
                      </span>
                    </td>
                    <td className="block pt-1 md:table-cell md:px-5 md:py-4 md:pt-4 md:text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        <button
                          onClick={() => onRestore(t)}
                          disabled={trashBusyId === t.id}
                          aria-label={tr(`กู้คืนผู้ใช้ ${displayLabel(t)}`, `Restore user ${displayLabel(t)}`)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {trashBusyId === t.id ? (
                            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <RotateCcw size={12} aria-hidden="true" />
                          )}
                          {tr('กู้คืน', 'Restore')}
                        </button>
                        <button
                          onClick={() => onPurge(t)}
                          disabled={trashBusyId === t.id}
                          aria-label={tr(`ลบถาวร ${displayLabel(t)}`, `Delete permanently ${displayLabel(t)}`)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)] transition-all hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 size={12} aria-hidden="true" /> {tr('ลบถาวร', 'Delete forever')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              : statusFilter === 'pending'
                ? filteredPending.map((p) => (
                    <tr key={p.id} className="block p-4 space-y-2 md:table-row md:p-0 md:space-y-0 hover:bg-[var(--surface-grouped)] transition-colors">
                      <td className="block md:table-cell md:px-5 md:py-4">
                        <div className="font-semibold text-[var(--ink)] text-[14px]">{p.name}</div>
                        <div className="text-[13px] text-[var(--ink-muted)] mt-0.5">
                          {p.email || p.username}
                        </div>
                      </td>
                      <td className="inline-block pr-2 align-middle md:table-cell md:px-5 md:py-4">
                        {p.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--info-ink)] ring-1 ring-inset ring-[var(--info-soft)]">
                            <ShieldAlert size={11} aria-hidden="true" /> {tr('ผู้ดูแล', 'Admin')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-chip)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink-secondary)] ring-1 ring-inset ring-[var(--hairline-strong)]">
                            <User size={11} aria-hidden="true" /> {tr('ผู้ใช้', 'User')}
                          </span>
                        )}
                      </td>
                      <td className="inline-block align-middle md:table-cell md:px-5 md:py-4">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--warning-ink)] ring-1 ring-inset ring-[var(--warning-soft)]">
                          <Clock size={11} aria-hidden="true" /> {tr('รออนุมัติ', 'Pending')}
                        </span>
                      </td>
                      <td className="hidden md:table-cell md:px-5 md:py-4 text-[12px] text-[var(--ink-tertiary)]">—</td>
                      <td className="block pt-1 md:table-cell md:px-5 md:py-4 md:pt-4 md:text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            onClick={() => onApprove(p)}
                            disabled={pendingBusyId === p.id}
                            aria-label={tr(`อนุมัติคำขอของ ${displayLabel(p)}`, `Approve ${displayLabel(p)}`)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--accent-text)] ring-1 ring-inset ring-[var(--accent-soft)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {pendingBusyId === p.id ? (
                              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <UserCheck size={12} aria-hidden="true" />
                            )}
                            {tr('อนุมัติ', 'Approve')}
                          </button>
                          <button
                            onClick={() => onReject(p)}
                            disabled={pendingBusyId === p.id}
                            aria-label={tr(`ปฏิเสธคำขอของ ${displayLabel(p)}`, `Reject ${displayLabel(p)}`)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)] transition-all hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <UserX size={12} aria-hidden="true" /> {tr('ปฏิเสธ', 'Reject')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                : users.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <tr key={u.id} className="block p-4 space-y-2 md:table-row md:p-0 md:space-y-0 hover:bg-[var(--surface-grouped)] transition-colors">
                        <td className="block md:table-cell md:px-5 md:py-4">
                          <div className="font-semibold text-[var(--ink)] text-[14px]">{u.name}</div>
                          <div className="text-[13px] text-[var(--ink-muted)] mt-0.5">
                            {u.email || u.username}
                          </div>
                        </td>
                        <td className="inline-block pr-2 align-middle md:table-cell md:px-5 md:py-4">
                          {u.role === 'admin' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--info-ink)] ring-1 ring-inset ring-[var(--info-soft)]">
                              <ShieldAlert size={11} aria-hidden="true" /> Admin
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-chip)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink-secondary)] ring-1 ring-inset ring-[var(--hairline-strong)]">
                              <User size={11} aria-hidden="true" /> User
                            </span>
                          )}
                        </td>
                        <td className="inline-block pr-2 align-middle md:table-cell md:px-5 md:py-4">
                          {u.status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--warning-ink)] ring-1 ring-inset ring-[var(--warning-soft)]">
                              <Clock size={11} aria-hidden="true" /> {tr('รออนุมัติ', 'Pending')}
                            </span>
                          ) : u.is_active ? (
                            <span className="inline-flex items-center rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--success-ink)] ring-1 ring-inset ring-[var(--success-soft)]">
                              {tr('ปกติ', 'Active')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)]">
                              {tr('ระงับบัญชี', 'Suspended')}
                            </span>
                          )}
                        </td>
                        <td className="block text-[12px] md:table-cell md:px-5 md:py-4">
                          {(u.active_sessions ?? 0) > 0 ? (
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--success-ink)]">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full bg-[var(--success)]"
                              />
                              {tr('ออนไลน์', 'Online')}
                              <span className="font-normal text-[var(--ink-tertiary)]">
                                ·{' '}
                                {tr(
                                  `${u.active_sessions} อุปกรณ์`,
                                  `${u.active_sessions} ${u.active_sessions === 1 ? 'device' : 'devices'}`,
                                )}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[12px] text-[var(--ink-muted)]">
                              {u.last_activity
                                ? formatDateTime(u.last_activity)
                                : u.last_login
                                  ? formatDateTime(u.last_login)
                                  : tr('ยังไม่เคย', 'Never')}
                            </span>
                          )}
                        </td>
                        <td className="block pt-1 md:table-cell md:px-5 md:py-4 md:pt-4 md:text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            {u.status === 'pending' ? (
                              <>
                                <button
                                  onClick={() => onApprove(u)}
                                  disabled={pendingBusyId === u.id}
                                  aria-label={tr(`อนุมัติคำขอของ ${displayLabel(u)}`, `Approve ${displayLabel(u)}`)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--accent-text)] ring-1 ring-inset ring-[var(--accent-soft)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {pendingBusyId === u.id ? (
                                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                                  ) : (
                                    <UserCheck size={12} aria-hidden="true" />
                                  )}
                                  {tr('อนุมัติ', 'Approve')}
                                </button>
                                <button
                                  onClick={() => onReject(u)}
                                  disabled={pendingBusyId === u.id}
                                  aria-label={tr(`ปฏิเสธคำขอของ ${displayLabel(u)}`, `Reject ${displayLabel(u)}`)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)] transition-all hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <UserX size={12} aria-hidden="true" /> {tr('ปฏิเสธ', 'Reject')}
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => onEdit(u)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-95"
                                >
                                  <Settings size={12} aria-hidden="true" /> {tr('ตั้งค่า', 'Settings')}
                                </button>
                                <button
                                  onClick={() => onDelete(u)}
                                  disabled={isSelf || deletingId === u.id}
                                  title={
                                    isSelf
                                      ? tr('ไม่สามารถลบบัญชีของตัวเองได้', 'Cannot delete your own account')
                                      : tr(`ลบผู้ใช้ ${displayLabel(u)}`, `Delete user ${displayLabel(u)}`)
                                  }
                                  aria-label={tr(`ลบผู้ใช้ ${displayLabel(u)}`, `Delete user ${displayLabel(u)}`)}
                                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--danger-ink)] ring-1 ring-inset ring-[var(--danger-soft)] transition-all hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[var(--danger-soft)]"
                                >
                                  {deletingId === u.id ? (
                                    <>
                                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />{' '}
                                      {tr('กำลังลบ...', 'Deleting...')}
                                    </>
                                  ) : (
                                    <>
                                      <Trash2 size={12} aria-hidden="true" /> {tr('ลบ', 'Delete')}
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
            {statusFilter === 'trash'
              ? filteredTrash.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-10 sm:px-5 text-center text-[13px] font-medium text-[var(--ink-muted)]"
                    >
                      {isFetching ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-2">
                          <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" aria-hidden="true" />{' '}
                          {tr('กำลังโหลดข้อมูล...', 'Loading...')}
                        </span>
                      ) : debouncedQuery.trim() ? (
                        tr('ไม่พบผู้ใช้ที่ตรงกับเงื่อนไข', 'No matching users')
                      ) : (
                        tr('ยังไม่มีบัญชีในถังขยะ', 'Trash is empty')
                      )}
                    </td>
                  </tr>
                )
              : statusFilter === 'pending'
                ? filteredPending.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-10 sm:px-5 text-center text-[13px] font-medium text-[var(--ink-muted)]"
                      >
                        {isFetching ? (
                          <span className="inline-flex flex-wrap items-center justify-end gap-2">
                            <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" aria-hidden="true" />{' '}
                            {tr('กำลังโหลดข้อมูล...', 'Loading...')}
                          </span>
                        ) : debouncedQuery.trim() ? (
                          tr('ไม่พบคำขอที่ตรงกับเงื่อนไข', 'No matching requests')
                        ) : (
                          tr('ยังไม่มีคำขอสมัครที่รออนุมัติ', 'No pending registration requests')
                        )}
                      </td>
                    </tr>
                  )
                : users.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-10 sm:px-5 text-center text-[13px] font-medium text-[var(--ink-muted)]"
                      >
                        {isFetching ? (
                          <span className="inline-flex flex-wrap items-center justify-end gap-2">
                            <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" aria-hidden="true" />{' '}
                            {tr('กำลังโหลดข้อมูล...', 'Loading...')}
                          </span>
                        ) : isFiltered ? (
                          tr('ไม่พบผู้ใช้ที่ตรงกับเงื่อนไข', 'No matching users')
                        ) : (
                          tr('ยังไม่มีผู้ใช้งานในระบบ', 'No users found')
                        )}
                      </td>
                    </tr>
                  )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
