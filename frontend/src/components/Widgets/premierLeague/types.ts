export interface FootballTeam {
  id: string;
  name: string;
  full_name: string;
  abbreviation: string;
  logo: string | null;
  score: number | null;
  winner: boolean;
}

export interface MatchGoal {
  clock: string;
  team_id: string;
  player: string;
  type: 'goal' | 'penalty' | 'own_goal' | string;
}

export interface MatchCard {
  clock: string;
  team_id: string;
  player: string;
  type: 'red' | 'yellow' | string;
}

export interface FootballMatch {
  id: string;
  kickoff: string | null;
  status: string;
  detail: string;
  clock: string;
  state: 'pre' | 'in' | 'post' | string;
  completed: boolean;
  home: FootballTeam;
  away: FootballTeam;
  venue: string;
  broadcast: string;
  goals?: MatchGoal[];
  cards?: MatchCard[];
  headline?: string | null;
  attendance?: number | null;
}

export interface FootballData {
  success: boolean;
  league: string;
  date: string | null;
  events: FootballMatch[];
  is_live?: boolean;
  fetched_at: string | null;
  is_stale?: boolean;
  source?: string;
}

export interface StandingTeam {
  rank: number;
  team: {
    id: string;
    name: string;
    full_name: string;
    abbreviation: string;
    logo: string | null;
  };
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goal_diff: string;
  points: number;
}

export interface StandingsData {
  success: boolean;
  league: string;
  season: number;
  standings: StandingTeam[];
  fetched_at: string | null;
  is_stale?: boolean;
}

export const CACHE_PREFIX = 'artPremierLeagueCacheV2';
export const CACHE_TTL_MS = 10 * 60_000;
export const LIVE_REFRESH_MS = 60_000;
export const IDLE_REFRESH_MS = 5 * 60_000;
export const STANDINGS_CACHE_KEY = `${CACHE_PREFIX}:standings`;
export const STANDINGS_CACHE_TTL_MS = 30 * 60_000;

export function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIso(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

export function formatDay(iso: string | null, locale: 'th' | 'en' = 'th'): string {
  if (!iso) return '';
  const date = iso.length === 10 ? parseIso(iso) : new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'th-TH', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatTime(iso: string | null, locale: 'th' | 'en' = 'th'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(locale === 'en' ? 'en-US' : 'th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function loadCache<T>(key: string): { savedAt: number; data: T } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: T };
    return parsed?.savedAt && parsed?.data ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCache<T>(key: string, data: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    /* private mode */
  }
}

export function newestEventDate(data: FootballData | null): string | null {
  if (!data?.events?.length) return null;
  const liveMatch = data.events.find((event) => event.state === 'in' && event.kickoff);
  if (liveMatch?.kickoff) return isoDate(new Date(liveMatch.kickoff));

  const finished = data.events
    .filter((event) => event.state === 'post' && event.kickoff)
    .sort((a, b) => new Date(b.kickoff!).getTime() - new Date(a.kickoff!).getTime());
  if (finished[0]?.kickoff) return isoDate(new Date(finished[0].kickoff));

  const upcoming = data.events
    .filter((event) => event.kickoff)
    .sort((a, b) => new Date(a.kickoff!).getTime() - new Date(b.kickoff!).getTime());
  if (upcoming[0]?.kickoff) return isoDate(new Date(upcoming[0].kickoff));

  return null;
}
