'use client';

import { useMemo } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { getPM25Meta, getWeatherMeta } from './weatherModel';
import { useWeatherData } from './weather/useWeatherData';
import { CitySelector } from './weather/CitySelector';
import { WeatherMetrics } from './weather/WeatherMetrics';

export default function WeatherWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr, locale } = useI18n();
  const {
    selectedCity,
    weather,
    airQuality,
    loading,
    refreshing,
    error,
    staleNotice,
    lastUpdated,
    isLocating,
    unit,
    displayTemp,
    toggleUnit,
    fetchWeatherData,
    detectLocation,
    selectCity,
  } = useWeatherData();

  const weatherMeta = useMemo(
    () => getWeatherMeta(weather?.weatherCode ?? 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weather?.weatherCode, locale],
  );
  const pm25Meta = useMemo(
    () => getPM25Meta(airQuality?.pm25 ?? 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [airQuality?.pm25, locale],
  );

  const WeatherIcon = weatherMeta.icon;

  if (error && !weather && !loading) {
    return (
      <section
        className="flex h-full flex-col justify-center rounded-apple-lg bg-[var(--surface)] p-5 border border-[var(--hairline)]"
        aria-labelledby="weather-title"
      >
        <div className="flex items-start gap-3">
          <AlertCircle size={20} className="mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <div className="min-w-0">
            <h2 id="weather-title" className="text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              {tr('สภาพอากาศ & PM 2.5', 'Weather & PM 2.5')}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-muted)]">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fetchWeatherData(selectedCity, true)}
          className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
          {refreshing ? tr('กำลังลองใหม่…', 'Trying again…') : tr('ลองอีกครั้ง', 'Try again')}
        </button>
      </section>
    );
  }

  return (
    <section
      className="flex h-full flex-col justify-between rounded-apple-lg bg-[var(--surface)] p-5 border border-[var(--hairline)] transition-all duration-200 ios-tabular"
      aria-labelledby="weather-title"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget ${weatherMeta.bgClass} ${weatherMeta.colorClass}`}
            >
              <WeatherIcon size={20} aria-hidden="true" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2
                  id="weather-title"
                  className="text-[16px] font-semibold tracking-tight text-[var(--ink)] truncate"
                >
                  {tr('สภาพอากาศ & PM 2.5', 'Weather & PM 2.5')}
                </h2>
              </div>

              <CitySelector
                selectedCity={selectedCity}
                isLocating={isLocating}
                onDetectLocation={detectLocation}
                onSelectCity={selectCity}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleUnit}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-bold text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] transition-all"
              aria-label={tr('สลับหน่วยอุณหภูมิ', 'Switch temperature unit')}
              title={tr('สลับ °C / °F', 'Switch °C / °F')}
            >
              °{unit}
            </button>
            <button
              type="button"
              onClick={() => fetchWeatherData(selectedCity, true)}
              disabled={refreshing}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-chip)] hover:text-[var(--ink)] active:scale-[0.95] transition-all"
              aria-label={tr('รีเฟรชข้อมูลสภาพอากาศ', 'Refresh weather data')}
              title={tr('รีเฟรชข้อมูล', 'Refresh data')}
            >
              <RefreshCw
                size={15}
                className={`transition-transform duration-300 ${refreshing ? 'animate-spin text-[var(--accent-text)]' : ''}`}
                aria-hidden="true"
              />
            </button>

            {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
          </div>
        </div>

        {error && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--danger-ink)]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={14} className="shrink-0 text-[var(--danger-ink)]" aria-hidden="true" />
              <span className="truncate">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchWeatherData(selectedCity, true)}
              className="shrink-0 font-bold underline hover:text-[var(--danger-ink)]"
            >
              {tr('ลองใหม่', 'Try again')}
            </button>
          </div>
        )}

        {!error && staleNotice && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--warning-ink)]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={14} className="shrink-0 text-[var(--warning-ink)]" aria-hidden="true" />
              <span className="truncate">{staleNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchWeatherData(selectedCity, true)}
              className="shrink-0 font-bold underline hover:text-[var(--warning-ink)]"
            >
              {tr('ลองใหม่', 'Try again')}
            </button>
          </div>
        )}

        {weather && airQuality && (
          <WeatherMetrics
            weather={weather}
            airQuality={airQuality}
            weatherLabel={weatherMeta.label}
            pm25Meta={pm25Meta}
            unit={unit}
            width={width}
            displayTemp={displayTemp}
          />
        )}
      </div>

      <footer className="mt-3.5 flex items-center justify-between border-t border-[var(--hairline)] pt-2.5 text-[11px] text-[var(--ink-tertiary)]">
        <span>{tr('ข้อมูลสภาพอากาศ & ฝุ่นละอองจาก Open-Meteo', 'Weather & air quality data from Open-Meteo')}</span>
        <span>
          {tr('อัปเดต: {time}', 'Updated: {time}', {
            time: lastUpdated.toLocaleTimeString(locale === 'en' ? 'en-US' : 'th-TH', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
          })}
        </span>
      </footer>
    </section>
  );
}
