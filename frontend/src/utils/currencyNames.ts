/**
 * English names for the currencies the market API returns.
 *
 * The API answers with the Thai display name, which is correct for a Thai
 * screen and wrong for an English one. The code is the stable key, so
 * it decides the English name; anything not listed keeps the API's own name
 * instead of disappearing.
 */

const CURRENCY_NAME_EN: Record<string, string> = {
  THB: 'Thai baht',
  USD: 'US dollar',
  EUR: 'Euro',
  GBP: 'British pound',
  JPY: 'Japanese yen',
  CNY: 'Chinese yuan',
  HKD: 'Hong Kong dollar',
  SGD: 'Singapore dollar',
  KRW: 'Korean won',
  TWD: 'New Taiwan dollar',
  INR: 'Indian rupee',
  AUD: 'Australian dollar',
  NZD: 'New Zealand dollar',
  CAD: 'Canadian dollar',
  CHF: 'Swiss franc',
  SEK: 'Swedish krona',
  NOK: 'Norwegian krone',
  DKK: 'Danish krone',
  PLN: 'Polish zloty',
  CZK: 'Czech koruna',
  HUF: 'Hungarian forint',
  RUB: 'Russian ruble',
  TRY: 'Turkish lira',
  ZAR: 'South African rand',
  BRL: 'Brazilian real',
  MXN: 'Mexican peso',
  AED: 'UAE dirham',
  SAR: 'Saudi riyal',
  ILS: 'Israeli shekel',
  MYR: 'Malaysian ringgit',
  IDR: 'Indonesian rupiah',
  PHP: 'Philippine peso',
  VND: 'Vietnamese dong',
};

export function currencyName(code: string, fallback: string, locale: 'th' | 'en'): string {
  if (locale !== 'en') return fallback;
  return CURRENCY_NAME_EN[code.toUpperCase()] ?? fallback;
}
