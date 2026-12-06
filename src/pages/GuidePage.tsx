import React, { useMemo } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Clock, Recycle } from 'lucide-react';
import { getCampusWasteCategoryLabel } from '../constants/i18n';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { BAUST_INITIAL_SCHEDULES, BAUST_INITIAL_WASTE_CATEGORIES } from '../utils/campusOps';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface GuidePageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

export const GuidePage: React.FC<GuidePageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const { user, campusWasteCategories, campusSettings } = useAuth();
  const { language, t } = useThemeLanguage();

  const streams = useMemo(() => {
    if (campusWasteCategories.length > 0) {
      return [...campusWasteCategories]
        .filter((c) => c.active)
        .sort((a, b) => a.sort_order - b.sort_order);
    }
    return BAUST_INITIAL_WASTE_CATEGORIES;
  }, [campusWasteCategories]);

  const allowAnonymous = Boolean(campusSettings?.allow_anonymous_issue_reports);

  return (
    <PublicLayout
      activeRoute="guide"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="space-y-8">
        <div className="neo-surface rounded-3xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
              {t('baustSystemEyebrow')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              {t('wasteCategoriesTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('wasteCategoriesSub')}</p>
          </div>

          <button
            type="button"
            onClick={() =>
              user
                ? onEnterPortal()
                : allowAnonymous
                ? onNavigateRoute('report_issue')
                : onNavigateAuth('register')
            }
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
          >
            {user ? t('getStarted') : t('participateNow')}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {campusWasteCategories.length === 0 && (
          <div className="neo-inset rounded-2xl px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {language === 'bn'
                ? 'নিচে বিএইউএসটি-এর আদর্শ ৩-ধারার বর্জ্য নির্দেশিকা প্রদর্শিত হয়েছে; অ্যাডমিন ইনিশিয়ালাইজেশনের পর লাইভ কনফিগারেশন সক্রিয় হবে।'
                : 'Showing BAUST standard 3-stream reference until an Admin initializes live Firestore configuration.'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {streams.map((cat) => (
            <div key={cat.code} className="neo-card rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                  <Recycle className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  {getCampusWasteCategoryLabel(language, cat.code)}
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'bn' ? cat.description_bn : cat.description}
              </p>
              <div className="pt-3 border-t border-emerald-900/10 dark:border-emerald-400/10 space-y-2 text-xs">
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold">
                    {language === 'bn' ? 'উদাহরণ:' : 'Examples:'}
                  </span>{' '}
                  {language === 'bn' ? cat.examples_bn : cat.examples}
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold">
                    {language === 'bn' ? 'ব্যবস্থাপনা নির্দেশনা:' : 'Handling Note:'}
                  </span>{' '}
                  {language === 'bn' ? cat.handling_note_bn : cat.handling_note}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="neo-inset rounded-2xl p-4 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>{t('recyclingDisclaimerNote')}</span>
        </div>

        <div className="neo-surface rounded-2xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t('dailyRoundsTitle')}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('dailyRoundsSub')}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {BAUST_INITIAL_SCHEDULES.map((sch) => (
              <div key={sch.code} className="neo-card rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    {language === 'bn' ? sch.name_bn : sch.name}
                  </span>
                  <span className="font-mono text-slate-500">
                    {sch.start_time}–{sch.due_time}
                  </span>
                </div>
                <p
                  className={`font-semibold ${
                    sch.includes_floor_sweeping
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {sch.includes_floor_sweeping
                    ? t('includesFloorSweepingBadge')
                    : t('noRoutineSweepingBadge')}
                </p>
                <ul className="space-y-1 text-slate-600 dark:text-slate-300 pt-1">
                  {(language === 'bn' ? sch.checklist_templates_bn : sch.checklist_templates).map(
                    (item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    )
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};
