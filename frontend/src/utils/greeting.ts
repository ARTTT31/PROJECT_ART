/**
 * Greeting for the hour of the day (0-23), as a Thai/English pair.
 *
 * A pair, not a translated string: `translateText()` reads the module-level
 * locale, which is still Thai during the first render of every screen, so a
 * component that stored its result greeted an English dashboard in Thai.
 * Callers render the pair through `tr()` and get the live language.
 *
 * Time ranges:
 * - 05:00 - 11:59: สวัสดีตอนเช้า (Morning)
 * - 12:00 - 12:59: สวัสดีตอนเที่ยง (Noon)
 * - 13:00 - 15:59: สวัสดีตอนบ่าย (Afternoon, 1 PM - 3 PM)
 * - 16:00 - 18:59: สวัสดีตอนเย็น (Evening, 4 PM - 6 PM)
 * - 19:00 - 21:59: สวัสดีตอนค่ำ (Night, 7 PM - 9 PM)
 * - 22:00 - 04:59: ราตรีสวัสดิ์ (Late Night)
 */
export interface GreetingPair {
  th: string;
  en: string;
}

export function getGreetingPair(date: Date = new Date()): GreetingPair {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return { th: 'สวัสดีตอนเช้า', en: 'Good morning' };
  if (hour >= 12 && hour < 13) return { th: 'สวัสดีตอนเที่ยง', en: 'Good afternoon' };
  if (hour >= 13 && hour < 16) return { th: 'สวัสดีตอนบ่าย', en: 'Good afternoon' };
  if (hour >= 16 && hour < 19) return { th: 'สวัสดีตอนเย็น', en: 'Good evening' };
  if (hour >= 19 && hour < 22) return { th: 'สวัสดีตอนค่ำ', en: 'Good evening' };
  return { th: 'ราตรีสวัสดิ์', en: 'Good night' };
}


