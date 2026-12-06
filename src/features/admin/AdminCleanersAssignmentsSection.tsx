import React, { useMemo, useState } from 'react';
import { ShieldAlert, UserCheck, Users } from 'lucide-react';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  deactivateCleanerAssignment,
  upsertCleanerAssignment,
} from '../../services/firestore/assignmentsService';
import {
  approveAndAssignVolunteer,
  queryVolunteerPlaceholderAudit,
  updateVolunteerDisplayName,
  VolunteerNameAuditSummary,
  VolunteerNameUpdateVerification,
} from '../../services/firestore/operationsService';
import {
  AssignmentType,
  CampusArea,
  CampusBuilding,
  CampusFloor,
  CampusZone,
  CleanerAssignment,
  UserRoleDoc,
  VolunteerProfile,
  VolunteerStatus,
} from '../../types/models';
import { BAUST_PROPOSED_ASSIGNMENT_SLOTS, formatLocalDateYmd } from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminCleanersAssignmentsSectionProps {
  activeTab: 'cleaners' | 'assignments';
  volunteers: VolunteerProfile[];
  roleDocs: UserRoleDoc[];
  assignments: CleanerAssignment[];
  zones: CampusZone[];
  buildings: CampusBuilding[];
  floors: CampusFloor[];
  areas: CampusArea[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminCleanersAssignmentsSection: React.FC<AdminCleanersAssignmentsSectionProps> = ({
  activeTab,
  volunteers,
  roleDocs,
  assignments,
  zones,
  buildings,
  floors,
  areas,
  onSuccess,
  onError,
}) => {
  const { language } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'all' | VolunteerStatus>('all');
  const [cleanerSearch, setCleanerSearch] = useState('');

  // Review modal (onboarding approval / suspension)
  const [reviewVol, setReviewVol] = useState<VolunteerProfile | null>(null);
  const [revDisplayName, setRevDisplayName] = useState('');
  const [revStatus, setRevStatus] = useState<VolunteerStatus>('approved');
  const [revZones, setRevZones] = useState<string[]>([]);
  const [revReason, setRevReason] = useState('');

  // Placeholder review modal (preserved feature)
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

  // Cleaner Assignment Form
  const [editAssignId, setEditAssignId] = useState<string | undefined>(undefined);
  const [slotLabel, setSlotLabel] = useState('');
  const [assignCleanerUid, setAssignCleanerUid] = useState('');
  const [assignZoneId, setAssignZoneId] = useState('');
  const [assignBuildingId, setAssignBuildingId] = useState('');
  const [assignFloorIds, setAssignFloorIds] = useState<string[]>([]);
  const [assignAreaIds, setAssignAreaIds] = useState<string[]>([]);
  const [assignType, setAssignType] = useState<AssignmentType>('primary_zone');
  const [assignVerificationDuty, setAssignVerificationDuty] = useState(false);
  const [assignActive, setAssignActive] = useState(true);
  const [assignStartDate, setAssignStartDate] = useState(formatLocalDateYmd());
  const [assignEndDate, setAssignEndDate] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  const roleMap = useMemo(() => new Map(roleDocs.map((r) => [r.uid, r])), [roleDocs]);
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const floorMap = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);

  const approvedCleaners = useMemo(
    () => volunteers.filter((v) => v.volunteer_status === 'approved' && !v.is_deleted),
    [volunteers]
  );

  const filteredVolunteers = useMemo(() => {
    const q = cleanerSearch.trim().toLowerCase();
    return volunteers
      .filter((v) => !v.is_deleted)
      .filter((v) => (filterStatus === 'all' ? true : v.volunteer_status === filterStatus))
      .filter((v) => {
        if (!q) return true;
        return (
          cleanDisplayText(v.display_name).toLowerCase().includes(q) ||
          (v.email || '').toLowerCase().includes(q) ||
          (v.department || '').toLowerCase().includes(q)
        );
      });
  }, [volunteers, filterStatus, cleanerSearch]);

  const openCleanerModal = (vol: VolunteerProfile) => {
    setReviewVol(vol);
    setRevDisplayName(vol.display_name || '');
    setRevStatus(vol.volunteer_status || 'approved');
    setRevZones(vol.assigned_zones || []);
    setRevReason(vol.rejection_reason || '');
  };

  const handleSaveCleanerReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewVol) return;
    setBusy(true);
    try {
      const rDoc = roleMap.get(reviewVol.uid);
      await approveAndAssignVolunteer({
        volunteerDocId: reviewVol.id,
        uid: reviewVol.uid,
        display_name: revDisplayName.trim(),
        volunteer_status: revStatus,
        assigned_station_ids: reviewVol.assigned_station_ids || [],
        assigned_zones: revZones,
        currentRoles: rDoc?.roles || [],
        rejection_reason: revReason.trim() || undefined,
      });
      onSuccess(
        tr(
          `Updated cleaner application for ${cleanDisplayText(revDisplayName || reviewVol.display_name)}.`,
          `${cleanDisplayText(revDisplayName || reviewVol.display_name)}-এর ক্লিনার অবস্থা হালনাগাদ হয়েছে।`
        )
      );
      setReviewVol(null);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPlaceholderAudit = async () => {
    setCleanupModalOpen(true);
    setCleanupScanning(true);
    setCleanupConfirmStep(false);
    setCleanupReport(null);
    setCleanupError(null);
    try {
      const summary = await queryVolunteerPlaceholderAudit();
      setCleanupAudit(summary);
      setSelectedCleanupIds(
        summary.affected.filter((r) => r.status === 'safe_to_update').map((r) => r.volunteerDocId)
      );
    } catch (err) {
      setCleanupError(formatFriendlyFirestoreError(err, language));
    } finally {
      setCleanupScanning(false);
    }
  };

  const handleExecuteSelectedCleanup = async () => {
    if (!cleanupAudit) return;
    setCleanupExecuting(true);
    const successful: VolunteerNameUpdateVerification[] = [];
    const skipped: Array<{ volunteerDocId: string; uid: string; currentName: string; reason: string }> = [];
    const failed: Array<{ volunteerDocId: string; uid: string; currentName: string; error: string }> = [];

    for (const rec of cleanupAudit.affected) {
      if (!selectedCleanupIds.includes(rec.volunteerDocId)) continue;
      if (rec.status !== 'safe_to_update' || !rec.proposedName || !rec.uid) {
        skipped.push({
          volunteerDocId: rec.volunteerDocId,
          uid: rec.uid,
          currentName: rec.volunteerDisplayName,
          reason: rec.reason,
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
          currentName: rec.volunteerDisplayName,
          error: formatFriendlyFirestoreError(err, language),
        });
      }
    }

    setCleanupReport({ successful, skipped, failed });
    setCleanupConfirmStep(false);
    setCleanupExecuting(false);
  };

  const effectiveZoneId = assignZoneId || zones[0]?.id || '';
  const scopedFloors = useMemo(
    () => floors.filter((f) => f.zone_id === effectiveZoneId && f.active),
    [floors, effectiveZoneId]
  );
  const scopedAreas = useMemo(
    () => areas.filter((a) => a.zone_id === effectiveZoneId && a.active),
    [areas, effectiveZoneId]
  );

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveZoneId) {
      onError(tr('Select a zone.', 'একটি জোন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    try {
      const selectedCleaner = approvedCleaners.find((c) => c.uid === assignCleanerUid);
      await upsertCleanerAssignment({
        id: editAssignId,
        slot_label: slotLabel || undefined,
        cleaner_uid: assignCleanerUid || null,
        cleaner_name_snapshot: selectedCleaner ? cleanDisplayText(selectedCleaner.display_name) : undefined,
        zone_id: effectiveZoneId,
        building_id: assignBuildingId || null,
        floor_ids: assignFloorIds,
        area_ids: assignAreaIds,
        assignment_type: assignType,
        collection_verification_duty: assignVerificationDuty,
        active: assignActive,
        start_date: assignStartDate,
        end_date: assignEndDate || null,
        notes: assignNotes || undefined,
      });
      onSuccess(tr('Cleaner assignment saved & zone routing synced.', 'ক্লিনার দায়িত্ব সংরক্ষিত হয়েছে।'));
      setEditAssignId(undefined);
      setSlotLabel('');
      setAssignNotes('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateAssignment = async (id: string) => {
    setBusy(true);
    try {
      await deactivateCleanerAssignment(id, 'Deactivated from Admin Assignments Console');
      onSuccess(tr('Assignment deactivated.', 'দায়িত্ব নিষ্ক্রিয় করা হয়েছে।'));
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const cleanerWorkload = useMemo(() => {
    const map = new Map<string, number>();
    assignments
      .filter((a) => a.active && a.cleaner_uid)
      .forEach((a) => map.set(a.cleaner_uid!, (map.get(a.cleaner_uid!) || 0) + 1));
    return map;
  }, [assignments]);

  return (
    <div className="space-y-6">
      {activeTab === 'cleaners' && (
        <>
          <div className="neo-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700" />
                {tr('Cleaners Roster & Onboarding Queue', 'ক্লিনার তালিকা ও আবেদন যাচাই')}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  'Approve cleaner applicants, suspend/reactivate accounts, or inspect legacy placeholder names.',
                  'নতুন ক্লিনার আবেদন অনুমোদন করুন, অ্যাকাউন্ট স্থগিত/পুনর্বহাল করুন বা প্লেসহোল্ডার নাম যাচাই করুন।'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleOpenPlaceholderAudit()}
              className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary min-h-[44px]"
            >
              Review Placeholder Names
            </button>
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap gap-2 items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'pending', 'approved', 'rejected', 'suspended'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl ${
                      filterStatus === st
                        ? 'bg-emerald-800 text-white'
                        : 'neo-btn-secondary'
                    }`}
                  >
                    {st === 'all' ? tr('All', 'সকল') : st}
                  </button>
                ))}
              </div>
              <input
                value={cleanerSearch}
                onChange={(e) => setCleanerSearch(e.target.value)}
                placeholder={tr('Search cleaner name, email, department...', 'নাম বা ইমেইল খুঁজুন...')}
                className="px-3 py-2 text-xs rounded-xl neo-inset w-full sm:w-64"
              />
            </div>

            {filteredVolunteers.length === 0 ? (
              <EmptyState
                title={tr('No cleaner records match filter', 'কোনো ক্লিনার রেকর্ড নেই')}
                description={tr('New cleaner onboarding applications appear here in real time.', 'নতুন ক্লিনার আবেদন এখানে দেখা যাবে।')}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                      <th className="py-2 pr-3">{tr('Name', 'নাম')}</th>
                      <th className="py-2 pr-3">{tr('Email / Dept', 'ইমেইল / বিভাগ')}</th>
                      <th className="py-2 pr-3">{tr('Preferred / Assigned Zones', 'জোন')}</th>
                      <th className="py-2 pr-3">{tr('Status', 'অবস্থা')}</th>
                      <th className="py-2">{tr('Action', 'অ্যাকশন')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {filteredVolunteers.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 pr-3 font-semibold">{cleanDisplayText(v.display_name)}</td>
                        <td className="py-2.5 pr-3">
                          <div>{v.email}</div>
                          <div className="text-[11px] text-slate-500">{v.department}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">
                          {(v.assigned_zones || []).length > 0
                            ? v.assigned_zones.join(', ')
                            : tr('Unassigned', 'অনির্ধারিত')}
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusLabel status={v.volunteer_status} />
                        </td>
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => openCleanerModal(v)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
                          >
                            {v.volunteer_status === 'pending'
                              ? tr('Review Application', 'আবেদন যাচাই')
                              : tr('Manage', 'পরিচালনা')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'assignments' && (
        <div className="space-y-6">
          {/* 7 BAUST Assignment Slots & Warnings */}
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700" />
              {tr('BAUST 7-Cleaner Assignment Plan', 'BAUST ৭ জন ক্লিনার দায়িত্ব পরিকল্পনা')}
            </h3>
            <p className="text-xs text-slate-500">
              {tr(
                'Click any slot below to load it into the assignment editor and link a real approved Cleaner.',
                'নিচের যেকোনো স্লটে ক্লিক করে অনুমোদিত ক্লিনার নির্ধারণ করুন।'
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {BAUST_PROPOSED_ASSIGNMENT_SLOTS.map((slot) => {
                const match = assignments.find((a) => a.id === slot.id);
                const unassigned = !match || !match.cleaner_uid;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => {
                      setEditAssignId(match?.id || slot.id);
                      setSlotLabel(slot.slot_label);
                      setAssignCleanerUid(match?.cleaner_uid || '');
                      setAssignZoneId(slot.zone_id);
                      setAssignBuildingId(slot.building_id || '');
                      setAssignFloorIds(slot.floor_ids);
                      setAssignAreaIds(slot.area_ids);
                      setAssignType(slot.assignment_type);
                      setAssignVerificationDuty(Boolean(match?.collection_verification_duty));
                      setAssignActive(match ? match.active : true);
                    }}
                    className={`text-left rounded-xl p-3 border transition-colors ${
                      unassigned
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20'
                        : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold">{slot.slot_label}</span>
                      {unassigned && <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                    </div>
                    <p className="mt-1 font-semibold">
                      {match?.cleaner_name_snapshot || tr('Unassigned Slot', 'অনির্ধারিত স্লট')}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {zoneMap.get(slot.zone_id)?.name || slot.zone_id}
                      {match?.collection_verification_duty ? ' · Verification Duty' : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assignment Editor Form */}
          <form onSubmit={handleSaveAssignment} className="neo-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editAssignId ? tr('Edit Cleaner Assignment', 'দায়িত্ব সম্পাদনা') : tr('Create / Update Cleaner Assignment', 'নতুন ক্লিনার দায়িত্ব নির্ধারণ')}
              </h3>
              {editAssignId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditAssignId(undefined);
                    setSlotLabel('');
                    setAssignFloorIds([]);
                    setAssignAreaIds([]);
                  }}
                  className="text-xs text-slate-500 hover:underline"
                >
                  {tr('New Custom Assignment', 'নতুন তৈরি করুন')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={slotLabel}
                onChange={(e) => setSlotLabel(e.target.value)}
                placeholder="Slot Label (e.g., AB GF+F1)"
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={assignCleanerUid}
                onChange={(e) => setAssignCleanerUid(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Unassigned (Placeholder Slot)', 'অনির্ধারিত স্লট')}</option>
                {approvedCleaners.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {cleanDisplayText(c.display_name)} ({cleanerWorkload.get(c.uid) || 0} active)
                  </option>
                ))}
              </select>
              <select
                value={assignType}
                onChange={(e) => setAssignType(e.target.value as AssignmentType)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="primary_zone">{tr('Primary Zone Cleaner', 'মূল জোন ক্লিনার')}</option>
                <option value="floor_assignment">{tr('Floor Assignment (AB)', 'তলাভিত্তিক দায়িত্ব')}</option>
                <option value="temporary_duty">{tr('Temporary / Substitution Duty', 'সাময়িক/বদলি দায়িত্ব')}</option>
                <option value="collection_verification_duty">{tr('Collection Verification Duty', 'সংগ্রহ যাচাই দায়িত্ব')}</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={effectiveZoneId}
                onChange={(e) => {
                  setAssignZoneId(e.target.value);
                  setAssignFloorIds([]);
                  setAssignAreaIds([]);
                }}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={assignBuildingId}
                onChange={(e) => setAssignBuildingId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('All / No Specific Building', 'নির্দিষ্ট ভবন নেই')}</option>
                {buildings
                  .filter((b) => b.zone_id === effectiveZoneId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.building_code} — {b.name}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={assignStartDate}
                  onChange={(e) => setAssignStartDate(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  type="date"
                  value={assignEndDate}
                  onChange={(e) => setAssignEndDate(e.target.value)}
                  placeholder="Optional End"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
            </div>

            {scopedFloors.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-medium">{tr('Assigned Floors', 'নির্ধারিত তলাসমূহ')}</p>
                <div className="flex flex-wrap gap-2">
                  {scopedFloors.map((fl) => (
                    <label
                      key={fl.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg neo-inset text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={assignFloorIds.includes(fl.id)}
                        onChange={(e) =>
                          setAssignFloorIds((prev) =>
                            e.target.checked ? [...prev, fl.id] : prev.filter((x) => x !== fl.id)
                          )
                        }
                      />
                      {fl.floor_code}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {scopedAreas.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-medium">{tr('Assigned Sub-Areas', 'নির্ধারিত উপ-এলাকাসমূহ')}</p>
                <div className="flex flex-wrap gap-2">
                  {scopedAreas.map((ar) => (
                    <label
                      key={ar.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg neo-inset text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={assignAreaIds.includes(ar.id)}
                        onChange={(e) =>
                          setAssignAreaIds((prev) =>
                            e.target.checked ? [...prev, ar.id] : prev.filter((x) => x !== ar.id)
                          )
                        }
                      />
                      {ar.area_code} — {ar.name}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <label className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-300">
                <input
                  type="checkbox"
                  checked={assignVerificationDuty}
                  onChange={(e) => setAssignVerificationDuty(e.target.checked)}
                />
                {tr('Collection Verification Duty (may verify other cleaners’ Stage 1 waste logs)', 'বর্জ্য সংগ্রহ যাচাই দায়িত্ব')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={assignActive}
                  onChange={(e) => setAssignActive(e.target.checked)}
                />
                {tr('Active Assignment', 'সক্রিয় দায়িত্ব')}
              </label>
            </div>

            <input
              value={assignNotes}
              onChange={(e) => setAssignNotes(e.target.value)}
              placeholder={tr('Assignment notes (optional)', 'মন্তব্য (ঐচ্ছিক)')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />

            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              {tr('Save Assignment', 'দায়িত্ব সংরক্ষণ করুন')}
            </button>
          </form>

          {/* Active & Historical Assignments Table */}
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('All Cleaner Assignments', 'সকল ক্লিনার দায়িত্ব')} ({assignments.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                    <th className="py-2 pr-3">{tr('Slot / Cleaner', 'স্লট / ক্লিনার')}</th>
                    <th className="py-2 pr-3">{tr('Zone / Floors', 'জোন / তলা')}</th>
                    <th className="py-2 pr-3">{tr('Duty Type', 'ধরন')}</th>
                    <th className="py-2 pr-3">{tr('Status', 'অবস্থা')}</th>
                    <th className="py-2">{tr('Action', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                  {assignments.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">
                          {a.cleaner_name_snapshot || tr('Unassigned Slot', 'অনির্ধারিত')}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">{a.slot_label || a.id}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div>{zoneMap.get(a.zone_id)?.name || a.zone_id}</div>
                        {a.floor_ids.length > 0 && (
                          <div className="font-mono text-[11px] text-slate-500">
                            Floors: {a.floor_ids.map((fid) => floorMap.get(fid)?.floor_code || fid).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="capitalize">{a.assignment_type.replace(/_/g, ' ')}</span>
                        {a.collection_verification_duty && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                            Verifier
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusLabel status={a.active ? 'active' : 'inactive'} />
                      </td>
                      <td className="py-2.5">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditAssignId(a.id);
                              setSlotLabel(a.slot_label || '');
                              setAssignCleanerUid(a.cleaner_uid || '');
                              setAssignZoneId(a.zone_id);
                              setAssignBuildingId(a.building_id || '');
                              setAssignFloorIds(a.floor_ids || []);
                              setAssignAreaIds(a.area_ids || []);
                              setAssignType(a.assignment_type);
                              setAssignVerificationDuty(a.collection_verification_duty);
                              setAssignActive(a.active);
                              setAssignStartDate(a.start_date);
                              setAssignEndDate(a.end_date || '');
                              setAssignNotes(a.notes || '');
                            }}
                            className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            {tr('Edit', 'সম্পাদনা')}
                          </button>
                          {a.active && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeactivateAssignment(a.id)}
                              className="text-rose-700 dark:text-rose-400 font-semibold hover:underline"
                            >
                              {tr('Deactivate', 'নিষ্ক্রিয়')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Cleaner Approval / Management Modal */}
      {reviewVol && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveCleanerReview} className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold">
              {tr('Cleaner Application / Roster Management', 'ক্লিনার আবেদন ও রোস্টার ব্যবস্থাপনা')}
            </h3>
            <p className="text-xs text-slate-500">{reviewVol.email}</p>
            <div>
              <label className="block text-xs font-medium mb-1">{tr('Display Name', 'প্রদর্শিত নাম')}</label>
              <input
                required
                value={revDisplayName}
                onChange={(e) => setRevDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr('Account Operational Status', 'অবস্থা')}</label>
              <select
                value={revStatus}
                onChange={(e) => setRevStatus(e.target.value as VolunteerStatus)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              >
                <option value="pending">Pending</option>
                <option value="approved">Approved (Grants Cleaner Role)</option>
                <option value="rejected">Rejected</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr('Assigned Zones', 'নির্ধারিত জোন')}</label>
              <div className="flex flex-wrap gap-2">
                {zones.map((z) => (
                  <label key={z.id} className="inline-flex items-center gap-1.5 text-xs neo-inset px-2 py-1 rounded-lg">
                    <input
                      type="checkbox"
                      checked={revZones.includes(z.id)}
                      onChange={(e) =>
                        setRevZones((prev) =>
                          e.target.checked ? [...prev, z.id] : prev.filter((x) => x !== z.id)
                        )
                      }
                    />
                    {z.zone_code}
                  </label>
                ))}
              </div>
            </div>
            {(revStatus === 'rejected' || revStatus === 'suspended') && (
              <div>
                <label className="block text-xs font-medium mb-1">{tr('Reason / Feedback', 'কারণ / মন্তব্য')}</label>
                <textarea
                  rows={2}
                  required
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewVol(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {tr('Save Decision', 'সংরক্ষণ করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preserved Placeholder Name Audit & Cleanup Modal */}
      {cleanupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {tr('Batch Review & Clean Placeholder Names', 'প্লেসহোল্ডার নাম পর্যালোচনা ও পরিষ্কার করুন')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Inspects volunteers, users, and publicLeaderboard to safely replace demo placeholder names with verified user names.',
                    'স্বেচ্ছাসেবক/ক্লিনার ডকুমেন্টের প্লেসহোল্ডার নামগুলো প্রকৃত প্রোফাইল নামের সাথে নিরাপদে মিলিয়ে আপডেট করে।'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={cleanupExecuting}
                onClick={() => setCleanupModalOpen(false)}
                className="px-3 py-1.5 text-xs rounded-xl neo-btn-secondary"
              >
                {tr('Close', 'বন্ধ করুন')}
              </button>
            </div>

            {cleanupError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                {cleanupError}
              </div>
            )}

            {cleanupScanning && !cleanupAudit && (
              <p className="text-sm text-slate-500 py-6 text-center">{tr('Scanning Firestore records...', 'রেকর্ড পরীক্ষা করা হচ্ছে...')}</p>
            )}

            {cleanupAudit && (
              <>
                {cleanupAudit.affected.length === 0 ? (
                  <EmptyState
                    title={tr('No Placeholder Names Found', 'কোনো প্লেসহোল্ডার নাম পাওয়া যায়নি')}
                    description={tr('All inspected volunteer/cleaner documents have clean display names.', 'সকল রেকর্ডে বৈধ নাম রয়েছে।')}
                  />
                ) : cleanupReport ? (
                  <div className="space-y-3 text-xs">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Successful: {cleanupReport.successful.length} · Skipped: {cleanupReport.skipped.length} · Failed: {cleanupReport.failed.length}
                    </p>
                  </div>
                ) : cleanupConfirmStep ? (
                  <div className="space-y-3 text-xs">
                    <p className="font-semibold">
                      Confirm live update for {selectedCleanupIds.length} record(s)?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setCleanupConfirmStep(false)}
                        className="px-3 py-1.5 rounded-xl neo-btn-secondary"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        disabled={cleanupExecuting}
                        onClick={() => void handleExecuteSelectedCleanup()}
                        className="px-3 py-1.5 rounded-xl bg-emerald-800 text-white"
                      >
                        {cleanupExecuting ? 'Executing...' : 'Confirm & Execute'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center text-xs">
                      <span>{selectedCleanupIds.length} selected</span>
                      <button
                        type="button"
                        disabled={selectedCleanupIds.length === 0}
                        onClick={() => setCleanupConfirmStep(true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white disabled:opacity-40"
                      >
                        Review & Confirm Updates
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b text-left text-slate-500">
                            <th className="py-2 pr-2">Select</th>
                            <th className="py-2 pr-2">Doc ID</th>
                            <th className="py-2 pr-2">Current Name</th>
                            <th className="py-2 pr-2">Proposed Name</th>
                            <th className="py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {cleanupAudit.affected.map((rec) => {
                            const isSafe = rec.status === 'safe_to_update';
                            return (
                              <tr key={rec.volunteerDocId}>
                                <td className="py-2 pr-2">
                                  <input
                                    type="checkbox"
                                    disabled={!isSafe}
                                    checked={selectedCleanupIds.includes(rec.volunteerDocId)}
                                    onChange={(e) =>
                                      setSelectedCleanupIds((prev) =>
                                        e.target.checked
                                          ? [...prev, rec.volunteerDocId]
                                          : prev.filter((id) => id !== rec.volunteerDocId)
                                      )
                                    }
                                  />
                                </td>
                                <td className="py-2 pr-2 font-mono">{rec.volunteerDocId}</td>
                                <td className="py-2 pr-2 text-rose-600">{rec.volunteerDisplayName}</td>
                                <td className="py-2 pr-2 text-emerald-700 font-semibold">{rec.proposedName || '—'}</td>
                                <td className="py-2">{isSafe ? 'Safe to Update' : 'Manual Review Required'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
