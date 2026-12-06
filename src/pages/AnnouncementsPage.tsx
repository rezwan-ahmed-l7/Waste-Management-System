import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Search } from 'lucide-react';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { subscribeAnnouncements } from '../services/firestore/operationsService';
import { Announcement, AnnouncementAudience } from '../types/models';
import { cleanDisplayText } from '../utils/display';
import { timestampToMillis } from '../utils/workflow';
import { EmptyState } from '../components/common/DataStates';
import { SearchableOption, SearchableSelect } from '../components/common/SearchableSelect';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface AnnouncementsPageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

export const AnnouncementsPage: React.FC<AnnouncementsPageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const { t } = useThemeLanguage();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [audienceFilter, setAudienceFilter] = useState<string>('all_filter');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const unsub = subscribeAnnouncements(true, setAnnouncements);
    return () => unsub();
  }, []);

  const audienceOptions = useMemo<SearchableOption[]>(
    () => [
      { value: 'all_filter', label: t('allAudiences'), keywords: 'all' },
      { value: 'all', label: t('audienceGeneralAll'), keywords: 'general all' },
      { value: 'participants', label: t('audienceParticipants'), keywords: 'participants students' },
      { value: 'volunteers', label: t('audienceVolunteers'), keywords: 'volunteers' },
      { value: 'staff', label: t('audienceStaff'), keywords: 'staff admin' },
    ],
    [t]
  );

  const getAudienceLabel = (aud: AnnouncementAudience) => {
    if (aud === 'participants') return t('audienceParticipants');
    if (aud === 'volunteers') return t('audienceVolunteers');
    if (aud === 'staff') return t('audienceStaff');
    return t('audienceGeneralAll');
  };

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return announcements.filter((ann) => {
      if (
        audienceFilter !== 'all_filter' &&
        ann.audience !== (audienceFilter as AnnouncementAudience)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        cleanDisplayText(ann.title).toLowerCase().includes(q) ||
        cleanDisplayText(ann.content).toLowerCase().includes(q)
      );
    });
  }, [announcements, audienceFilter, searchTerm]);

  return (
    <PublicLayout
      activeRoute="announcements"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="space-y-6">
        <div className="neo-surface rounded-3xl p-6 sm:p-8 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
            {t('announcementsEyebrow')}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            {t('announcementsTitle')}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t('dailyRoundsSub')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('searchAnnouncements')}
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#101b15]"
            />
          </div>
          <div className="w-56">
            <SearchableSelect
              options={audienceOptions}
              value={audienceFilter}
              onChange={setAudienceFilter}
              ariaLabel={t('filterAudience')}
              searchPlaceholder={t('filterAudience')}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={t('noMatchingAnnouncements')}
            description={t('noMatchingAnnouncementsDesc')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filtered.map((ann) => {
              const ms = timestampToMillis(ann.published_at || ann.created_at);
              return (
                <article key={ann.id} className="neo-card rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-emerald-800 dark:text-emerald-400">
                      {t('audienceLabel')}: {getAudienceLabel(ann.audience)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Calendar className="w-3.5 h-3.5" />
                      {ms ? new Date(ms).toLocaleDateString() : t('publishedLabel')}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {cleanDisplayText(ann.title)}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {cleanDisplayText(ann.content)}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </PublicLayout>
  );
};
