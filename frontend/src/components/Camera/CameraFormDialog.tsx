'use client';

import { Check, RefreshCw } from 'lucide-react';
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
import type { UseCameraFormReturn } from '@/hooks/camera/useCameraForm';
import BasicsFields from './CameraForm/BasicsFields';
import StreamTypeField from './CameraForm/StreamTypeField';
import RtspFields from './CameraForm/RtspFields';
import StreamUrlField from './CameraForm/StreamUrlField';
import SnapshotIntervalField from './CameraForm/SnapshotIntervalField';

interface CameraFormDialogProps {
  form: UseCameraFormReturn;
}

/** Add / edit camera dialog: composes the field groups and the save actions. */
export default function CameraFormDialog({ form }: CameraFormDialogProps) {
  const { tr } = useI18n();
  const {
    isDialogOpen,
    setIsDialogOpen,
    editingCameraId,
    editingManagedCamera,
    formName,
    setFormName,
    formLocation,
    setFormLocation,
    formUrl,
    setFormUrl,
    formStreamType,
    setFormStreamType,
    formPreset,
    selectPreset,
    formHost,
    setFormHost,
    formPort,
    setFormPort,
    formUsername,
    setFormUsername,
    formPassword,
    setFormPassword,
    formRtspPath,
    setFormRtspPath,
    formUseRawRtsp,
    toggleRawRtsp,
    probeState,
    setProbeState,
    isProbing,
    formRefreshInterval,
    setFormRefreshInterval,
    isSaving,
    handleProbeRtsp,
    handleSaveCamera,
  } = form;

  return (
    <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
      {/* A column, not a second scroller: the old `overflow-y-auto` here
          wrapped a body that already scrolled itself, so on a 375px phone
          the height ran past the dialog and the Cancel/Add buttons sat
          below its edge. */}
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle>
            {editingCameraId
              ? tr('แก้ไขข้อมูลกล้องวงจรปิด', 'Edit camera')
              : tr('เพิ่มกล้องวงจรปิดใหม่', 'Add a camera')}
          </DialogTitle>
          <DialogDescription>
            {tr(
              'ข้อมูลกล้องจะถูกเข้ารหัสและเก็บเฉพาะในบัญชีของคุณ',
              'Camera details are encrypted and private to your account.',
            )}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSaveCamera}
          autoComplete="off"
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogBody className="min-h-0 flex-1 space-y-3">
            <BasicsFields
              name={formName}
              onNameChange={setFormName}
              location={formLocation}
              onLocationChange={setFormLocation}
            />

            {!editingManagedCamera && (
              <StreamTypeField
                editingCameraId={editingCameraId}
                value={formStreamType}
                onChange={(next) => {
                  setFormStreamType(next);
                  setProbeState(null);
                }}
              />
            )}

            {formStreamType === 'rtsp' && (!editingCameraId || editingManagedCamera) && (
              <RtspFields
                preset={formPreset}
                onPresetChange={selectPreset}
                useRawRtsp={formUseRawRtsp}
                onToggleRawRtsp={toggleRawRtsp}
                host={formHost}
                onHostChange={setFormHost}
                port={formPort}
                onPortChange={setFormPort}
                username={formUsername}
                onUsernameChange={setFormUsername}
                password={formPassword}
                onPasswordChange={setFormPassword}
                rtspPath={formRtspPath}
                onRtspPathChange={setFormRtspPath}
                url={formUrl}
                onUrlChange={setFormUrl}
                editingManagedCamera={editingManagedCamera}
                probeState={probeState}
                isProbing={isProbing}
                onProbe={() => void handleProbeRtsp()}
              />
            )}

            <StreamUrlField streamType={formStreamType} value={formUrl} onChange={setFormUrl} />

            {formStreamType === 'snapshot' && (
              <SnapshotIntervalField
                value={formRefreshInterval}
                onChange={setFormRefreshInterval}
              />
            )}
          </DialogBody>

          <DialogFooter>
            <button
              type="button"
              onClick={() => setIsDialogOpen(false)}
              className="rounded-full px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--surface-chip)]"
            >
              {tr('ยกเลิก', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {isSaving ? (
                <RefreshCw size={13} className="animate-spin" />
              ) : (
                <Check size={14} />
              )}
              {editingCameraId
                ? tr('บันทึกการแก้ไข', 'Save changes')
                : tr('เพิ่มกล้อง', 'Add camera')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
