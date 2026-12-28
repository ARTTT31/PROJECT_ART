'use client';

import { useEffect, useRef, useState } from 'react';
import { Barcode, Copy, Download, Printer, QrCode, Check, AlertCircle } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { QRCodeCanvas } from 'qrcode.react';
import JsBarcode from 'jsbarcode';
import { showToast } from '@/utils/sweetalert';
import { useTheme } from '@/context/ThemeContext';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';

// ── Types & constants ─────────────────────────────────────────────────────────

type BarcodeFormat = 'code128' | 'qrcode';

const formatOptions: { value: BarcodeFormat; label: string; icon: typeof QrCode }[] = [
  { value: 'code128', label: 'Code 128 (Barcode)', icon: Barcode },
  { value: 'qrcode', label: 'QR Code', icon: QrCode },
];

const STORAGE_KEY_NAME = 'qr-widget';

function qrStorageKey(): string {
  return scopedStorageKey(STORAGE_KEY_NAME);
}

/**
 * Escape a plain-text string for safe interpolation into an HTML *text*
 * context. The print window below writes a full HTML document via
 * `document.write`, so any `<`, `&` or quote character in the user-typed code
 * text would otherwise be interpreted as markup (XSS in the app's own origin).
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readStorage<T>(key: keyof T, fallback: any, validator?: (v: any) => boolean): any {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(qrStorageKey());
    const parsed = raw ? (JSON.parse(raw) as any) : null;
    const v = parsed?.[key];
    if (validator) return validator(v) ? v : fallback;
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function QRCodeWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const { resolvedMode } = useTheme();
  // Canvas-based libraries (JsBarcode, QRCodeCanvas) accept only hex/named
  // colors — CSS custom properties do not work. Read the resolved values from
  // the document root at render time so they flip with the theme.
  const inkColor = resolvedMode === 'dark' ? '#f5f5f7' : '#1d1d1f';
  const surfaceColor = resolvedMode === 'dark' ? '#1c1c1e' : '#ffffff';

  // ── Persisted state ─────────────────────────────────────────────────────────
  const [format, setFormat] = useState<BarcodeFormat>(() =>
    readStorage('format', 'code128', (v) => v === 'qrcode' || v === 'code128'),
  );
  const [text, setText] = useState<string>(() =>
    readStorage('text', '', (v) => typeof v === 'string' && v.trim().length > 0),
  );
  const [qrSize, setQrSize] = useState<number>(() =>
    readStorage('qrSize', 160, (v) => Number.isFinite(+v) && +v >= 120 && +v <= 320),
  );

  // ── Ephemeral state ─────────────────────────────────────────────────────────
  const [generatedText, setGeneratedText] = useState<string | null>(() => text.trim() || null);
  const [error, setError] = useState<string | null>(null);
  const [copyingImage, setCopyingImage] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [copiedSuccess, setCopiedSuccess] = useState(false);

  const barcodeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Debounced code generation ────────────────────────────────────────────────
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const trimmed = text.trim();
    if (!trimmed) {
      setGeneratedText(null);
      setError(null);
      return;
    }
    debounceRef.current = setTimeout(() => {
      setError(null);
      setGeneratedText(trimmed);
    }, 200);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [text, format]);

  // ── Persist to account-scoped localStorage ───────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(qrStorageKey(), JSON.stringify({ format, text, qrSize }));
    } catch {}
  }, [format, text, qrSize]);

  // ── Render Barcode directly on Canvas (High performance & Reliable) ─────────
  useEffect(() => {
    if (generatedText && format === 'code128' && barcodeCanvasRef.current) {
      try {
        // Validate ASCII for Code 128
        const isNonAscii = /[^\x00-\x7F]/.test(generatedText);
        if (isNonAscii) {
          setError(
            tr(
              'บาร์โค้ด Code 128 รองรับเฉพาะภาษาอังกฤษและตัวเลข (สำหรับภาษาไทยแนะนำให้เลือกใช้ QR Code)',
              'Code 128 barcodes only support English letters and numbers (use QR Code for Thai text)',
            ),
          );
          return;
        }

        JsBarcode(barcodeCanvasRef.current, generatedText, {
          format: 'CODE128',
          width:
            width >= 2
              ? generatedText.length > 25
                ? 1.5
                : 2.5
              : generatedText.length > 25
                ? 1.2
                : 2,
          height: width >= 3 ? 90 : 75,
          displayValue: true,
          fontSize: 14,
          margin: 12,
          lineColor: inkColor,
          background: surfaceColor,
          valid: (valid) => {
            if (!valid) {
              setError(
                tr('รูปแบบข้อความไม่ถูกต้องสำหรับบาร์โค้ด Code 128', 'Invalid text format for Code 128 barcode'),
              );
            } else {
              setError(null);
            }
          },
        });
      } catch (e: any) {
        console.warn('Barcode render error:', e);
        setError(e.message || tr('ไม่สามารถสร้าง Barcode ได้', 'Could not generate barcode'));
      }
    }
  }, [generatedText, format, width, inkColor, surfaceColor, tr]);

  // ── Actions: Download PNG (Synchronous & Zero Failure) ───────────────────────
  const downloadImage = () => {
    if (!generatedText) return;
    try {
      let canvas: HTMLCanvasElement | null = null;
      if (format === 'qrcode') {
        canvas = qrWrapRef.current?.querySelector('canvas') || null;
      } else {
        canvas = barcodeCanvasRef.current;
      }

      if (!canvas) {
        showToast(tr('ไม่พบรูปภาพสำหรับดาวน์โหลด', 'No image found to download'), 'error');
        return;
      }

      const dataUrl = canvas.toDataURL('image/png');
      const sanitizedName = generatedText.replace(/[^a-zA-Z0-9-_]/g, '_').slice(0, 20) || 'code';
      const filename = `${format === 'qrcode' ? 'qr' : 'barcode'}_${sanitizedName}.png`;

      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast(tr('ดาวน์โหลดรูปภาพสำเร็จ', 'Image downloaded'), 'success');
    } catch (err) {
      console.error('Download error:', err);
      showToast(tr('ไม่สามารถดาวน์โหลดรูปได้', 'Could not download image'), 'error');
    }
  };

  // ── Actions: Copy to Clipboard ───────────────────────────────────────────────
  const copyImageToClipboard = async () => {
    if (!generatedText) return;
    setCopyingImage(true);
    try {
      let canvas: HTMLCanvasElement | null = null;
      if (format === 'qrcode') {
        canvas = qrWrapRef.current?.querySelector('canvas') || null;
      } else {
        canvas = barcodeCanvasRef.current;
      }

      if (!canvas) {
        throw new Error(tr('ไม่พบรูปภาพ', 'Image not found'));
      }

      // Try modern Clipboard API (image/png)
      if (navigator.clipboard && typeof window.ClipboardItem !== 'undefined') {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas!.toBlob(resolve, 'image/png'),
        );
        if (blob) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          setCopiedSuccess(true);
          setTimeout(() => setCopiedSuccess(false), 2000);
          showToast(
            format === 'qrcode'
              ? tr('คัดลอกรูปภาพ QR Code แล้ว', 'QR code image copied')
              : tr('คัดลอกรูปภาพบาร์โค้ดแล้ว', 'Barcode image copied'),
            'success',
          );
          return;
        }
      }

      // Fallback to text copy if image clipboard is unsupported
      await navigator.clipboard.writeText(generatedText);
      setCopiedSuccess(true);
      setTimeout(() => setCopiedSuccess(false), 2000);
      showToast(tr('คัดลอกข้อความลงคลิปบอร์ดแล้ว', 'Text copied to clipboard'), 'info');
    } catch (err: any) {
      console.warn('Copy image error, fallback to text:', err);
      try {
        await navigator.clipboard.writeText(generatedText);
        setCopiedSuccess(true);
        setTimeout(() => setCopiedSuccess(false), 2000);
        showToast(
          tr(
            'คัดลอกข้อความแล้ว (เบราว์เซอร์ไม่รองรับคัดลอกรูป)',
            'Text copied (browser does not support copying images)',
          ),
          'info',
        );
      } catch {
        showToast(tr('ไม่สามารถคัดลอกได้', 'Could not copy'), 'error');
      }
    } finally {
      setCopyingImage(false);
    }
  };

  // ── Actions: Print Code ──────────────────────────────────────────────────────
  const printCode = () => {
    if (!generatedText) return;
    setPrinting(true);
    try {
      let canvas: HTMLCanvasElement | null = null;
      if (format === 'qrcode') {
        canvas = qrWrapRef.current?.querySelector('canvas') || null;
      } else {
        canvas = barcodeCanvasRef.current;
      }

      if (!canvas) {
        showToast(tr('ไม่พบรูปภาพสำหรับสั่งพิมพ์', 'No image found to print'), 'error');
        return;
      }

      const dataUrl = canvas.toDataURL('image/png');
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        showToast(
          tr('กรุณาอนุญาตป๊อปอัปเพื่อเปิดหน้าต่างสั่งพิมพ์', 'Please allow pop-ups to open the print window'),
          'warning',
        );
        return;
      }

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>${tr('พิมพ์ {type}', 'Print {type}', { type: format === 'qrcode' ? 'QR Code' : 'Barcode' })}</title>
            <meta charset="utf-8" />
            <style>
              /* A separate document: the app's CSS custom properties do not
                 exist here, so the HIG tones are written out as literals. */
              @page { size: auto; margin: 15mm; }
              body {
                margin: 0;
                padding: 20px;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                background: #fff;
              }
              .card {
                display: flex;
                flex-direction: column;
                align-items: center;
                padding: 16px;
                border: 1px solid #e5e5ea;
                border-radius: 12px;
                max-width: 400px;
              }
              img {
                max-width: 100%;
                height: auto;
              }
              .label {
                margin-top: 10px;
                font-size: 14px;
                font-weight: 600;
                color: #1d1d1f;
                word-break: break-all;
                text-align: center;
              }
            </style>
          </head>
          <body>
            <div class="card">
              <img src="${dataUrl}" onload="window.print(); setTimeout(() => window.close(), 800);" />
              <div class="label">${escapeHtml(generatedText)}</div>
            </div>
          </body>
        </html>
      `);
      printWindow.document.close();
    } catch (err) {
      console.error('Print error:', err);
      showToast(tr('ไม่สามารถสั่งพิมพ์ได้', 'Could not print'), 'error');
    } finally {
      setPrinting(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <section
      className="flex h-full flex-col justify-between rounded-apple-lg bg-[var(--surface)] p-5 border border-[var(--hairline)] transition-all duration-200"
      aria-labelledby="qr-title"
    >
      <div>
        {/* ── Header ──────────────────────────────────────────────────── */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {/* Icon badge */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)]">
              {format === 'qrcode' ? (
                <QrCode size={20} aria-hidden="true" />
              ) : (
                <Barcode size={20} aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="qr-title"
                className="text-[16px] font-bold tracking-tight text-[var(--ink)] truncate"
              >
                {format === 'qrcode'
                  ? tr('สร้าง QR Code', 'Create QR Code')
                  : tr('สร้างบาร์โค้ด Code 128', 'Create Code 128 Barcode')}
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--ink-tertiary)] truncate">
                {format === 'qrcode'
                  ? tr('แปลงข้อความ หรือ URL เป็น QR Code', 'Turn text or URLs into a QR Code')
                  : tr('แปลงรหัสสินค้า/ตัวเลข เป็นบาร์โค้ดมาตรฐาน', 'Turn product IDs/numbers into a standard barcode')}
              </p>
            </div>
          </div>

          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>

        {/* ── Format toggle pills ─────────────────────────────────────── */}
        <div
          className="mt-4 flex gap-1 rounded-full bg-[var(--surface-chip)] p-0.5"
          role="group"
          aria-label={tr('เลือกรูปแบบโค้ด', 'Select code format')}
        >
          {formatOptions.map(({ value: val, label, icon: Icon }) => {
            const isActive = format === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setFormat(val);
                  setError(null);
                }}
                aria-pressed={isActive}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition-all duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.95] ${
                  isActive
                    ? 'bg-[var(--surface)] text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* ── Text input ───────────────────────────────────────────────── */}
        <div className="mt-3">
          <input
            type="text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder={
              format === 'qrcode'
                ? tr(
                    'พิมพ์ข้อความ, URL, เบอร์โทร หรือ PromptPay...',
                    'Enter text, URL, phone number, or PromptPay...',
                  )
                : tr(
                    'พิมพ์รหัส เช่น ART-10023, 12345678 (ภาษาอังกฤษ/ตัวเลข)...',
                    'Enter code e.g. ART-10023, 12345678 (ASCII/digits)...',
                  )
            }
            className="w-full rounded-apple-widget bg-[var(--surface-grouped-2)] px-3.5 py-2.5 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] transition-all duration-150 focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
            aria-label={tr('ข้อความสำหรับสร้างโค้ด', 'Text to encode')}
          />
        </div>

        {/* ── Error Banner ─────────────────────────────────────────────── */}
        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-apple-widget bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--warning-ink)]">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* ── Preview Card & Actions ───────────────────────────────────── */}
        <div className="mt-4 flex flex-col items-center">
          {generatedText && !error ? (
            <div className="flex w-full flex-col items-center gap-3.5 animate-in fade-in duration-200">
              {/* Render Canvas Wrapper */}
              <div
                className={`flex w-full items-center justify-center overflow-hidden rounded-apple-lg bg-[var(--surface-grouped)] p-4 ring-1 ring-[var(--hairline)] transition-all duration-200 ${
                  width >= 3 ? 'min-h-[260px]' : width >= 2 ? 'min-h-[230px]' : 'min-h-[200px]'
                }`}
              >
                {format === 'qrcode' ? (
                  <div
                    ref={qrWrapRef}
                    className="rounded-apple-widget bg-[var(--surface)] p-3 ring-1 ring-[var(--hairline)]"
                  >
                    <QRCodeCanvas
                      value={generatedText}
                      size={width >= 3 ? 200 : width >= 2 ? 170 : 145}
                      fgColor={inkColor}
                      bgColor={surfaceColor}
                      level="M"
                      includeMargin={false}
                    />
                  </div>
                ) : (
                  <div className="flex w-full items-center justify-center overflow-x-auto rounded-apple-widget bg-[var(--surface)] p-3 ring-1 ring-[var(--hairline)]">
                    <canvas ref={barcodeCanvasRef} className="max-w-full" />
                  </div>
                )}
              </div>

              {/* Action Buttons: Copy / Download / Print */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={copyImageToClipboard}
                  disabled={copyingImage}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped-2)] px-4 py-2 text-[12px] font-semibold text-[var(--ink)] transition-all duration-150 hover:bg-[var(--surface-chip)] active:scale-[0.95] disabled:opacity-50"
                  aria-label={tr('คัดลอกรูปภาพลงคลิปบอร์ด', 'Copy image to clipboard')}
                >
                  {copiedSuccess ? (
                    <>
                      <Check size={14} className="text-[var(--success-ink)]" aria-hidden="true" />
                      <span className="text-[var(--success-ink)]">{tr('คัดลอกแล้ว!', 'Copied!')}</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>
                        {copyingImage ? tr('กำลังคัดลอก...', 'Copying...') : tr('คัดลอกรูป', 'Copy image')}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={downloadImage}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12px] font-semibold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.95]"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>{tr('ดาวน์โหลด PNG', 'Download PNG')}</span>
                </button>

                <button
                  type="button"
                  onClick={printCode}
                  disabled={printing}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-grouped-2)] px-4 py-2 text-[12px] font-semibold text-[var(--ink)] transition-all duration-150 hover:bg-[var(--surface-chip)] active:scale-[0.95] disabled:opacity-50"
                >
                  <Printer size={13} aria-hidden="true" />
                  <span>{printing ? tr('กำลังเตรียม...', 'Preparing...') : tr('สั่งพิมพ์', 'Print')}</span>
                </button>
              </div>
            </div>
          ) : !generatedText ? (
            /* Empty state */
            <div
              className={`flex w-full flex-col items-center justify-center gap-2 text-center transition-all duration-200 ${
                width >= 3 ? 'min-h-[310px]' : width >= 2 ? 'min-h-[280px]' : 'min-h-[250px]'
              }`}
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] text-[var(--ink-tertiary)]">
                {format === 'qrcode' ? <QrCode size={28} aria-hidden="true" /> : <Barcode size={28} aria-hidden="true" />}
              </div>
              <p className="text-[14px] font-semibold text-[var(--ink)]">
                {format === 'qrcode'
                  ? tr('ยังไม่ได้ระบุข้อความ QR Code', 'No QR Code text yet')
                  : tr('ยังไม่ได้ระบุรหัสบาร์โค้ด', 'No barcode text yet')}
              </p>
              <p className="max-w-[220px] text-[12px] text-[var(--ink-tertiary)]">
                {tr(
                  'พิมพ์ข้อความหรือรหัสสินค้าในช่องด้านบนเพื่อสร้างภาพ',
                  'Enter text or a product code above to generate an image',
                )}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
