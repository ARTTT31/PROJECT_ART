'use client';

import { Clock, Droplets, Wind } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { getWeatherMeta, type AirQualityData, type WeatherData } from '../weatherModel';

export function WeatherMetrics({
  weather,
  airQuality,
  weatherLabel,
  pm25Meta,
  unit,
  width,
  displayTemp,
}: {
  weather: WeatherData;
  airQuality: AirQualityData;
  weatherLabel: string;
  pm25Meta: ReturnType<typeof import('../weatherModel').getPM25Meta>;
  unit: 'C' | 'F';
  width: number;
  displayTemp: (celsius: number) => number;
}) {
  const { tr } = useI18n();
  const ShieldIcon = pm25Meta.icon;

  return (
    <>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col justify-between rounded-apple-lg bg-[var(--surface-grouped)] p-4 ring-1 ring-[var(--hairline)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-extrabold tracking-tight tabular-nums text-[var(--ink)]">
                  {displayTemp(weather.currentTemp)}°
                </span>
                <span className="text-xs font-bold text-[var(--ink-tertiary)]">{unit}</span>
              </div>
              <div className="mt-0.5 text-[13px] font-semibold text-[var(--ink)]">{weatherLabel}</div>
            </div>

            <div className="text-right">
              <span className="inline-block rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)] ring-1 ring-[var(--hairline)]">
                {displayTemp(weather.tempMax)}° / {displayTemp(weather.tempMin)}°
              </span>
              <div className="mt-1 text-[11px] font-medium tabular-nums text-[var(--ink-tertiary)]">
                {tr('รู้สึกเหมือน {temp}°{unit}', 'Feels like {temp}°{unit}', {
                  temp: displayTemp(weather.apparentTemp),
                  unit,
                })}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--hairline-soft)] pt-2 text-[11px] font-medium text-[var(--ink-muted)]">
            <div className="flex items-center gap-1">
              <Droplets size={12} className="text-[var(--accent-text)]" />
              <span>{tr('ความชื้น {value}%', 'Humidity {value}%', { value: weather.humidity })}</span>
            </div>
            {weather.rainProb > 0 ? (
              <span className="text-[var(--accent-text)] font-semibold">
                {tr('โอกาสฝน {value}%', 'Rain chance {value}%', { value: weather.rainProb })}
              </span>
            ) : (
              <div className="flex items-center gap-1 text-[var(--ink-tertiary)]">
                <Wind size={12} />
                <span>{tr('ลม {value} km/h', 'Wind {value} km/h', { value: weather.windSpeed })}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-apple-lg bg-[var(--surface-grouped)] p-4 ring-1 ring-[var(--hairline)]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-3xl font-extrabold tracking-tight text-[var(--ink)]">
                  {airQuality.pm25}
                </span>
                <span className="text-[11px] font-bold text-[var(--ink-tertiary)]">µg/m³</span>
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-[var(--ink-tertiary)] leading-tight">
                {tr('ดัชนีฝุ่น PM 2.5 (US AQI: {aqi})', 'PM 2.5 index (US AQI: {aqi})', {
                  aqi: airQuality.usAqi,
                })}
              </div>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 whitespace-nowrap shrink-0 ${pm25Meta.badgeClass}`}
            >
              <span className={`h-2 w-2 rounded-full shrink-0 ${pm25Meta.dotClass}`} />
              <span>{pm25Meta.level}</span>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-1.5 border-t border-[var(--hairline-soft)] pt-2 text-[11px] font-medium text-[var(--ink-muted)]">
            <ShieldIcon size={14} className="shrink-0 text-[var(--ink-tertiary)]" />
            <span className="truncate" title={pm25Meta.healthTip}>
              {pm25Meta.healthTip}
            </span>
          </div>
        </div>
      </div>

      {weather.hourlyForecast && (
        <div className="mt-3.5 rounded-apple-lg bg-[var(--surface-grouped)] p-3.5 ring-1 ring-[var(--hairline)]">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-tertiary)]">
              <Clock size={12} />
              <span>{tr('พยากรณ์รายชั่วโมง (เวลาล่วงหน้า)', 'Hourly forecast (upcoming)')}</span>
            </span>
            <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              {tr('อุณหภูมิ / สภาพอากาศ', 'Temperature / conditions')}
            </span>
          </div>

          <div
            className={`grid gap-1 sm:gap-2 ${width >= 3 ? 'grid-cols-6' : width >= 2 ? 'grid-cols-5' : 'grid-cols-4 sm:grid-cols-5'}`}
          >
            {weather.hourlyForecast.slice(0, width >= 3 ? 6 : 5).map((item, index) => {
              const hourMeta = getWeatherMeta(item.weatherCode);
              const HourIcon = hourMeta.icon;
              return (
                <div
                  key={item.rawTime}
                  className={`flex flex-col items-center justify-center rounded-apple-widget p-2 text-center transition-all duration-150 ${
                    item.isCurrent
                      ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]'
                      : 'bg-[var(--surface)] ring-1 ring-[var(--hairline)] hover:bg-[var(--surface-grouped)]'
                  } ${width < 2 && index === 4 ? 'hidden sm:flex' : ''}`}
                >
                  <span
                    className={`text-xs font-bold ${
                      item.isCurrent ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {item.time}
                  </span>
                  <HourIcon size={18} className={`my-1.5 ${hourMeta.colorClass}`} />
                  <span className="text-xs font-extrabold text-[var(--ink)]">
                    {displayTemp(item.temp)}°
                  </span>
                  {item.rainProb > 0 ? (
                    <span className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--accent-text)]">
                      <Droplets size={12} aria-hidden="true" />
                      {item.rainProb}%
                    </span>
                  ) : (
                    <span className="mt-0.5 text-[11px] font-medium text-[var(--ink-tertiary)]">-</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
