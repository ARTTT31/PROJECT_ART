import { translateText } from '@/lib/i18n/translate';

/**
 * Return appropriate greeting based on the hour of the day (0-23).
 *
 * Time ranges:
 * - 05:00 - 11:59: สวัสดีตอนเช้า (Morning)
 * - 12:00 - 12:59: สวัสดีตอนเที่ยง (Noon)
 * - 13:00 - 15:59: สวัสดีตอนบ่าย (Afternoon, 1 PM - 3 PM)
 * - 16:00 - 18:59: สวัสดีตอนเย็น (Evening, 4 PM - 6 PM)
 * - 19:00 - 21:59: สวัสดีตอนค่ำ (Night, 7 PM - 9 PM)
 * - 22:00 - 04:59: ราตรีสวัสดิ์ (Late Night)
 */
export function getGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return translateText('สวัสดีตอนเช้า', 'Good morning');
  if (hour >= 12 && hour < 13) return translateText('สวัสดีตอนเที่ยง', 'Good afternoon');
  if (hour >= 13 && hour < 16) return translateText('สวัสดีตอนบ่าย', 'Good afternoon');
  if (hour >= 16 && hour < 19) return translateText('สวัสดีตอนเย็น', 'Good evening');
  if (hour >= 19 && hour < 22) return translateText('สวัสดีตอนค่ำ', 'Good evening');
  return translateText('ราตรีสวัสดิ์', 'Good night');
}
