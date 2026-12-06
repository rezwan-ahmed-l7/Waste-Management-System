import React from 'react';
import { ArrowRight, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { CampusMap } from '../components/common/CampusMap';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface StationsPageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

export const StationsPage: React.FC<StationsPageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const { user, campusZones, campusBuildings, campusFloors, dustbins, campusSettings } = useAuth();
  const { language, t } = useThemeLanguage();

  const activeBins = dustbins.filter((b) => b.active && b.status === 'active').length;
  const allowAnonymous = Boolean(campusSettings?.allow_anonymous_issue_reports);

  return (
    <PublicLayout
      activeRoute="zones"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="space-y-6">
        <div className="neo-surface rounded-3xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
              {t('baustSystemEyebrow')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              {language === 'bn'
                ? 'বিএইউএসটি ক্যাম্পাস জোন, তলা ও ডাস্টবিন মানচিত্র'
                : 'BAUST Campus Zones, Floors & Dustbin Map'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {language === 'bn'
                ? `${campusZones.length}টি জোন · ${campusBuildings.length}টি ভবন · ${campusFloors.length}টি তলা · ${activeBins}/${dustbins.length}টি সক্রিয় ডাস্টবিন`
                : `${campusZones.length} campus zones · ${campusBuildings.length} buildings · ${campusFloors.length} mapped floors · ${activeBins}/${dustbins.length} active dustbins`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {user ? (
              <button
                type="button"
                onClick={onEnterPortal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
              >
                {t('getStarted')}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onNavigateVolunteerApply}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl neo-btn-secondary text-emerald-800 dark:text-emerald-300"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {t('applyVolunteer')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    allowAnonymous ? onNavigateRoute('report_issue') : onNavigateAuth('register')
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
                >
                  {t('participateNow')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        <CampusMap
          campusZones={campusZones}
          campusBuildings={campusBuildings}
          campusFloors={campusFloors}
          dustbins={dustbins}
        />
      </div>
    </PublicLayout>
  );
};
