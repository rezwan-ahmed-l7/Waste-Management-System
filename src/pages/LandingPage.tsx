import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  Clock,
  Layers,
  MapPin,
  Megaphone,
  Recycle,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { getCampusWasteCategoryLabel, getRoleLabel } from '../constants/i18n';
import { HERO_IMAGE } from '../constants/points';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { BAUST_INITIAL_WASTE_CATEGORIES } from '../utils/campusOps';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface LandingPageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const {
    user,
    primaryRole,
    effectiveRoles,
    volunteerApp,
    campusZones,
    campusBuildings,
    campusFloors,
    dustbins,
    campusWasteCategories,
    campusSettings,
  } = useAuth();
  const { language, t } = useThemeLanguage();
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const liveMetrics = useMemo(() => {
    const activeBins = dustbins.filter((b) => b.active && b.status === 'active').length;
    return {
      zonesCount: campusZones.length,
      buildingsCount: campusBuildings.length,
      floorsCount: campusFloors.length,
      activeBinsCount: activeBins,
      totalBinsCount: dustbins.length,
    };
  }, [campusZones.length, campusBuildings.length, campusFloors.length, dustbins]);

  const wasteStreams = useMemo(() => {
    if (campusWasteCategories.length > 0) {
      return [...campusWasteCategories]
        .filter((c) => c.active)
        .sort((a, b) => a.sort_order - b.sort_order);
    }
    return BAUST_INITIAL_WASTE_CATEGORIES;
  }, [campusWasteCategories]);

  const allowAnonymous = Boolean(campusSettings?.allow_anonymous_issue_reports);

  const directoryCards: Array<{
    route: PublicNavTarget;
    title: string;
    description: string;
    cta: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      route: 'zones',
      title: language === 'bn' ? 'ক্যাম্পাস জোন, তলা ও ডাস্টবিন' : 'Campus Zones, Floors & Dustbins',
      description:
        language === 'bn'
          ? '৫টি ক্যাম্পাস জোন, একাডেমিক ভবনের ৬টি তলা (GF–F5) এবং ডাস্টবিনসমূহের অবস্থান দেখুন।'
          : 'Browse the 5 BAUST zones, Academic Building floors (GF–F5), and active dustbin coverage.',
      cta: language === 'bn' ? 'জোন ও মানচিত্র দেখুন' : 'Explore Campus Zones',
      icon: MapPin,
    },
    {
      route: 'guide',
      title: language === 'bn' ? 'বর্জ্য পৃথকীকরণ ও ৩-রাউন্ড সময়সূচী' : 'Waste Guide & 3-Round Schedule',
      description:
        language === 'bn'
          ? '৩-ধারার বর্জ্য পৃথকীকরণ নিয়ম এবং সকাল, দুপুর ও বিকালের পরিচ্ছন্নতা রাউন্ড জানুন।'
          : 'Review 3-stream waste segregation rules and Morning, Midday, and Afternoon round standards.',
      cta: t('cardGuideCta'),
      icon: BookOpen,
    },
    {
      route: 'announcements',
      title: t('cardAnnouncementsTitle'),
      description:
        language === 'bn'
          ? 'বিএইউএসটি ক্যাম্পাস পরিচ্ছন্নতা নোটিশ, উপস্থিতি সময় ও রক্ষণাবেক্ষণ আপডেট দেখুন।'
          : 'Read published BAUST campus cleaning notices, schedule changes, and operations updates.',
      cta: t('cardAnnouncementsCta'),
      icon: Megaphone,
    },
    ...(allowAnonymous
      ? [
          {
            route: 'report_issue' as PublicNavTarget,
            title: language === 'bn' ? 'পরিচ্ছন্নতা বা বিন সমস্যা জানান' : 'Report Cleanliness or Bin Issue',
            description:
              language === 'bn'
                ? 'উপচে পড়া, ক্ষতিগ্রস্ত বা নিখোঁজ ডাস্টবিন সম্পর্কে সরাসরি জোন/তলা উল্লেখ করে জানান।'
                : 'Report overflowing, damaged, or missing bins by selecting the exact campus zone or floor.',
            cta: language === 'bn' ? 'সমস্যা জানান' : 'Submit Report',
            icon: AlertTriangle,
          },
        ]
      : []),
  ];

  return (
    <PublicLayout
      activeRoute="landing"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="space-y-14">
        {/* Hero Section */}
        <section className="neo-surface rounded-3xl p-6 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
              {t('heroEyebrow')}
            </p>
            <h1
              className="font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.1]"
              style={{ fontSize: 'clamp(2.0rem, 3.5vw, 3.15rem)' }}
            >
              {t('heroTitle')}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {t('heroSubtitle')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {user ? (
                <button
                  type="button"
                  onClick={onEnterPortal}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0 shadow-sm"
                >
                  {effectiveRoles.length > 0
                    ? `${t('getStarted')} (${getRoleLabel(language, primaryRole)})`
                    : volunteerApp
                    ? t('volunteerStatusCta')
                    : t('completeRegistrationCta')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      allowAnonymous ? onNavigateRoute('report_issue') : onNavigateAuth('register')
                    }
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0 shadow-sm"
                  >
                    {t('participateNow')}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateRoute('zones')}
                    className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold rounded-xl neo-btn-secondary text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
                  >
                    <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    {t('joinTeamCta')}
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateVolunteerApply}
                    className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold rounded-xl neo-btn-secondary text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-4 h-4" />
                    {t('applyVolunteer')}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="neo-card rounded-2xl overflow-hidden min-h-[260px] lg:min-h-[340px]">
              {!heroImgFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt={t('heroAlt')}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover min-h-[260px] lg:min-h-[340px]"
                />
              ) : (
                <div className="w-full h-full min-h-[280px] flex items-center justify-center bg-gradient-to-br from-emerald-900 to-slate-900 text-white p-8 text-center">
                  <p className="text-lg font-display font-semibold">{t('heroFallback')}</p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Live Firestore Campus Infrastructure Counters */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {language === 'bn' ? 'বিএইউএসটি ক্যাম্পাস পরিচ্ছন্নতা অবকাঠামো' : 'BAUST Campus Coverage'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'bn'
                ? 'ক্লাউড ফায়ারস্টোরের লাইভ ক্যাম্পাস কনফিগারেশন থেকে প্রাপ্ত'
                : 'Synced directly from Cloud Firestore campus configuration'}
            </p>
          </div>

          {liveMetrics.zonesCount === 0 && (
            <div className="neo-inset rounded-2xl px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{t('campusConfigUninitializedDesc')}</span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="neo-card rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{language === 'bn' ? 'ক্যাম্পাস জোন' : 'Campus Zones'}</span>
                <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                {liveMetrics.zonesCount}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{language === 'bn' ? 'ভবনসমূহ' : 'Buildings'}</span>
                <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                {liveMetrics.buildingsCount}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{language === 'bn' ? 'একাডেমিক তলা (GF–F5)' : 'Academic Floors (GF–F5)'}</span>
                <Layers className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
                {liveMetrics.floorsCount}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{t('activeDustbinsLabel')}</span>
                <Trash2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-400 mt-1.5">
                {liveMetrics.activeBinsCount} / {liveMetrics.totalBinsCount}
              </p>
            </div>
          </div>
        </section>

        {/* Daily 3-Round Cleaning Schedule */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {t('dailyRoundsTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('dailyRoundsSub')}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="neo-surface rounded-2xl p-6 space-y-2.5 border border-emerald-700/20">
              <div className="flex items-center justify-between gap-2">
                <span className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center text-emerald-800 dark:text-emerald-400">
                  <Clock className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  {t('includesFloorSweepingBadge')}
                </span>
              </div>
              <h3 className="text-base font-semibold">{t('morningRoundLabel')}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {language === 'bn'
                  ? 'রুটিন করিডোর ও শ্রেণিকক্ষ ঝাড়ু দেওয়া, সব ডাস্টবিন খালি করা ও পরিচ্ছন্নতা যাচাই।'
                  : 'Routine corridor and classroom floor sweeping, emptying all assigned bins, and morning washroom & zone readiness checks.'}
              </p>
            </div>

            <div className="neo-surface rounded-2xl p-6 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center text-amber-700 dark:text-amber-400">
                  <Clock className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('noRoutineSweepingBadge')}
                </span>
              </div>
              <h3 className="text-base font-semibold">{t('middayRoundLabel')}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {language === 'bn'
                  ? 'ভর্তি হওয়া বিন খালি করা, দৃশ্যমান ময়লা ও ক্যান্টিন/সাধারণ এলাকার স্পিল পরিষ্কার করা।'
                  : 'Midday bin inspection & emptying, visible litter pickup, and spot spill cleanup across high-traffic zones.'}
              </p>
            </div>

            <div className="neo-surface rounded-2xl p-6 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center text-amber-700 dark:text-amber-400">
                  <Clock className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('noRoutineSweepingBadge')}
                </span>
              </div>
              <h3 className="text-base font-semibold">{t('afternoonRoundLabel')}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {language === 'bn'
                  ? 'বিকালের ডাস্টবিন খালি করা, কেন্দ্রীয় সংগ্রহ পয়েন্টে বর্জ্য স্থানান্তর ও দিনশেষের পরীক্ষা।'
                  : 'End-of-day dustbin clearing, segregated waste logging to the Central Collection Point, and area check.'}
              </p>
            </div>
          </div>
        </section>

        {/* 3-Stream Waste Segregation Overview */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {t('wasteCategoriesTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('wasteCategoriesSub')}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {wasteStreams.map((cat) => (
              <div key={cat.code} className="neo-card rounded-2xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-400">
                  <Recycle className="w-4 h-4 shrink-0" />
                  <h3 className="text-base font-bold">
                    {getCampusWasteCategoryLabel(language, cat.code)}
                  </h3>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {language === 'bn' ? cat.description_bn : cat.description}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <strong>{language === 'bn' ? 'উদাহরণ:' : 'Examples:'}</strong>{' '}
                  {language === 'bn' ? cat.examples_bn : cat.examples}
                </p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 neo-inset rounded-xl px-4 py-2.5">
            {t('recyclingDisclaimerNote')}
          </p>
        </section>

        {/* Dedicated Public Pages Directory */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {t('exploreModulesTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('exploreModulesSub')}</p>
          </div>
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              directoryCards.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            } gap-5`}
          >
            {directoryCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.route}
                  type="button"
                  onClick={() => onNavigateRoute(card.route)}
                  className="neo-card rounded-2xl p-5 text-left flex flex-col justify-between gap-4 hover:-translate-y-0.5 transition-transform"
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center text-emerald-800 dark:text-emerald-400">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {card.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                    {card.cta}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </PublicLayout>
  );
};
