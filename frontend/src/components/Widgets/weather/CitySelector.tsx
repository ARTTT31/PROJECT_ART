'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LocateFixed, MapPin, Navigation } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { CITY_PRESETS, cityName, type CityLocation } from '../weatherModel';

export function CitySelector({
  selectedCity,
  isLocating,
  onDetectLocation,
  onSelectCity,
}: {
  selectedCity: CityLocation;
  isLocating: boolean;
  onDetectLocation: () => void;
  onSelectCity: (city: CityLocation) => void;
}) {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative mt-0.5" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="group flex items-center gap-1 text-[12px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        {selectedCity.isGps ? (
          <Navigation size={11} className="text-[var(--accent-text)] fill-[var(--accent)] shrink-0" />
        ) : (
          <MapPin
            size={11}
            className="text-[var(--ink-tertiary)] group-hover:text-[var(--ink)] shrink-0"
          />
        )}
        <span className="truncate max-w-[140px] sm:max-w-[200px]">{cityName(selectedCity)}</span>
        <ChevronDown
          size={12}
          className={`text-[var(--ink-tertiary)] transition-transform duration-200 ${
            open ? 'rotate-180 text-[var(--ink)]' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-30 mt-1.5 w-60 rounded-apple-lg border border-[var(--hairline)] bg-[var(--glass-95)] backdrop-blur-2xl p-1.5 shadow-[0_16px_36px_rgba(0,0,0,0.12)] animate-in fade-in zoom-in-95 duration-150">
          <div className="border-b border-[var(--hairline)] pb-1 mb-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onDetectLocation();
              }}
              disabled={isLocating}
              className="flex w-full items-center gap-2 rounded-apple-md px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors disabled:opacity-50"
            >
              <LocateFixed size={13} className={isLocating ? 'animate-spin' : ''} />
              <span>
                {isLocating
                  ? tr('กำลังค้นหาพิกัด...', 'Locating…')
                  : tr('ใช้ตำแหน่งเครื่องปัจจุบัน (GPS)', 'Use current device location (GPS)')}
              </span>
            </button>
          </div>

          <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-tertiary)]">
            {tr('จังหวัดยอดนิยม', 'Popular cities')}
          </div>

          <div className="max-h-48 overflow-y-auto space-y-0.5">
            {CITY_PRESETS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelectCity(c);
                }}
                className={`flex w-full items-center justify-between rounded-apple-md px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                  selectedCity.id === c.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--ink)] hover:bg-[var(--surface-chip)]'
                }`}
              >
                <span>{cityName(c)}</span>
                {selectedCity.id === c.id && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
