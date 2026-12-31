'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useToast } from '@/components/Toast/ToastProvider';
import { useAuth } from '@/components/Auth/AuthProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm, showDeleteConfirm } from '@/utils/sweetalert';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseAccessiblePages } from '@/utils/accessiblePages';
import PendingRequestsBanner from './PendingRequestsBanner';
import UserCreatePanel from './UserCreatePanel';
import UserEditPanel from './UserEditPanel';
import UserListToolbar from './UserListToolbar';
import UserManagementSkeleton from './UserManagementSkeleton';
import UserTable from './UserTable';
import {
  apiMessage,
  AVAILABLE_PAGES,
  displayLabel,
  PAGE_SIZE,
  statusTitle,
  type AdminUser,
  type CreateUserForm,
  type TrashUser,
} from './userManagementModel';

const emptyCreateForm = (): CreateUserForm => ({
  username: '',
  display_name: '',
  email: '',
  password: '',
  role: 'user',
  pages: AVAILABLE_PAGES.map((p) => p.id),
});

export default function UserManagement({
  pendingTabTrigger = 0,
}: {
  pendingTabTrigger?: number;
} = {}) {
  const { locale, tr } = useI18n();
  const { success: showSuccess, error: showError } = useToast();
  // The signed-in admin: deleting your own account is refused by the backend
  // ("คุณไม่สามารถลบบัญชีผู้ใช้ของตัวเองได้"), so the row's button says so
  // up front instead of letting the user discover it after a confirm dialog.
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);

  // ── Search / filter / paging ────────────────────────────────────────
  // The search box is debounced so a fast typist does not fire a request per
  // keystroke, and the filters are sent to the API rather than applied to the
  // page in hand — otherwise "no results" would only ever mean "not on this
  // page".
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(0);
  // NaN while the API did not report a total: the pager then falls back to
  // "a full page means there may be more".
  const [total, setTotal] = useState(Number.NaN);
  const [trash, setTrash] = useState<TrashUser[]>([]);
  // Sign-up requests waiting for a decision. They are listed by their own
  // endpoint so the queue is visible without hunting for inactive accounts.
  const [pending, setPending] = useState<AdminUser[]>([]);
  const [pendingBusyId, setPendingBusyId] = useState<number | null>(null);
  const [bulkApproving, setBulkApproving] = useState(false);

  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [resettingTwoFactorId, setResettingTwoFactorId] = useState<number | null>(null);

  const [editRole, setEditRole] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPages, setEditPages] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [trashBusyId, setTrashBusyId] = useState<number | null>(null);
  // Learn the real window from the API instead of hard-coding it in the copy.
  const [retentionDays, setRetentionDays] = useState(30);
  const deleteInFlight = useRef(false);
  const trashActionInFlight = useRef(false);

  // ── Create user ─────────────────────────────────────────────────────
  const [isCreating, setIsCreating] = useState(false);
  const [createForm, setCreateForm] = useState<CreateUserForm>(emptyCreateForm);
  const [isCreatingSaving, setIsCreatingSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Switch to the pending tab when triggered from the overview card or `?tab=pending`.
  useEffect(() => {
    if (pendingTabTrigger > 0) {
      setStatusFilter('pending');
      setPage(0);
    }
  }, [pendingTabTrigger]);

  // A new search term or filter is a new result set: start it on page 1.
  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, roleFilter, statusFilter]);

  const loadUsers = useCallback(async () => {
    setIsFetching(true);
    try {
      if (statusFilter === 'trash') {
        const res = await fetchWithAuth('/api/v1/users/deleted');
        if (res.ok) {
          setTrash(await res.json());
        } else {
          showError(
            tr('ข้อผิดพลาด', 'Error'),
            tr('ไม่สามารถโหลดรายชื่อที่ถูกลบได้', 'Could not load deleted users'),
          );
        }
        return;
      }

      if (statusFilter === 'pending') {
        const res = await fetchWithAuth('/api/v1/users/pending');
        if (res.ok) {
          setPending(await res.json());
        } else {
          showError(
            tr('ข้อผิดพลาด', 'Error'),
            tr('ไม่สามารถโหลดคำขอสมัครได้', 'Could not load registration requests'),
          );
        }
        return;
      }

      const params = new URLSearchParams({
        skip: String(page * PAGE_SIZE),
        limit: String(PAGE_SIZE),
      });
      const term = debouncedQuery.trim();
      if (term) params.set('q', term);
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter === 'active') params.set('is_active', 'true');
      if (statusFilter === 'suspended') params.set('is_active', 'false');

      const res = await fetchWithAuth(`/api/v1/users/?${params.toString()}`);
      if (!res.ok) {
        showError(
          tr('ข้อผิดพลาด', 'Error'),
          tr('ไม่สามารถโหลดรายชื่อผู้ใช้ได้', 'Could not load user list'),
        );
        return;
      }

      setUsers(await res.json());
      const reported = res.headers.get('X-Total-Count');
      setTotal(reported === null || reported === '' ? Number.NaN : Number(reported));
    } catch (e) {
      console.error(e);
    } finally {
      setIsFetching(false);
      setInitialLoading(false);
    }
  }, [debouncedQuery, roleFilter, statusFilter, page, showError, tr]);

  useEffect(() => {
    loadUsers();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadUsers();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadUsers]);

  const hasNextPage = useMemo(
    () => (Number.isNaN(total) ? users.length === PAGE_SIZE : (page + 1) * PAGE_SIZE < total),
    [total, users.length, page],
  );

  const showPagination = useMemo(() => {
    // Neither the trash nor the approval queue is paged: both are short lists
    // that an admin works through in one pass.
    if (statusFilter === 'trash' || statusFilter === 'pending') return false;
    return page > 0 || hasNextPage || (!Number.isNaN(total) && total > PAGE_SIZE);
  }, [statusFilter, page, hasNextPage, total]);

  const filteredTrash = useMemo(() => {
    const term = debouncedQuery.trim().toLowerCase();
    if (!term) return trash;
    return trash.filter(
      (t) =>
        (t.name && t.name.toLowerCase().includes(term)) ||
        (t.email && t.email.toLowerCase().includes(term)) ||
        (t.username && t.username.toLowerCase().includes(term)),
    );
  }, [trash, debouncedQuery]);

  const filteredPending = useMemo(() => {
    const term = debouncedQuery.trim().toLowerCase();
    if (!term) return pending;
    return pending.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(term)) ||
        (p.email && p.email.toLowerCase().includes(term)) ||
        (p.username && p.username.toLowerCase().includes(term)),
    );
  }, [pending, debouncedQuery]);

  const pendingInView = useMemo(() => users.filter((u) => u.status === 'pending'), [users]);

  const isFiltered = Boolean(debouncedQuery.trim() || roleFilter || statusFilter);

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setRoleFilter('');
    setStatusFilter('');
  };

  const openEdit = (user: AdminUser) => {
    setEditingUser(user);
    setEditRole(user.role);
    setEditIsActive(user.is_active);
    setEditPages(parseAccessiblePages(user.accessible_pages));
  };

  const closeEdit = () => {
    setEditingUser(null);
  };

  const handleSave = async () => {
    if (!editingUser) return;
    setIsSaving(true);
    try {
      const payload = {
        role: editRole,
        is_active: editIsActive,
        accessible_pages: JSON.stringify(editPages),
      };
      const res = await fetchWithAuth(`/api/v1/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        showSuccess(tr('สำเร็จ', 'Success'), tr('อัปเดตข้อมูลผู้ใช้เรียบร้อยแล้ว', 'User updated.'));
        loadUsers();
        closeEdit();
      } else {
        const data = await res.json().catch(() => ({}));
        showError(
          tr('เกิดข้อผิดพลาด', 'Error'),
          data.detail || tr('ไม่สามารถอัปเดตได้', 'Could not update user'),
        );
      }
    } catch (e) {
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * Clear an account's TOTP secret and recovery codes.
   *
   * The escape hatch for a user who lost the authenticator AND the recovery
   * codes; without it the only fix is editing the database. The API refuses it
   * for the caller's own account, so an admin cannot strip their own second
   * factor from a stolen session.
   */
  const handleResetTwoFactor = async (user: AdminUser) => {
    const confirmed = await showConfirm(
      tr('รีเซ็ตการยืนยันสองขั้นตอน?', 'Reset two-factor authentication?'),
      tr(
        `${displayLabel(user)} จะเข้าสู่ระบบด้วยรหัสผ่านเท่านั้น และรหัสสำรองเดิมทั้งหมดจะใช้ไม่ได้ — ให้ผู้ใช้ตั้งค่า 2FA ใหม่หลังเข้าสู่ระบบ`,
        `${displayLabel(user)} will sign in with password only and all existing recovery codes will be invalidated.`,
      ),
    );
    if (!confirmed.isConfirmed) return;

    setResettingTwoFactorId(user.id);
    try {
      const res = await fetchWithAuth(`/api/v1/users/${user.id}/reset-2fa`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        showSuccess(
          tr('รีเซ็ต 2FA แล้ว', '2FA reset'),
          tr(
            `${displayLabel(user)} เข้าใช้รหัสผ่านอย่างเดียวได้แล้ว`,
            `${displayLabel(user)} can now sign in with password only`,
          ),
        );
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, two_factor_enabled: false } : u)),
        );
        setEditingUser((prev) =>
          prev && prev.id === user.id ? { ...prev, two_factor_enabled: false } : prev,
        );
      } else {
        showError(
          tr('รีเซ็ตไม่สำเร็จ', 'Reset failed'),
          data.detail || tr('ไม่สามารถรีเซ็ต 2FA ได้', 'Could not reset 2FA'),
        );
      }
    } catch {
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setResettingTwoFactorId(null);
    }
  };

  const handleDelete = async (user: AdminUser) => {
    // One deletion at a time. A ref (not state) is the latch: it must already be
    // set while the confirmation dialog is still open, before any re-render.
    if (deleteInFlight.current) return;
    deleteInFlight.current = true;

    const label = displayLabel(user);
    try {
      const confirmed = await showDeleteConfirm(
        tr('ลบผู้ใช้งานนี้?', 'Delete this user?'),
        tr(
          `บัญชี "${label}" จะถูกย้ายเข้าถังขยะ: ผู้ใช้จะถูกออกจากระบบทุกอุปกรณ์ทันที และกู้คืนได้ภายใน ${retentionDays} วันก่อนระบบลบถาวร`,
          `Account "${label}" will move to Trash, sign out all devices, and stay recoverable for ${retentionDays} days.`,
        ),
      );
      if (!confirmed.isConfirmed) return;

      setDeletingId(user.id);
      const res = await fetchWithAuth(`/api/v1/users/${user.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        // Drop the row straight away — no need to re-fetch the whole list.
        setUsers((prev) => {
          const next = prev.filter((u) => u.id !== user.id);
          if (next.length === 0 && page > 0) {
            setPage((p) => Math.max(0, p - 1));
          }
          return next;
        });
        setTotal((prev) => (Number.isNaN(prev) ? prev : Math.max(0, prev - 1)));
        const days = data?.data?.retention_days;
        if (typeof days === 'number') setRetentionDays(days);
        const daysLeft = typeof days === 'number' ? days : retentionDays;
        showSuccess(
          tr('ย้ายเข้าถังขยะแล้ว', 'Moved to Trash'),
          tr(
            `ลบบัญชี ${label} — กู้คืนได้ในแท็บ "ถังขยะ" ภายใน ${daysLeft} วัน`,
            `Deleted ${label} — recoverable from Trash within ${daysLeft} days`,
          ),
        );
        return;
      }

      if (res.status === 400) {
        showError(tr('ลบไม่ได้', 'Cannot delete'), data.detail || tr('คำขอนี้ถูกปฏิเสธ', 'Request rejected'));
      } else if (res.status === 404) {
        showError(
          tr('ไม่พบผู้ใช้', 'User not found'),
          tr('บัญชีนี้อาจถูกลบไปแล้ว — กำลังโหลดรายชื่อใหม่', 'This account may already be deleted — refreshing list'),
        );
        loadUsers();
      } else if (res.status === 429) {
        showError(
          tr('ทำรายการบ่อยเกินไป', 'Too many requests'),
          tr('กรุณารอสักครู่แล้วลองใหม่อีกครั้ง', 'Please wait a moment and try again'),
        );
      } else if (res.status === 401 || res.status === 403) {
        showError(
          tr('ไม่ได้รับอนุญาต', 'Unauthorized'),
          tr('เฉพาะผู้ดูแลระบบเท่านั้นที่ลบผู้ใช้ได้', 'Only admins can delete users'),
        );
      } else {
        showError(
          tr('เกิดข้อผิดพลาด', 'Error'),
          data.detail || tr('ไม่สามารถลบผู้ใช้ได้', 'Could not delete user'),
        );
      }
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      deleteInFlight.current = false;
      setDeletingId(null);
    }
  };

  const openCreate = () => {
    setCreateForm(emptyCreateForm());
    setIsCreating(true);
  };

  const handleCreate = async () => {
    const username = createForm.username.trim();
    const displayName = createForm.display_name.trim();
    const email = createForm.email.trim();

    // Validate here so the admin gets a sentence instead of a bare 422, and so
    // the round trip is only spent on a request that can succeed.
    if (username.length < 3) {
      showError(
        tr('ข้อมูลไม่ครบถ้วน', 'Incomplete details'),
        tr('ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร', 'Username must be at least 3 characters'),
      );
      return;
    }
    if (!displayName) {
      showError(
        tr('ข้อมูลไม่ครบถ้วน', 'Incomplete details'),
        tr('กรุณากรอกชื่อที่แสดง', 'Please enter a display name'),
      );
      return;
    }
    if (createForm.password.length < 8) {
      showError(
        tr('ข้อมูลไม่ครบถ้วน', 'Incomplete details'),
        tr('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'Password must be at least 8 characters'),
      );
      return;
    }
    // An address is mandatory: without one the account cannot receive a
    // password reset or a verification link, and every list that prints the
    // user's e-mail shows a gap. Signing in by username still works — this is
    // about the row being reachable, not about how the person logs in.
    if (!email) {
      showError(
        tr('ข้อมูลไม่ครบถ้วน', 'Incomplete details'),
        tr('กรุณากรอกอีเมลสำหรับบัญชีนี้', 'Please enter an email address'),
      );
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showError(
        tr('อีเมลไม่ถูกต้อง', 'Invalid email'),
        tr('กรุณาตรวจสอบรูปแบบอีเมลอีกครั้ง', 'Please check the email format'),
      );
      return;
    }

    setIsCreatingSaving(true);
    try {
      const res = await fetchWithAuth('/api/v1/users/admin-create', {
        method: 'POST',
        body: JSON.stringify({
          username,
          display_name: displayName,
          password: createForm.password,
          email,
          role: createForm.role,
          accessible_pages: JSON.stringify(createForm.pages),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        showSuccess(
          tr('สร้างผู้ใช้สำเร็จ', 'User created'),
          tr(`เพิ่มบัญชี ${username} เรียบร้อยแล้ว`, `Added account ${username}`),
        );
        setIsCreating(false);
        clearFilters();
        await loadUsers();
        return;
      }

      showError(
        statusTitle(res.status, locale),
        apiMessage(data, tr('ไม่สามารถสร้างผู้ใช้ได้', 'Could not create user')),
      );
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setIsCreatingSaving(false);
    }
  };

  /** Approve a sign-up request: the account becomes usable immediately. */
  const handleApprove = async (user: AdminUser) => {
    if (pendingBusyId !== null) return;
    setPendingBusyId(user.id);
    try {
      const res = await fetchWithAuth(`/api/v1/users/${user.id}/approve`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setPending((prev) => prev.filter((u) => u.id !== user.id));
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, status: 'active', is_active: true } : u)),
        );
        showSuccess(
          tr('อนุมัติแล้ว', 'Approved'),
          tr(`${displayLabel(user)} เข้าใช้งานได้ทันที`, `${displayLabel(user)} can now sign in`),
        );
        return;
      }

      if (res.status === 404) {
        showError(
          tr('ไม่พบคำขอนี้', 'Request not found'),
          tr('คำขอนี้อาจถูกตัดสินไปแล้ว — กำลังโหลดรายการใหม่', 'This request was already processed — refreshing list'),
        );
        await loadUsers();
        return;
      }

      showError(statusTitle(res.status, locale), apiMessage(data, tr('ไม่สามารถอนุมัติได้', 'Could not approve')));
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setPendingBusyId(null);
    }
  };

  /** Refuse a sign-up request. It stays on record, but can never sign in. */
  const handleReject = async (user: AdminUser) => {
    if (pendingBusyId !== null) return;

    const label = displayLabel(user);
    const confirmed = await showDeleteConfirm(
      tr('ปฏิเสธคำขอสมัครนี้?', 'Reject this registration request?'),
      tr(
        `บัญชี "${label}" จะไม่สามารถเข้าสู่ระบบได้ — บันทึกไว้เป็นคำขอที่ถูกปฏิเสธ และเจ้าของอีเมลนี้สามารถยื่นคำขอใหม่ได้`,
        `Account "${label}" will remain rejected and unable to sign in, while the email can submit a new request later.`,
      ),
    );
    if (!confirmed.isConfirmed) return;

    setPendingBusyId(user.id);
    try {
      const res = await fetchWithAuth(`/api/v1/users/${user.id}/reject`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setPending((prev) => prev.filter((u) => u.id !== user.id));
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, status: 'rejected', is_active: false } : u)),
        );
        showSuccess(
          tr('ปฏิเสธคำขอแล้ว', 'Request rejected'),
          tr(`${label} จะไม่สามารถเข้าสู่ระบบได้`, `${label} will not be allowed to sign in`),
        );
        return;
      }

      if (res.status === 404) {
        showError(
          tr('ไม่พบคำขอนี้', 'Request not found'),
          tr('คำขอนี้อาจถูกตัดสินไปแล้ว — กำลังโหลดรายการใหม่', 'This request was already processed — refreshing list'),
        );
        await loadUsers();
        return;
      }

      showError(statusTitle(res.status, locale), apiMessage(data, tr('ไม่สามารถปฏิเสธคำขอได้', 'Could not reject request')));
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setPendingBusyId(null);
    }
  };

  /** Approve every pending request fetched from the server in one pass. */
  const handleBulkApprove = async () => {
    if (bulkApproving) return;
    setBulkApproving(true);
    try {
      const pendingRes = await fetchWithAuth('/api/v1/users/pending?skip=0&limit=500');
      const allPending: AdminUser[] = pendingRes.ok
        ? ((await pendingRes.json()) as AdminUser[])
        : pendingInView;
      const targets = Array.isArray(allPending) && allPending.length > 0 ? allPending : pendingInView;
      if (targets.length === 0) return;

      const confirmed = await showConfirm(
        tr(
          `อนุมัติคำขอทั้งหมด ${targets.length} รายการ?`,
          `Approve all ${targets.length} pending requests?`,
        ),
        tr(
          'บัญชีที่รออนุมัติทั้งหมดจะเปิดใช้งานทันที',
          'All pending accounts will become active immediately.',
        ),
      );
      if (!confirmed.isConfirmed) return;

      const results = await Promise.allSettled(
        targets.map((candidate) =>
          fetchWithAuth(`/api/v1/users/${candidate.id}/approve`, { method: 'POST' }),
        ),
      );
      let okCount = 0;
      let failCount = 0;
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value.ok) {
          okCount += 1;
        } else {
          failCount += 1;
        }
      }

      if (failCount === 0) {
        showSuccess(
          tr('อนุมัติทั้งหมดแล้ว', 'Bulk approval complete'),
          tr(
            `อนุมัติสำเร็จ ${okCount} จาก ${targets.length} บัญชี`,
            `Approved ${okCount} of ${targets.length} accounts`,
          ),
        );
      } else {
        showError(
          tr('อนุมัติสำเร็จบางส่วน', 'Partially approved'),
          tr(
            `อนุมัติสำเร็จ ${okCount} จาก ${targets.length} บัญชี (ไม่สำเร็จ ${failCount})`,
            `Approved ${okCount} of ${targets.length} accounts (${failCount} failed)`,
          ),
        );
      }
      setStatusFilter('pending');
      await loadUsers();
    } catch {
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      setBulkApproving(false);
    }
  };

  const handleRestore = async (user: TrashUser) => {
    if (trashActionInFlight.current) return;
    trashActionInFlight.current = true;

    const label = displayLabel(user);
    setTrashBusyId(user.id);
    try {
      const res = await fetchWithAuth(`/api/v1/users/${user.id}/restore`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setTrash((prev) => prev.filter((u) => u.id !== user.id));
        showSuccess(
          tr('กู้คืนผู้ใช้สำเร็จ', 'User restored'),
          tr(`${label} กลับมาใช้งานได้ตามปกติแล้ว`, `${label} is active again`),
        );
        return;
      }

      if (res.status === 404) {
        showError(
          tr('ไม่พบบัญชีในถังขยะ', 'Not found in Trash'),
          tr('บัญชีนี้อาจถูกลบถาวรไปแล้ว — กำลังโหลดรายการใหม่', 'This account may have been purged — refreshing list'),
        );
        await loadUsers();
        return;
      }

      showError(statusTitle(res.status, locale), apiMessage(data, tr('ไม่สามารถกู้คืนผู้ใช้ได้', 'Could not restore user')));
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      trashActionInFlight.current = false;
      setTrashBusyId(null);
    }
  };

  /** The one irreversible action: only reachable from the trash, by design. */
  const handlePurge = async (user: TrashUser) => {
    if (trashActionInFlight.current) return;

    const label = displayLabel(user);
    const confirmed = await showDeleteConfirm(
      tr('ลบบัญชีนี้ถาวร?', 'Delete account permanently?'),
      tr(
        `บัญชี "${label}" และประวัติเซสชันจะถูกลบออกจากฐานข้อมูลทันที และกู้คืนไม่ได้อีก (ประวัติการใช้งานใน Audit Log จะยังอยู่)`,
        `Account "${label}" and its sessions will be permanently erased and cannot be recovered (audit log entries remain).`,
      ),
    );
    if (!confirmed.isConfirmed) return;

    trashActionInFlight.current = true;
    setTrashBusyId(user.id);
    try {
      const res = await fetchWithAuth(`/api/v1/users/${user.id}?purge=true`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        setTrash((prev) => prev.filter((u) => u.id !== user.id));
        showSuccess(
          tr('ลบถาวรสำเร็จ', 'Permanently deleted'),
          tr(`ลบบัญชี ${label} ออกจากระบบแล้ว`, `Deleted ${label} permanently`),
        );
        return;
      }

      showError(statusTitle(res.status, locale), apiMessage(data, tr('ไม่สามารถลบถาวรได้', 'Could not permanently delete')));
    } catch (e) {
      console.error(e);
      showError(
        tr('ไม่สามารถเชื่อมต่อได้', 'Connection failed'),
        tr('เกิดข้อผิดพลาดในการเชื่อมต่อ', 'Network error'),
      );
    } finally {
      trashActionInFlight.current = false;
      setTrashBusyId(null);
    }
  };

  if (initialLoading) {
    return <UserManagementSkeleton />;
  }

  return (
    <div className="space-y-4">
      {statusFilter !== 'pending' && pendingInView.length > 0 && (
        <PendingRequestsBanner
          count={pendingInView.length}
          bulkApproving={bulkApproving}
          onBulkApprove={handleBulkApprove}
          onFilterPending={() => setStatusFilter('pending')}
        />
      )}

      <UserListToolbar
            query={query}
            onQueryChange={setQuery}
            isFetching={isFetching}
            roleFilter={roleFilter}
            onRoleFilterChange={setRoleFilter}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            isFiltered={isFiltered}
            onClearFilters={clearFilters}
            users={users}
            onCreate={openCreate}
          />

          <UserTable
            statusFilter={statusFilter}
            isFetching={isFetching}
            users={users}
            filteredTrash={filteredTrash}
            filteredPending={filteredPending}
            currentUser={currentUser}
            deletingId={deletingId}
            pendingBusyId={pendingBusyId}
            trashBusyId={trashBusyId}
            isFiltered={isFiltered}
            debouncedQuery={debouncedQuery}
            onRestore={handleRestore}
            onPurge={handlePurge}
            onApprove={handleApprove}
            onReject={handleReject}
            onEdit={openEdit}
            onDelete={handleDelete}
          />

          {showPagination && (
            <div className="ios-grouped-list flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[13px] font-medium text-[var(--ink-muted)]">
                {statusFilter === 'trash'
                  ? debouncedQuery.trim()
                    ? tr(
                        `พบ ${filteredTrash.length} บัญชีในถังขยะ`,
                        `Found ${filteredTrash.length} in Trash`,
                      )
                    : tr(`${trash.length} บัญชีในถังขยะ`, `${trash.length} in Trash`)
                  : Number.isNaN(total)
                    ? tr(`หน้า ${page + 1}`, `Page ${page + 1}`)
                    : tr(
                        `พบ ${total} บัญชี · หน้า ${page + 1} / ${Math.max(1, Math.ceil(total / PAGE_SIZE))}`,
                        `${total} accounts · Page ${page + 1} / ${Math.max(1, Math.ceil(total / PAGE_SIZE))}`,
                      )}
              </span>
              {statusFilter !== 'trash' && (
                <div className="inline-flex items-center gap-2 self-end sm:self-auto">
                  <button
                    onClick={() => setPage((prev) => Math.max(0, prev - 1))}
                    disabled={page === 0}
                    aria-label={tr('หน้าก่อนหน้า', 'Previous page')}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={14} aria-hidden="true" /> {tr('ก่อนหน้า', 'Previous')}
                  </button>
                  <button
                    onClick={() => setPage((prev) => prev + 1)}
                    disabled={!hasNextPage}
                    aria-label={tr('หน้าถัดไป', 'Next page')}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-grouped)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip-2)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {tr('ถัดไป', 'Next')} <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

      {editingUser && (
        <UserEditPanel
          user={editingUser}
          currentUserId={currentUser?.id}
          role={editRole}
          onRoleChange={setEditRole}
          isActive={editIsActive}
          onIsActiveChange={setEditIsActive}
          isSaving={isSaving}
          resettingTwoFactorId={resettingTwoFactorId}
          onSave={handleSave}
          onCancel={closeEdit}
          onResetTwoFactor={handleResetTwoFactor}
        />
      )}
      {isCreating && (
        <UserCreatePanel
          form={createForm}
          onFormChange={(patch) => setCreateForm((prev) => ({ ...prev, ...patch }))}
          isSaving={isCreatingSaving}
          onSave={handleCreate}
          onCancel={() => setIsCreating(false)}
        />
      )}
    </div>
  );
}
