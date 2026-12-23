'use client';

import { AlertTriangle, Check, RefreshCw, Wifi } from 'lucide-react';
import Select from '@/components/ui/Select';
import SegmentedControl from '@/components/ui/SegmentedControl';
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
import { RTSP_PRESET_PATHS, type RtspPreset } from '@/lib/camera/helpers';
import type { UseCameraFormReturn } from '@/hooks/camera/useCameraForm';

interface CameraFormDialogProps {
  form: UseCameraFormReturn;
}

/** Add / edit camera dialog: connection type, RTSP fields, probe and save. */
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="camera-name"
                  className="block text-xs font-semibold text-[var(--ink)]"
                >
                  {tr('ชื่อกล้อง', 'Camera name')} <span className="text-[var(--danger)]">*</span>
                </label>
                <input
                  id="camera-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder={tr('เช่น หน้าร้าน', 'e.g. Front entrance')}
                  className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
              </div>

              <div>
                <label
                  htmlFor="camera-location"
                  className="block text-xs font-semibold text-[var(--ink)]"
                >
                  {tr('ตำแหน่ง (ไม่บังคับ)', 'Location (optional)')}
                </label>
                <input
                  id="camera-location"
                  type="text"
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder={tr('เช่น ประตูหน้า', 'e.g. Main door')}
                  className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
              </div>
            </div>

            {!editingManagedCamera && (
              <div>
                <span className="block text-xs font-semibold text-[var(--ink-secondary)]">
                  {tr('ประเภทการเชื่อมต่อ (Stream Type)', 'Connection type (stream type)')}
                </span>
                <SegmentedControl
                  label={tr('ประเภทการเชื่อมต่อ (Stream Type)', 'Connection type (stream type)')}
                  className="mt-1.5"
                  fullWidth
                  value={formStreamType}
                  onChange={(next) => {
                    setFormStreamType(next);
                    form.setProbeState(null);
                  }}
                  options={[
                    ...(!editingCameraId
                      // Short labels on purpose: four segments in a 343px
                      // dialog truncated the long RTSP/HLS names, which
                      // named nothing. The field below explains the URL.
                      ? [{ value: 'rtsp' as const, label: 'RTSP' }]
                      : []),
                    { value: 'hls' as const, label: 'HLS' },
                    { value: 'snapshot' as const, label: tr('ภาพนิ่ง', 'Snapshot') },
                    { value: 'mjpeg' as const, label: 'MJPEG' },
                  ]}
                />
              </div>
            )}

            {formStreamType === 'rtsp' && (!editingCameraId || editingManagedCamera) && (
              <div className="space-y-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--ink)]">
                    {tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
                  </label>
                  <Select
                    ariaLabel={tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
                    value={formPreset}
                    onChange={(next) => selectPreset(next as RtspPreset)}
                    size="md"
                    options={[
                      { value: 'tapo', label: 'TP-Link Tapo (/stream2)' },
                      { value: 'hikvision', label: 'Hikvision (/Streaming/Channels/102)' },
                      { value: 'dahua', label: 'Dahua (subtype=1)' },
                      { value: 'reolink', label: 'Reolink (h264Preview_01_sub)' },
                      { value: 'custom', label: tr('กำหนดเอง (Custom RTSP)', 'Custom RTSP') },
                    ]}
                    className="mt-1 w-full"
                  />
                </div>

                {formPreset === 'custom' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                      {tr('รูปแบบการกรอก', 'Input mode')}
                    </span>
                    <button
                      type="button"
                      onClick={toggleRawRtsp}
                      className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                    >
                      {formUseRawRtsp
                        ? tr('สลับเป็นกรอก Host / Port แยก', 'Switch to Host / Port fields')
                        : tr('กรอก RTSP URL เต็ม', 'Enter full RTSP URL')}
                    </button>
                  </div>
                )}

                {formPreset === 'custom' && formUseRawRtsp ? (
                  <div>
                    <label
                      htmlFor="camera-rtsp-raw"
                      className="block text-xs font-semibold text-[var(--ink)]"
                    >
                      RTSP URL
                    </label>
                    <input
                      id="camera-rtsp-raw"
                      type="text"
                      value={formUrl}
                      onChange={(e) => setFormUrl(e.target.value)}
                      placeholder="rtsp://user:pass@ddns-host:49110/stream2"
                      className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                    />
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label
                          htmlFor="camera-host"
                          className="block text-xs font-semibold text-[var(--ink)]"
                        >
                          Host / DDNS <span className="text-[var(--danger)]">*</span>
                        </label>
                        <input
                          id="camera-host"
                          type="text"
                          required
                          value={formHost}
                          onChange={(e) => setFormHost(e.target.value)}
                          placeholder="tthanyapong.trueddns.com"
                          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="camera-port"
                          className="block text-xs font-semibold text-[var(--ink)]"
                        >
                          {tr('พอร์ต (ภายนอก)', 'External Port')}
                        </label>
                        <input
                          id="camera-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={formPort}
                          onChange={(e) => setFormPort(Number(e.target.value))}
                          placeholder="49110"
                          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {tr(
                        'ใช้พอร์ตภายนอกที่เปิด Port Forward / TrueDDNS ไว้ (เช่น 49110, 49111) ไม่ใช่ 554 ภายในวง LAN',
                        'Use the forwarded external port (e.g. 49110, 49111), not the internal LAN port 554.',
                      )}
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="camera-rtsp-user"
                          className="block text-xs font-semibold text-[var(--ink)]"
                        >
                          Username
                        </label>
                        <input
                          id="camera-rtsp-user"
                          name="camera-rtsp-user"
                          type="text"
                          autoComplete="off"
                          value={formUsername}
                          onChange={(e) => setFormUsername(e.target.value)}
                          placeholder={
                            editingManagedCamera
                              ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                              : 'ART@IOT31'
                          }
                          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="camera-rtsp-pass"
                          className="block text-xs font-semibold text-[var(--ink)]"
                        >
                          Password
                        </label>
                        <input
                          id="camera-rtsp-pass"
                          name="camera-rtsp-pass"
                          type="password"
                          autoComplete="new-password"
                          value={formPassword}
                          onChange={(e) => setFormPassword(e.target.value)}
                          placeholder={
                            editingManagedCamera
                              ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                              : '••••••••'
                          }
                          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="camera-rtsp-path"
                        className="block text-xs font-semibold text-[var(--ink)]"
                      >
                        Stream Path
                      </label>
                      <input
                        id="camera-rtsp-path"
                        type="text"
                        value={formRtspPath}
                        onChange={(e) => setFormRtspPath(e.target.value)}
                        placeholder="/stream2"
                        className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
                      />
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {tr(
                          'ระบบจะเข้ารหัส @ และอักขระพิเศษให้อัตโนมัติ (แนะนำ H.264: /stream2 หรือ /stream1 ถ้ากล้องตั้งเป็น H.264 จะคมชัดกว่าโดยไม่กินสเปค)',
                          'Special characters are auto-encoded. H.264 (/stream2 or H.264 /stream1) is recommended.',
                        )}
                      </p>
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleProbeRtsp}
                    disabled={isProbing}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-50"
                  >
                    {isProbing ? (
                      <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Wifi size={12} aria-hidden="true" />
                    )}
                    {tr('ทดสอบการเชื่อมต่อ', 'Test connection')}
                  </button>
                  {probeState?.codec && (
                    <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)]">
                      {probeState.codec}
                      {probeState.resolution ? ` · ${probeState.resolution}` : ''}
                    </span>
                  )}
                </div>

                {probeState && (
                  <div
                    className={[
                      'rounded-apple-md px-3 py-2 text-[11px] leading-relaxed',
                      probeState.error
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
                        : probeState.warning
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)]'
                          : 'bg-[var(--success-soft)] text-[var(--success-ink)]',
                    ].join(' ')}
                  >
                    {probeState.error ? (
                      probeState.error
                    ) : probeState.warning ? (
                      <span className="flex items-start gap-1.5">
                        <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{probeState.warning}</span>
                      </span>
                    ) : (
                      tr('เชื่อมต่อกล้องสำเร็จ พร้อมใช้งาน!', 'Camera reachable and ready!')
                    )}
                  </div>
                )}
              </div>
            )}

            {formStreamType !== 'simulated' && formStreamType !== 'rtsp' && (
              <div>
                <label
                  htmlFor="camera-url"
                  className="block text-xs font-semibold text-[var(--ink)]"
                >
                  {tr('URL สตรีม / Snapshot URL', 'Stream URL / snapshot URL')}{' '}
                  <span className="text-[var(--danger)]">*</span>
                </label>
                <input
                  id="camera-url"
                  type="url"
                  required
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder={
                    formStreamType === 'snapshot'
                      ? 'http://192.168.1.50/snapshot.jpg'
                      : formStreamType === 'mjpeg'
                        ? 'http://192.168.1.50:8080/video.mjpg'
                        : 'https://mediamtx.onrender.com/front-door/index.m3u8'
                  }
                  className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 font-mono text-xs text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
                />
                {formStreamType === 'hls' && (
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {tr(
                      'ใช้ URL Manifest .m3u8 ของ MediaMTX และเปิด CORS ให้โดเมนนี้',
                      'Use the MediaMTX .m3u8 manifest URL and allow this origin in CORS.',
                    )}
                  </p>
                )}
              </div>
            )}

            {formStreamType === 'snapshot' && (
              <div>
                <label className="block text-xs font-semibold text-[var(--ink)]">
                  {tr('รอบการรีเฟรชภาพนิ่ง (วินาที)', 'Snapshot refresh interval (seconds)')}
                </label>
                <Select
                  ariaLabel={tr(
                    'รอบการรีเฟรชภาพนิ่ง (วินาที)',
                    'Snapshot refresh interval (seconds)',
                  )}
                  value={String(formRefreshInterval)}
                  onChange={(next) => setFormRefreshInterval(Number(next))}
                  size="md"
                  options={[
                    { value: '1', label: tr('ทุก 1 วินาที (เร็ว)', 'Every 1 second (fast)') },
                    { value: '2', label: tr('ทุก 2 วินาที', 'Every 2 seconds') },
                    {
                      value: '3',
                      label: tr('ทุก 3 วินาที (แนะนำ)', 'Every 3 seconds (recommended)'),
                    },
                    { value: '5', label: tr('ทุก 5 วินาที', 'Every 5 seconds') },
                    { value: '10', label: tr('ทุก 10 วินาที', 'Every 10 seconds') },
                  ]}
                  className="mt-1 w-full"
                />
              </div>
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
