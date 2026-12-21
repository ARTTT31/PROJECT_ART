'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Search, UserRoundCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { canAccessPage } from '@/utils/accessiblePages';
import type { AdminUser } from './userManagementModel';

interface PageUsersDialogProps {
  /** Page being assigned, or null when the dialog is closed. */
  page: { id: string; label: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: AdminUser[];
  onSaved: (pageId: string, userIds: number[]) => void;
}

/**
 * Who may open one page.
 *
 * The switch in the card answers "is this page open for the workspace"; this
 * answers "which accounts get it". Both gates must pass, so closing the page
 * still hides it from everyone. Admins bypass the page gate entirely, which is
 * why they are not part of this list.
 */
export default function PageUsersDialog({
  page,
  open,
  onOpenChange,
  users,
  onSaved,
}: PageUsersDialogProps) {
  const { tr } = useI18n();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !page) return;
    // Admins bypass the page gate, so they always "have" every page and must
    // not inflate the selection count.
    setSelected(
      new Set(
        users
          .filter((user) => user.role !== 'admin' && canAccessPage(user, page.id))
          .map((user) => user.id),
      ),
    );
    setQuery('');
    setError('');
  }, [open, page, users]);

  const members = useMemo(() => users.filter((user) => user.role !== 'admin'), [users]);
  const admins = useMemo(() => users.filter((user) => user.role === 'admin'), [users]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return members;
    return members.filter((user) =>
      [user.name, user.username, user.email].some((value) =>
        (value || '').toLowerCase().includes(term),
      ),
    );
  }, [members, query]);

  const matchingAdmins = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return admins.filter((user) =>
      [user.name, user.username, user.email].some((value) =>
        (value || '').toLowerCase().includes(term),
      ),
    );
  }, [admins, query]);

  const toggle = (id: number) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    if (!page) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetchWithAuth(`/api/v1/system/pages/${page.id}/audience`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_ids: [...selected] }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        detail?: string;
        user_ids?: number[];
      };
      if (!res.ok) {
        setError(body.detail || tr('บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง', 'Could not save, please try again'));
        return;
      }
      onSaved(page.id, body.user_ids ?? [...selected]);
      onOpenChange(false);
    } catch {
      setError(tr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองอีกครั้ง', 'Could not reach the server, please try again'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {tr(`ใครใช้ “${page?.label ?? ''}” ได้`, `Who can access “${page?.label ?? ''}”`)}
          </DialogTitle>
          <DialogDescription>
            {tr(
              'เลือกบัญชีที่เปิดหน้านี้ให้ — บัญชีที่ไม่ได้เลือกจะไม่เห็นในเมนูและเปิดไม่ได้ แม้หน้าจะเปิดอยู่ก็ตาม',
              'Select accounts allowed to open this page — unassigned accounts cannot see or access it even while enabled workspace-wide.',
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
          <div className="relative">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-tertiary)]"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={tr('ค้นหาชื่อหรืออีเมล', 'Search name or email')}
              aria-label={tr('ค้นหาผู้ใช้', 'Search users')}
              className="w-full rounded-apple-md bg-[var(--surface-grouped)] py-2.5 pl-9 pr-3 text-[13px] text-[var(--ink)] outline-hidden ring-1 ring-[var(--hairline)] placeholder:text-[var(--ink-tertiary)] focus:bg-[var(--surface)] focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="flex items-center justify-between text-[12px] text-[var(--ink-muted)]">
            <span>
              {tr(
                `เลือกแล้ว ${selected.size} / ${members.length} บัญชี`,
                `Selected ${selected.size} / ${members.length} account(s)`,
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelected(new Set(members.map((user) => user.id)))}
                className="rounded-full px-2 py-1 font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-soft-weak)]"
              >
                {tr('ทั้งหมด', 'All')}
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-full px-2 py-1 font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-grouped)]"
              >
                {tr('ล้าง', 'Clear')}
              </button>
            </div>
          </div>

          {members.length === 0 ? (
            <p className="rounded-apple-md bg-[var(--surface-grouped)] px-4 py-6 text-center text-[13px] text-[var(--ink-muted)]">
              {tr('ยังไม่มีบัญชีผู้ใช้ใน workspace นี้', 'No member accounts in this workspace yet')}
            </p>
          ) : visible.length === 0 ? (
            <div className="rounded-apple-md bg-[var(--surface-grouped)] px-4 py-6 text-center text-[13px] text-[var(--ink-muted)]">
              <p>
                {matchingAdmins.length > 0
                  ? tr(
                      'บัญชีที่ค้นหาเป็นผู้ดูแลระบบ (Admin) — เปิดใช้หน้านี้ได้อัตโนมัติอยู่แล้ว',
                      'Matching account(s) are Admin — they already have access automatically',
                    )
                  : tr('ไม่พบบัญชีที่ตรงกับคำค้น', 'No matching accounts found')}
              </p>
            </div>
          ) : (
            <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-0.5">
              {visible.map((user) => {
                const checked = selected.has(user.id);
                return (
                  <label
                    key={user.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-apple-md px-3 py-2 transition-colors select-none ${
                      checked
                        ? 'bg-[var(--accent-soft-weak)]'
                        : 'hover:bg-[var(--surface-grouped)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(user.id)}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] ring-1 transition-all ${
                        checked
                          ? 'bg-[var(--accent)] text-white ring-[var(--accent)]'
                          : 'bg-[var(--surface)] text-transparent ring-[var(--hairline-strong)]'
                      } peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent)]`}
                    >
                      <Check size={12} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-[var(--ink)]">
                        {user.name || user.username || user.email || `#${user.id}`}
                      </span>
                      <span className="block truncate text-[12px] text-[var(--ink-muted)]">
                        {user.email || user.username || '—'}
                        {user.is_active ? '' : ` · ${tr('ระงับการใช้งาน', 'Suspended')}`}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {admins.length > 0 && (
            <p className="text-[11px] leading-relaxed text-[var(--ink-tertiary)]">
              {tr(
                `หมายเหตุ: ไม่แสดงบัญชีผู้ดูแลระบบ ${admins.length} บัญชี (${admins
                  .map((a) => a.email || a.name || a.username || `#${a.id}`)
                  .join(', ')}) เพราะ Admin เข้าใช้หน้านี้ได้ทุกหน้าอัตโนมัติอยู่แล้ว`,
                `Note: ${admins.length} admin account(s) (${admins
                  .map((a) => a.email || a.name || a.username || `#${a.id}`)
                  .join(', ')}) are hidden because admins always have access.`,
              )}
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-apple-md bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger-ink)]">
              {error}
            </p>
          )}
        </DialogBody>

        <DialogFooter className="flex flex-row items-center justify-end gap-2 border-t-0 px-6 pb-6 pt-1">
          <Button
            variant="secondary"
            size="md"
            pill
            onClick={() => onOpenChange(false)}
            className="border-transparent px-5 text-[13px] font-bold hover:bg-[var(--surface-chip-2)]"
          >
            {tr('ยกเลิก', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            size="md"
            pill
            loading={saving}
            onClick={() => void save()}
            className="px-5 text-[13px] font-bold"
          >
            {!saving && <UserRoundCheck size={14} aria-hidden="true" />}
            {tr('บันทึกสิทธิ์', 'Save access')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
