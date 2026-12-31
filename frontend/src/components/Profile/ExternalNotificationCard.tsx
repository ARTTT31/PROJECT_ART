'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { SiTelegram } from '@icons-pack/react-simple-icons';
import { BellRing, Check, Eye, EyeOff, Globe, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showError, showSuccess } from '@/utils/sweetalert';
import Switch from '@/components/ui/Switch';
import { hapticTap } from '@/utils/haptics';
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

interface NotificationSchedule {
  daily_summary_hour: number;
  market_alert_hour: number;
}

interface ExternalNotificationsState {
  telegram_bot_token: string;
  telegram_chat_id: string;
  webhook_url: string;
  events: NotificationEvents;
  schedule: NotificationSchedule;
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
  schedule: {
    daily_summary_hour: 8,
    market_alert_hour: 17,
  },
};

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: hour,
  label: `${String(hour).padStart(2, '0')}:00`,
}));

type ExternalChannel = 'telegram' | 'webhook';

const SUBSCRIPTION_ITEMS: Array<{
  key: keyof NotificationEvents;
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
}> = [
  {
    key: 'all_web_alerts',
    title: 'ส่งทุกแจ้งเตือนที่เข้าเว็บ',
    titleEn: 'Forward all web alerts',
    description: 'ส่งต่อทันทีทุกครั้งที่มีแจ้งเตือนเข้าเว็บ เช่น สภาพอากาศ ราคาน้ำมัน หรือคำขอแชร์กล้อง',
    descriptionEn: 'Immediately forward every in-app alert such as weather, fuel prices, or camera share requests.',
  },
  {
    key: 'oil_alert',
    title: 'แจ้งเตือนราคาน้ำมัน',
    titleEn: 'Fuel price alerts',
    description: 'แจ้งเตือนเมื่อมีการประกาศปรับเปลี่ยนราคาน้ำมันขายปลีก',
    descriptionEn: 'Notify when retail fuel prices change.',
  },
  {
    key: 'market_alert',
    title: 'สรุปภาพรวมตลาด',
    titleEn: 'Market summary',
    description: 'แจ้งเตือนภาพรวมตลาดหุ้น อัตราแลกเปลี่ยน และดัชนีสำคัญ',
    descriptionEn: 'Receive equity, FX, and major index updates.',
  },
  {
    key: 'daily_summary',
    title: 'สรุปภาพรวมประจำวัน',
    titleEn: 'Daily summary',
    description: 'รับสรุปงาน พยากรณ์อากาศ และภารกิจสำคัญประจำวัน',
    descriptionEn: 'Get daily tasks, weather outlook, and key highlights.',
  },
];

export default function ExternalNotificationCard() {
  const { tr } = useI18n();
  const [config, setConfig] = useState<ExternalNotificationsState>(DEFAULT_STATE);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(DEFAULT_STATE));
  const [showBotToken, setShowBotToken] = useState(false);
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
          const nextState: ExternalNotificationsState = {
            telegram_bot_token: data.telegram_bot_token || '',
            telegram_chat_id: data.telegram_chat_id || '',
            webhook_url: data.webhook_url || '',
            events: {
              all_web_alerts: data.events?.all_web_alerts ?? true,
              oil_alert: data.events?.oil_alert ?? true,
              market_alert: data.events?.market_alert ?? true,
              daily_summary: data.events?.daily_summary ?? true,
            },
            schedule: {
              daily_summary_hour:
                typeof data.schedule?.daily_summary_hour === 'number'
                  ? data.schedule.daily_summary_hour
                  : 8,
              market_alert_hour:
                typeof data.schedule?.market_alert_hour === 'number'
                  ? data.schedule.market_alert_hour
                  : 17,
            },
          };
          setConfig(nextState);
          setSavedSnapshot(JSON.stringify(nextState));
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
          daily_summary_hour: config.schedule.daily_summary_hour,
          market_alert_hour: config.schedule.market_alert_hour,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setSavedSnapshot(JSON.stringify(config));
        showSuccess(
          tr('บันทึกสำเร็จ', 'Saved'),
          tr('อัปเดตการตั้งค่าการแจ้งเตือนภายนอกเรียบร้อยแล้ว', 'External notification settings updated'),
        );
      } else {
        showError(
          tr('บันทึกไม่สำเร็จ', 'Save failed'),
          apiMessage(data, tr('เกิดข้อผิดพลาดในการบันทึก', 'Could not save settings')),
        );
      }
    } catch (err) {
      console.error('Save external notifications error:', err);
      showError(
        tr('การเชื่อมต่อล้มเหลว', 'Connection failed'),
        tr('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้', 'Could not reach the server'),
      );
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
        const unsavedNote =
          JSON.stringify(config) !== savedSnapshot
            ? tr(' — อย่าลืมกด “บันทึกการตั้งค่า” เพื่อเก็บค่าใหม่', ' — remember to click “Save settings” to keep these changes')
            : '';
        showSuccess(
          tr('ทดสอบสำเร็จ', 'Test sent'),
          `${
            data.message ||
            tr(`ส่งข้อความทดสอบไปยัง ${channel} สำเร็จแล้ว`, `Test message sent to ${channel}`)
          }${unsavedNote}`,
        );
      } else {
        showError(
          tr('ทดสอบไม่สำเร็จ', 'Test failed'),
          apiMessage(
            data,
            tr(
              'ไม่สามารถส่งข้อความทดสอบได้ ตรวจสอบ Token หรือ Chat ID',
              'Could not send test message. Check your token or chat ID.',
            ),
          ),
        );
      }
    } catch (err) {
      console.error('Test notification error:', err);
      showError(
        tr('การเชื่อมต่อล้มเหลว', 'Connection failed'),
        tr('ไม่สามารถส่งข้อความทดสอบได้', 'Could not send test message'),
      );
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
        title={tr('การแจ้งเตือนภายนอก', 'External notifications')}
        subtitle={tr(
          'ส่งการแจ้งเตือนออกไปทาง Telegram หรือ Webhook',
          'Forward notifications via Telegram or Webhook',
        )}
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
  const isDirty = JSON.stringify(config) !== savedSnapshot;

  return (
    <SectionCard
      icon={<BellRing size={18} aria-hidden="true" />}
      iconBg="bg-[var(--success-soft)]"
      iconColor="text-[var(--success-ink)]"
      iconRing="ring-[var(--hairline-strong)]"
      title={tr('การแจ้งเตือนภายนอก', 'External notifications')}
      subtitle={tr(
        'ส่งต่อการแจ้งเตือนของบัญชีนี้ไปทาง Telegram หรือ Webhook',
        'Forward this account’s notifications to Telegram or a Webhook',
      )}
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
          {hasAnyChannel ? tr('เชื่อมต่อแล้ว', 'Connected') : tr('ยังไม่ตั้งค่า', 'Not configured')}
        </span>
      }
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Channel Segmented Switcher */}
        <div
          className="liquid-glass-well grid grid-cols-2 gap-1 rounded-full p-1"
          role="tablist"
          aria-label={tr('ช่องทางการแจ้งเตือน', 'Notification channel')}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            hapticTap();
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
            onClick={() => {
              if (activeChannel !== 'telegram') hapticTap();
              setActiveChannel('telegram');
            }}
            className={`relative inline-flex items-center justify-center gap-2 rounded-full px-3 py-2 text-[13px] font-semibold transition-colors duration-150 active:scale-[0.98] ${
              activeChannel === 'telegram'
                ? 'text-[var(--ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {activeChannel === 'telegram' && (
              <motion.span
                layoutId="notify-channel-active-pill"
                aria-hidden="true"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="liquid-glass-pill pointer-events-none absolute inset-0 rounded-full"
              />
            )}
            <SiTelegram className="relative z-10 h-4 w-4 shrink-0" style={{ color: TELEGRAM_BRAND }} aria-hidden="true" />
            <span className="relative z-10">Telegram</span>
            {isTelegramConnected && (
              <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="notify-channel-tab-webhook"
            aria-selected={activeChannel === 'webhook'}
            aria-controls="notify-channel-panel-webhook"
            tabIndex={activeChannel === 'webhook' ? 0 : -1}
            onClick={() => {
              if (activeChannel !== 'webhook') hapticTap();
              setActiveChannel('webhook');
            }}
            className={`relative inline-flex items-center justify-center gap-2 rounded-full px-3 py-2 text-[13px] font-semibold transition-colors duration-150 active:scale-[0.98] ${
              activeChannel === 'webhook'
                ? 'text-[var(--ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {activeChannel === 'webhook' && (
              <motion.span
                layoutId="notify-channel-active-pill"
                aria-hidden="true"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="liquid-glass-pill pointer-events-none absolute inset-0 rounded-full"
              />
            )}
            <Globe className="relative z-10 h-4 w-4 shrink-0 text-[var(--info-ink)]" aria-hidden="true" />
            <span className="relative z-10">Webhook</span>
            {isWebhookConnected && (
              <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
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
                    {tr('รับแจ้งเตือนผ่านบอท Telegram ของคุณ', 'Receive alerts through your Telegram bot')}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                pill
                loading={testingChannel === 'telegram'}
                disabled={
                  testingChannel === 'telegram' || !config.telegram_bot_token || !config.telegram_chat_id
                }
                onClick={() => handleTestNotification('telegram')}
                className="shrink-0 font-semibold"
              >
                {testingChannel !== 'telegram' && <Send size={12} aria-hidden="true" />}
                <span>{tr('ทดสอบส่ง', 'Send test')}</span>
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <InsetField
                label="Bot Token"
                type={showBotToken ? 'text' : 'password'}
                placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                value={config.telegram_bot_token}
                onChange={(v) => setConfig((prev) => ({ ...prev, telegram_bot_token: v }))}
                icon={<SiTelegram className="h-4 w-4" aria-hidden="true" />}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowBotToken((prev) => !prev)}
                    aria-label={tr(showBotToken ? 'ซ่อน Bot Token' : 'แสดง Bot Token', showBotToken ? 'Hide Bot Token' : 'Show Bot Token')}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-chip)] hover:text-[var(--ink)]"
                  >
                    {showBotToken ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                  </button>
                }
                hint={tr('สร้างได้จาก @BotFather', 'Create via @BotFather')}
              />
              <InsetField
                label="Chat ID"
                placeholder={tr('เช่น 123456789 หรือ @channel', 'e.g. 123456789 or @channel')}
                value={config.telegram_chat_id}
                onChange={(v) => setConfig((prev) => ({ ...prev, telegram_chat_id: v }))}
                icon={<Globe className="h-4 w-4" aria-hidden="true" />}
                hint={tr('รหัสแชทหรือกลุ่มปลายทาง', 'Target chat or group ID')}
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
                    {tr(
                      'ส่ง JSON ไปยัง Discord, Slack, n8n หรือ API ภายนอก',
                      'Send JSON payloads to Discord, Slack, n8n, or external APIs',
                    )}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                pill
                loading={testingChannel === 'webhook'}
                disabled={testingChannel === 'webhook' || !config.webhook_url}
                onClick={() => handleTestNotification('webhook')}
                className="shrink-0 font-semibold"
              >
                {testingChannel !== 'webhook' && <Send size={12} aria-hidden="true" />}
                <span>{tr('ทดสอบส่ง', 'Send test')}</span>
              </Button>
            </div>

            <InsetField
              label="Webhook URL"
              type="url"
              placeholder="https://discord.com/api/webhooks/..."
              value={config.webhook_url}
              onChange={(v) => setConfig((prev) => ({ ...prev, webhook_url: v }))}
              icon={<Globe className="h-4 w-4" aria-hidden="true" />}
              hint={tr('รองรับ HTTP POST JSON', 'Supports HTTP POST JSON')}
            />
          </div>
        )}

        {/* Subscription Topics */}
        <div className="space-y-2">
          <div className="px-1">
            <h3 className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              {tr('รายการที่ต้องการส่งต่อ', 'Events to forward')}
            </h3>
            <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-tertiary)]">
              {tr(
                'สวิตช์ “ส่งทุกแจ้งเตือนที่เข้าเว็บ” จะส่งต่อแจ้งเตือนสำคัญในแอป ส่วนสรุปอัตโนมัติจะเลือกส่งเฉพาะหมวดของวิดเจ็ตที่คุณเปิดใช้งาน',
                '“Forward all web alerts” mirrors key in-app alerts; scheduled digests include only sections for your enabled widgets.',
              )}
            </p>
          </div>
          <div className="ios-grouped-list divide-y divide-[var(--hairline-soft)]">
            {SUBSCRIPTION_ITEMS.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[var(--ink)]">
                    {tr(item.title, item.titleEn)}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                    {tr(item.description, item.descriptionEn)}
                  </p>
                </div>
                <div className="shrink-0">
                  <Switch
                    checked={config.events[item.key]}
                    label={tr(item.title, item.titleEn)}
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

        {/* Digest Schedule Hours */}
        <div className="space-y-2">
          <div className="px-1">
            <h3 className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              {tr('เวลาส่งสรุปอัตโนมัติ (เวลาประเทศไทย)', 'Digest delivery times (Bangkok time)')}
            </h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center justify-between gap-3 rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3.5 py-2.5">
              <span className="text-[13px] font-medium text-[var(--ink)]">
                {tr('สรุปประจำวัน', 'Daily summary')}
              </span>
              <select
                aria-label={tr('เวลาส่งสรุปประจำวัน', 'Daily summary delivery hour')}
                value={config.schedule.daily_summary_hour}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    schedule: { ...prev.schedule, daily_summary_hour: Number(e.target.value) },
                  }))
                }
                className="rounded-apple-md border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[13px] font-semibold tabular-nums text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                {HOUR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3.5 py-2.5">
              <span className="text-[13px] font-medium text-[var(--ink)]">
                {tr('สรุปภาพรวมตลาด', 'Market summary')}
              </span>
              <select
                aria-label={tr('เวลาส่งสรุปภาพรวมตลาด', 'Market summary delivery hour')}
                value={config.schedule.market_alert_hour}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    schedule: { ...prev.schedule, market_alert_hour: Number(e.target.value) },
                  }))
                }
                className="rounded-apple-md border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-[13px] font-semibold tabular-nums text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                {HOUR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col justify-between gap-3 pt-1 sm:flex-row sm:items-center">
          <p className="text-[11px] text-[var(--ink-tertiary)]">
            {tr(
              'ข้อมูลการเชื่อมต่อจะถูกเก็บเป็นความลับเฉพาะบัญชีของคุณเท่านั้น',
              'Connection credentials are kept private to your account',
            )}
          </p>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            pill
            loading={isSaving}
            disabled={isSaving || !isDirty}
            className="self-end px-4 py-2 font-semibold sm:self-auto"
          >
            {!isSaving && <Check size={14} aria-hidden="true" />}
            <span>{isSaving ? tr('กำลังบันทึก…', 'Saving…') : tr('บันทึกการตั้งค่า', 'Save settings')}</span>
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}
