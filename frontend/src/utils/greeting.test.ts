import { describe, it, expect } from 'vitest';
import { getGreetingPair } from './greeting';

describe('getGreetingPair', () => {
  const makeDate = (hour: number, minute: number = 0) => {
    return new Date(2026, 9, 9, hour, minute);
  };

  it('returns "สวัสดีตอนเช้า" from 05:00 to 11:59', () => {
    expect(getGreetingPair(makeDate(5, 0))).toEqual({ th: 'สวัสดีตอนเช้า', en: 'Good morning' });
    expect(getGreetingPair(makeDate(8, 30)).th).toBe('สวัสดีตอนเช้า');
    expect(getGreetingPair(makeDate(11, 59)).th).toBe('สวัสดีตอนเช้า');
  });

  it('returns "สวัสดีตอนเที่ยง" from 12:00 to 12:59', () => {
    expect(getGreetingPair(makeDate(12, 0))).toEqual({ th: 'สวัสดีตอนเที่ยง', en: 'Good afternoon' });
    expect(getGreetingPair(makeDate(12, 30)).th).toBe('สวัสดีตอนเที่ยง');
    expect(getGreetingPair(makeDate(12, 59)).th).toBe('สวัสดีตอนเที่ยง');
  });

  it('returns "สวัสดีตอนบ่าย" from 13:00 to 15:59', () => {
    expect(getGreetingPair(makeDate(13, 0))).toEqual({ th: 'สวัสดีตอนบ่าย', en: 'Good afternoon' });
    expect(getGreetingPair(makeDate(14, 0)).th).toBe('สวัสดีตอนบ่าย');
    expect(getGreetingPair(makeDate(15, 59)).th).toBe('สวัสดีตอนบ่าย');
  });

  it('returns "สวัสดีตอนเย็น" from 16:00 to 18:59 (4 โมงเย็นถึง 6 โมงเย็น)', () => {
    expect(getGreetingPair(makeDate(16, 0))).toEqual({ th: 'สวัสดีตอนเย็น', en: 'Good evening' });
    expect(getGreetingPair(makeDate(16, 30)).th).toBe('สวัสดีตอนเย็น');
    expect(getGreetingPair(makeDate(17, 0)).th).toBe('สวัสดีตอนเย็น');
    expect(getGreetingPair(makeDate(18, 59)).th).toBe('สวัสดีตอนเย็น');
  });

  it('returns "สวัสดีตอนค่ำ" from 19:00 to 21:59', () => {
    expect(getGreetingPair(makeDate(19, 0))).toEqual({ th: 'สวัสดีตอนค่ำ', en: 'Good evening' });
    expect(getGreetingPair(makeDate(20, 30)).th).toBe('สวัสดีตอนค่ำ');
    expect(getGreetingPair(makeDate(21, 59)).th).toBe('สวัสดีตอนค่ำ');
  });

  it('returns "ราตรีสวัสดิ์" from 22:00 to 04:59', () => {
    expect(getGreetingPair(makeDate(22, 0))).toEqual({ th: 'ราตรีสวัสดิ์', en: 'Good night' });
    expect(getGreetingPair(makeDate(23, 59)).th).toBe('ราตรีสวัสดิ์');
    expect(getGreetingPair(makeDate(0, 0)).th).toBe('ราตรีสวัสดิ์');
    expect(getGreetingPair(makeDate(3, 15)).th).toBe('ราตรีสวัสดิ์');
    expect(getGreetingPair(makeDate(4, 59)).th).toBe('ราตรีสวัสดิ์');
  });
});
