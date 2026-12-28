'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { translateText } from '@/lib/i18n/translate';
import {
  CACHE_KEY,
  CACHE_TTL_MS,
  CITY_PRESETS,
  LOCATION_KEY,
  safeJsonParse,
  type AirQualityData,
  type CityLocation,
  type CombinedWeatherCache,
  type HourlyForecastItem,
  type WeatherData,
} from '../weatherModel';

async function resolveLocationName(lat: number, lon: number): Promise<string> {
  try {
    const res = await fetchWithAuth(
      `/api/v1/weather/reverse-geocode?latitude=${lat}&longitude=${lon}&locality_language=th`,
    );
    if (res.ok) {
      const data = await res.json();
      const locality = data.locality || '';
      const city = data.city || data.principalSubdivision || '';
      if (locality && city) return `${locality}, ${city}`;
      if (city) return city;
      if (data.countryName) return data.countryName;
    }
  } catch {}
  return `${translateText('พิกัด', 'Coordinates')} ${lat.toFixed(2)}, ${lon.toFixed(2)}`;
}

export function useWeatherData() {
  const [selectedCity, setSelectedCity] = useState<CityLocation>(CITY_PRESETS[0]);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isLocating, setIsLocating] = useState(false);
  const [unit, setUnit] = useState<'C' | 'F'>('C');

  const abortRef = useRef<AbortController | null>(null);
  const dataRef = useRef<{ weather: WeatherData | null; airQuality: AirQualityData | null }>({
    weather: null,
    airQuality: null,
  });

  const displayTemp = useCallback(
    (celsius: number) => (unit === 'C' ? celsius : Math.round((celsius * 9) / 5 + 32)),
    [unit],
  );

  const toggleUnit = useCallback(() => {
    setUnit((prev) => {
      const next = prev === 'C' ? 'F' : 'C';
      localStorage.setItem('artWeatherUnit', next);
      return next;
    });
  }, []);

  const fetchWeatherData = useCallback(async (city: CityLocation, isRefresh = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    setStaleNotice(null);

    try {
      const weatherUrl = `/api/v1/weather/forecast?latitude=${city.lat}&longitude=${city.lon}&timezone=Asia%2FBangkok&forecast_days=2`;
      const aqiUrl = `/api/v1/weather/air-quality?latitude=${city.lat}&longitude=${city.lon}&timezone=Asia%2FBangkok`;

      const [weatherRes, aqiRes] = await Promise.all([
        fetchWithAuth(weatherUrl, { signal: controller.signal }),
        fetchWithAuth(aqiUrl, { signal: controller.signal }),
      ]);

      if (controller.signal.aborted) return;

      const weatherJson = weatherRes.ok ? await weatherRes.json().catch(() => null) : null;
      const aqiJson = aqiRes.ok ? await aqiRes.json().catch(() => null) : null;

      if (!weatherJson && !aqiJson) {
        throw new Error(
          translateText(
            'ไม่สามารถดึงข้อมูลสภาพอากาศได้ในขณะนี้',
            'Could not fetch weather data right now',
          ),
        );
      }

      let mappedWeather: WeatherData | null = null;
      if (weatherJson?.current) {
        const dailyMax: number[] = weatherJson.daily?.temperature_2m_max || [];
        const dailyMin: number[] = weatherJson.daily?.temperature_2m_min || [];
        const dailyRain: number[] = weatherJson.daily?.precipitation_probability_max || [];

        const hourlyTimes: string[] = weatherJson.hourly?.time || [];
        const hourlyTemps: number[] = weatherJson.hourly?.temperature_2m || [];
        const hourlyCodes: number[] = weatherJson.hourly?.weather_code || [];
        const hourlyRains: number[] = weatherJson.hourly?.precipitation_probability || [];

        const now = new Date();
        const currentHour = now.getHours();
        const localYear = now.getFullYear();
        const localMonth = String(now.getMonth() + 1).padStart(2, '0');
        const localDay = String(now.getDate()).padStart(2, '0');
        const todayIsoDate = `${localYear}-${localMonth}-${localDay}`;

        let startIndex = hourlyTimes.findIndex((tStr) => {
          const d = new Date(tStr);
          return d.getHours() === currentHour && tStr.startsWith(todayIsoDate);
        });

        if (startIndex === -1 && hourlyTimes.length > 0) {
          const nowMs = now.getTime();
          let closestDiff = Infinity;
          hourlyTimes.forEach((tStr, idx) => {
            const diff = Math.abs(new Date(tStr).getTime() - nowMs);
            if (diff < closestDiff) {
              closestDiff = diff;
              startIndex = idx;
            }
          });
        }

        if (startIndex === -1) startIndex = 0;

        const hourlyList: HourlyForecastItem[] = [];
        for (let i = startIndex; i < Math.min(hourlyTimes.length, startIndex + 8); i++) {
          const d = new Date(hourlyTimes[i]);
          const isNow = i === startIndex;
          hourlyList.push({
            time: isNow
              ? translateText('ตอนนี้', 'Now')
              : `${String(d.getHours()).padStart(2, '0')}:00`,
            rawTime: hourlyTimes[i],
            weatherCode: hourlyCodes[i] ?? 0,
            temp: Math.round(hourlyTemps[i] ?? 0),
            rainProb: hourlyRains[i] ?? 0,
            isCurrent: isNow,
          });
        }

        mappedWeather = {
          currentTemp: Math.round(weatherJson.current?.temperature_2m ?? 0),
          apparentTemp: Math.round(weatherJson.current?.apparent_temperature ?? 0),
          humidity: Math.round(weatherJson.current?.relative_humidity_2m ?? 0),
          windSpeed: Math.round(weatherJson.current?.wind_speed_10m ?? 0),
          weatherCode: weatherJson.current?.weather_code ?? 0,
          tempMax: Math.round(dailyMax[0] ?? 0),
          tempMin: Math.round(dailyMin[0] ?? 0),
          rainProb: Math.round(dailyRain[0] ?? 0),
          hourlyForecast: hourlyList,
        };
      }

      let mappedAqi: AirQualityData | null = null;
      if (aqiJson?.current) {
        mappedAqi = {
          pm25: Math.round((aqiJson.current.pm2_5 ?? 0) * 10) / 10,
          pm10: Math.round((aqiJson.current.pm10 ?? 0) * 10) / 10,
          usAqi: Math.round(aqiJson.current.us_aqi ?? 0),
        };
      }

      const nextWeather = mappedWeather ?? dataRef.current.weather;
      const nextAirQuality = mappedAqi ?? dataRef.current.airQuality;

      if (!nextWeather || !nextAirQuality) {
        throw new Error(
          translateText(
            'ไม่สามารถดึงข้อมูลสภาพอากาศได้ในขณะนี้',
            'Could not fetch weather data right now',
          ),
        );
      }

      setWeather(nextWeather);
      setAirQuality(nextAirQuality);
      setLastUpdated(new Date());
      dataRef.current = { weather: nextWeather, airQuality: nextAirQuality };

      if (!weatherRes.ok || !aqiRes.ok) {
        console.warn('Weather refresh returned partial data:', {
          forecast: weatherRes.status,
          airQuality: aqiRes.status,
        });
        setStaleNotice(
          translateText(
            'ผู้ให้บริการข้อมูลตอบกลับไม่ครบ — แสดงข้อมูลล่าสุดที่มีอยู่',
            'The data provider returned an incomplete response — showing the latest data',
          ),
        );
      } else if (typeof window !== 'undefined') {
        const cacheData: CombinedWeatherCache = {
          savedAt: Date.now(),
          cityId: city.id,
          cityName: city.name,
          lat: city.lat,
          lon: city.lon,
          weather: nextWeather,
          airQuality: nextAirQuality,
        };
        localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
      }
    } catch (err: any) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      console.error('Weather fetch error:', err);
      if (dataRef.current.weather && dataRef.current.airQuality) {
        setStaleNotice(
          translateText(
            'อัปเดตล่าสุดไม่สำเร็จ — กำลังแสดงข้อมูลเดิม',
            'The last update failed — showing the previous data',
          ),
        );
      } else {
        setError(
          translateText(
            'เกิดข้อผิดพลาดในการโหลดข้อมูลสภาพอากาศ',
            'Something went wrong while loading the weather data',
          ),
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const detectLocation = useCallback(async () => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setError(
        translateText(
          'เบราว์เซอร์ไม่รองรับการระบุพิกัดตำแหน่ง',
          'This browser does not support location detection',
        ),
      );
      return;
    }

    setIsLocating(true);
    setError(null);

    const requestPosition = (options: PositionOptions) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, options);
      });

    try {
      let pos: GeolocationPosition;
      try {
        pos = await requestPosition({
          timeout: 6000,
          enableHighAccuracy: true,
          maximumAge: 300_000,
        });
      } catch (firstErr) {
        const code = (firstErr as GeolocationPositionError | undefined)?.code;
        if (code === 1) throw firstErr;
        pos = await requestPosition({
          timeout: 10000,
          enableHighAccuracy: false,
          maximumAge: 300_000,
        });
      }

      const { latitude, longitude } = pos.coords;
      try {
        const resolvedName = await resolveLocationName(latitude, longitude);
        const gpsCity: CityLocation = {
          id: 'gps',
          name: resolvedName,
          lat: latitude,
          lon: longitude,
          isGps: true,
        };
        setSelectedCity(gpsCity);
        localStorage.setItem(LOCATION_KEY, JSON.stringify(gpsCity));
        fetchWeatherData(gpsCity);
      } catch {
        const fallbackCity: CityLocation = {
          id: 'gps',
          name: `${translateText('ตำแหน่งปัจจุบัน', 'Current location')} (${latitude.toFixed(2)}, ${longitude.toFixed(2)})`,
          lat: latitude,
          lon: longitude,
          isGps: true,
        };
        setSelectedCity(fallbackCity);
        localStorage.setItem(LOCATION_KEY, JSON.stringify(fallbackCity));
        fetchWeatherData(fallbackCity);
      }
    } catch (geoErr) {
      const code = (geoErr as GeolocationPositionError | undefined)?.code;
      setError(
        code === 1
          ? translateText(
              'ไม่ได้รับอนุญาตให้เข้าถึงตำแหน่ง กรุณาเปิดสิทธิ์ตำแหน่งในเบราว์เซอร์',
              'Location permission denied — please allow location access in your browser',
            )
          : translateText(
              'ไม่สามารถระบุตำแหน่ง GPS ได้ในขณะนี้',
              'Could not detect your location right now',
            ),
      );
      fetchWeatherData(selectedCity);
    } finally {
      setIsLocating(false);
    }
  }, [fetchWeatherData, selectedCity]);

  const selectCity = useCallback(
    (city: CityLocation) => {
      setSelectedCity(city);
      if (typeof window !== 'undefined') {
        localStorage.setItem(LOCATION_KEY, JSON.stringify(city));
      }
      fetchWeatherData(city);
    },
    [fetchWeatherData],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const cachedLoc = safeJsonParse<CityLocation>(localStorage.getItem(LOCATION_KEY));
    const cachedData = safeJsonParse<CombinedWeatherCache>(localStorage.getItem(CACHE_KEY));
    const savedUnit = localStorage.getItem('artWeatherUnit');
    if (savedUnit === 'F' || savedUnit === 'C') setUnit(savedUnit);

    let initialCity = CITY_PRESETS[0];

    const detectIfAlreadyAllowed = async () => {
      try {
        const permissions = navigator.permissions;
        if (!permissions?.query) {
          fetchWeatherData(initialCity);
          return;
        }
        const permission = await permissions.query({ name: 'geolocation' });
        if (permission.state === 'granted') {
          detectLocation();
        } else {
          fetchWeatherData(initialCity);
        }
      } catch {
        fetchWeatherData(initialCity);
      }
    };

    if (cachedLoc) {
      initialCity = cachedLoc;
      setSelectedCity(cachedLoc);
    }

    if (cachedData && cachedData.cityId === initialCity.id) {
      const isFresh = Date.now() - cachedData.savedAt < CACHE_TTL_MS;
      setWeather(cachedData.weather);
      setAirQuality(cachedData.airQuality);
      dataRef.current = { weather: cachedData.weather, airQuality: cachedData.airQuality };
      setLastUpdated(new Date(cachedData.savedAt));
      setLoading(false);

      if (initialCity.isGps) {
        void detectIfAlreadyAllowed();
      } else if (!isFresh) {
        fetchWeatherData(initialCity, true);
      }
    } else if (!cachedLoc || initialCity.isGps) {
      void detectIfAlreadyAllowed();
    } else {
      fetchWeatherData(initialCity);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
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
  };
}
