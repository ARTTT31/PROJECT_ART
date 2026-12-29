'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, LocateFixed, MapPin, Navigation } from 'lucide-react';
import { SearchField } from '@/components/ui/SearchField';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { hapticTap } from '@/utils/haptics';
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
  const { t, tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  const filteredCities = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CITY_PRESETS;
    return CITY_PRESETS.filter(
      (c) =>
        cityName(c).toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q),
    );
  }, [query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative mt-0.5" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => {
          hapticTap();
          setOpen((v) => !v);
        }}
        className="group flex items-center gap-1 text-[12px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors active:scale-[0.97]"
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        {selectedCity.isGps ? (
          <Navigation size={11} className="text-[var(--accent-text)] fill-[var(--accent)] shrink-0" aria-hidden="true" />
        ) : (
          <MapPin
            size={11}
            className="text-[var(--ink-tertiary)] group-hover:text-[var(--ink)] shrink-0"
            aria-hidden="true"
          />
        )}
        <span className="truncate max-w-[140px] sm:max-w-[200px]">{cityName(selectedCity)}</span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`text-[var(--ink-tertiary)] transition-transform duration-200 ${
            open ? 'rotate-180 text-[var(--ink)]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('weather.selectCity')}
          className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-apple-lg liquid-glass-popover p-2 animate-in fade-in zoom-in-95 duration-150"
        >
          <SearchField
            value={query}
            onChange={setQuery}
            size="sm"
            autoFocus
            placeholder={t('weather.searchCityPlaceholder')}
            ariaLabel={t('weather.searchCity')}
            className="mb-1.5"
          />

          <div className="border-b border-[var(--hairline)] pb-1 mb-1">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setOpen(false);
                onDetectLocation();
              }}
              disabled={isLocating}
              className="flex w-full items-center gap-2 rounded-apple-md px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors active:scale-[0.98] disabled:opacity-50"
            >
              <LocateFixed size={13} aria-hidden="true" className={isLocating ? 'animate-spin' : ''} />
              <span>
                {isLocating
                  ? tr('กำลังค้นหาพิกัด...', 'Locating…')
                  : tr('ใช้ตำแหน่งเครื่องปัจจุบัน (GPS)', 'Use current device location (GPS)')}
              </span>
            </button>
          </div>

          <div className="px-2 py-1 text-[11px] font-semibold text-[var(--ink-tertiary)]">
            {tr('จังหวัดยอดนิยม', 'Popular cities')}
          </div>

          <div role="listbox" className="max-h-48 overflow-y-auto space-y-0.5">
            {filteredCities.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-[11.5px] text-[var(--ink-tertiary)]">
                {t('weather.cityNotFound')}
              </p>
            ) : (
              filteredCities.map((c) => {
                const selected = selectedCity.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      hapticTap();
                      setOpen(false);
                      onSelectCity(c);
                    }}
                    className={`flex w-full items-center justify-between rounded-apple-md px-2.5 py-1.5 text-left text-xs font-semibold transition-colors active:scale-[0.98] ${
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-chip)]'
                    }`}
                  >
                    <span className="truncate">{cityName(c)}</span>
                    {selected && <Check size={13} aria-hidden="true" className="shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
