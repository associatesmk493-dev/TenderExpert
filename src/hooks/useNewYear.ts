import { useEffect, useState } from 'react';

const FESTIVAL_API = 'https://festival-api-coral.vercel.app/api/festival';
const APP_NAME = 'tenderexpert';

// Local calendar date. toISOString() would give the UTC date, which is still "yesterday" in India until 05:30.
export function localDate(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function newYearFrom(data: unknown): string | null {
  const id = (data as { festival?: { id?: unknown } | null } | null)?.festival?.id;
  return typeof id === 'string' ? /^new-year-(\d{4})$/.exec(id)?.[1] ?? null : null;
}

/** The year to greet, or null when the navbar should look normal (no New Year, or the request failed). */
export function useNewYear() {
  const [year, setYear] = useState<string | null>(null);

  useEffect(() => {
    const preview = new URLSearchParams(window.location.search).get('festival');
    let controller: AbortController | null = null;
    let checkedDate = '';

    const check = async () => {
      const date = localDate();
      if (date === checkedDate) return;
      checkedDate = date;
      controller?.abort();
      controller = new AbortController();
      const query = new URLSearchParams({ app: APP_NAME, date });
      if (preview) query.set('festival', preview);
      try {
        const response = await fetch(`${FESTIVAL_API}?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        setYear(newYearFrom(await response.json()));
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') return;
        checkedDate = ''; // try again when the tab is next opened
        setYear(null);
      }
    };

    // The installed app can stay open for days, so re-check when it comes back into view.
    const onVisible = () => { if (!document.hidden) void check(); };
    void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      controller?.abort();
    };
  }, []);

  return year;
}
