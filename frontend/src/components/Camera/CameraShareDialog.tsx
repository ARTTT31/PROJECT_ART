'use client';

import type { FormEvent } from 'react';
import { Check, Loader2, RefreshCw, UserMinus } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useI18n } from '@/lib/i18n/I18nProvider';

export interface CameraShareUser {
  id: number;
  username: string;
  name: string;
}

export interface CameraShareRecipient {
  share_id: number;
  user_id: number;
  username: string;
  name: string;
  status: string;
}

interface CameraShareDialogProps {
  open: boolean;
  cameraName: string;
  query: string;
  options: CameraShareUser[];
  target: CameraShareUser | null;
  isSearching: boolean;
  isSharing: boolean;
  recipients?: CameraShareRecipient[];
  revokingShareId?: number | null;
  onRevoke?: (recipient: CameraShareRecipient) => void;
  onQueryChange: (value: string) => void;
  onSelect: (user: CameraShareUser) => void;
  onClearTarget: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * The share dialog: pick an account, then send an offer the recipient accepts
 * on their own camera page. The sender keeps the only editable copy.
 */
export default function CameraShareDialog({
  open,
  cameraName,
  query,
  options,
  target,
  isSearching,
  isSharing,
  recipients = [],
  revokingShareId = null,
  onRevoke,
  onQueryChange,
  onSelect,
  onClearTarget,
  onCancel,
  onSubmit,
}: CameraShareDialogProps) {
  const { tr } = useI18n();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{tr('แชร์กล้องให้ผู้ใช้อื่น', 'Share this camera')}</DialogTitle>
          <DialogDescription>
            {tr(
              'ส่งคำขอแชร์กล้อง “{name}” ให้บัญชีผู้รับ — ผู้รับต้องกดรับก่อนจึงจะเห็นกล้อง',
              'Offer “{name}” to the recipient — they see it only after accepting',
              { name: cameraName },
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit}>
          <DialogBody className="space-y-3">
            <div>
              <label
                htmlFor="share-camera-user"
                className="mb-1.5 block text-[12px] font-semibold text-[var(--ink-secondary)]"
              >
                {tr('ค้นหาผู้ใช้', 'Find a user')}
              </label>
              <input
                id="share-camera-user"
                type="text"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder={tr('ชื่อหรือ username', 'Name or username')}
                autoComplete="off"
                className="w-full rounded-apple-widget border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--ink)] shadow-2xs placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </div>

            {target ? (
              <div className="flex items-center justify-between gap-2 rounded-apple-widget border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-bold text-[var(--ink)]">
                    {target.name}
                  </span>
                  {target.username && (
                    <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                      @{target.username}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={onClearTarget}
                  className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold text-[var(--accent-text)] hover:bg-[var(--surface-chip)]"
                >
                  {tr('เปลี่ยน', 'Change')}
                </button>
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)]">
                {isSearching ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2
                      size={16}
                      className="animate-spin text-[var(--ink-tertiary)]"
                      aria-hidden="true"
                    />
                  </div>
                ) : options.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-[var(--ink-muted)]">
                    {tr(
                      'ไม่พบผู้ใช้ — พิมพ์ชื่อผู้ใช้อย่างน้อย 2 ตัวอักษร',
                      'No user found — type at least 2 characters of a username',
                    )}
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--hairline)]">
                    {options.map((user) => (
                      <li key={user.id}>
                        <button
                          type="button"
                          onClick={() => onSelect(user)}
                          className="flex w-full items-center justify-between gap-2 rounded-none px-3 py-2 text-left transition-colors hover:bg-[var(--surface-grouped)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold text-[var(--ink)]">
                              {user.name}
                            </span>
                            {user.username && (
                              <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                                @{user.username}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[11px] font-bold text-[var(--accent-text)]">
                            {tr('เลือก', 'Select')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'ผู้รับจะได้สำเนาของตัวเอง แก้ไขหรือลบฝั่งหนึ่งไม่กระทบอีกฝั่ง',
                'They get their own copy; editing or deleting one does not affect the other.',
              )}
            </p>

            {recipients.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
                  {tr('ผู้ที่แชร์อยู่แล้ว', 'Shared with')}
                </p>
                <ul className="divide-y divide-[var(--hairline)] rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)]">
                  {recipients.map((recipient) => {
                    const isRevoking = revokingShareId === recipient.share_id;
                    const isPending = recipient.status === 'pending';
                    return (
                      <li
                        key={recipient.share_id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-[var(--ink)]">
                              {recipient.name}
                            </span>
                            <span className="shrink-0 rounded-full bg-[var(--surface-chip)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                              {isPending
                                ? tr('รอตอบรับ', 'Pending')
                                : tr('รับแล้ว', 'Accepted')}
                            </span>
                          </div>
                          {recipient.username && (
                            <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                              @{recipient.username}
                            </span>
                          )}
                        </div>
                        {onRevoke && (
                          <button
                            type="button"
                            disabled={isRevoking}
                            onClick={() => onRevoke(recipient)}
                            aria-label={tr('ยกเลิกการแชร์กับ {name}', 'Revoke share for {name}', {
                              name: recipient.name,
                            })}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--danger-ink)] transition-colors hover:bg-[var(--danger-soft)] active:scale-[0.95] disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
                          >
                            {isRevoking ? (
                              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <UserMinus size={12} aria-hidden="true" />
                            )}
                            {tr('ยกเลิกแชร์', 'Revoke')}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)]"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSharing || !target}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {isSharing ? (
                <RefreshCw size={13} className="animate-spin" />
              ) : (
                <Check size={14} />
              )}
              {isSharing ? tr('กำลังแชร์…', 'Sharing…') : tr('แชร์กล้อง', 'Share')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
