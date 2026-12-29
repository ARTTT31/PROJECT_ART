'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ChevronDown, ChevronUp, CircleDot, MapPin, Users } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { formatDay, formatTime, type FootballMatch, type FootballTeam } from './types';

export function MatchGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-tertiary)]">
        {label}
      </p>
      <ul className="space-y-1.5">{children}</ul>
    </div>
  );
}

export function MatchRow({ match, live = false }: { match: FootballMatch; live?: boolean }) {
  const { locale, tr } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const hasScore = match.home.score !== null && match.away.score !== null;
  const hasGoals = Boolean(match.goals && match.goals.length > 0);
  const hasCards = Boolean(match.cards && match.cards.length > 0);
  const hasDetails = hasGoals || hasCards || match.headline || match.venue || match.attendance;

  return (
    <li
      className={`rounded-apple-widget border transition-colors ${
        live
          ? 'border-[var(--danger-soft)] bg-[var(--danger-soft)]'
          : 'border-[var(--hairline-soft)] bg-[var(--surface-grouped)]'
      }`}
    >
      <div
        role={hasDetails ? 'button' : undefined}
        tabIndex={hasDetails ? 0 : undefined}
        onClick={() => hasDetails && setExpanded(!expanded)}
        onKeyDown={(e) => {
          if (hasDetails && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setExpanded(!expanded);
          }
        }}
        className={`px-2.5 py-2 ${hasDetails ? 'cursor-pointer select-none' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <TeamLine team={match.home} opponent={match.away} />
            <TeamLine team={match.away} opponent={match.home} />
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <div className="space-y-1 text-right tabular-nums">
              {hasScore ? (
                <>
                  <ScoreLine team={match.home} opponent={match.away} />
                  <ScoreLine team={match.away} opponent={match.home} />
                </>
              ) : (
                <span className="text-[12px] font-bold text-[var(--ink)]">
                  {formatTime(match.kickoff, locale) || '—'}
                </span>
              )}
            </div>
            {hasDetails && (
              <span className="text-[var(--ink-tertiary)] hover:text-[var(--ink)] transition-colors">
                {expanded ? (
                  <ChevronUp size={14} aria-hidden="true" />
                ) : (
                  <ChevronDown size={14} aria-hidden="true" />
                )}
              </span>
            )}
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-tertiary)]">
          {live ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--danger)] px-1.5 py-0.5 font-bold text-white">
              <span className="h-1 w-1 animate-pulse rounded-full bg-white" aria-hidden="true" />
              LIVE {match.clock || ''}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-[var(--surface-chip)] px-1.5 py-0.5 font-bold text-[var(--ink-secondary)]">
              {match.state === 'pre'
                ? formatDay(match.kickoff, locale)
                : match.kickoff
                  ? `${formatDay(match.kickoff, locale)} · ${match.detail || 'FT'}`
                  : match.detail || 'FT'}
            </span>
          )}
          {match.venue && <span className="truncate">{match.venue}</span>}
          {match.broadcast && (
            <span className="ml-auto shrink-0 truncate text-[var(--ink-muted)]">
              {match.broadcast}
            </span>
          )}
        </div>
      </div>

      {/* Expandable Match Details */}
      {expanded && hasDetails && (
        <div className="border-t border-[var(--hairline-soft)] px-3 py-2.5 bg-[var(--surface)] rounded-b-apple-widget space-y-2 text-xs">
          {hasGoals && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold text-[var(--ink-tertiary)] uppercase tracking-wider">
                {tr('ผู้ทำประตู', 'Goalscorers')}
              </p>
              <div className="space-y-0.5">
                {match.goals?.map((g, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 text-[11px] text-[var(--ink)]">
                    <CircleDot size={12} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    <span className="font-semibold">{g.player}</span>
                    <span className="text-[var(--ink-muted)]">
                      {g.clock}
                      {g.type === 'penalty'
                        ? tr(' (จุดโทษ)', ' (Pen)')
                        : g.type === 'own_goal'
                          ? ' (OG)'
                          : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasCards && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold text-[var(--ink-tertiary)] uppercase tracking-wider">
                {tr('ใบเตือน / ใบแดง', 'Cards')}
              </p>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {match.cards?.map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium bg-[var(--surface-chip)]"
                  >
                    <span>{c.type === 'red' ? '🟥' : '🟨'}</span>
                    <span className="font-semibold text-[var(--ink)]">{c.player}</span>
                    <span className="text-[var(--ink-muted)]">{c.clock}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {match.headline && (
            <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)] italic pt-1 border-t border-[var(--hairline-soft)]">
              &ldquo;{match.headline.trim()}&rdquo;
            </p>
          )}

          {(match.venue || match.attendance) && (
            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--ink-tertiary)] border-t border-[var(--hairline-soft)]">
              {match.venue && (
                <span className="flex items-center gap-1">
                  <MapPin size={11} aria-hidden="true" />
                  <span>{match.venue}</span>
                </span>
              )}
              {typeof match.attendance === 'number' && (
                <span className="flex items-center gap-1">
                  <Users size={11} aria-hidden="true" />
                  <span>
                    {tr('ผู้ชม: {count} คน', 'Attendance: {count}', {
                      count: match.attendance.toLocaleString(locale === 'en' ? 'en-US' : 'th-TH'),
                    })}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function TeamLogo({ team }: { team: FootballTeam }) {
  if (!team.logo) {
    return (
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-chip)] text-[11px] font-bold text-[var(--ink-secondary)]"
        aria-hidden="true"
      >
        {team.name.slice(0, 1)}
      </span>
    );
  }
  return (
    <Image
      src={team.logo}
      alt=""
      width={20}
      height={20}
      unoptimized
      className="h-5 w-5 shrink-0 object-contain"
      aria-hidden="true"
    />
  );
}

function TeamLine({ team, opponent }: { team: FootballTeam; opponent: FootballTeam }) {
  const decided = opponent.score !== null && team.score !== null;
  const dimmed = decided && !team.winner;
  return (
    <p
      className={`flex min-w-0 items-center gap-1.5 text-[13px] leading-tight ${
        dimmed ? 'font-medium text-[var(--ink-secondary)]' : 'font-semibold text-[var(--ink)]'
      }`}
    >
      <TeamLogo team={team} />
      <span className="truncate">{team.name}</span>
    </p>
  );
}

function ScoreLine({ team, opponent }: { team: FootballTeam; opponent: FootballTeam }) {
  const decided = opponent.score !== null && team.score !== null;
  const dimmed = decided && !team.winner;
  return (
    <p
      className={`text-[15px] font-extrabold leading-tight ${
        dimmed ? 'text-[var(--ink-muted)]' : 'text-[var(--ink)]'
      }`}
    >
      {team.score ?? '—'}
    </p>
  );
}
