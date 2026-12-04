import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { I18nProvider } from './I18nProvider';
import { savePreferences } from '@/hooks/usePreferences';

const TH_TITLE = 'Workspace - จัดการวันทำงานของคุณให้ง่ายขึ้น';
const EN_TITLE = 'Workspace - Manage your workday with ease';

function clearLocaleCookie() {
  document.cookie = 'app_locale=; path=/; max-age=0';
}

describe('I18nProvider tab title', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocaleCookie();
    document.documentElement.lang = 'th';
    document.title = TH_TITLE;
  });

  it('leaves the server-rendered Thai title alone for Thai', () => {
    render(
      <I18nProvider>
        <span>content</span>
      </I18nProvider>,
    );

    expect(document.title).toBe(TH_TITLE);
    expect(document.documentElement.lang).toBe('th');
    expect(document.cookie).toContain('app_locale=th');
  });

  it('switches to the English tagline and records the choice in the cookie', async () => {
    render(
      <I18nProvider>
        <span>content</span>
      </I18nProvider>,
    );

    act(() => void savePreferences({ locale: 'en' }));

    await waitFor(() => expect(document.title).toBe(EN_TITLE));
    expect(document.documentElement.lang).toBe('en');
    // The server reads this on the next request; localStorage is invisible to it.
    expect(document.cookie).toContain('app_locale=en');
  });

  it('leaves a tagline the workspace chose exactly as typed', async () => {
    document.title = 'Workspace - ART Studio';

    render(
      <I18nProvider>
        <span>content</span>
      </I18nProvider>,
    );
    act(() => void savePreferences({ locale: 'en' }));

    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(document.title).toBe('Workspace - ART Studio');
  });
});
