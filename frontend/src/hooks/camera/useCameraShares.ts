'use client';

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { showToast } from '@/utils/sweetalert';
import {
  mapManagedCamera,
  type BackendUserCamera,
  type CameraShareInvite,
} from '@/lib/camera/helpers';
import type { CameraShareRecipient } from '@/components/Camera/CameraShareDialog';
import type { CameraStreamConfig } from '@/types';

export interface ShareTarget {
  id: number;
  username: string;
  name: string;
}

interface UseCameraSharesOptions {
  /** Add the accepted camera to the wall and select it. */
  onAccepted: (camera: CameraStreamConfig) => void;
}

export interface UseCameraSharesReturn {
  // Incoming invitations for this account.
  shareInvites: CameraShareInvite[];
  respondingShareId: number | null;
  handleAcceptShare: (invite: CameraShareInvite) => Promise<void>;
  handleDeclineShare: (invite: CameraShareInvite) => Promise<void>;
  // Outgoing share dialog for one of the user's own cameras.
  shareCamera: CameraStreamConfig | null;
  shareQuery: string;
  setShareQuery: (value: string) => void;
  shareOptions: ShareTarget[];
  shareTarget: ShareTarget | null;
  setShareTarget: (target: ShareTarget | null) => void;
  shareExpiresInHours: number | null;
  setShareExpiresInHours: (hours: number | null) => void;
  isSearchingTargets: boolean;
  isSharing: boolean;
  shareRecipients: CameraShareRecipient[];
  revokingShareId: number | null;
  openShare: (camera: CameraStreamConfig) => void;
  closeShareDialog: () => void;
  handleRevokeShare: (recipient: CameraShareRecipient) => Promise<void>;
  handleShareCamera: (e: React.FormEvent) => Promise<void>;
}

/**
 * Owns camera sharing: pending invitations offered to this account, and the
 * dialog that copies one of the user's cameras to another account.
 */
export function useCameraShares({ onAccepted }: UseCameraSharesOptions): UseCameraSharesReturn {
  const { tr } = useI18n();
  // Camera shares offered to this account. They stay out of `streams` until the
  // recipient accepts, so an unwanted camera never reaches the wall.
  const [shareInvites, setShareInvites] = useState<CameraShareInvite[]>([]);
  const [respondingShareId, setRespondingShareId] = useState<number | null>(null);

  // Share the camera's saved connection with another account. The picker lists
  // accounts by username/name, so an account registered without an email is just
  // as selectable as one with an email.
  const [shareCamera, setShareCamera] = useState<CameraStreamConfig | null>(null);
  const [shareQuery, setShareQuery] = useState('');
  const [shareOptions, setShareOptions] = useState<ShareTarget[]>([]);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const [shareExpiresInHours, setShareExpiresInHours] = useState<number | null>(null);
  const [isSearchingTargets, setIsSearchingTargets] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  // Accounts that already hold a copy of the camera open in the share dialog.
  const [shareRecipients, setShareRecipients] = useState<CameraShareRecipient[]>([]);
  const [revokingShareId, setRevokingShareId] = useState<number | null>(null);

  const loadShareInvites = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/v1/cameras/shares');
      if (!res.ok) return;
      const body = await res.json();
      const list = body?.data?.shares;
      if (Array.isArray(list)) setShareInvites(list);
    } catch {
      // Offline: the invitation reappears on the next visit.
    }
  }, []);

  useEffect(() => {
    void loadShareInvites();
    // A share can arrive while this page is open — an installed app is resumed,
    // not reloaded — so the list is re-read when the app comes back to the front.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadShareInvites();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadShareInvites]);

  // Who holds a copy of the camera being shared (the sender's own view).
  useEffect(() => {
    const managedId = shareCamera?.managedId;
    if (!managedId) {
      setShareRecipients([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchWithAuth(`/api/v1/cameras/${managedId}/shares`);
        if (!res.ok) return;
        const body = await res.json();
        const list = body?.data?.recipients;
        if (!cancelled && Array.isArray(list)) setShareRecipients(list);
      } catch {
        // Offline: the dialog still shares, it just cannot list recipients.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shareCamera]);

  useEffect(() => {
    if (!shareCamera || shareTarget) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsSearchingTargets(true);
      try {
        const q = shareQuery.trim();
        const res = await fetchWithAuth(
          `/api/v1/cameras/share-targets${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        );
        if (!res.ok) return;
        const body = await res.json();
        const users = body?.data?.users;
        if (!cancelled && Array.isArray(users)) setShareOptions(users);
      } catch {
        // Offline: the manual email field still works.
      } finally {
        if (!cancelled) setIsSearchingTargets(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [shareCamera, shareQuery, shareTarget]);

  const openShare = (camera: CameraStreamConfig) => {
    if (!camera.managedId) return;
    setShareCamera(camera);
    setShareQuery('');
    setShareTarget(null);
    setShareExpiresInHours(null);
    setShareOptions([]);
  };

  const closeShareDialog = () => {
    setShareCamera(null);
    setShareQuery('');
    setShareTarget(null);
    setShareOptions([]);
    setShareRecipients([]);
  };

  /** Withdraw a share: the recipient's copy stops working. */
  const handleRevokeShare = async (recipient: CameraShareRecipient) => {
    const camera = shareCamera;
    if (!camera?.managedId) return;

    setRevokingShareId(recipient.share_id);
    try {
      const res = await fetchWithAuth(
        `/api/v1/cameras/${camera.managedId}/shares/${recipient.share_id}`,
        { method: 'DELETE' },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(
          body?.detail || tr('ยกเลิกการแชร์ไม่สำเร็จ', 'Could not revoke the share'),
          'error',
        );
        return;
      }
      setShareRecipients((prev) => prev.filter((item) => item.share_id !== recipient.share_id));
      showToast(tr('ยกเลิกการแชร์แล้ว', 'Share revoked'), 'success');
    } catch {
      showToast(tr('ยกเลิกการแชร์ไม่สำเร็จ', 'Could not revoke the share'), 'error');
    } finally {
      setRevokingShareId(null);
    }
  };

  const handleShareCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    const camera = shareCamera;
    if (!camera?.managedId) return;
    if (!shareTarget) {
      showToast(tr('เลือกผู้ใช้จากรายการ', 'Pick a user from the list'), 'warning');
      return;
    }

    setIsSharing(true);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/${camera.managedId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: shareTarget.id,
          ...(shareExpiresInHours !== null ? { expires_in_hours: shareExpiresInHours } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body?.detail || tr('แชร์กล้องไม่สำเร็จ', 'Could not share the camera'), 'error');
        return;
      }
      showToast(body?.message || tr('แชร์กล้องสำเร็จ', 'Camera shared'), 'success');
      closeShareDialog();
    } catch {
      showToast(tr('แชร์กล้องไม่สำเร็จ', 'Could not share the camera'), 'error');
    } finally {
      setIsSharing(false);
    }
  };

  const handleAcceptShare = async (invite: CameraShareInvite) => {
    setRespondingShareId(invite.id);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/shares/${invite.id}/accept`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body?.detail || tr('รับกล้องไม่สำเร็จ', 'Could not accept the camera'), 'error');
        return;
      }
      const cam = mapManagedCamera(body.data.camera as BackendUserCamera);
      onAccepted(cam);
      setShareInvites((prev) => prev.filter((item) => item.id !== invite.id));
      window.dispatchEvent(
        new CustomEvent('art-notification-read', { detail: { id: `camera-share-${invite.id}` } }),
      );
      showToast(body?.message || tr('รับกล้องแล้ว', 'Camera added'), 'success');
    } catch {
      showToast(tr('รับกล้องไม่สำเร็จ', 'Could not accept the camera'), 'error');
    } finally {
      setRespondingShareId(null);
    }
  };

  const handleDeclineShare = async (invite: CameraShareInvite) => {
    setRespondingShareId(invite.id);
    try {
      const res = await fetchWithAuth(`/api/v1/cameras/shares/${invite.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        showToast(tr('ปฏิเสธคำขอไม่สำเร็จ', 'Could not decline the share'), 'error');
        return;
      }
      setShareInvites((prev) => prev.filter((item) => item.id !== invite.id));
      window.dispatchEvent(
        new CustomEvent('art-notification-read', { detail: { id: `camera-share-${invite.id}` } }),
      );
      showToast(tr('ปฏิเสธคำขอแชร์แล้ว', 'Share declined'), 'success');
    } catch {
      showToast(tr('ปฏิเสธคำขอไม่สำเร็จ', 'Could not decline the share'), 'error');
    } finally {
      setRespondingShareId(null);
    }
  };

  return {
    shareInvites,
    respondingShareId,
    handleAcceptShare,
    handleDeclineShare,
    shareCamera,
    shareQuery,
    setShareQuery,
    shareOptions,
    shareTarget,
    setShareTarget,
    shareExpiresInHours,
    setShareExpiresInHours,
    isSearchingTargets,
    isSharing,
    shareRecipients,
    revokingShareId,
    openShare,
    closeShareDialog,
    handleRevokeShare,
    handleShareCamera,
  };
}
