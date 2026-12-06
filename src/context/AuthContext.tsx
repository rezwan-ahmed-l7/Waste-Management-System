import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  ensureBootstrappedSuperAdminRoleDoc,
  isBootstrappedSuperAdminEmail,
  reloadAndSyncEmailVerification,
} from '../services/auth/authService';
import {
  auth,
  ConnectionStatus,
  db,
  testConnection,
} from '../services/firebase/client';
import {
  subscribeCampusAreas,
  subscribeCampusBuildings,
  subscribeCampusFloors,
  subscribeCampusSystemSettings,
  subscribeCampusWasteCategories,
  subscribeCampusZones,
  subscribeDustbins,
} from '../services/firestore/campusLocationService';
import {
  subscribeMyVolunteerApplication,
  subscribePublicStats,
  subscribeStations,
  subscribeSystemConfig,
  subscribeUniversities,
} from '../services/firestore/operationsService';
import {
  markNotificationRead,
  markNotificationsReadByIds,
  subscribeMyNotifications,
  syncStaffDirectory,
} from '../services/firestore/notificationsService';
import { initializeCorePlatformDefaults } from '../services/firestore/seedService';
import {
  AppNotification,
  CampusArea,
  CampusBuilding,
  CampusFloor,
  CampusSystemSettings,
  CampusWasteCategory,
  CampusZone,
  Dustbin,
  NotificationCategory,
  PublicStats,
  Station,
  SystemConfig,
  University,
  UserProfile,
  UserRoleDoc,
  UserRoleName,
  VolunteerProfile,
} from '../types/models';
import {
  CanonicalRole,
  DisplayRole,
  resolveEffectiveRoleState,
} from '../utils/workflow';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  roleLoading: boolean;
  roleLoadError: string | null;
  emailVerified: boolean;
  isSuspended: boolean;
  isCleaner: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  profile: UserProfile | null;
  roleDoc: UserRoleDoc | null;
  volunteerApp: VolunteerProfile | null;
  volunteerAppLoaded: boolean;
  rawRoles: UserRoleName[];
  effectiveRoles: CanonicalRole[];
  primaryRole: DisplayRole;
  highestPortal: CanonicalRole | null;
  assignedStationIds: string[];
  connectionStatus: ConnectionStatus;
  connectionMessage?: string;
  universities: University[];
  stations: Station[];
  campusZones: CampusZone[];
  campusBuildings: CampusBuilding[];
  campusFloors: CampusFloor[];
  campusAreas: CampusArea[];
  dustbins: Dustbin[];
  campusWasteCategories: CampusWasteCategory[];
  campusSettings: CampusSystemSettings | null;
  publicStats: PublicStats | null;
  systemConfig: SystemConfig | null;
  notifications: AppNotification[];
  unreadNotificationCount: number;
  markNotificationAsRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<number>;
  markCategoryNotificationsRead: (categories: NotificationCategory[]) => Promise<number>;
  refreshVerification: () => Promise<boolean>;
  retryRoleSync: () => void;
  hasRole: (role: UserRoleName) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [roleDocLoaded, setRoleDocLoaded] = useState(false);
  const [profileDocLoaded, setProfileDocLoaded] = useState(false);
  const [volunteerAppLoaded, setVolunteerAppLoaded] = useState(false);
  const [roleLoadError, setRoleLoadError] = useState<string | null>(null);
  const [roleSyncNonce, setRoleSyncNonce] = useState(0);
  const [emailVerified, setEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roleDoc, setRoleDoc] = useState<UserRoleDoc | null>(null);
  const [volunteerApp, setVolunteerApp] = useState<VolunteerProfile | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('checking');
  const [connectionMessage, setConnectionMessage] = useState<string | undefined>();

  const [universities, setUniversities] = useState<University[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [campusZones, setCampusZones] = useState<CampusZone[]>([]);
  const [campusBuildings, setCampusBuildings] = useState<CampusBuilding[]>([]);
  const [campusFloors, setCampusFloors] = useState<CampusFloor[]>([]);
  const [campusAreas, setCampusAreas] = useState<CampusArea[]>([]);
  const [dustbins, setDustbins] = useState<Dustbin[]>([]);
  const [campusWasteCategories, setCampusWasteCategories] = useState<CampusWasteCategory[]>([]);
  const [campusSettings, setCampusSettings] = useState<CampusSystemSettings | null>(null);
  const [publicStats, setPublicStats] = useState<PublicStats | null>(null);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    let active = true;
    testConnection().then((res) => {
      if (!active) return;
      setConnectionStatus(res.status);
      setConnectionMessage(res.message);
    });
    return () => {
      active = false;
    };
  }, []);

  // Public real-time listeners (legacy + non-PII BAUST operational campus config)
  useEffect(() => {
    const unsubUnis = subscribeUniversities(false, setUniversities);
    const unsubStations = subscribeStations(false, setStations);
    const unsubZones = subscribeCampusZones(setCampusZones);
    const unsubBuildings = subscribeCampusBuildings(setCampusBuildings);
    const unsubFloors = subscribeCampusFloors(setCampusFloors);
    const unsubAreas = subscribeCampusAreas(setCampusAreas);
    const unsubDustbins = subscribeDustbins(setDustbins);
    const unsubWasteCats = subscribeCampusWasteCategories(setCampusWasteCategories);
    const unsubCampusSettings = subscribeCampusSystemSettings(setCampusSettings);
    const unsubStats = subscribePublicStats(setPublicStats);
    const unsubSys = subscribeSystemConfig(setSystemConfig);
    return () => {
      unsubUnis();
      unsubStations();
      unsubZones();
      unsubBuildings();
      unsubFloors();
      unsubAreas();
      unsubDustbins();
      unsubWasteCats();
      unsubCampusSettings();
      unsubStats();
      unsubSys();
    };
  }, []);

  // Auth listener with automatic email verification freshness check
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setEmailVerified(Boolean(firebaseUser?.emailVerified));
      setAuthReady(true);

      if (!firebaseUser) {
        setProfile(null);
        setRoleDoc(null);
        setVolunteerApp(null);
        setNotifications([]);
        setRoleLoadError(null);
        setRoleDocLoaded(true);
        setProfileDocLoaded(true);
        setVolunteerAppLoaded(true);
        return;
      }

      setRoleLoadError(null);
      setRoleDocLoaded(false);
      setProfileDocLoaded(false);
      setVolunteerAppLoaded(false);

      if (!firebaseUser.emailVerified) {
        reloadAndSyncEmailVerification()
          .then((verified) => {
            if (verified && auth.currentUser?.uid === firebaseUser.uid) {
              setEmailVerified(true);
            }
          })
          .catch(() => {
            // Keep existing unverified state safely
          });
      } else if (isBootstrappedSuperAdminEmail(firebaseUser.email)) {
        ensureBootstrappedSuperAdminRoleDoc(firebaseUser).catch(() => {});
      }
    });
    return () => unsub();
  }, []);

  // Authenticated profile, role & cleaner onboarding application listeners
  useEffect(() => {
    if (!authReady || !user) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile({ ...(snap.data() as UserProfile), uid: snap.id });
        } else {
          setProfile(null);
        }
        setProfileDocLoaded(true);
      },
      (err) => {
        console.warn('Profile listener note:', err.message);
        setProfile(null);
        setProfileDocLoaded(true);
      }
    );

    const unsubRole = onSnapshot(
      doc(db, 'userRoles', user.uid),
      (snap) => {
        setRoleLoadError(null);
        if (snap.exists()) {
          setRoleDoc({ ...(snap.data() as UserRoleDoc), uid: snap.id });
        } else {
          setRoleDoc(null);
        }
        setRoleDocLoaded(true);
      },
      (err) => {
        console.warn('Role listener error:', err.message);
        setRoleDoc(null);
        setRoleLoadError(err.message || 'Unable to read account role permissions.');
        setRoleDocLoaded(true);
      }
    );

    const unsubVolunteer = subscribeMyVolunteerApplication(user.uid, (app) => {
      setVolunteerApp(app);
      setVolunteerAppLoaded(true);
    });

    const unsubNotifications = subscribeMyNotifications(user.uid, setNotifications);

    return () => {
      unsubProfile();
      unsubRole();
      unsubVolunteer();
      unsubNotifications();
    };
  }, [authReady, user, roleSyncNonce]);

  const roleLoading =
    !authReady ||
    (Boolean(user) && (!roleDocLoaded || !profileDocLoaded || !volunteerAppLoaded));

  const roleState = useMemo(() => {
    return resolveEffectiveRoleState({
      isSignedIn: Boolean(user),
      emailVerified,
      roleDocRoles: roleDoc?.roles ?? null,
      roleLoadError,
      isBootstrappedSuperAdmin: Boolean(user && isBootstrappedSuperAdminEmail(user.email)),
      volunteerStatus: volunteerApp?.volunteer_status ?? null,
    });
  }, [user, emailVerified, roleDoc, roleLoadError, volunteerApp]);

  const {
    rawRoles,
    effectiveRoles,
    highestPortal,
    primaryRole,
    isAdmin,
    isSuperAdmin,
  } = roleState;

  const isCleaner = effectiveRoles.includes('cleaner');

  const assignedStationIds = useMemo(() => {
    if (isAdmin) {
      return stations.map((s) => s.id);
    }
    return roleDoc?.assigned_station_ids ?? [];
  }, [isAdmin, roleDoc, stations]);

  const coreInitAttempted = useRef(false);
  const staffDirSyncUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      authReady &&
      !roleLoading &&
      user &&
      emailVerified &&
      isSuperAdmin &&
      systemConfig === null &&
      !coreInitAttempted.current
    ) {
      coreInitAttempted.current = true;
      initializeCorePlatformDefaults().catch((err) => {
        console.warn('Core defaults initialization skipped/deferred:', err);
      });
    }
  }, [authReady, roleLoading, user, emailVerified, isSuperAdmin, systemConfig]);

  useEffect(() => {
    if (
      authReady &&
      !roleLoading &&
      user &&
      emailVerified &&
      isSuperAdmin &&
      staffDirSyncUidRef.current !== user.uid
    ) {
      staffDirSyncUidRef.current = user.uid;
      syncStaffDirectory().catch(() => {});
    } else if (!user) {
      staffDirSyncUidRef.current = null;
    }
  }, [authReady, roleLoading, user, emailVerified, isSuperAdmin]);

  const isSuspended = useMemo(() => {
    if (!user || !profile) return false;
    if (emailVerified && isBootstrappedSuperAdminEmail(user.email)) return false;
    return profile.account_status === 'suspended';
  }, [user, profile, emailVerified]);

  const refreshVerification = async (): Promise<boolean> => {
    const verified = await reloadAndSyncEmailVerification();
    setEmailVerified(verified);
    return verified;
  };

  const retryRoleSync = () => {
    if (!user) return;
    setRoleLoadError(null);
    setRoleDocLoaded(false);
    setRoleSyncNonce((n) => n + 1);
  };

  const hasRole = (role: UserRoleName) => {
    if (role === 'super_admin') return isSuperAdmin;
    if (role === 'admin') return isAdmin;
    if (role === 'cleaner' || role === 'volunteer' || role === 'waste_manager') {
      return effectiveRoles.includes('cleaner');
    }
    return effectiveRoles.includes(role);
  };

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const markNotificationAsRead = async (notificationId: string): Promise<void> => {
    await markNotificationRead(notificationId);
  };

  const markAllNotificationsRead = async (): Promise<number> => {
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    return markNotificationsReadByIds(unreadIds);
  };

  const markCategoryNotificationsRead = async (
    categories: NotificationCategory[]
  ): Promise<number> => {
    const unreadIds = notifications
      .filter((n) => !n.is_read && categories.includes(n.category))
      .map((n) => n.id);
    return markNotificationsReadByIds(unreadIds);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        roleLoading,
        roleLoadError,
        emailVerified,
        isSuspended,
        isCleaner,
        isAdmin,
        isSuperAdmin,
        profile,
        roleDoc,
        volunteerApp,
        volunteerAppLoaded,
        rawRoles,
        effectiveRoles,
        primaryRole,
        highestPortal,
        assignedStationIds,
        connectionStatus,
        connectionMessage,
        universities,
        stations,
        campusZones,
        campusBuildings,
        campusFloors,
        campusAreas,
        dustbins,
        campusWasteCategories,
        campusSettings,
        publicStats,
        systemConfig,
        notifications,
        unreadNotificationCount,
        markNotificationAsRead,
        markAllNotificationsRead,
        markCategoryNotificationsRead,
        refreshVerification,
        retryRoleSync,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
