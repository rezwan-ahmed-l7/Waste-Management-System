import React, { useEffect, useMemo, useState } from 'react';
import { getCategoryLabel, getStatusLabel } from '../../constants/i18n';
import { BAUST_CENTER_COORDS, WASTE_CATEGORIES } from '../../constants/points';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  approveAndAssignVolunteer,
  createShift,
  deactivateStationQrToken,
  generateStationQrToken,
  queryVolunteerPlaceholderAudit,
  recordHandoverTransaction,
  saveAnnouncement,
  saveStation,
  saveUniversity,
  subscribeQrTokens,
  updateIncidentStatus,
  updateStationStatus,
  updateTicketStatus,
  updateVolunteerDisplayName,
  VolunteerNameAuditSummary,
  VolunteerNameUpdateVerification,
} from '../../services/firestore/operationsService';
import {
  processRewardClaimTransaction,
  saveRewardCatalogItem,
} from '../../services/firestore/rewardsService';
import { softDeleteTeam } from '../../services/firestore/teamsService';
import {
  Announcement,
  AnnouncementAudience,
  AnnouncementStatus,
  AttendanceRecord,
  Contribution,
  HandoverRecord,
  IncidentReport,
  InventoryItem,
  PublicLeaderboardEntry,
  QrToken,
  RewardCatalogItem,
  RewardClaim,
  Shift,
  StationOperatingStatus,
  SupportTicket,
  Team,
  University,
  UserProfile,
  UserRoleDoc,
  VolunteerProfile,
  VolunteerStatus,
  WasteCategory,
} from '../../types/models';
import { cleanDisplayText } from '../../utils/display';
import { downloadCsv } from '../../utils/exportCsv';
import {
  compareLeaderboardEntries,
  compareTeams,
  getVerifiedCategory,
  hasDemoVolunteerNamePattern,
  isApprovedContribution,
  isQrTokenUsable,
  isRejectedContribution,
  isVolunteerPlaceholderName,
  normalizeContributionStatus,
  timestampToMillis,
} from '../../utils/workflow';
import { CampusMap } from '../../components/common/CampusMap';
import { ConfirmActionModal } from '../../components/common/ConfirmActionModal';
import { ContributionDetailModal } from '../../components/common/ContributionDetailModal';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';
import { QrCodeSvg } from '../../components/common/QrCodeSvg';
import { SearchableSelect } from '../../components/common/SearchableSelect';

interface AdminOperationsSectionsProps {
  activeTab: string;
  users?: UserProfile[];
  contributions: Contribution[];
  volunteers: VolunteerProfile[];
  roleDocs: UserRoleDoc[];
  shifts: Shift[];
  attendance: AttendanceRecord[];
  leaderboard: PublicLeaderboardEntry[];
  teams: Team[];
  inventory: InventoryItem[];
  handovers: HandoverRecord[];
  catalog: RewardCatalogItem[];
  claims: RewardClaim[];
  announcements: Announcement[];
  tickets: SupportTicket[];
  incidents: IncidentReport[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminOperationsSections: React.FC<AdminOperationsSectionsProps> = ({
  activeTab,
  users = [],
  contributions,
  volunteers,
  roleDocs,
  shifts,
  attendance,
  leaderboard,
  teams,
  inventory,
  handovers,
  catalog,
  claims,
  announcements,
  tickets,
  incidents,
  onSuccess,
  onError,
}) => {
  const { profile, universities, stations } = useAuth();
  const { language } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);
  const [busy, setBusy] = useState(false);

  // Volunteers & Volunteer Applications
  const [volAppFilter, setVolAppFilter] = useState<'all' | VolunteerStatus>('pending');
  const [reviewVol, setReviewVol] = useState<VolunteerProfile | null>(null);
  const [revDisplayName, setRevDisplayName] = useState('');
  const [revStatus, setRevStatus] = useState<VolunteerStatus>('approved');
  const [revStations, setRevStations] = useState<string[]>([]);
  const [revZones, setRevZones] = useState('');
  const [revReason, setRevReason] = useState('');
  const [inspectVol, setInspectVol] = useState<VolunteerProfile | null>(null);
  const [detailContrib, setDetailContrib] = useState<Contribution | null>(null);
  const [qrTokens, setQrTokens] = useState<QrToken[]>([]);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleanupScanning, setCleanupScanning] = useState(false);
  const [cleanupExecuting, setCleanupExecuting] = useState(false);
  const [cleanupConfirmStep, setCleanupConfirmStep] = useState(false);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  const [cleanupAudit, setCleanupAudit] = useState<VolunteerNameAuditSummary | null>(null);
  const [selectedCleanupIds, setSelectedCleanupIds] = useState<string[]>([]);
  const [cleanupReport, setCleanupReport] = useState<{
    successful: VolunteerNameUpdateVerification[];
    skipped: Array<{ volunteerDocId: string; uid: string; currentName: string; reason: string }>;
    failed: Array<{ volunteerDocId: string; uid: string; currentName: string; error: string }>;
  } | null>(null);

  // Teams & Leaderboard
  const [lbType, setLbType] = useState<'teams' | 'participants'>('teams');
  const [lbSearch, setLbSearch] = useState('');
  const [lbUni, setLbUni] = useState('all');
  const [lbPage, setLbPage] = useState(1);
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<Team | null>(null);

  // University form
  const [editUniId, setEditUniId] = useState<string | undefined>(undefined);
  const [uniName, setUniName] = useState('');
  const [uniShort, setUniShort] = useState('');
  const [uniLoc, setUniLoc] = useState('');
  const [uniCampus, setUniCampus] = useState('');
  const [uniActive, setUniActive] = useState(true);

  // Station form & QR Preview
  const [editStationId, setEditStationId] = useState<string | undefined>(undefined);
  const [stName, setStName] = useState('');
  const [stCode, setStCode] = useState('');
  const [stUniId, setStUniId] = useState(universities[0]?.id || 'baust');
  const [stLoc, setStLoc] = useState('');
  const [stLat, setStLat] = useState(String(BAUST_CENTER_COORDS[0]));
  const [stLng, setStLng] = useState(String(BAUST_CENTER_COORDS[1]));
  const [stStatus, setStStatus] = useState<StationOperatingStatus>('open');
  const [stCats, setStCats] = useState<WasteCategory[]>(['Plastic', 'Paper']);
  const [latestQrModal, setLatestQrModal] = useState<{ token: string; stationLabel: string } | null>(
    null
  );

  // Shift form
  const [shiftStationId, setShiftStationId] = useState('');
  const [shiftStart, setShiftStart] = useState('');
  const [shiftHours, setShiftHours] = useState('4');

  // Handover form
  const [hoStationId, setHoStationId] = useState('');
  const [hoCategory, setHoCategory] = useState<WasteCategory>('Plastic');
  const [hoWeight, setHoWeight] = useState('');
  const [hoReceiver, setHoReceiver] = useState('');
  const [hoNotes, setHoNotes] = useState('');

  // Reward catalog & claim modal
  const [rewardSubTab, setRewardSubTab] = useState<'claims' | 'catalog'>('claims');
  const [editRewardId, setEditRewardId] = useState<string | undefined>(undefined);
  const [rewName, setRewName] = useState('');
  const [rewDesc, setRewDesc] = useState('');
  const [rewPts, setRewPts] = useState('150');
  const [rewQty, setRewQty] = useState('25');
  const [rewImg, setRewImg] = useState('');
  const [rewActive, setRewActive] = useState(true);
  const [claimFilter, setClaimFilter] = useState<'all' | RewardClaim['claim_status']>('all');
  const [rejectClaimTarget, setRejectClaimTarget] = useState<RewardClaim | null>(null);

  // Communications (Announcements, Tickets, Incidents)
  const [commSubTab, setCommSubTab] = useState<'announcements' | 'tickets' | 'incidents'>(
    'announcements'
  );
  const [editAnnId, setEditAnnId] = useState<string | undefined>(undefined);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annAudience, setAnnAudience] = useState<AnnouncementAudience>('all');
  const [annStatus, setAnnStatus] = useState<AnnouncementStatus>('published');
  const [ticketFilter, setTicketFilter] = useState<string>('all');
  const [incidentFilter, setIncidentFilter] = useState<string>('all');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (stations.length > 0) {
      if (!shiftStationId) setShiftStationId(stations[0].id);
      if (!hoStationId) setHoStationId(stations[0].id);
    }
    if (universities.length > 0 && !stUniId) {
      setStUniId(universities[0].id);
    }
  }, [stations, universities, shiftStationId, hoStationId, stUniId]);

  useEffect(() => {
    if (activeTab !== 'stations') return;
    return subscribeQrTokens(setQrTokens);
  }, [activeTab]);

  const userByUidMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const stationOptions = useMemo(
    () =>
      stations.map((s) => ({
        value: s.id,
        label: `${s.code} — ${cleanDisplayText(s.name)}`,
        sublabel: cleanDisplayText(s.location_name),
        keywords: `${s.code} ${cleanDisplayText(s.name)} ${cleanDisplayText(s.location_name)}`,
      })),
    [stations]
  );

  const universityOptions = useMemo(
    () =>
      universities.map((u) => ({
        value: u.id,
        label: cleanDisplayText(u.short_name),
        sublabel: cleanDisplayText(u.name),
        keywords: `${cleanDisplayText(u.short_name)} ${cleanDisplayText(u.name)} ${cleanDisplayText(u.campus)}`,
      })),
    [universities]
  );

  const volunteerStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        total: number;
        accepted: number;
        rejected: number;
        approved: number;
        verifiedKg: number;
        items: Contribution[];
      }
    >();
    contributions.forEach((c) => {
      if (c.is_deleted || !c.verified_by) return;
      const cur = map.get(c.verified_by) || {
        total: 0,
        accepted: 0,
        rejected: 0,
        approved: 0,
        verifiedKg: 0,
        items: [],
      };
      const st = normalizeContributionStatus(c);
      cur.total += 1;
      if (st === 'rejected_by_volunteer') cur.rejected += 1;
      else cur.accepted += 1;
      if (st === 'approved') {
        cur.approved += 1;
        cur.verifiedKg = Number((cur.verifiedKg + (c.verified_weight || 0)).toFixed(2));
      }
      cur.items.push(c);
      map.set(c.verified_by, cur);
    });
    return map;
  }, [contributions]);

  const openVolunteerModal = (v: VolunteerProfile) => {
    const profileName = userByUidMap.get(v.uid)?.full_name?.trim();
    const initialName =
      profileName && !hasDemoVolunteerNamePattern(profileName) ? profileName : v.display_name;
    setReviewVol(v);
    setRevDisplayName(initialName);
    setRevStatus(v.volunteer_status);
    setRevStations(v.assigned_station_ids);
    setRevZones(v.assigned_zones.join(', '));
    setRevReason(v.rejection_reason || '');
  };

  const handleSaveVolunteerDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewVol || busy) return;
    const trimmedName = revDisplayName.trim();
    if (trimmedName.length < 2) {
      onError(
        tr(
          'Volunteer display name must be at least 2 characters.',
          'স্বেচ্ছাসেবকের নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
        )
      );
      return;
    }
    if (revStatus === 'rejected' && revReason.trim().length < 3) {
      onError(
        tr(
          'A rejection reason (at least 3 characters) is mandatory.',
          'প্রত্যাখ্যানের কারণ (কমপক্ষে ৩ অক্ষর) লেখা বাধ্যতামূলক।'
        )
      );
      return;
    }
    setBusy(true);
    try {
      const existingRole = roleDocs.find((r) => r.uid === reviewVol.uid);
      await approveAndAssignVolunteer({
        volunteerDocId: reviewVol.id,
        uid: reviewVol.uid,
        display_name: trimmedName,
        volunteer_status: revStatus,
        assigned_station_ids: revStations,
        assigned_zones: revZones
          .split(',')
          .map((z) => z.trim())
          .filter(Boolean),
        currentRoles: existingRole?.roles,
        rejection_reason: revReason.trim() || undefined,
        reviewer_name: cleanDisplayText(profile?.full_name) || tr('Admin', 'অ্যাডমিন'),
        prev_history: reviewVol.review_history,
      });
      onSuccess(
        tr(
          `Updated volunteer ${cleanDisplayText(trimmedName)} to "${getStatusLabel(language, revStatus)}".`,
          `স্বেচ্ছাসেবক ${cleanDisplayText(trimmedName)}-এর অবস্থা "${getStatusLabel(language, revStatus)}" করা হয়েছে।`
        )
      );
      setReviewVol(null);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const runLivePlaceholderScan = async () => {
    setCleanupScanning(true);
    setCleanupError(null);
    setCleanupConfirmStep(false);
    setCleanupReport(null);
    try {
      const result = await queryVolunteerPlaceholderAudit();
      setCleanupAudit(result);
      setSelectedCleanupIds([]);
    } catch (err) {
      setCleanupError(formatFriendlyFirestoreError(err, language));
    } finally {
      setCleanupScanning(false);
    }
  };

  const handleOpenPlaceholderReview = () => {
    setCleanupModalOpen(true);
    void runLivePlaceholderScan();
  };

  const handleExecuteSelectedCleanup = async () => {
    if (!cleanupAudit || cleanupExecuting) return;
    setCleanupExecuting(true);
    setCleanupError(null);

    const successful: VolunteerNameUpdateVerification[] = [];
    const skipped: Array<{ volunteerDocId: string; uid: string; currentName: string; reason: string }> =
      [];
    const failed: Array<{ volunteerDocId: string; uid: string; currentName: string; error: string }> =
      [];

    for (const rec of cleanupAudit.affected) {
      if (rec.status !== 'safe_to_update' || !rec.proposedName) {
        skipped.push({
          volunteerDocId: rec.volunteerDocId,
          uid: rec.uid,
          currentName: rec.volunteerDisplayName || '(empty)',
          reason: rec.reason,
        });
        continue;
      }
      if (!selectedCleanupIds.includes(rec.volunteerDocId)) {
        skipped.push({
          volunteerDocId: rec.volunteerDocId,
          uid: rec.uid,
          currentName: rec.volunteerDisplayName || '(empty)',
          reason: tr('Not selected for update.', 'আপডেটের জন্য নির্বাচিত হয়নি।'),
        });
        continue;
      }
      try {
        const verified = await updateVolunteerDisplayName({
          volunteerDocId: rec.volunteerDocId,
          uid: rec.uid,
          displayName: rec.proposedName,
        });
        successful.push(verified);
      } catch (err) {
        failed.push({
          volunteerDocId: rec.volunteerDocId,
          uid: rec.uid,
          currentName: rec.volunteerDisplayName || '(empty)',
          error: formatFriendlyFirestoreError(err, language),
        });
      }
    }

    setCleanupReport({ successful, skipped, failed });
    setCleanupConfirmStep(false);
    setCleanupExecuting(false);

    if (successful.length > 0) {
      onSuccess(
        tr(
          `Updated and verified ${successful.length} volunteer record(s) in Firestore.`,
          `ফায়ারস্টোরে ${successful.length}টি স্বেচ্ছাসেবক রেকর্ড আপডেট ও যাচাই সম্পন্ন হয়েছে।`
        )
      );
    }
    if (failed.length > 0) {
      onError(
        tr(
          `${failed.length} volunteer record update(s) failed. Review details in the modal.`,
          `${failed.length}টি স্বেচ্ছাসেবক রেকর্ড আপডেট ব্যর্থ হয়েছে। বিস্তারিত দেখুন।`
        )
      );
    }
  };

  const sortedLeaderboard = useMemo(() => {
    const q = lbSearch.trim().toLowerCase();
    return [...leaderboard]
      .filter((entry) => {
        if (entry.points <= 0) return false;
        if (lbUni !== 'all' && entry.university_id !== lbUni) return false;
        if (!q) return true;
        return (
          cleanDisplayText(entry.display_name).toLowerCase().includes(q) ||
          cleanDisplayText(entry.department || '').toLowerCase().includes(q) ||
          cleanDisplayText(entry.team_name || '').toLowerCase().includes(q)
        );
      })
      .sort(compareLeaderboardEntries);
  }, [leaderboard, lbUni, lbSearch]);

  const sortedTeams = useMemo(() => {
    const q = lbSearch.trim().toLowerCase();
    return [...teams]
      .filter((t) => {
        if (lbUni !== 'all' && t.university_id !== lbUni) return false;
        if (!q) return true;
        return cleanDisplayText(t.name).toLowerCase().includes(q);
      })
      .sort(compareTeams);
  }, [teams, lbUni, lbSearch]);

  return (
    <>
      {/* VOLUNTEERS ROSTER */}
      {activeTab === 'volunteers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {tr('Volunteers Roster', 'স্বেচ্ছাসেবক তালিকা')} ({volunteers.length})
              </h2>
              <p className="text-xs text-slate-500">
                {tr(
                  'Inspect station assignments, shift coverage, and Stage 1 verification history.',
                  'স্টেশন দায়িত্ব, শিফট উপস্থিতি এবং ধাপ ১ যাচাইকরণের ইতিহাস দেখুন।'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOpenPlaceholderReview}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-amber-700 text-white hover:bg-amber-800"
              >
                {tr('Review Placeholder Names', 'প্লেসহোল্ডার নাম পর্যালোচনা')}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'greenfest_volunteers_roster',
                    ['Doc ID', 'UID', 'Stored Display Name', 'User Profile Name', 'Status', 'University', 'Stations'],
                    volunteers.map((v) => [
                      v.id,
                      v.uid,
                      v.display_name,
                      userByUidMap.get(v.uid)?.full_name || '',
                      v.volunteer_status,
                      v.university_id,
                      v.assigned_station_ids.join('; '),
                    ])
                  )
                }
                className="px-3.5 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {tr('Export CSV', 'CSV ডাউনলোড')} ({volunteers.length})
              </button>
            </div>
          </div>

          {volunteers.length === 0 ? (
            <EmptyState
              title={tr('No Volunteers Found', 'কোনো স্বেচ্ছাসেবক পাওয়া যায়নি')}
              description={tr(
                'Approved and pending volunteers appear here once applications are submitted.',
                'আবেদন জমা দেওয়ার পর অনুমোদিত ও অপেক্ষমাণ স্বেচ্ছাসেবকদের এখানে দেখা যাবে।'
              )}
            />
          ) : (
            <div className="neo-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                      <th className="py-3 px-4 font-medium">{tr('Volunteer', 'স্বেচ্ছাসেবক')}</th>
                      <th className="py-3 px-4 font-medium">{tr('Status', 'অবস্থা')}</th>
                      <th className="py-3 px-4 font-medium">
                        {tr('Assigned Stations', 'নির্ধারিত স্টেশন')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">{tr('Shifts', 'শিফট')}</th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Verified', 'যাচাইকৃত')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Accepted / Rejected', 'গৃহীত / প্রত্যাখ্যাত')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Approved Kg', 'অনুমোদিত কেজি')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Actions', 'কার্যক্রম')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {volunteers.map((v) => {
                      const stats = volunteerStatsMap.get(v.uid);
                      const shiftCount = shifts.filter((s) =>
                        s.volunteer_uids.includes(v.uid)
                      ).length;
                      const profileName = userByUidMap.get(v.uid)?.full_name?.trim() || '';
                      const hasDemoName = isVolunteerPlaceholderName(v.display_name);
                      const hasUsableProfileName = Boolean(
                        profileName && !isVolunteerPlaceholderName(profileName)
                      );
                      const isOutOfSync = Boolean(
                        hasUsableProfileName && profileName !== v.display_name.trim()
                      );
                      const storedNameLabel =
                        v.display_name?.trim() || tr('(Unnamed)', '(নামহীন)');

                      return (
                        <tr key={v.id}>
                          <td className="py-2.5 px-4">
                            <div className="font-medium flex flex-wrap items-center gap-1.5">
                              <span>{storedNameLabel}</span>
                              {hasDemoName && (
                                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                                  {hasUsableProfileName
                                    ? tr(`Profile: ${profileName}`, `প্রোফাইল: ${profileName}`)
                                    : tr('Placeholder — Manual review', 'প্লেসহোল্ডার — ম্যানুয়াল যাচাই')}
                                </span>
                              )}
                              {!hasDemoName && isOutOfSync && (
                                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {tr(`Profile: ${profileName}`, `প্রোফাইল: ${profileName}`)}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {v.university_id.toUpperCase()}
                              {v.department ? ` · ${cleanDisplayText(v.department)}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusLabel status={v.volunteer_status} />
                          </td>
                          <td className="py-2.5 px-4 text-xs font-mono text-slate-500">
                            {v.assigned_station_ids.join(', ') || tr('Unassigned', 'নির্ধারিত নয়')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs">{shiftCount}</td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold">
                            {stats?.total || 0}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs">
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {stats?.accepted || 0}
                            </span>{' '}
                            /{' '}
                            <span className="text-rose-600 dark:text-rose-400">
                              {stats?.rejected || 0}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs">
                            {(stats?.verifiedKg || 0).toFixed(2)} {tr('kg', 'কেজি')}
                          </td>
                          <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                            {hasUsableProfileName && (hasDemoName || isOutOfSync) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    await updateVolunteerDisplayName({
                                      volunteerDocId: v.id,
                                      uid: v.uid,
                                      displayName: profileName,
                                    });
                                    onSuccess(
                                      tr(
                                        `Synced volunteer name to "${profileName}".`,
                                        `স্বেচ্ছাসেবকের নাম "${profileName}" হিসেবে সিঙ্ক হয়েছে।`
                                      )
                                    );
                                  } catch (err) {
                                    onError(formatFriendlyFirestoreError(err, language));
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline disabled:opacity-50"
                              >
                                {tr('Sync Name', 'নাম সিঙ্ক')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInspectVol(v)}
                              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              {tr('Inspect History', 'ইতিহাস দেখুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => openVolunteerModal(v)}
                              className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline"
                            >
                              {tr('Manage', 'পরিচালনা')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VOLUNTEER APPLICATIONS */}
      {activeTab === 'volunteer_apps' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {tr('Volunteer Applications', 'স্বেচ্ছাসেবক আবেদনসমূহ')}
              </h2>
              <p className="text-xs text-slate-500">
                {tr(
                  'Pending applications stay blocked from station verification queues until approved and assigned.',
                  'অনুমোদন ও স্টেশন নির্ধারণ না হওয়া পর্যন্ত অপেক্ষমাণ আবেদনকারীরা যাচাইকরণ তালিকায় প্রবেশ করতে পারবেন না।'
                )}
              </p>
            </div>
            <div className="w-56">
              <SearchableSelect
                label={tr('Filter Status', 'অবস্থা অনুযায়ী ফিল্টার')}
                value={volAppFilter}
                onChange={(v) => setVolAppFilter(v as 'all' | VolunteerStatus)}
                options={[
                  { value: 'pending', label: tr('Pending Applications', 'অপেক্ষমাণ আবেদন') },
                  { value: 'approved', label: getStatusLabel(language, 'approved') },
                  { value: 'rejected', label: getStatusLabel(language, 'rejected') },
                  { value: 'suspended', label: getStatusLabel(language, 'suspended') },
                  { value: 'all', label: tr('All Applications', 'সব আবেদন') },
                ]}
              />
            </div>
          </div>

          {volunteers.filter((v) =>
            volAppFilter === 'all' ? true : v.volunteer_status === volAppFilter
          ).length === 0 ? (
            <EmptyState
              title={tr(
                'No Volunteer Applications Match Filter',
                'ফিল্টারের সাথে কোনো স্বেচ্ছাসেবক আবেদন মেলেনি'
              )}
              description={tr(
                'Switch the filter above to inspect previously approved or rejected applications.',
                'পূর্বে অনুমোদিত বা প্রত্যাখ্যাত আবেদন দেখতে উপরের ফিল্টার পরিবর্তন করুন।'
              )}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {volunteers
                .filter((v) =>
                  volAppFilter === 'all' ? true : v.volunteer_status === volAppFilter
                )
                .map((v) => (
                  <div key={v.id} className="neo-card rounded-2xl p-5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold">{cleanDisplayText(v.display_name)}</h3>
                        <p className="text-xs text-slate-500">
                          {v.email || v.uid} · {v.university_id.toUpperCase()}
                          {v.department ? ` · ${cleanDisplayText(v.department)}` : ''}
                          {v.student_id ? ` · ${tr('ID:', 'আইডি:')} ${v.student_id}` : ''}
                        </p>
                      </div>
                      <StatusLabel status={v.volunteer_status} />
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      {v.phone && (
                        <p>
                          {tr('Phone:', 'ফোন:')} {v.phone}
                        </p>
                      )}
                      <p>
                        {tr('Availability:', 'উপস্থিতির সময়:')}{' '}
                        {cleanDisplayText(v.availability || '') ||
                          tr('Not specified', 'উল্লেখ নেই')}
                      </p>
                      {v.preferred_station_id && (
                        <p>
                          {tr('Preferred Station:', 'পছন্দের স্টেশন:')} {v.preferred_station_id}
                        </p>
                      )}
                      {v.motivation && (
                        <p className="italic">&ldquo;{cleanDisplayText(v.motivation)}&rdquo;</p>
                      )}
                      {v.reviewed_by_name && (
                        <p className="text-slate-500 pt-1">
                          {tr('Last reviewed by', 'সর্বশেষ পর্যালোচনা করেছেন')}{' '}
                          {cleanDisplayText(v.reviewed_by_name)}
                          {v.reviewed_at
                            ? ` · ${new Date(timestampToMillis(v.reviewed_at)).toLocaleString()}`
                            : ''}
                          {v.rejection_reason
                            ? ` — ${tr('Reason:', 'কারণ:')} ${cleanDisplayText(v.rejection_reason)}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => openVolunteerModal(v)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
                      >
                        {tr('Review Application', 'আবেদন পর্যালোচনা')}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* TEAMS & LEADERBOARD */}
      {activeTab === 'teams' && (
        <div className="space-y-5">
          <div className="neo-surface rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-1 p-1 neo-inset rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setLbType('teams');
                  setLbPage(1);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  lbType === 'teams'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Teams', 'দলসমূহ')} ({sortedTeams.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setLbType('participants');
                  setLbPage(1);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  lbType === 'participants'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Participant Ranking', 'অংশগ্রহণকারী র‍্যাংকিং')} ({sortedLeaderboard.length})
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <input
                type="text"
                value={lbSearch}
                onChange={(e) => {
                  setLbSearch(e.target.value);
                  setLbPage(1);
                }}
                placeholder={tr('Search name, dept, team...', 'নাম, বিভাগ, দল খুঁজুন...')}
                className="px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
              <div className="w-48">
                <SearchableSelect
                  value={lbUni}
                  onChange={(v) => {
                    setLbUni(v);
                    setLbPage(1);
                  }}
                  options={[
                    { value: 'all', label: tr('All Universities', 'সব বিশ্ববিদ্যালয়') },
                    ...universityOptions,
                  ]}
                />
              </div>
            </div>
          </div>

          {lbType === 'teams' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {sortedTeams.map((t, idx) => (
                <div key={t.id} className="neo-card rounded-2xl p-5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold inline-flex items-center gap-1.5">
                        <span className="font-mono text-xs text-slate-400">#{idx + 1}</span>
                        {cleanDisplayText(t.name)}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {t.university_id.toUpperCase()} · {t.member_uids.length}{' '}
                        {tr('members', 'সদস্য')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteTeamTarget(t)}
                      className="text-xs text-rose-600 hover:underline"
                    >
                      {tr('Soft Delete', 'আর্কাইভ করুন')}
                    </button>
                  </div>
                  {t.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {cleanDisplayText(t.description)}
                    </p>
                  )}
                  <div className="pt-2 border-t border-emerald-900/10 dark:border-white/10 flex justify-between text-xs font-mono">
                    <span>
                      {t.total_verified_weight.toFixed(2)} {tr('kg', 'কেজি')}
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {t.total_points.toLocaleString()} {tr('pts', 'পয়েন্ট')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="neo-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                      <th className="py-3 px-4 font-medium">{tr('Rank', 'অবস্থান')}</th>
                      <th className="py-3 px-4 font-medium">
                        {tr('Participant', 'অংশগ্রহণকারী')}
                      </th>
                      <th className="py-3 px-4 font-medium">
                        {tr('University / Dept', 'বিশ্ববিদ্যালয় / বিভাগ')}
                      </th>
                      <th className="py-3 px-4 font-medium">{tr('Team', 'দল')}</th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Approved', 'অনুমোদিত')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Weight (kg)', 'ওজন (কেজি)')}
                      </th>
                      <th className="py-3 px-4 font-medium text-right">
                        {tr('Points', 'পয়েন্ট')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {sortedLeaderboard.slice((lbPage - 1) * 20, lbPage * 20).map((entry, idx) => (
                      <tr key={entry.id}>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          #{(lbPage - 1) * 20 + idx + 1}
                        </td>
                        <td className="py-2.5 px-4 font-medium">
                          {cleanDisplayText(entry.display_name)}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-500">
                          {entry.university_id.toUpperCase()}
                          {entry.department ? ` · ${cleanDisplayText(entry.department)}` : ''}
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          {cleanDisplayText(entry.team_name || '') || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs">
                          {entry.verified_count || 0}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs">
                          {entry.verified_weight.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {entry.points.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sortedLeaderboard.length > 20 && (
                <div className="px-4 py-3 border-t border-emerald-900/10 dark:border-emerald-400/10 flex justify-between text-xs">
                  <span>
                    {tr(
                      `Page ${lbPage} of ${Math.ceil(sortedLeaderboard.length / 20)}`,
                      `পৃষ্ঠা ${lbPage} / ${Math.ceil(sortedLeaderboard.length / 20)}`
                    )}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={lbPage <= 1}
                      onClick={() => setLbPage((p) => p - 1)}
                      className="px-2.5 py-1 rounded-lg neo-btn-secondary disabled:opacity-40"
                    >
                      {tr('Prev', 'পূর্ববর্তী')}
                    </button>
                    <button
                      type="button"
                      disabled={lbPage >= Math.ceil(sortedLeaderboard.length / 20)}
                      onClick={() => setLbPage((p) => p + 1)}
                      className="px-2.5 py-1 rounded-lg neo-btn-secondary disabled:opacity-40"
                    >
                      {tr('Next', 'পরবর্তী')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* UNIVERSITIES */}
      {activeTab === 'universities' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                await saveUniversity({
                  id: editUniId,
                  name: uniName,
                  short_name: uniShort,
                  location: uniLoc,
                  campus: uniCampus,
                  is_active: uniActive,
                });
                setEditUniId(undefined);
                setUniName('');
                setUniShort('');
                setUniLoc('');
                setUniCampus('');
                setUniActive(true);
                onSuccess(
                  editUniId
                    ? tr('University updated.', 'বিশ্ববিদ্যালয়ের তথ্য আপডেট হয়েছে।')
                    : tr('University added.', 'বিশ্ববিদ্যালয় যুক্ত হয়েছে।')
                );
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="lg:col-span-5 neo-surface rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold">
              {editUniId
                ? tr('Edit University', 'বিশ্ববিদ্যালয় সম্পাদনা')
                : tr('Add University / Campus', 'বিশ্ববিদ্যালয় / ক্যাম্পাস যুক্ত করুন')}
            </h3>
            <input
              type="text"
              required
              value={uniName}
              onChange={(e) => setUniName(e.target.value)}
              placeholder={tr('Full University Name', 'বিশ্ববিদ্যালয়ের পূর্ণ নাম')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <input
              type="text"
              required
              value={uniShort}
              onChange={(e) => setUniShort(e.target.value)}
              placeholder={tr('Short Name (e.g. BAUST)', 'সংক্ষিপ্ত নাম (যেমন BAUST)')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <input
              type="text"
              required
              value={uniLoc}
              onChange={(e) => setUniLoc(e.target.value)}
              placeholder={tr('City / Location', 'শহর / অবস্থান')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <input
              type="text"
              required
              value={uniCampus}
              onChange={(e) => setUniCampus(e.target.value)}
              placeholder={tr('Campus Name', 'ক্যাম্পাসের নাম')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <label className="inline-flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={uniActive}
                onChange={(e) => setUniActive(e.target.checked)}
              />
              {tr('Active for Registration & Submissions', 'নিবন্ধন ও জমাদানের জন্য সক্রিয়')}
            </label>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {editUniId
                  ? tr('Save Changes', 'পরিবর্তন সংরক্ষণ')
                  : tr('Add University', 'বিশ্ববিদ্যালয় যুক্ত করুন')}
              </button>
              {editUniId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditUniId(undefined);
                    setUniName('');
                    setUniShort('');
                    setUniLoc('');
                    setUniCampus('');
                  }}
                  className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
                >
                  {tr('Cancel', 'বাতিল')}
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-base font-semibold">
              {tr('Configured Universities', 'নিবন্ধিত বিশ্ববিদ্যালয়সমূহ')} ({universities.length})
            </h3>
            {universities.map((u: University) => (
              <div
                key={u.id}
                className="neo-card rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <h4 className="text-sm font-semibold">
                    {cleanDisplayText(u.short_name)} — {cleanDisplayText(u.name)}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {cleanDisplayText(u.campus)}, {cleanDisplayText(u.location)} ·{' '}
                    <StatusLabel status={u.is_active ? 'active' : 'inactive'} />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditUniId(u.id);
                    setUniName(u.name);
                    setUniShort(u.short_name);
                    setUniLoc(u.location);
                    setUniCampus(u.campus);
                    setUniActive(u.is_active);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-xl neo-btn-secondary"
                >
                  {tr('Edit', 'সম্পাদনা')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STATIONS, MAP & QR */}
      {activeTab === 'stations' && (
        <div className="space-y-6">
          <CampusMap stations={stations} universities={universities} />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                try {
                  await saveStation({
                    id: editStationId,
                    name: stName,
                    code: stCode,
                    university_id: stUniId || universities[0]?.id || 'baust',
                    location_name: stLoc,
                    latitude: parseFloat(stLat),
                    longitude: parseFloat(stLng),
                    accepted_categories: stCats,
                    operating_status: stStatus,
                    is_demo_coordinates: false,
                  });
                  setEditStationId(undefined);
                  setStName('');
                  setStCode('');
                  setStLoc('');
                  onSuccess(
                    editStationId
                      ? tr('Station updated.', 'স্টেশন আপডেট হয়েছে।')
                      : tr('Station created.', 'নতুন স্টেশন তৈরি হয়েছে।')
                  );
                } catch (err) {
                  onError(formatFriendlyFirestoreError(err, language));
                } finally {
                  setBusy(false);
                }
              }}
              className="lg:col-span-5 neo-surface rounded-2xl p-5 space-y-3 h-fit"
            >
              <h3 className="text-base font-semibold">
                {editStationId
                  ? tr('Edit Collection Station', 'সংগ্রহ স্টেশন সম্পাদনা')
                  : tr('Add Collection Station', 'নতুন সংগ্রহ স্টেশন যোগ করুন')}
              </h3>
              <input
                type="text"
                required
                value={stName}
                onChange={(e) => setStName(e.target.value)}
                placeholder={tr('Station Name', 'স্টেশনের নাম')}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={stCode}
                  onChange={(e) => setStCode(e.target.value)}
                  placeholder={tr('Code (ST-09)', 'কোড (ST-09)')}
                  className="px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <SearchableSelect
                  value={stUniId}
                  onChange={setStUniId}
                  options={universityOptions}
                  placeholder={tr('University', 'বিশ্ববিদ্যালয়')}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={stLoc}
                  onChange={(e) => setStLoc(e.target.value)}
                  placeholder={tr('Campus Location', 'ক্যাম্পাসের অবস্থান')}
                  className="px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <SearchableSelect
                  value={stStatus}
                  onChange={(v) => setStStatus(v as StationOperatingStatus)}
                  options={[
                    { value: 'open', label: getStatusLabel(language, 'open') },
                    { value: 'busy', label: getStatusLabel(language, 'busy') },
                    { value: 'maintenance', label: getStatusLabel(language, 'maintenance') },
                    { value: 'closed', label: getStatusLabel(language, 'closed') },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  value={stLat}
                  onChange={(e) => setStLat(e.target.value)}
                  placeholder={tr('Latitude', 'অক্ষাংশ')}
                  className="px-3 py-2 text-sm font-mono rounded-xl neo-inset"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={stLng}
                  onChange={(e) => setStLng(e.target.value)}
                  placeholder={tr('Longitude', 'দ্রাঘিমাংশ')}
                  className="px-3 py-2 text-sm font-mono rounded-xl neo-inset"
                />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {WASTE_CATEGORIES.map((c) => (
                  <label key={c} className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={stCats.includes(c)}
                      onChange={(e) =>
                        setStCats((prev) =>
                          e.target.checked ? [...prev, c] : prev.filter((x) => x !== c)
                        )
                      }
                    />
                    {getCategoryLabel(language, c)}
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
                >
                  {editStationId
                    ? tr('Save Station', 'স্টেশন সংরক্ষণ')
                    : tr('Create Station', 'স্টেশন তৈরি করুন')}
                </button>
                {editStationId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditStationId(undefined);
                      setStName('');
                      setStCode('');
                      setStLoc('');
                    }}
                    className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
                  >
                    {tr('Cancel', 'বাতিল')}
                  </button>
                )}
              </div>
            </form>

            <div className="lg:col-span-7 space-y-3">
              <h3 className="text-base font-semibold">
                {tr('Stations', 'স্টেশনসমূহ')} ({stations.length})
              </h3>
              <div className="space-y-2.5">
                {stations.map((s) => (
                  <div
                    key={s.id}
                    className="neo-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <h4 className="text-sm font-semibold">
                        {s.code} — {cleanDisplayText(s.name)}
                      </h4>
                      <p className="text-xs text-slate-500">
                        {cleanDisplayText(s.location_name)} ·{' '}
                        <StatusLabel status={s.operating_status} /> ·{' '}
                        {tr('Volunteers:', 'স্বেচ্ছাসেবক:')} {s.assigned_volunteer_uids.length}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={tr(
                          `Operating status for ${cleanDisplayText(s.name)}`,
                          `${cleanDisplayText(s.name)}-এর অবস্থা`
                        )}
                        value={s.operating_status}
                        onChange={async (e) => {
                          try {
                            await updateStationStatus(
                              s.id,
                              e.target.value as StationOperatingStatus
                            );
                            onSuccess(
                              tr(
                                `Updated ${s.code} status.`,
                                `${s.code} স্টেশনের অবস্থা আপডেট হয়েছে।`
                              )
                            );
                          } catch (err) {
                            onError(formatFriendlyFirestoreError(err, language));
                          }
                        }}
                        className="px-2 py-1 text-xs rounded-lg neo-inset"
                      >
                        <option value="open">{getStatusLabel(language, 'open')}</option>
                        <option value="busy">{getStatusLabel(language, 'busy')}</option>
                        <option value="maintenance">
                          {getStatusLabel(language, 'maintenance')}
                        </option>
                        <option value="closed">{getStatusLabel(language, 'closed')}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setEditStationId(s.id);
                          setStName(s.name);
                          setStCode(s.code);
                          setStUniId(s.university_id);
                          setStLoc(s.location_name);
                          setStLat(String(s.latitude));
                          setStLng(String(s.longitude));
                          setStCats(s.accepted_categories);
                          setStStatus(s.operating_status);
                        }}
                        className="px-2.5 py-1 text-xs rounded-lg neo-btn-secondary"
                      >
                        {tr('Edit', 'সম্পাদনা')}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const tok = await generateStationQrToken(s.id, s.code);
                            setLatestQrModal({
                              token: tok.id,
                              stationLabel: `${s.code} — ${cleanDisplayText(s.name)}`,
                            });
                            onSuccess(
                              tr(
                                `Generated Station QR Token ${tok.id}.`,
                                `স্টেশন কিউআর টোকেন ${tok.id} তৈরি হয়েছে।`
                              )
                            );
                          } catch (err) {
                            onError(formatFriendlyFirestoreError(err, language));
                          }
                        }}
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-800 text-white"
                      >
                        {tr('QR Token', 'কিউআর টোকেন')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {qrTokens.length > 0 && (
                <div className="neo-card rounded-2xl p-4 space-y-3 mt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold">
                      {tr('Station QR Tokens', 'স্টেশন কিউআর টোকেনসমূহ')} ({qrTokens.filter((tk) => isQrTokenUsable(tk)).length}{' '}
                      {tr('active', 'সক্রিয়')})
                    </h4>
                  </div>
                  <div className="divide-y divide-emerald-900/10 dark:divide-white/10">
                    {qrTokens.slice(0, 12).map((tk) => {
                      const usable = isQrTokenUsable(tk);
                      const expMs = timestampToMillis(tk.expires_at);
                      return (
                        <div
                          key={tk.id}
                          className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-mono font-semibold">{tk.station_code || tk.station_id}</span>{' '}
                            <span className="font-mono text-slate-500">· {tk.id}</span>
                            {expMs > 0 && (
                              <span className="text-slate-500 ml-2">
                                {tr('Expires:', 'মেয়াদ:')} {new Date(expMs).toLocaleString()}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusLabel status={usable ? 'active' : 'closed'} />
                            {tk.is_active && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    await deactivateStationQrToken(tk.id);
                                    onSuccess(
                                      tr(
                                        `Deactivated QR token ${tk.id}.`,
                                        `কিউআর টোকেন ${tk.id} নিষ্ক্রিয় করা হয়েছে।`
                                      )
                                    );
                                  } catch (err) {
                                    onError(formatFriendlyFirestoreError(err, language));
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="px-2 py-0.5 text-xs font-semibold rounded-lg text-rose-700 dark:text-rose-400 hover:underline disabled:opacity-50"
                              >
                                {tr('Deactivate', 'নিষ্ক্রিয় করুন')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SHIFTS & ATTENDANCE */}
      {activeTab === 'shifts_attendance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                const st = stations.find((s) => s.id === shiftStationId);
                const startD = shiftStart ? new Date(shiftStart) : new Date();
                const endD = new Date(
                  startD.getTime() + parseFloat(shiftHours || '4') * 3600000
                );
                await createShift({
                  station_id: shiftStationId,
                  station_name: cleanDisplayText(st?.name || shiftStationId),
                  university_id: st?.university_id || 'baust',
                  volunteer_uids: volunteers
                    .filter((v) => v.assigned_station_ids.includes(shiftStationId))
                    .map((v) => v.uid),
                  start_time: startD,
                  end_time: endD,
                });
                onSuccess(tr('Shift scheduled.', 'শিফট নির্ধারিত হয়েছে।'));
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="lg:col-span-4 neo-surface rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold">
              {tr('Schedule Station Shift', 'স্টেশন শিফট নির্ধারণ')}
            </h3>
            <SearchableSelect
              label={tr('Collection Station', 'সংগ্রহ স্টেশন')}
              value={shiftStationId}
              onChange={setShiftStationId}
              options={stationOptions}
            />
            <input
              type="datetime-local"
              required
              value={shiftStart}
              onChange={(e) => setShiftStart(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <input
              type="number"
              min="1"
              max="12"
              value={shiftHours}
              onChange={(e) => setShiftHours(e.target.value)}
              placeholder={tr('Duration hours', 'সময়কাল (ঘণ্টা)')}
              className="w-full px-3 py-2 text-sm font-mono rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Create Shift', 'শিফট তৈরি করুন')}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            <h3 className="text-base font-semibold">
              {tr('Scheduled Shifts', 'নির্ধারিত শিফট')} ({shifts.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {shifts.slice(0, 12).map((sh) => (
                <div key={sh.id} className="neo-card rounded-2xl p-4 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold">
                      {cleanDisplayText(sh.station_name || sh.station_id)}
                    </span>
                    <StatusLabel status={sh.shift_status} />
                  </div>
                  <p className="text-slate-500">
                    {new Date(timestampToMillis(sh.start_time)).toLocaleString()} →{' '}
                    {new Date(timestampToMillis(sh.end_time)).toLocaleTimeString()}
                  </p>
                  <p className="font-mono text-slate-500">
                    {tr('Volunteers assigned:', 'নির্ধারিত স্বেচ্ছাসেবক:')}{' '}
                    {sh.volunteer_uids.length}
                  </p>
                </div>
              ))}
            </div>

            <h3 className="text-base font-semibold pt-2">
              {tr('Volunteer Attendance Logs', 'স্বেচ্ছাসেবক উপস্থিতি লগ')} ({attendance.length})
            </h3>
            <div className="neo-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                      <th className="py-2.5 px-4 font-medium">{tr('Volunteer', 'স্বেচ্ছাসেবক')}</th>
                      <th className="py-2.5 px-4 font-medium">{tr('Station', 'স্টেশন')}</th>
                      <th className="py-2.5 px-4 font-medium">{tr('Status', 'অবস্থা')}</th>
                      <th className="py-2.5 px-4 font-medium">{tr('Check-in', 'চেক-ইন')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {attendance.slice(0, 25).map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 px-4 text-xs font-medium">
                          {cleanDisplayText(a.volunteer_name || a.volunteer_uid)}
                        </td>
                        <td className="py-2 px-4 text-xs font-mono text-slate-500">
                          {a.station_id}
                        </td>
                        <td className="py-2 px-4">
                          <StatusLabel status={a.attendance_status} />
                        </td>
                        <td className="py-2 px-4 text-xs text-slate-500">
                          {a.check_in
                            ? new Date(timestampToMillis(a.check_in)).toLocaleString()
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WASTE INVENTORY & RECYCLER HANDOVERS */}
      {activeTab === 'waste_inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                const st = stations.find((s) => s.id === hoStationId);
                await recordHandoverTransaction({
                  stationId: hoStationId,
                  stationName: cleanDisplayText(st?.name || hoStationId),
                  wasteCategory: hoCategory,
                  weight: parseFloat(hoWeight),
                  receivedBy: hoReceiver,
                  notes: hoNotes,
                });
                setHoWeight('');
                setHoReceiver('');
                setHoNotes('');
                onSuccess(
                  tr(
                    'Recycler handover recorded and station inventory updated.',
                    'রিসাইক্লার হস্তান্তর রেকর্ড হয়েছে এবং স্টেশন ইনভেন্টরি আপডেট হয়েছে।'
                  )
                );
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="lg:col-span-5 neo-surface rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold">
              {tr('Record Recycler Handover', 'রিসাইক্লার হস্তান্তর নথিভুক্ত করুন')}
            </h3>
            <SearchableSelect
              label={tr('Collection Station', 'সংগ্রহ স্টেশন')}
              value={hoStationId}
              onChange={setHoStationId}
              options={stationOptions}
            />
            <div className="grid grid-cols-2 gap-2">
              <SearchableSelect
                label={tr('Category', 'ধরন')}
                value={hoCategory}
                onChange={(v) => setHoCategory(v as WasteCategory)}
                options={WASTE_CATEGORIES.map((c) => ({
                  value: c,
                  label: getCategoryLabel(language, c),
                }))}
              />
              <div>
                <label className="block text-xs font-medium mb-1">
                  {tr('Weight (kg)', 'ওজন (কেজি)')}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={hoWeight}
                  onChange={(e) => setHoWeight(e.target.value)}
                  placeholder={tr('Weight (kg)', 'ওজন (কেজি)')}
                  className="w-full px-3 py-2 text-sm font-mono rounded-xl neo-inset"
                />
              </div>
            </div>
            <input
              type="text"
              required
              value={hoReceiver}
              onChange={(e) => setHoReceiver(e.target.value)}
              placeholder={tr('Authorized Recycler / Partner', 'অনুমোদিত রিসাইক্লার / অংশীদার')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <textarea
              rows={2}
              value={hoNotes}
              onChange={(e) => setHoNotes(e.target.value)}
              placeholder={tr('Batch / manifest notes...', 'ব্যাচ / ম্যানিফেস্ট নোট...')}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Record Handover', 'হস্তান্তর নথিভুক্ত করুন')}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {tr('Station Waste Inventory', 'স্টেশন বর্জ্য ইনভেন্টরি')} ({inventory.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'greenfest_inventory',
                    ['Station', 'Category', 'Current Weight Kg'],
                    inventory.map((i) => [
                      cleanDisplayText(i.station_name || i.station_id),
                      i.waste_category,
                      i.current_weight,
                    ])
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {tr('Export CSV', 'CSV ডাউনলোড')}
              </button>
            </div>
            <div className="neo-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                      <th className="py-2.5 px-4 font-medium">{tr('Station', 'স্টেশন')}</th>
                      <th className="py-2.5 px-4 font-medium">{tr('Category', 'ধরন')}</th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        {tr('Stock (kg)', 'মজুদ (কেজি)')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {inventory.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-4 text-xs font-medium">
                          {cleanDisplayText(item.station_name || item.station_id)}
                        </td>
                        <td className="py-2 px-4 text-xs">
                          {getCategoryLabel(language, item.waste_category)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono font-semibold">
                          {item.current_weight.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <h3 className="text-base font-semibold pt-2">
              {tr('Recent Handovers', 'সাম্প্রতিক হস্তান্তর')} ({handovers.length})
            </h3>
            <div className="space-y-2">
              {handovers.slice(0, 12).map((h) => (
                <div
                  key={h.id}
                  className="neo-card rounded-2xl p-3 flex justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {cleanDisplayText(h.station_name || h.station_id)} ·{' '}
                      {getCategoryLabel(language, h.waste_category)} ({h.weight}{' '}
                      {tr('kg', 'কেজি')})
                    </p>
                    <p className="text-slate-500">
                      {tr('To:', 'গ্রহীতা:')} {cleanDisplayText(h.received_by)}
                    </p>
                  </div>
                  <StatusLabel status={h.handover_status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* REWARDS & CLAIMS */}
      {activeTab === 'rewards' && (
        <div className="space-y-5">
          <div className="neo-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 neo-inset rounded-xl">
              <button
                type="button"
                onClick={() => setRewardSubTab('claims')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  rewardSubTab === 'claims'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Reward Claims Queue', 'পুরস্কার দাবি তালিকা')} ({claims.length})
              </button>
              <button
                type="button"
                onClick={() => setRewardSubTab('catalog')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  rewardSubTab === 'catalog'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Reward Catalog', 'পুরস্কার ক্যাটালগ')} ({catalog.length})
              </button>
            </div>
          </div>

          {rewardSubTab === 'claims' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  {tr('Reward Claims Queue', 'পুরস্কার দাবি তালিকা')}
                </h2>
                <div className="w-48">
                  <SearchableSelect
                    value={claimFilter}
                    onChange={(v) => setClaimFilter(v as 'all' | RewardClaim['claim_status'])}
                    options={[
                      { value: 'all', label: tr('All Claims', 'সব দাবি') },
                      { value: 'pending', label: getStatusLabel(language, 'pending') },
                      { value: 'approved', label: getStatusLabel(language, 'approved') },
                      { value: 'fulfilled', label: getStatusLabel(language, 'fulfilled') },
                      { value: 'rejected', label: getStatusLabel(language, 'rejected') },
                    ]}
                  />
                </div>
              </div>
              <div className="space-y-2.5">
                {claims
                  .filter((c) => (claimFilter === 'all' ? true : c.claim_status === claimFilter))
                  .map((cl) => (
                    <div
                      key={cl.id}
                      className="neo-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-semibold">
                          {cleanDisplayText(cl.reward_name || cl.reward_id)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {cleanDisplayText(cl.participant_name || cl.participant_uid)} ·{' '}
                          {cl.points_spent} {tr('pts', 'পয়েন্ট')} ·{' '}
                          <StatusLabel status={cl.claim_status} />
                        </p>
                      </div>
                      {(cl.claim_status === 'pending' || cl.claim_status === 'approved') && (
                        <div className="flex gap-2">
                          {cl.claim_status === 'pending' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await processRewardClaimTransaction({
                                    claimId: cl.id,
                                    nextStatus: 'approved',
                                  });
                                  onSuccess(
                                    tr('Claim marked approved.', 'দাবি অনুমোদিত হয়েছে।')
                                  );
                                } catch (err) {
                                  onError(formatFriendlyFirestoreError(err, language));
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 text-xs rounded-lg border border-emerald-400 text-emerald-800 dark:text-emerald-300"
                            >
                              {tr('Approve', 'অনুমোদন')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await processRewardClaimTransaction({
                                  claimId: cl.id,
                                  nextStatus: 'fulfilled',
                                });
                                onSuccess(
                                  tr('Claim marked fulfilled.', 'পুরস্কার প্রদান সম্পন্ন হয়েছে।')
                                );
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2.5 py-1 text-xs rounded-lg bg-emerald-800 text-white"
                          >
                            {tr('Fulfill', 'সম্পন্ন করুন')}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRejectClaimTarget(cl)}
                            className="px-2.5 py-1 text-xs rounded-lg border border-rose-300 text-rose-700"
                          >
                            {tr('Reject + Refund', 'প্রত্যাখ্যান ও ফেরত')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  try {
                    await saveRewardCatalogItem({
                      id: editRewardId,
                      name: rewName,
                      description: rewDesc,
                      points_required: parseInt(rewPts, 10),
                      available_quantity: parseInt(rewQty, 10),
                      image_url: rewImg.trim() || undefined,
                      is_active: rewActive,
                    });
                    setEditRewardId(undefined);
                    setRewName('');
                    setRewDesc('');
                    setRewImg('');
                    setRewActive(true);
                    onSuccess(
                      editRewardId
                        ? tr('Reward item updated.', 'পুরস্কার আইটেম আপডেট হয়েছে।')
                        : tr('Reward item created.', 'নতুন পুরস্কার আইটেম তৈরি হয়েছে।')
                    );
                  } catch (err) {
                    onError(formatFriendlyFirestoreError(err, language));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="lg:col-span-5 neo-surface rounded-2xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-base font-semibold">
                  {editRewardId
                    ? tr('Edit Reward Item', 'পুরস্কার সম্পাদনা')
                    : tr('Add Reward Catalog Item', 'নতুন পুরস্কার যোগ করুন')}
                </h3>
                <input
                  type="text"
                  required
                  value={rewName}
                  onChange={(e) => setRewName(e.target.value)}
                  placeholder={tr('Reward Name', 'পুরস্কারের নাম')}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <textarea
                  rows={2}
                  required
                  value={rewDesc}
                  onChange={(e) => setRewDesc(e.target.value)}
                  placeholder={tr('Description', 'বিবরণ')}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="1"
                    required
                    value={rewPts}
                    onChange={(e) => setRewPts(e.target.value)}
                    placeholder={tr('Points Required', 'প্রয়োজনীয় পয়েন্ট')}
                    className="px-3 py-2 text-sm font-mono rounded-xl neo-inset"
                  />
                  <input
                    type="number"
                    min="0"
                    required
                    value={rewQty}
                    onChange={(e) => setRewQty(e.target.value)}
                    placeholder={tr('Stock Qty', 'মজুদ সংখ্যা')}
                    className="px-3 py-2 text-sm font-mono rounded-xl neo-inset"
                  />
                </div>
                <input
                  type="text"
                  value={rewImg}
                  onChange={(e) => setRewImg(e.target.value)}
                  placeholder={tr(
                    'Optional Image URL (/src/assets/... or https://...)',
                    'ঐচ্ছিক ছবির লিংক (/src/assets/... অথবা https://...)'
                  )}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={rewActive}
                    onChange={(e) => setRewActive(e.target.checked)}
                  />
                  {tr('Active for Participant Claims', 'অংশগ্রহণকারীর দাবির জন্য সক্রিয়')}
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
                  >
                    {editRewardId
                      ? tr('Save Reward', 'পুরস্কার সংরক্ষণ')
                      : tr('Create Reward', 'পুরস্কার তৈরি করুন')}
                  </button>
                  {editRewardId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditRewardId(undefined);
                        setRewName('');
                        setRewDesc('');
                        setRewImg('');
                      }}
                      className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
                    >
                      {tr('Cancel', 'বাতিল')}
                    </button>
                  )}
                </div>
              </form>

              <div className="lg:col-span-7 space-y-3">
                <h3 className="text-base font-semibold">
                  {tr('Reward Catalog', 'পুরস্কার ক্যাটালগ')} ({catalog.length})
                </h3>
                {catalog.map((item) => (
                  <div
                    key={item.id}
                    className="neo-card rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <h4 className="text-sm font-semibold">{cleanDisplayText(item.name)}</h4>
                      <p className="text-xs text-slate-500">
                        {item.points_required} {tr('pts', 'পয়েন্ট')} ·{' '}
                        {tr('Stock:', 'মজুদ:')} {item.available_quantity} ·{' '}
                        <StatusLabel status={item.is_active ? 'active' : 'inactive'} />
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditRewardId(item.id);
                        setRewName(item.name);
                        setRewDesc(item.description);
                        setRewPts(String(item.points_required));
                        setRewQty(String(item.available_quantity));
                        setRewImg(item.image_url || '');
                        setRewActive(item.is_active);
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-xl neo-btn-secondary"
                    >
                      {tr('Edit', 'সম্পাদনা')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* COMMUNICATIONS: ANNOUNCEMENTS, TICKETS & INCIDENTS */}
      {activeTab === 'communications' && (
        <div className="space-y-5">
          <div className="neo-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 neo-inset rounded-xl">
              <button
                type="button"
                onClick={() => setCommSubTab('announcements')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  commSubTab === 'announcements'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Announcements', 'ঘোষণা')} ({announcements.length})
              </button>
              <button
                type="button"
                onClick={() => setCommSubTab('tickets')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  commSubTab === 'tickets'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Support Tickets', 'সহায়তা টিকেট')} ({tickets.length})
              </button>
              <button
                type="button"
                onClick={() => setCommSubTab('incidents')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                  commSubTab === 'incidents'
                    ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr('Station Incidents', 'স্টেশন ঘটনা')} ({incidents.length})
              </button>
            </div>
          </div>

          {commSubTab === 'announcements' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  try {
                    await saveAnnouncement({
                      id: editAnnId,
                      title: annTitle,
                      content: annContent,
                      audience: annAudience,
                      status: annStatus,
                    });
                    setEditAnnId(undefined);
                    setAnnTitle('');
                    setAnnContent('');
                    setAnnAudience('all');
                    setAnnStatus('published');
                    onSuccess(
                      editAnnId
                        ? tr('Announcement updated.', 'ঘোষণা আপডেট হয়েছে।')
                        : tr('Announcement published.', 'ঘোষণা প্রকাশিত হয়েছে।')
                    );
                  } catch (err) {
                    onError(formatFriendlyFirestoreError(err, language));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="lg:col-span-5 neo-surface rounded-2xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-base font-semibold">
                  {editAnnId
                    ? tr('Edit Announcement', 'ঘোষণা সম্পাদনা')
                    : tr('Publish Campus Announcement', 'ক্যাম্পাস ঘোষণা প্রকাশ করুন')}
                </h3>
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder={tr('Headline', 'শিরোনাম')}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <textarea
                  rows={4}
                  required
                  value={annContent}
                  onChange={(e) => setAnnContent(e.target.value)}
                  placeholder={tr('Announcement body...', 'ঘোষণার বিবরণ লিখুন...')}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={annAudience}
                    onChange={(e) => setAnnAudience(e.target.value as AnnouncementAudience)}
                    className="px-3 py-2 text-sm rounded-xl neo-inset"
                  >
                    <option value="all">{tr('All Audience', 'সর্বসাধারণ')}</option>
                    <option value="participants">{tr('Participants', 'অংশগ্রহণকারী')}</option>
                    <option value="volunteers">{tr('Volunteers', 'স্বেচ্ছাসেবক')}</option>
                    <option value="staff">{tr('Staff', 'স্টাফ')}</option>
                  </select>
                  <select
                    value={annStatus}
                    onChange={(e) => setAnnStatus(e.target.value as AnnouncementStatus)}
                    className="px-3 py-2 text-sm rounded-xl neo-inset"
                  >
                    <option value="published">{getStatusLabel(language, 'published')}</option>
                    <option value="draft">{getStatusLabel(language, 'draft')}</option>
                    <option value="archived">{getStatusLabel(language, 'archived')}</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
                  >
                    {editAnnId
                      ? tr('Save Announcement', 'ঘোষণা সংরক্ষণ')
                      : tr('Publish', 'প্রকাশ করুন')}
                  </button>
                  {editAnnId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditAnnId(undefined);
                        setAnnTitle('');
                        setAnnContent('');
                      }}
                      className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
                    >
                      {tr('Cancel', 'বাতিল')}
                    </button>
                  )}
                </div>
              </form>

              <div className="lg:col-span-7 space-y-3">
                {announcements.map((a) => (
                  <div key={a.id} className="neo-card rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold">{cleanDisplayText(a.title)}</h4>
                      <div className="flex items-center gap-2">
                        <StatusLabel status={a.status} />
                        <button
                          type="button"
                          onClick={() => {
                            setEditAnnId(a.id);
                            setAnnTitle(a.title);
                            setAnnContent(a.content);
                            setAnnAudience(a.audience);
                            setAnnStatus(a.status);
                          }}
                          className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          {tr('Edit', 'সম্পাদনা')}
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {cleanDisplayText(a.content)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {commSubTab === 'tickets' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  {tr('Support Tickets', 'সহায়তা টিকেট')}
                </h2>
                <div className="w-48">
                  <SearchableSelect
                    value={ticketFilter}
                    onChange={setTicketFilter}
                    options={[
                      { value: 'all', label: tr('All Statuses', 'সব অবস্থা') },
                      { value: 'open', label: getStatusLabel(language, 'open') },
                      { value: 'in_progress', label: getStatusLabel(language, 'in_progress') },
                      { value: 'resolved', label: getStatusLabel(language, 'resolved') },
                      { value: 'closed', label: getStatusLabel(language, 'closed') },
                    ]}
                  />
                </div>
              </div>
              <div className="space-y-3">
                {tickets
                  .filter((t) => (ticketFilter === 'all' ? true : t.status === ticketFilter))
                  .map((t) => (
                    <div key={t.id} className="neo-card rounded-2xl p-4 space-y-2">
                      <div className="flex justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold">{cleanDisplayText(t.subject)}</p>
                          <p className="text-xs text-slate-500">
                            {cleanDisplayText(t.creator_name || t.created_by)} ·{' '}
                            {t.category === 'contribution'
                              ? tr('Contribution', 'জমাদান')
                              : t.category === 'rewards'
                              ? tr('Rewards', 'পুরস্কার')
                              : t.category === 'station'
                              ? tr('Station Feedback', 'স্টেশন মতামত')
                              : t.category === 'account'
                              ? tr('Account / Technical', 'অ্যাকাউন্ট / প্রযুক্তিগত')
                              : tr('Other', 'অন্যান্য')}
                          </p>
                        </div>
                        <StatusLabel status={t.status} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {cleanDisplayText(t.description)}
                      </p>
                      {t.status !== 'resolved' && t.status !== 'closed' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={resolutionNotes[t.id] || ''}
                            onChange={(e) =>
                              setResolutionNotes((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            placeholder={tr('Resolution note...', 'সমাধানের নোট...')}
                            className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs rounded-lg neo-inset"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateTicketStatus({
                                  ticketId: t.id,
                                  status: 'in_progress',
                                  resolution_notes: resolutionNotes[t.id],
                                });
                                onSuccess(
                                  tr('Ticket marked in progress.', 'টিকেটটি চলমান হিসেবে চিহ্নিত হয়েছে।')
                                );
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              }
                            }}
                            className="px-2.5 py-1 text-xs rounded-lg neo-btn-secondary"
                          >
                            {tr('In Progress', 'চলমান')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateTicketStatus({
                                  ticketId: t.id,
                                  status: 'resolved',
                                  resolution_notes: resolutionNotes[t.id] || 'Resolved by Admin',
                                });
                                onSuccess(tr('Ticket resolved.', 'টিকেট সমাধান হয়েছে।'));
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              }
                            }}
                            className="px-2.5 py-1 text-xs rounded-lg bg-emerald-800 text-white"
                          >
                            {tr('Resolve', 'সমাধান করুন')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}

          {commSubTab === 'incidents' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  {tr('Station Incidents', 'স্টেশন ঘটনাসমূহ')}
                </h2>
                <div className="w-48">
                  <SearchableSelect
                    value={incidentFilter}
                    onChange={setIncidentFilter}
                    options={[
                      { value: 'all', label: tr('All Statuses', 'সব অবস্থা') },
                      { value: 'open', label: getStatusLabel(language, 'open') },
                      { value: 'investigating', label: getStatusLabel(language, 'investigating') },
                      { value: 'resolved', label: getStatusLabel(language, 'resolved') },
                    ]}
                  />
                </div>
              </div>
              <div className="space-y-3">
                {incidents
                  .filter((i) => (incidentFilter === 'all' ? true : i.status === incidentFilter))
                  .map((inc) => (
                    <div key={inc.id} className="neo-card rounded-2xl p-4 space-y-2">
                      <div className="flex justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold">
                            {cleanDisplayText(inc.station_name || inc.station_id)} ·{' '}
                            {inc.incident_type === 'overflow'
                              ? tr('Bin Overflow', 'বিন পূর্ণ')
                              : inc.incident_type === 'contamination'
                              ? tr('Contamination', 'দূষণ')
                              : inc.incident_type === 'equipment'
                              ? tr('Equipment Issue', 'সরঞ্জাম সমস্যা')
                              : inc.incident_type === 'safety'
                              ? tr('Safety Hazard', 'নিরাপত্তা ঝুঁকি')
                              : tr('Other', 'অন্যান্য')}{' '}
                            ({getStatusLabel(language, inc.severity)})
                          </p>
                          <p className="text-xs text-slate-500">
                            {tr('Reported by', 'প্রতিবেদনকারী')}{' '}
                            {cleanDisplayText(inc.reporter_name || inc.reported_by)}
                          </p>
                        </div>
                        <StatusLabel status={inc.status} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {cleanDisplayText(inc.description)}
                      </p>
                      {inc.status !== 'resolved' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={resolutionNotes[inc.id] || ''}
                            onChange={(e) =>
                              setResolutionNotes((prev) => ({
                                ...prev,
                                [inc.id]: e.target.value,
                              }))
                            }
                            placeholder={tr(
                              'Investigation / resolution note...',
                              'তদন্ত / সমাধানের নোট...'
                            )}
                            className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs rounded-lg neo-inset"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateIncidentStatus({
                                  incidentId: inc.id,
                                  status: 'investigating',
                                  resolution_notes: resolutionNotes[inc.id],
                                });
                                onSuccess(
                                  tr(
                                    'Incident marked investigating.',
                                    'ঘটনাটি তদন্তাধীন হিসেবে চিহ্নিত হয়েছে।'
                                  )
                                );
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              }
                            }}
                            className="px-2.5 py-1 text-xs rounded-lg neo-btn-secondary"
                          >
                            {tr('Investigate', 'তদন্ত করুন')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateIncidentStatus({
                                  incidentId: inc.id,
                                  status: 'resolved',
                                  resolution_notes: resolutionNotes[inc.id] || 'Resolved by Admin',
                                });
                                onSuccess(tr('Incident resolved.', 'ঘটনাটি সমাধান হয়েছে।'));
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              }
                            }}
                            className="px-2.5 py-1 text-xs rounded-lg bg-emerald-800 text-white"
                          >
                            {tr('Resolve', 'সমাধান করুন')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Generated Station QR Modal */}
      {latestQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm neo-surface rounded-3xl p-6 space-y-4 text-center">
            <h3 className="text-base font-bold">{latestQrModal.stationLabel}</h3>
            <p className="text-xs text-slate-500">
              {tr(
                "Scan this QR code inside the Volunteer Portal QR Scanner to jump directly to this station's intake desk.",
                'সরাসরি এই স্টেশনের ইনটেক ডেস্কে যেতে স্বেচ্ছাসেবক পোর্টালের কিউআর স্ক্যানারে এই কোডটি স্ক্যান করুন।'
              )}
            </p>
            <div className="flex justify-center">
              <QrCodeSvg value={latestQrModal.token} size={200} />
            </div>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-300 select-all">
              {latestQrModal.token}
            </p>
            <p className="text-[11px] text-slate-500">
              {tr(
                'Valid for 24 hours. Deactivate anytime from the Stations & QR panel.',
                '২৪ ঘণ্টার জন্য বৈধ। স্টেশন ও কিউআর প্যানেল থেকে যেকোনো সময় নিষ্ক্রিয় করা যাবে।'
              )}
            </p>
            <button
              type="button"
              onClick={() => setLatestQrModal(null)}
              className="w-full py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Done', 'সম্পন্ন')}
            </button>
          </div>
        </div>
      )}

      {/* Volunteer Review / Station Assignment Modal */}
      {reviewVol && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveVolunteerDecision}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold">
                {tr('Review Volunteer:', 'স্বেচ্ছাসেবক পর্যালোচনা:')}{' '}
                {cleanDisplayText(revDisplayName || reviewVol.display_name)}
              </h3>
              <p className="text-xs text-slate-500">
                {reviewVol.email || reviewVol.uid} · {reviewVol.university_id.toUpperCase()}
              </p>
              {hasDemoVolunteerNamePattern(reviewVol.display_name) && (
                <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                  {tr(
                    `Stored volunteer record currently contains "${reviewVol.display_name}". Update the Display Name below to clean up the roster record.`,
                    `স্বেচ্ছাসেবক রেকর্ডে বর্তমানে "${reviewVol.display_name}" সংরক্ষিত আছে। নিচে সঠিক নাম লিখে আপডেট করুন।`
                  )}
                </p>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium">
                  {tr('Volunteer Display Name *', 'স্বেচ্ছাসেবকের নাম *')}
                </label>
                {userByUidMap.get(reviewVol.uid)?.full_name &&
                  userByUidMap.get(reviewVol.uid)?.full_name?.trim() !== revDisplayName.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setRevDisplayName(userByUidMap.get(reviewVol.uid)?.full_name?.trim() || '')
                      }
                      className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      {tr('Use User Profile Name', 'প্রোফাইলের নাম ব্যবহার করুন')}
                    </button>
                  )}
              </div>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={revDisplayName}
                onChange={(e) => setRevDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {tr('Volunteer Status', 'স্বেচ্ছাসেবক অবস্থা')}
              </label>
              <select
                value={revStatus}
                onChange={(e) => setRevStatus(e.target.value as VolunteerStatus)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              >
                <option value="pending">{getStatusLabel(language, 'pending')}</option>
                <option value="approved">{getStatusLabel(language, 'approved')}</option>
                <option value="rejected">{getStatusLabel(language, 'rejected')}</option>
                <option value="suspended">{getStatusLabel(language, 'suspended')}</option>
              </select>
            </div>
            {revStatus === 'approved' && (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {tr('Assign Stations', 'স্টেশন নির্ধারণ করুন')}
                  </label>
                  <div className="max-h-40 overflow-y-auto neo-inset rounded-xl p-2.5 space-y-1.5">
                    {stations.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={revStations.includes(s.id)}
                          onChange={(e) =>
                            setRevStations((prev) =>
                              e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)
                            )
                          }
                        />
                        {s.code} — {cleanDisplayText(s.name)}
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {tr('Assigned Zones', 'নির্ধারিত এলাকা')}
                  </label>
                  <input
                    type="text"
                    value={revZones}
                    onChange={(e) => setRevZones(e.target.value)}
                    placeholder={tr('Zone A, North Gate', 'জোন এ, উত্তর গেট')}
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                  />
                </div>
              </>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">
                {tr('Review Notes / Rejection Reason', 'পর্যালোচনা নোট / প্রত্যাখ্যানের কারণ')}{' '}
                {revStatus === 'rejected' ? tr('(Required)', '(বাধ্যতামূলক)') : ''}
              </label>
              <textarea
                rows={2}
                required={revStatus === 'rejected'}
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                placeholder={tr('Reason or notes...', 'কারণ বা নোট লিখুন...')}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              />
            </div>
            {reviewVol.review_history && reviewVol.review_history.length > 0 && (
              <div className="border-t border-emerald-900/10 dark:border-white/10 pt-3 space-y-1 text-xs">
                <p className="font-semibold text-slate-600 dark:text-slate-300">
                  {tr('Review History', 'পর্যালোচনা ইতিহাস')} ({reviewVol.review_history.length})
                </p>
                {reviewVol.review_history.map((ev, i) => (
                  <p key={i} className="text-slate-500">
                    {new Date(ev.timestamp_iso).toLocaleDateString()} ·{' '}
                    {getStatusLabel(language, ev.decision)} {tr('by', '—')}{' '}
                    {cleanDisplayText(ev.reviewed_by_name)}
                    {ev.reason ? `: "${cleanDisplayText(ev.reason)}"` : ''}
                  </p>
                ))}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setReviewVol(null)}
                className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              {revDisplayName.trim().length >= 2 &&
                revDisplayName.trim() !== reviewVol.display_name.trim() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await updateVolunteerDisplayName({
                          volunteerDocId: reviewVol.id,
                          uid: reviewVol.uid,
                          displayName: revDisplayName.trim(),
                        });
                        onSuccess(
                          tr(
                            `Updated volunteer name to "${revDisplayName.trim()}".`,
                            `স্বেচ্ছাসেবকের নাম "${revDisplayName.trim()}"-এ হালনাগাদ হয়েছে।`
                          )
                        );
                        setReviewVol(null);
                      } catch (err) {
                        onError(formatFriendlyFirestoreError(err, language));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="px-4 py-2 text-sm font-semibold rounded-xl neo-btn-secondary"
                  >
                    {tr('Save Name Only', 'শুধু নাম সংরক্ষণ')}
                  </button>
                )}
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {busy
                  ? tr('Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tr('Save Decision', 'সিদ্ধান্ত সংরক্ষণ করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Individual Volunteer Verification History Modal */}
      {inspectVol && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  {tr('Volunteer Audit:', 'স্বেচ্ছাসেবক যাচাই ইতিহাস:')}{' '}
                  {cleanDisplayText(inspectVol.display_name)}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr(
                    'All contributions verified by this Volunteer across Stage 1',
                    'ধাপ ১-এ এই স্বেচ্ছাসেবকের যাচাইকৃত সকল জমাদান'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectVol(null)}
                className="px-3 py-1 text-xs rounded-xl neo-btn-secondary"
              >
                {tr('Close', 'বন্ধ করুন')}
              </button>
            </div>
            {(volunteerStatsMap.get(inspectVol.uid)?.items || []).length === 0 ? (
              <EmptyState
                title={tr('No Verifications Recorded', 'কোনো যাচাই রেকর্ড নেই')}
                description={tr(
                  'This volunteer has not verified or rejected any contributions yet.',
                  'এই স্বেচ্ছাসেবক এখনো কোনো জমাদান যাচাই বা প্রত্যাখ্যান করেননি।'
                )}
              />
            ) : (
              <div className="divide-y divide-emerald-900/10 dark:divide-white/10 border border-emerald-900/10 dark:border-white/10 rounded-xl">
                {(volunteerStatsMap.get(inspectVol.uid)?.items || []).map((c) => (
                  <div
                    key={c.id}
                    className="p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold">
                        {cleanDisplayText(c.participant_name_snapshot)} ·{' '}
                        {getCategoryLabel(language, getVerifiedCategory(c))} (
                        {c.verified_weight > 0
                          ? `${c.verified_weight} ${tr('kg', 'কেজি')}`
                          : getStatusLabel(language, 'rejected')}
                        )
                      </p>
                      <p className="text-slate-500">
                        {c.id} ·{' '}
                        {isApprovedContribution(c)
                          ? tr(
                              `Admin approved (+${c.points_awarded} pts)`,
                              `অ্যাডমিন অনুমোদিত (+${c.points_awarded} পয়েন্ট)`
                            )
                          : isRejectedContribution(c)
                          ? tr(
                              `Rejected (${cleanDisplayText(c.rejection_reason || '') || 'see details'})`,
                              `প্রত্যাখ্যাত (${cleanDisplayText(c.rejection_reason || '') || 'বিস্তারিত দেখুন'})`
                            )
                          : getStatusLabel(language, normalizeContributionStatus(c))}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailContrib(c)}
                      className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline shrink-0"
                    >
                      {tr('Timeline', 'টাইমলাইন')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ContributionDetailModal
        contribution={detailContrib}
        stations={stations}
        universities={universities}
        onClose={() => setDetailContrib(null)}
      />

      <ConfirmActionModal
        open={Boolean(deleteTeamTarget)}
        title={tr('Soft-Delete Team', 'দল আর্কাইভ করুন')}
        recordLabel={cleanDisplayText(deleteTeamTarget?.name || '')}
        recordId={deleteTeamTarget?.id}
        consequence={tr(
          'Marks this team as soft-deleted and hides it from active team rankings.',
          'এই দলটি আর্কাইভ করা হবে এবং সক্রিয় দলীয় র‍্যাংকিং থেকে লুকানো হবে।'
        )}
        confirmLabel={tr('Soft Delete Team', 'দল আর্কাইভ করুন')}
        busy={busy}
        onCancel={() => setDeleteTeamTarget(null)}
        onConfirm={async () => {
          if (!deleteTeamTarget || busy) return;
          setBusy(true);
          try {
            await softDeleteTeam(deleteTeamTarget.id);
            onSuccess(
              tr(
                `Soft-deleted team "${cleanDisplayText(deleteTeamTarget.name)}".`,
                `"${cleanDisplayText(deleteTeamTarget.name)}" দলটি আর্কাইভ করা হয়েছে।`
              )
            );
            setDeleteTeamTarget(null);
          } catch (err) {
            onError(formatFriendlyFirestoreError(err, language));
          } finally {
            setBusy(false);
          }
        }}
      />

      <ConfirmActionModal
        open={Boolean(rejectClaimTarget)}
        title={tr(
          'Reject Reward Claim & Refund Points',
          'পুরস্কার দাবি প্রত্যাখ্যান ও পয়েন্ট ফেরত'
        )}
        recordLabel={cleanDisplayText(rejectClaimTarget?.reward_name || '')}
        recordId={rejectClaimTarget?.id}
        consequence={tr(
          `Rejects this claim, refunds ${rejectClaimTarget?.points_spent ?? 0} points via rewardLedger, and increments reward stock by 1.`,
          `এই দাবিটি প্রত্যাখ্যান করা হবে, ${rejectClaimTarget?.points_spent ?? 0} পয়েন্ট লেজারের মাধ্যমে ফেরত দেওয়া হবে এবং স্টক ১ বৃদ্ধি পাবে।`
        )}
        confirmLabel={tr('Reject & Refund', 'প্রত্যাখ্যান ও ফেরত')}
        busy={busy}
        onCancel={() => setRejectClaimTarget(null)}
        onConfirm={async () => {
          if (!rejectClaimTarget || busy) return;
          setBusy(true);
          try {
            await processRewardClaimTransaction({
              claimId: rejectClaimTarget.id,
              nextStatus: 'rejected',
              notes: 'Rejected by Admin with atomic refund',
            });
            onSuccess(
              tr(
                `Rejected claim and refunded ${rejectClaimTarget.points_spent} pts.`,
                `দাবি প্রত্যাখ্যান করে ${rejectClaimTarget.points_spent} পয়েন্ট ফেরত দেওয়া হয়েছে।`
              )
            );
            setRejectClaimTarget(null);
          } catch (err) {
            onError(formatFriendlyFirestoreError(err, language));
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Batch Review & Clean Placeholder Volunteer Names Modal */}
      {cleanupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {tr(
                    'Batch Review & Clean Volunteer Placeholder Names',
                    'স্বেচ্ছাসেবক প্লেসহোল্ডার নাম পর্যালোচনা ও সংশোধন'
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Queries live Firestore volunteer, user profile, and leaderboard documents using your authenticated Admin session.',
                    'আপনার যাচাইকৃত অ্যাডমিন সেশনের মাধ্যমে সরাসরি ফায়ারস্টোর রেকর্ড পরীক্ষা করা হচ্ছে।'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cleanupScanning || cleanupExecuting}
                  onClick={() => void runLivePlaceholderScan()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary disabled:opacity-50"
                >
                  {cleanupScanning
                    ? tr('Scanning...', 'স্ক্যান চলছে...')
                    : tr('Re-scan Live Firestore', 'পুনরায় স্ক্যান করুন')}
                </button>
                <button
                  type="button"
                  disabled={cleanupExecuting}
                  onClick={() => setCleanupModalOpen(false)}
                  className="px-3 py-1.5 text-xs rounded-xl neo-btn-secondary disabled:opacity-50"
                >
                  {tr('Close', 'বন্ধ করুন')}
                </button>
              </div>
            </div>

            {cleanupError && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-300">
                {cleanupError}
              </div>
            )}

            {cleanupScanning && !cleanupAudit && (
              <div className="neo-card rounded-2xl p-6 text-center text-sm text-slate-500">
                {tr(
                  'Querying live volunteers, users, and publicLeaderboard collections...',
                  'লাইভ ভলান্টিয়ার, ইউজার এবং লিডারবোর্ড রেকর্ড পড়া হচ্ছে...'
                )}
              </div>
            )}

            {cleanupAudit && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="neo-card rounded-xl p-3">
                    <p className="text-slate-500">{tr('Total Inspected', 'মোট পরীক্ষিত')}</p>
                    <p className="text-lg font-bold font-mono">{cleanupAudit.totalInspected}</p>
                  </div>
                  <div className="neo-card rounded-xl p-3">
                    <p className="text-slate-500">{tr('Placeholders Found', 'প্লেসহোল্ডার পাওয়া গেছে')}</p>
                    <p className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400">
                      {cleanupAudit.affected.length}
                    </p>
                  </div>
                  <div className="neo-card rounded-xl p-3">
                    <p className="text-slate-500">{tr('Safe to Update', 'আপডেটের জন্য নিরাপদ')}</p>
                    <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
                      {cleanupAudit.affected.filter((r) => r.status === 'safe_to_update').length}
                    </p>
                  </div>
                  <div className="neo-card rounded-xl p-3">
                    <p className="text-slate-500">{tr('Manual Review', 'ম্যানুয়াল যাচাই প্রয়োজন')}</p>
                    <p className="text-lg font-bold font-mono text-rose-700 dark:text-rose-400">
                      {
                        cleanupAudit.affected.filter((r) => r.status === 'manual_review_required')
                          .length
                      }
                    </p>
                  </div>
                </div>

                {cleanupAudit.affected.length === 0 ? (
                  <EmptyState
                    title={tr('No Placeholder Names Found', 'কোনো প্লেসহোল্ডার নাম পাওয়া যায়নি')}
                    description={tr(
                      'All inspected live volunteer records already contain non-placeholder display names.',
                      'পরীক্ষিত সকল লাইভ স্বেচ্ছাসেবক রেকর্ডে বৈধ নাম রয়েছে।'
                    )}
                  />
                ) : cleanupReport ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
                        <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                          {tr('Successful & Verified', 'সফল ও যাচাইকৃত')}
                        </p>
                        <p className="text-xl font-bold font-mono mt-1">
                          {cleanupReport.successful.length}
                        </p>
                      </div>
                      <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3">
                        <p className="font-semibold text-amber-800 dark:text-amber-300">
                          {tr('Skipped', 'এড়িয়ে যাওয়া হয়েছে')}
                        </p>
                        <p className="text-xl font-bold font-mono mt-1">
                          {cleanupReport.skipped.length}
                        </p>
                      </div>
                      <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3">
                        <p className="font-semibold text-rose-800 dark:text-rose-300">
                          {tr('Failed', 'ব্যর্থ হয়েছে')}
                        </p>
                        <p className="text-xl font-bold font-mono mt-1">
                          {cleanupReport.failed.length}
                        </p>
                      </div>
                    </div>

                    {cleanupReport.successful.length > 0 && (
                      <div className="neo-card rounded-xl p-4 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          {tr(
                            'Successful Writes & Read-After-Write Verification',
                            'সফল আপডেট ও রিড-আফটার-রাইট যাচাই'
                          )}
                        </h4>
                        <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
                          {cleanupReport.successful.map((item) => (
                            <div key={item.volunteerDocId} className="py-2 space-y-0.5">
                              <p className="font-semibold">
                                <span className="font-mono">{item.volunteerDocId}</span> · &ldquo;
                                {item.previousName}&rdquo; → &ldquo;{item.persistedVolunteerDisplayName}
                                &rdquo;
                              </p>
                              <p className="text-slate-500 font-mono">
                                UID: {item.uid} · users.full_name:{' '}
                                {item.persistedUserFullName ?? 'N/A'} · publicLeaderboard:{' '}
                                {item.persistedLeaderboardDisplayName ?? 'N/A'} · auditLog:{' '}
                                {item.auditLogId || 'N/A'} (
                                {item.auditLogVerified
                                  ? tr('Verified', 'যাচাইকৃত')
                                  : tr('Missing', 'অনুপস্থিত')}
                                )
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {cleanupReport.skipped.length > 0 && (
                      <div className="neo-card rounded-xl p-4 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                          {tr('Skipped Records', 'এড়িয়ে যাওয়া রেকর্ডসমূহ')}
                        </h4>
                        <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
                          {cleanupReport.skipped.map((item) => (
                            <div key={item.volunteerDocId} className="py-2">
                              <span className="font-mono font-semibold">{item.volunteerDocId}</span>{' '}
                              ({item.currentName}) — {item.reason}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {cleanupReport.failed.length > 0 && (
                      <div className="neo-card rounded-xl p-4 space-y-2 border border-rose-300 dark:border-rose-800">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                          {tr('Failed Writes', 'ব্যর্থ আপডেটসমূহ')}
                        </h4>
                        <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
                          {cleanupReport.failed.map((item) => (
                            <div key={item.volunteerDocId} className="py-2 text-rose-700 dark:text-rose-300">
                              <span className="font-mono font-semibold">{item.volunteerDocId}</span>{' '}
                              ({item.currentName}) — {item.error}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : cleanupConfirmStep ? (
                  <div className="neo-card rounded-2xl p-5 space-y-4 border border-amber-300 dark:border-amber-800">
                    <div>
                      <h4 className="text-sm font-bold">
                        {tr(
                          `Confirm Live Firestore Update for ${selectedCleanupIds.length} Selected Record(s)`,
                          `${selectedCleanupIds.length}টি নির্বাচিত রেকর্ডে লাইভ ফায়ারস্টোর আপডেট নিশ্চিত করুন`
                        )}
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        {tr(
                          'Each selected record will be updated via updateVolunteerDisplayName, logged to auditLogs, and verified via fresh read-after-write checks.',
                          'প্রতিটি নির্বাচিত রেকর্ড updateVolunteerDisplayName-এর মাধ্যমে আপডেট, auditLogs-এ নথিভুক্ত এবং রিড-আফটার-রাইট দ্বারা যাচাই করা হবে।'
                        )}
                      </p>
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-emerald-900/10 dark:divide-white/10 border border-emerald-900/10 dark:border-white/10 rounded-xl text-xs">
                      {cleanupAudit.affected
                        .filter((rec) => selectedCleanupIds.includes(rec.volunteerDocId))
                        .map((rec) => (
                          <div
                            key={rec.volunteerDocId}
                            className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <span className="font-mono font-semibold">{rec.volunteerDocId}</span>
                            <span>
                              &ldquo;{rec.volunteerDisplayName || '(empty)'}&rdquo; →{' '}
                              <strong className="text-emerald-700 dark:text-emerald-400">
                                &ldquo;{rec.proposedName}&rdquo;
                              </strong>
                            </span>
                          </div>
                        ))}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={cleanupExecuting}
                        onClick={() => setCleanupConfirmStep(false)}
                        className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
                      >
                        {tr('Back to Selection', 'নির্বাচনে ফিরুন')}
                      </button>
                      <button
                        type="button"
                        disabled={cleanupExecuting}
                        onClick={() => void handleExecuteSelectedCleanup()}
                        className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
                      >
                        {cleanupExecuting
                          ? tr('Updating & Verifying...', 'আপডেট ও যাচাই চলছে...')
                          : tr('Confirm & Execute Updates', 'নিশ্চিত ও আপডেট করুন')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(() => {
                      const safeRecords = cleanupAudit.affected.filter(
                        (r) => r.status === 'safe_to_update'
                      );
                      const allSafeSelected =
                        safeRecords.length > 0 &&
                        safeRecords.every((r) => selectedCleanupIds.includes(r.volunteerDocId));

                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 neo-card rounded-xl px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              disabled={safeRecords.length === 0}
                              onClick={() =>
                                setSelectedCleanupIds(
                                  allSafeSelected
                                    ? []
                                    : safeRecords.map((r) => r.volunteerDocId)
                                )
                              }
                              className="px-3 py-1.5 font-semibold rounded-lg neo-btn-secondary disabled:opacity-40"
                            >
                              {allSafeSelected
                                ? tr('Clear Safe Selection', 'নির্বাচন বাতিল করুন')
                                : tr(
                                    `Select All Safe Records (${safeRecords.length})`,
                                    `সব নিরাপদ রেকর্ড নির্বাচন (${safeRecords.length})`
                                  )}
                            </button>
                            <span className="text-slate-500">
                              {tr(
                                `${selectedCleanupIds.length} selected for update`,
                                `${selectedCleanupIds.length}টি আপডেটের জন্য নির্বাচিত`
                              )}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={selectedCleanupIds.length === 0}
                            onClick={() => setCleanupConfirmStep(true)}
                            className="px-4 py-1.5 font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-40"
                          >
                            {tr('Review & Confirm Updates', 'পর্যালোচনা ও নিশ্চিত করুন')} (
                            {selectedCleanupIds.length})
                          </button>
                        </div>
                      );
                    })()}

                    <div className="neo-card rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-slate-500">
                              <th className="py-2.5 px-3 font-medium">{tr('Select', 'নির্বাচন')}</th>
                              <th className="py-2.5 px-3 font-medium">
                                {tr('Volunteer Doc ID & UID', 'ডকুমেন্ট আইডি ও ইউআইডি')}
                              </th>
                              <th className="py-2.5 px-3 font-medium">
                                {tr('volunteers.display_name', 'volunteers.display_name')}
                              </th>
                              <th className="py-2.5 px-3 font-medium">
                                {tr('users.full_name', 'users.full_name')}
                              </th>
                              <th className="py-2.5 px-3 font-medium">
                                {tr('publicLeaderboard', 'publicLeaderboard')}
                              </th>
                              <th className="py-2.5 px-3 font-medium">
                                {tr('Proposed Name', 'প্রস্তাবিত নাম')}
                              </th>
                              <th className="py-2.5 px-3 font-medium">{tr('Status', 'অবস্থা')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                            {cleanupAudit.affected.map((rec) => {
                              const isSafe = rec.status === 'safe_to_update';
                              const checked = selectedCleanupIds.includes(rec.volunteerDocId);
                              const rosterMatch = volunteers.find(
                                (v) => v.id === rec.volunteerDocId
                              );
                              return (
                                <tr key={rec.volunteerDocId}>
                                  <td className="py-2.5 px-3">
                                    <input
                                      type="checkbox"
                                      disabled={!isSafe}
                                      checked={checked}
                                      aria-label={`Select ${rec.volunteerDocId}`}
                                      onChange={(e) =>
                                        setSelectedCleanupIds((prev) =>
                                          e.target.checked
                                            ? [...prev, rec.volunteerDocId]
                                            : prev.filter((id) => id !== rec.volunteerDocId)
                                        )
                                      }
                                    />
                                  </td>
                                  <td className="py-2.5 px-3 font-mono">
                                    <div className="font-semibold">{rec.volunteerDocId}</div>
                                    <div className="text-[11px] text-slate-500">
                                      {rec.uid || '—'}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-rose-700 dark:text-rose-300 font-medium">
                                    {rec.volunteerDisplayName || '(empty)'}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    {rec.userFullName || (
                                      <span className="text-slate-400">
                                        {tr('Missing', 'অনুপস্থিত')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    {rec.leaderboardDisplayName || (
                                      <span className="text-slate-400">
                                        {tr('None', 'নেই')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 font-semibold text-emerald-700 dark:text-emerald-400">
                                    {rec.proposedName || '—'}
                                  </td>
                                  <td className="py-2.5 px-3 space-y-1">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded font-semibold ${
                                        isSafe
                                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                          : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                      }`}
                                    >
                                      {isSafe
                                        ? tr('Safe to Update', 'আপডেটের জন্য নিরাপদ')
                                        : tr('Manual Review Required', 'ম্যানুয়াল যাচাই প্রয়োজন')}
                                    </span>
                                    <p className="text-[11px] text-slate-500">{rec.reason}</p>
                                    {!isSafe && rosterMatch && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCleanupModalOpen(false);
                                          openVolunteerModal(rosterMatch);
                                        }}
                                        className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                      >
                                        {tr('Open Manage Modal', 'ম্যানুয়াল সম্পাদনা')}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};
