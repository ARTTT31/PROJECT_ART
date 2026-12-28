'use client';

import Image from 'next/image';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { StandingsData } from './types';

export function StandingsTable({
  standingsData,
  loading,
}: {
  standingsData: StandingsData | null;
  loading: boolean;
}) {
  const { tr } = useI18n();

  return (
    <div className="mt-2.5 flex-1 overflow-hidden flex flex-col">
      {loading && !standingsData ? (
        <div className="space-y-2 py-4" role="status" aria-label={tr('กำลังโหลดตารางคะแนน', 'Loading standings')}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-8 animate-pulse rounded-apple-md bg-[var(--surface-grouped)]"
            />
          ))}
        </div>
      ) : !standingsData?.standings?.length ? (
        <p className="mt-8 text-center text-sm text-[var(--ink-secondary)]">
          {tr('ไม่พบข้อมูลตารางคะแนน', 'No standings data')}
        </p>
      ) : (
        <div className="flex flex-col h-full">
          <div className="max-h-80 overflow-y-auto pr-0.5">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-[11px] font-bold text-[var(--ink-tertiary)] uppercase tracking-wider">
                  <th className="py-1.5 pl-1 w-6 text-center">#</th>
                  <th className="py-1.5 pl-2">{tr('ทีม', 'Team')}</th>
                  <th className="py-1.5 px-1 text-center w-8">{tr('แข่ง', 'MP')}</th>
                  <th className="py-1.5 px-1 text-center w-8">{tr('ชนะ', 'W')}</th>
                  <th className="py-1.5 px-1 text-center w-8">{tr('เสมอ', 'D')}</th>
                  <th className="py-1.5 px-1 text-center w-8">{tr('แพ้', 'L')}</th>
                  <th className="py-1.5 px-1 text-center w-9">+/-</th>
                  <th className="py-1.5 pr-2 text-right w-10 font-extrabold text-[var(--ink)]">
                    {tr('แต้ม', 'Pts')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline-soft)]">
                {standingsData.standings.map((team) => {
                  const isTop4 = team.rank <= 4;
                  const isEuropa = team.rank === 5;
                  const isRelegation = team.rank >= 18;

                  return (
                    <tr
                      key={team.team.id}
                      className="hover:bg-[var(--surface-grouped)] transition-colors"
                    >
                      <td className="py-1.5 pl-1 text-center font-bold">
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] ${
                            isTop4
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-extrabold'
                              : isEuropa
                                ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)] font-bold'
                                : isRelegation
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)] font-bold'
                                  : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {team.rank}
                        </span>
                      </td>
                      <td className="py-1.5 pl-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {team.team.logo && (
                            <Image
                              src={team.team.logo}
                              alt=""
                              width={18}
                              height={18}
                              unoptimized
                              className="h-4 w-4 shrink-0 object-contain"
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-semibold text-[var(--ink)] truncate max-w-[110px] sm:max-w-[140px]">
                            {team.team.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-[var(--ink-secondary)]">
                        {team.played}
                      </td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-[var(--ink-secondary)]">
                        {team.won}
                      </td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-[var(--ink-secondary)]">
                        {team.drawn}
                      </td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-[var(--ink-secondary)]">
                        {team.lost}
                      </td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-[var(--ink-secondary)] font-medium">
                        {team.goal_diff}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums font-extrabold text-[var(--ink)]">
                        {team.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-2 pt-2 border-t border-[var(--hairline-soft)] flex items-center justify-between text-[11px] text-[var(--ink-tertiary)]">
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> 1-4 UCL
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" /> 5 UEL
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" /> {tr('18-20 ตกชั้น', '18-20 Relegation')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
