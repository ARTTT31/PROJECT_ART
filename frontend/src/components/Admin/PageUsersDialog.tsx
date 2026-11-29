'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Search, UserRoundCheck } from 'lucide-react';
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

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return members;
    return members.filter((user) =>
      [user.name, user.username, user.email].some((value) =>
        (value || '').toLowerCase().includes(term),
      ),
    );
  }, [members, query]);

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
        setError(body.detail || 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง');
        return;
      }
      onSaved(page.id, body.user_ids ?? [...selected]);
      onOpenChange(false);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองอีกครั้ง');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>ใครใช้ “{page?.label ?? ''}” ได้</DialogTitle>
          <DialogDescription>
            เลือกบัญชีที่เปิดหน้านี้ให้ — บัญชีที่ไม่ได้เลือกจะไม่เห็นในเมนูและเปิดไม่ได้
            แม้หน้าจะเปิดอยู่ก็ตาม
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
              placeholder="ค้นหาชื่อหรืออีเมล"
              aria-label="ค้นหาผู้ใช้"
              className="w-full rounded-apple-md bg-[var(--surface-grouped)] py-2.5 pl-9 pr-3 text-[13px] text-[var(--ink)] outline-hidden ring-1 ring-[var(--hairline)] placeholder:text-[var(--ink-tertiary)] focus:bg-[var(--surface)] focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
            <span>
              เลือกแล้ว {selected.size} / {members.length} บัญชี
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelected(new Set(members.map((user) => user.id)))}
                className="rounded-full px-2 py-1 font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-weak)]"
              >
                ทั้งหมด
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-full px-2 py-1 font-semibold text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-grouped)]"
              >
                ล้าง
              </button>
            </div>
          </div>

          {members.length === 0 ? (
            <p className="rounded-apple-md bg-[var(--surface-grouped)] px-4 py-6 text-center text-[12.5px] text-[var(--ink-muted)]">
              ยังไม่มีบัญชีผู้ใช้ใน workspace นี้
            </p>
          ) : visible.length === 0 ? (
            <p className="rounded-apple-md bg-[var(--surface-grouped)] px-4 py-6 text-center text-[12.5px] text-[var(--ink-muted)]">
              ไม่พบบัญชีที่ตรงกับคำค้น
            </p>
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
                      <span className="block truncate text-[11.5px] text-[var(--ink-muted)]">
                        {user.email || user.username || '—'}
                        {user.is_active ? '' : ' · ระงับการใช้งาน'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-apple-md bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]">
              {error}
            </p>
          )}
        </DialogBody>

        <DialogFooter className="flex flex-row items-center justify-end gap-2 border-t-0 px-6 pb-6 pt-1">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full bg-[var(--surface-grouped)] px-5 py-2.5 text-[13px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-[0.96]"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13px] font-bold text-white shadow-xs transition-all hover:bg-[var(--accent-hover)] active:scale-[0.96] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <UserRoundCheck size={14} aria-hidden="true" />
            )}
            บันทึกสิทธิ์
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
