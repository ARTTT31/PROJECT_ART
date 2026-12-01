'use client';

import { useEffect, useState } from 'react';
import { SiTelegram } from '@icons-pack/react-simple-icons';
import { BellRing, Check, Globe, Loader2, Send } from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { showError, showSuccess } from '@/utils/sweetalert';
import Switch from '@/components/ui/Switch';
import { InsetField, SectionCard } from './SectionCard';

// Fixed provider colour: the one place a literal hex is correct, because it is
// the brand's own value rather than a theme token.
const TELEGRAM_BRAND = '#24A1DE';

interface NotificationEvents {
  all_web_alerts: boolean;
  oil_alert: boolean;
  market_alert: boolean;
  daily_summary: boolean;
}

interface ExternalNotificationsState {
  telegram_bot_token: string;
  telegram_chat_id: string;
  webhook_url: string;
  events: NotificationEvents;
}

const DEFAULT_STATE: ExternalNotificationsState = {
  telegram_bot_token: '',
  telegram_chat_id: '',
  webhook_url: '',
  events: {
    all_web_alerts: true,
    oil_alert: true,
    market_alert: true,
    daily_summary: true,
  },
};

type ExternalChannel = 'telegram' | 'webhook';

const SUBSCRIPTION_ITEMS: Array<{
  key: keyof NotificationEvents;
  title: string;
  description: string;
}> = [
  {
    key: 'all_web_alerts',
    title: 'ส่งทุกแจ้งเตือนที่เข้าเว็บ',
    description: 'ส่งต่อทันทีทุกครั้งที่มีแจ้งเตือนเข้าเว็บ เช่น สภาพอากาศ ราคาน้ำมัน หรือคำขอแชร์กล้อง',
  },
  {
    key: 'oil_alert',
    title: 'แจ้งเตือนราคาน้ำมัน',
    description: 'แจ้งเตือนเมื่อมีการประกาศปรับเปลี่ยนราคาน้ำมันขายปลีก',
  },
  {
    key: 'market_alert',
    title: 'สรุปภาพรวมตลาด',
    description: 'แจ้งเตือนภาพรวมตลาดหุ้น อัตราแลกเปลี่ยน และดัชนีสำคัญ',
  },
  {
    key: 'daily_summary',
    title: 'สรุปภาพรวมประจำวัน',
    description: 'รับสรุปงาน พยากรณ์อากาศ และภารกิจสำคัญประจำวัน',
  },
];

export default function ExternalNotificationCard() {
  const [config, setConfig] = useState<ExternalNotificationsState>(DEFAULT_STATE);
  const [activeChannel, setActiveChannel] = useState<ExternalChannel>('telegram');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [testingChannel, setTestingChannel] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadConfig() {
      try {
        const res = await fetchWithAuth('/api/v1/profile/external-notifications');
        if (res.ok && isMounted) {
          const resJson = await res.json();
          const data = resJson.data || resJson;
          setConfig({
            telegram_bot_token: data.telegram_bot_token || '',
            telegram_chat_id: data.telegram_chat_id || '',
            webhook_url: data.webhook_url || '',
            events: {
              all_web_alerts: data.events?.all_web_alerts ?? true,
              oil_alert: data.events?.oil_alert ?? true,
              market_alert: data.events?.market_alert ?? true,
              daily_summary: data.events?.daily_summary ?? true,
            },
          });
        }
      } catch (err) {
        console.error('Failed to load external notifications settings:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadConfig();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    try {
      const res = await fetchWithAuth('/api/v1/profile/external-notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          line_token: null,
          line_webhook_url: null,
          telegram_bot_token: config.telegram_bot_token.trim() || null,
          telegram_chat_id: config.telegram_chat_id.trim() || null,
          webhook_url: config.webhook_url.trim() || null,
          events: config.events,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        showSuccess('บันทึกสำเร็จ', 'อัปเดตการตั้งค่าการแจ้งเตือนภายนอกเรียบร้อยแล้ว');
      } else {
        showError('บันทึกไม่สำเร็จ', apiMessage(data, 'เกิดข้อผิดพลาดในการบันทึก'));
      }
    } catch (err) {
      console.error('Save external notifications error:', err);
      showError('การเชื่อมต่อล้มเหลว', 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestNotification = async (channel: ExternalChannel) => {
    setTestingChannel(channel);
    try {
      const res = await fetchWithAuth('/api/v1/profile/external-notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          telegram_bot_token: config.telegram_bot_token.trim() || null,
          telegram_chat_id: config.telegram_chat_id.trim() || null,
          webhook_url: config.webhook_url.trim() || null,
        }),
      });

      const data = await res.json();
      if (res.ok && (data.success || data.data?.success || data.result === 'success')) {
        showSuccess('ทดสอบสำเร็จ', data.message || `ส่งข้อความทดสอบไปยัง ${channel} สำเร็จแล้ว`);
      } else {
        showError(
          'ทดสอบไม่สำเร็จ',
          apiMessage(data, 'ไม่สามารถส่งข้อความทดสอบได้ ตรวจสอบ Token หรือ Chat ID'),
        );
      }
    } catch (err) {
      console.error('Test notification error:', err);
      showError('การเชื่อมต่อล้มเหลว', 'ไม่สามารถส่งข้อความทดสอบได้');
    } finally {
      setTestingChannel(null);
    }
  };

  if (isLoading) {
    return (
      <SectionCard
        icon={<BellRing size={18} aria-hidden="true" />}
        iconBg="bg-[var(--success-soft)]"
        iconColor="text-[var(--success-ink)]"
        iconRing="ring-[var(--hairline-strong)]"
        title="การแจ้งเตือนภายนอก"
        subtitle="ส่งการแจ้งเตือนออกไปทาง Telegram หรือ Webhook"
      >
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
        </div>
      </SectionCard>
    );
  }

  const isTelegramConnected = Boolean(config.telegram_bot_token && config.telegram_chat_id);
  const isWebhookConnected = Boolean(config.webhook_url);
  const hasAnyChannel = isTelegramConnected || isWebhookConnected;

  return (
    <SectionCard
      icon={<BellRing size={18} aria-hidden="true" />}
      iconBg="bg-[var(--success-soft)]"
      iconColor="text-[var(--success-ink)]"
      iconRing="ring-[var(--hairline-strong)]"
      title="การแจ้งเตือนภายนอก"
      subtitle="ส่งต่อการแจ้งเตือนของบัญชีนี้ไปทาง Telegram หรือ Webhook"
      action={
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            hasAnyChannel
              ? 'bg-[var(--success-soft)] text-[var(--success-ink)]'
              : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              hasAnyChannel ? 'bg-[var(--success)]' : 'bg-[var(--ink-faint)]'
            }`}
            aria-hidden="true"
          />
          {hasAnyChannel ? 'เชื่อมต่อแล้ว' : 'ยังไม่ตั้งค่า'}
        </span>
      }
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Channel Segmented Switcher */}
        <div
          className="grid grid-cols-2 gap-1 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1"
          role="tablist"
          aria-label="ช่องทางการแจ้งเตือน"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const next = activeChannel === 'telegram' ? 'webhook' : 'telegram';
            setActiveChannel(next);
            document.getElementById(`notify-channel-tab-${next}`)?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            id="notify-channel-tab-telegram"
            aria-selected={activeChannel === 'telegram'}
            aria-controls="notify-channel-panel-telegram"
            tabIndex={activeChannel === 'telegram' ? 0 : -1}
            onClick={() => setActiveChannel('telegram')}
            className={`inline-flex items-center justify-center gap-2 rounded-apple-md px-3 py-2 text-[12.5px] font-semibold transition-all duration-150 active:scale-[0.98] ${
              activeChannel === 'telegram'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs ring-1 ring-[var(--hairline)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]'
            }`}
          >
            <SiTelegram className="h-4 w-4 shrink-0" style={{ color: TELEGRAM_BRAND }} aria-hidden="true" />
            <span>Telegram</span>
            {isTelegramConnected && (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="notify-channel-tab-webhook"
            aria-selected={activeChannel === 'webhook'}
            aria-controls="notify-channel-panel-webhook"
            tabIndex={activeChannel === 'webhook' ? 0 : -1}
            onClick={() => setActiveChannel('webhook')}
            className={`inline-flex items-center justify-center gap-2 rounded-apple-md px-3 py-2 text-[12.5px] font-semibold transition-all duration-150 active:scale-[0.98] ${
              activeChannel === 'webhook'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs ring-1 ring-[var(--hairline)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]'
            }`}
          >
            <Globe className="h-4 w-4 shrink-0 text-[var(--info-ink)]" aria-hidden="true" />
            <span>Webhook</span>
            {isWebhookConnected && (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Active Channel Panel */}
        {activeChannel === 'telegram' && (
          <div
            role="tabpanel"
            id="notify-channel-panel-telegram"
            aria-labelledby="notify-channel-tab-telegram"
            tabIndex={0}
            className="space-y-3 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 sm:p-4 focus-visible:outline-hidden"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md"
                  style={{ backgroundColor: `${TELEGRAM_BRAND}1a`, color: TELEGRAM_BRAND }}
                >
                  <SiTelegram className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-[var(--ink)]">Telegram Bot</h3>
                  <p className="truncate text-[11px] text-[var(--ink-muted)]">
                    รับแจ้งเตือนผ่านบอท Telegram ของคุณ
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={
                  testingChannel === 'telegram' || !config.telegram_bot_token || !config.telegram_chat_id
                }
                onClick={() => handleTestNotification('telegram')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-grouped)] active:scale-[0.95] disabled:opacity-40"
              >
                {testingChannel === 'telegram' ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={12} aria-hidden="true" />
                )}
                <span>ทดสอบส่ง</span>
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <InsetField
                label="Bot Token"
                type="password"
                placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                value={config.telegram_bot_token}
                onChange={(v) => setConfig((prev) => ({ ...prev, telegram_bot_token: v }))}
                icon={<SiTelegram className="h-4 w-4" aria-hidden="true" />}
                hint="สร้างได้จาก @BotFather"
              />
              <InsetField
                label="Chat ID"
                placeholder="เช่น 123456789 หรือ @channel"
                value={config.telegram_chat_id}
                onChange={(v) => setConfig((prev) => ({ ...prev, telegram_chat_id: v }))}
                icon={<Globe className="h-4 w-4" aria-hidden="true" />}
                hint="รหัสแชทหรือกลุ่มปลายทาง"
              />
            </div>
          </div>
        )}

        {activeChannel === 'webhook' && (
          <div
            role="tabpanel"
            id="notify-channel-panel-webhook"
            aria-labelledby="notify-channel-tab-webhook"
            tabIndex={0}
            className="space-y-3 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 sm:p-4 focus-visible:outline-hidden"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md bg-[var(--info-soft)] text-[var(--info-ink)]">
                  <Globe className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-[var(--ink)]">Webhook</h3>
                  <p className="truncate text-[11px] text-[var(--ink-muted)]">
                    ส่ง JSON ไปยัง Discord, Slack, n8n หรือ API ภายนอก
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testingChannel === 'webhook' || !config.webhook_url}
                onClick={() => handleTestNotification('webhook')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-grouped)] active:scale-[0.95] disabled:opacity-40"
              >
                {testingChannel === 'webhook' ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={12} aria-hidden="true" />
                )}
                <span>ทดสอบส่ง</span>
              </button>
            </div>

            <InsetField
              label="Webhook URL"
              type="url"
              placeholder="https://discord.com/api/webhooks/..."
              value={config.webhook_url}
              onChange={(v) => setConfig((prev) => ({ ...prev, webhook_url: v }))}
              icon={<Globe className="h-4 w-4" aria-hidden="true" />}
              hint="รองรับ HTTP POST JSON"
            />
          </div>
        )}

        {/* Subscription Topics */}
        <div className="space-y-2">
          <h3 className="px-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
            รายการที่ต้องการส่งต่อ
          </h3>
          <div className="divide-y divide-[var(--hairline-soft)] overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]">
            {SUBSCRIPTION_ITEMS.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[var(--ink)]">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                    {item.description}
                  </p>
                </div>
                <div className="shrink-0">
                  <Switch
                    checked={config.events[item.key]}
                    label={item.title}
                    onChange={(checked) =>
                      setConfig((prev) => ({
                        ...prev,
                        events: { ...prev.events, [item.key]: checked },
                      }))
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col justify-between gap-3 pt-1 sm:flex-row sm:items-center">
          <p className="text-[11px] text-[var(--ink-tertiary)]">
            ข้อมูลการเชื่อมต่อจะถูกเก็บเป็นความลับเฉพาะบัญชีของคุณเท่านั้น
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-1.5 self-end rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.95] disabled:opacity-50 sm:self-auto"
          >
            {isSaving ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={14} aria-hidden="true" />
            )}
            <span>{isSaving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</span>
          </button>
        </div>
      </form>
    </SectionCard>
  );
}
