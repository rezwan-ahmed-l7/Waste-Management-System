import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { subscribePublicLeaderboard } from '../services/firestore/operationsService';
import { subscribeTeams } from '../services/firestore/teamsService';
import { PublicLeaderboardEntry, Team } from '../types/models';
import { cleanDisplayText } from '../utils/display';
import { compareLeaderboardEntries, compareTeams } from '../utils/workflow';
import { EmptyState } from '../components/common/DataStates';
import { SearchableOption, SearchableSelect } from '../components/common/SearchableSelect';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface LeaderboardPageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

const LB_PAGE_SIZE = 15;

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const { universities } = useAuth();
  const { t } = useThemeLanguage();
  const [leaderboard, setLeaderboard] = useState<PublicLeaderboardEntry[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);

  const [lbTab, setLbTab] = useState<'participants' | 'teams'>('participants');
  const [lbFilterUni, setLbFilterUni] = useState<string>('all');
  const [lbFilterDept, setLbFilterDept] = useState<string>('all');
  const [lbFilterTeam, setLbFilterTeam] = useState<string>('all');
  const [lbSearch, setLbSearch] = useState('');
  const [lbPage, setLbPage] = useState(1);

  useEffect(() => {
    const unsubLb = subscribePublicLeaderboard(150, setLeaderboard);
    const unsubTeams = subscribeTeams(setTeams);
    return () => {
      unsubLb();
      unsubTeams();
    };
  }, []);

  const uniOptions = useMemo<SearchableOption[]>(() => {
    return [
      { value: 'all', label: t('allUniversities'), keywords: 'all' },
      ...universities.map((u) => ({
        value: u.id,
        label: cleanDisplayText(u.short_name),
        sublabel: cleanDisplayText(u.name),
        keywords: `${u.short_name} ${u.name}`,
      })),
    ];
  }, [universities, t]);

  const deptOptions = useMemo<SearchableOption[]>(() => {
    const depts = new Set<string>();
    leaderboard.forEach((entry) => {
      if (entry.department?.trim()) depts.add(entry.department.trim());
    });
    return [
      { value: 'all', label: t('allDepartments'), keywords: 'all' },
      ...Array.from(depts)
        .sort()
        .map((d) => ({ value: d, label: d, keywords: d })),
    ];
  }, [leaderboard, t]);

  const teamOptions = useMemo<SearchableOption[]>(() => {
    return [
      { value: 'all', label: t('allTeams'), keywords: 'all' },
      ...teams.map((tm) => ({
        value: tm.id,
        label: cleanDisplayText(tm.name),
        sublabel: tm.university_id.toUpperCase(),
        keywords: `${tm.name} ${tm.university_id}`,
      })),
    ];
  }, [teams, t]);

  const rankedLeaderboard = useMemo(() => {
    return leaderboard
      .filter((entry) => entry.points > 0)
      .slice()
      .sort(compareLeaderboardEntries);
  }, [leaderboard]);

  const filteredLeaderboard = useMemo(() => {
    const q = lbSearch.trim().toLowerCase();
    return rankedLeaderboard.filter((entry) => {
      if (lbFilterUni !== 'all' && entry.university_id !== lbFilterUni) return false;
      if (lbFilterDept !== 'all' && (entry.department || '') !== lbFilterDept) return false;
      if (lbFilterTeam !== 'all' && (entry.team_id || '') !== lbFilterTeam) return false;
      if (!q) return true;
      return (
        cleanDisplayText(entry.display_name).toLowerCase().includes(q) ||
        (entry.department || '').toLowerCase().includes(q) ||
        cleanDisplayText(entry.team_name).toLowerCase().includes(q)
      );
    });
  }, [rankedLeaderboard, lbFilterUni, lbFilterDept, lbFilterTeam, lbSearch]);

  const rankedTeams = useMemo(() => {
    const q = lbSearch.trim().toLowerCase();
    return teams
      .filter((team) => {
        if (lbFilterUni !== 'all' && team.university_id !== lbFilterUni) return false;
        if (!q) return true;
        return cleanDisplayText(team.name).toLowerCase().includes(q);
      })
      .slice()
      .sort(compareTeams);
  }, [teams, lbFilterUni, lbSearch]);

  useEffect(() => {
    setLbPage(1);
  }, [lbTab, lbFilterUni, lbFilterDept, lbFilterTeam, lbSearch]);

  const totalPages = Math.max(
    1,
    Math.ceil(
      (lbTab === 'participants' ? filteredLeaderboard.length : rankedTeams.length) / LB_PAGE_SIZE
    )
  );

  const pagedParticipants = useMemo(() => {
    const start = (lbPage - 1) * LB_PAGE_SIZE;
    return filteredLeaderboard.slice(start, start + LB_PAGE_SIZE);
  }, [filteredLeaderboard, lbPage]);

  const pagedTeams = useMemo(() => {
    const start = (lbPage - 1) * LB_PAGE_SIZE;
    return rankedTeams.slice(start, start + LB_PAGE_SIZE);
  }, [rankedTeams, lbPage]);

  return (
    <PublicLayout
      activeRoute="zones"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="space-y-6">
        <div className="neo-surface rounded-3xl p-6 sm:p-8 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
              {t('verifiedRankings')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              {t('leaderboardTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('leaderboardSub')}</p>
          </div>

          <div className="flex items-center gap-1 p-1 neo-inset rounded-xl">
            <button
              type="button"
              onClick={() => setLbTab('participants')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                lbTab === 'participants'
                  ? 'bg-white dark:bg-[#17281f] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t('topParticipants', { count: filteredLeaderboard.length })}
            </button>
            <button
              type="button"
              onClick={() => setLbTab('teams')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                lbTab === 'teams'
                  ? 'bg-white dark:bg-[#17281f] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t('teamRankings', { count: rankedTeams.length })}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lbSearch}
              onChange={(e) => setLbSearch(e.target.value)}
              placeholder={
                lbTab === 'participants'
                  ? t('searchParticipantPlaceholder')
                  : t('searchTeamPlaceholder')
              }
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#101b15]"
            />
          </div>

          <div className="w-48">
            <SearchableSelect
              options={uniOptions}
              value={lbFilterUni}
              onChange={setLbFilterUni}
              ariaLabel={t('allUniversities')}
              placeholder={t('allUniversities')}
              searchPlaceholder={t('searchUniversity')}
            />
          </div>

          {lbTab === 'participants' && (
            <>
              <div className="w-44">
                <SearchableSelect
                  options={deptOptions}
                  value={lbFilterDept}
                  onChange={setLbFilterDept}
                  ariaLabel={t('allDepartments')}
                  placeholder={t('allDepartments')}
                  searchPlaceholder={t('searchDepartment')}
                />
              </div>

              <div className="w-52">
                <SearchableSelect
                  options={teamOptions}
                  value={lbFilterTeam}
                  onChange={setLbFilterTeam}
                  ariaLabel={t('allTeams')}
                  placeholder={t('allTeams')}
                  searchPlaceholder={t('searchTeam')}
                />
              </div>
            </>
          )}
        </div>

        {lbTab === 'participants' ? (
          filteredLeaderboard.length === 0 ? (
            <EmptyState
              title={t('noRankedParticipants')}
              description={t('noRankedParticipantsDesc')}
            />
          ) : (
            <div className="neo-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500 dark:text-slate-400 bg-[#f7faf7] dark:bg-[#111c16]">
                      <th className="py-3 px-4 font-medium">{t('colRank')}</th>
                      <th className="py-3 px-4 font-medium">{t('colParticipant')}</th>
                      <th className="py-3 px-4 font-medium">{t('colUniDept')}</th>
                      <th className="py-3 px-4 font-medium">{t('colTeam')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('colApprovedItems')}</th>
                      <th className="py-3 px-4 font-medium text-right">
                        {t('colApprovedWeight')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {t('colApprovedPoints')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/10 dark:divide-emerald-400/10">
                    {pagedParticipants.map((row, idx) => {
                      const globalRank = (lbPage - 1) * LB_PAGE_SIZE + idx + 1;
                      const cleanTeamName = cleanDisplayText(row.team_name);
                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-emerald-900/5 dark:hover:bg-emerald-400/5 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-500 font-semibold">
                            #{globalRank}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                            {cleanDisplayText(row.display_name)}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                            {row.university_id.toUpperCase()} · {row.department || t('generalDept')}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400 text-xs">
                            {cleanTeamName || (row.team_id ? row.team_id : t('individualLabel'))}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {row.verified_count ?? 1}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {row.verified_weight.toFixed(2)} {t('kgUnit')}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-800 dark:text-emerald-400">
                            {row.points.toLocaleString()} {t('ptsUnit')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : rankedTeams.length === 0 ? (
          <EmptyState title={t('noTeamsFound')} description={t('noTeamsFoundDesc')} />
        ) : (
          <div className="neo-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500 dark:text-slate-400 bg-[#f7faf7] dark:bg-[#111c16]">
                    <th className="py-3 px-4 font-medium">{t('colRank')}</th>
                    <th className="py-3 px-4 font-medium">{t('colTeam')}</th>
                    <th className="py-3 px-4 font-medium">{t('colUniversity')}</th>
                    <th className="py-3 px-4 font-medium text-right">{t('colMembers')}</th>
                    <th className="py-3 px-4 font-medium text-right">{t('colApprovedItems')}</th>
                    <th className="py-3 px-4 font-medium text-right">{t('colApprovedWeight')}</th>
                    <th className="py-3 px-4 font-medium text-right">{t('colTeamPoints')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/10 dark:divide-emerald-400/10">
                  {pagedTeams.map((team, idx) => {
                    const rank = (lbPage - 1) * LB_PAGE_SIZE + idx + 1;
                    return (
                      <tr
                        key={team.id}
                        className="hover:bg-emerald-900/5 dark:hover:bg-emerald-400/5 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 font-semibold">
                          #{rank}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {cleanDisplayText(team.name)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {team.university_id.toUpperCase()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {team.member_uids.length}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {team.approved_contributions_count ?? '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {team.total_verified_weight.toFixed(2)} {t('kgUnit')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-800 dark:text-emerald-400">
                          {team.total_points.toLocaleString()} {t('ptsUnit')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t('pageOf', { page: lbPage, total: totalPages })}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={lbPage <= 1}
                onClick={() => setLbPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl neo-btn-secondary disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {t('prev')}
              </button>
              <button
                type="button"
                disabled={lbPage >= totalPages}
                onClick={() => setLbPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl neo-btn-secondary disabled:opacity-40"
              >
                {t('next')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
};
