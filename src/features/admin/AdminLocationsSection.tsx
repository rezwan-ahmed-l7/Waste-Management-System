import React, { useMemo, useState } from 'react';
import { Building2, CheckCircle2, Layers, MapPin, Plus, Sparkles, Trash2 } from 'lucide-react';
import { getDustbinStatusLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  BaustInitResult,
  initializeBaustCampusConfig,
  saveCampusArea,
  saveCampusBuilding,
  saveCampusFloor,
  saveCampusZone,
  saveDustbin,
  updateDustbinStatus,
} from '../../services/firestore/campusLocationService';
import {
  BinCompartmentMode,
  CampusArea,
  CampusBuilding,
  CampusFloor,
  CampusZone,
  Dustbin,
  DustbinStatus,
} from '../../types/models';
import {
  BAUST_CAMPUS_CENTER,
  buildZoneBuildingHierarchySummary,
} from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { downloadCsv } from '../../utils/exportCsv';
import { CampusMap } from '../../components/common/CampusMap';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminLocationsSectionProps {
  activeTab: 'zones_buildings' | 'floors_areas' | 'dustbins';
  zones: CampusZone[];
  buildings: CampusBuilding[];
  floors: CampusFloor[];
  areas: CampusArea[];
  dustbins: Dustbin[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const DUSTBIN_STATUSES: DustbinStatus[] = [
  'active',
  'damaged',
  'missing',
  'under_maintenance',
  'inactive',
];

export const AdminLocationsSection: React.FC<AdminLocationsSectionProps> = ({
  activeTab,
  zones,
  buildings,
  floors,
  areas,
  dustbins,
  onSuccess,
  onError,
}) => {
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);
  const [initResult, setInitResult] = useState<BaustInitResult | null>(null);

  // Zone Form
  const [editZoneId, setEditZoneId] = useState<string | undefined>(undefined);
  const [zoneCode, setZoneCode] = useState('');
  const [zoneName, setZoneName] = useState('');
  const [zoneNameBn, setZoneNameBn] = useState('');
  const [zoneDesc, setZoneDesc] = useState('');
  const [zoneHasFloors, setZoneHasFloors] = useState(false);
  const [zoneSlots, setZoneSlots] = useState(1);
  const [zoneLat, setZoneLat] = useState(String(BAUST_CAMPUS_CENTER[0]));
  const [zoneLng, setZoneLng] = useState(String(BAUST_CAMPUS_CENTER[1]));
  const [zoneActive, setZoneActive] = useState(true);

  // Building Form
  const [editBldId, setEditBldId] = useState<string | undefined>(undefined);
  const [bldCode, setBldCode] = useState('');
  const [bldName, setBldName] = useState('');
  const [bldNameBn, setBldNameBn] = useState('');
  const [bldZoneId, setBldZoneId] = useState('');
  const [bldFloors, setBldFloors] = useState(1);
  const [bldDesc, setBldDesc] = useState('');
  const [bldActive, setBldActive] = useState(true);

  // Floor Form
  const [editFloorId, setEditFloorId] = useState<string | undefined>(undefined);
  const [floorCode, setFloorCode] = useState('');
  const [floorNumber, setFloorNumber] = useState(0);
  const [floorName, setFloorName] = useState('');
  const [floorNameBn, setFloorNameBn] = useState('');
  const [floorZoneId, setFloorZoneId] = useState('');
  const [floorBuildingId, setFloorBuildingId] = useState('');
  const [floorActive, setFloorActive] = useState(true);

  // Area Form
  const [editAreaId, setEditAreaId] = useState<string | undefined>(undefined);
  const [areaCode, setAreaCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [areaNameBn, setAreaNameBn] = useState('');
  const [areaZoneId, setAreaZoneId] = useState('');
  const [areaBuildingId, setAreaBuildingId] = useState('');
  const [areaFloorId, setAreaFloorId] = useState('');
  const [areaDesc, setAreaDesc] = useState('');
  const [areaActive, setAreaActive] = useState(true);

  // Dustbin Form & Filters
  const [editBinId, setEditBinId] = useState<string | undefined>(undefined);
  const [binCode, setBinCode] = useState('');
  const [binZoneId, setBinZoneId] = useState('');
  const [binBuildingId, setBinBuildingId] = useState('');
  const [binFloorId, setBinFloorId] = useState('');
  const [binAreaId, setBinAreaId] = useState('');
  const [binLocDesc, setBinLocDesc] = useState('');
  const [binCompartmentMode, setBinCompartmentMode] = useState<BinCompartmentMode>('multi');
  const [binStatus, setBinStatus] = useState<DustbinStatus>('active');
  const [binNotes, setBinNotes] = useState('');
  const [binActive, setBinActive] = useState(true);

  const [binFilterZone, setBinFilterZone] = useState('all');
  const [binFilterFloor, setBinFilterFloor] = useState('all');
  const [binFilterStatus, setBinFilterStatus] = useState('all');
  const [binFilterMode, setBinFilterMode] = useState('all');
  const [binSearch, setBinSearch] = useState('');

  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const floorMap = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const areaMap = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);

  const hierarchySummary = useMemo(
    () => buildZoneBuildingHierarchySummary({ zones, buildings, floors, bins: dustbins }),
    [zones, buildings, floors, dustbins]
  );

  const filteredDustbins = useMemo(() => {
    const q = binSearch.trim().toLowerCase();
    return dustbins
      .filter((b) => (binFilterZone === 'all' ? true : b.zone_id === binFilterZone))
      .filter((b) => (binFilterFloor === 'all' ? true : b.floor_id === binFilterFloor))
      .filter((b) => (binFilterStatus === 'all' ? true : b.status === binFilterStatus))
      .filter((b) => (binFilterMode === 'all' ? true : b.compartment_mode === binFilterMode))
      .filter((b) => {
        if (!q) return true;
        return (
          b.bin_code.toLowerCase().includes(q) ||
          cleanDisplayText(b.location_description).toLowerCase().includes(q)
        );
      });
  }, [dustbins, binFilterZone, binFilterFloor, binFilterStatus, binFilterMode, binSearch]);

  const handleInitBaust = async () => {
    setBusy(true);
    try {
      const res = await initializeBaustCampusConfig();
      setInitResult(res);
      onSuccess(
        tr(
          `BAUST Campus Initialization complete: ${res.totalCreated} created, ${res.totalSkipped} existing skipped.`,
          `BAUST ক্যাম্পাস কনফিগারেশন সম্পন্ন: ${res.totalCreated}টি তৈরি এবং ${res.totalSkipped}টি বিদ্যমান স্কিপ হয়েছে।`
        )
      );
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveCampusZone({
        id: editZoneId,
        zone_code: zoneCode,
        name: zoneName,
        name_bn: zoneNameBn || undefined,
        description: zoneDesc,
        has_floors: zoneHasFloors,
        proposed_cleaner_slots: Number(zoneSlots) || 1,
        latitude: Number(zoneLat),
        longitude: Number(zoneLng),
        is_approximate_coords: true,
        active: zoneActive,
      });
      onSuccess(tr('Campus zone saved.', 'ক্যাম্পাস জোন সংরক্ষিত হয়েছে।'));
      setEditZoneId(undefined);
      setZoneCode('');
      setZoneName('');
      setZoneNameBn('');
      setZoneDesc('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = bldZoneId || zones[0]?.id;
    if (!zId) {
      onError(tr('Create a zone first.', 'প্রথমে একটি জোন তৈরি করুন।'));
      return;
    }
    setBusy(true);
    try {
      await saveCampusBuilding({
        id: editBldId,
        building_code: bldCode,
        name: bldName,
        name_bn: bldNameBn || undefined,
        zone_id: zId,
        floor_count: Number(bldFloors) || 1,
        description: bldDesc || undefined,
        is_approximate_coords: true,
        active: bldActive,
      });
      onSuccess(tr('Campus building saved.', 'ক্যাম্পাস ভবন সংরক্ষিত হয়েছে।'));
      setEditBldId(undefined);
      setBldCode('');
      setBldName('');
      setBldNameBn('');
      setBldDesc('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = floorZoneId || zones[0]?.id;
    const bId = floorBuildingId || buildings.find((b) => b.zone_id === zId)?.id || buildings[0]?.id;
    if (!zId || !bId) {
      onError(tr('Select both zone and building.', 'জোন এবং ভবন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    try {
      await saveCampusFloor({
        id: editFloorId,
        floor_code: floorCode,
        floor_number: Number(floorNumber) || 0,
        name: floorName,
        name_bn: floorNameBn || undefined,
        zone_id: zId,
        building_id: bId,
        active: floorActive,
      });
      onSuccess(tr('Floor saved.', 'তলা সংরক্ষিত হয়েছে।'));
      setEditFloorId(undefined);
      setFloorCode('');
      setFloorName('');
      setFloorNameBn('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveArea = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = areaZoneId || zones[0]?.id;
    if (!zId) {
      onError(tr('Select a zone.', 'জোন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    try {
      await saveCampusArea({
        id: editAreaId,
        area_code: areaCode,
        name: areaName,
        name_bn: areaNameBn || undefined,
        zone_id: zId,
        building_id: areaBuildingId || null,
        floor_id: areaFloorId || null,
        description: areaDesc,
        active: areaActive,
      });
      onSuccess(tr('Campus area saved.', 'ক্যাম্পাস এলাকা সংরক্ষিত হয়েছে।'));
      setEditAreaId(undefined);
      setAreaCode('');
      setAreaName('');
      setAreaNameBn('');
      setAreaDesc('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDustbin = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = binZoneId || zones[0]?.id;
    if (!zId) {
      onError(tr('Select a zone.', 'জোন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    try {
      await saveDustbin({
        id: editBinId,
        bin_code: binCode,
        zone_id: zId,
        building_id: binBuildingId || null,
        floor_id: binFloorId || null,
        area_id: binAreaId || null,
        location_description: binLocDesc,
        compartment_mode: binCompartmentMode,
        compartments:
          binCompartmentMode === 'multi'
            ? [
                { compartment_code: 'ORG', label: 'Organic / Food', waste_category_code: 'organic_compostable' },
                { compartment_code: 'REC', label: 'Recyclable', waste_category_code: 'recyclable' },
                { compartment_code: 'GEN', label: 'Non-Recyclable', waste_category_code: 'non_recyclable' },
              ]
            : [{ compartment_code: 'GEN', label: 'Mixed Campus Bin', waste_category_code: 'non_recyclable' }],
        status: binStatus,
        active: binActive,
        notes: binNotes || undefined,
      });
      onSuccess(tr('Dustbin saved.', 'ডাস্টবিন সংরক্ষিত হয়েছে।'));
      setEditBinId(undefined);
      setBinCode('');
      setBinLocDesc('');
      setBinNotes('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickBinStatus = async (binId: string, nextStatus: DustbinStatus) => {
    setBusy(true);
    try {
      await updateDustbinStatus(binId, nextStatus);
      onSuccess(
        tr(
          `Dustbin updated to ${getDustbinStatusLabel('en', nextStatus)}.`,
          `ডাস্টবিনের অবস্থা ${getDustbinStatusLabel('bn', nextStatus)}-এ হালনাগাদ হয়েছে।`
        )
      );
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Idempotent BAUST Campus Initialization Banner */}
      <div className="neo-surface rounded-2xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('initBaustCampusBtn')}
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            {tr(
              'Idempotently creates the 5 BAUST campus zones, 4 buildings, 6 Academic Building floors (GF–F5), 11 campus areas, 40 dustbins (24 AB bins + 16 zone bins), 3 waste streams, 3 daily schedules, and 7 cleaner slots without overwriting existing docs.',
              'বিদ্যমান ডকুমেন্ট না মুছে ৫টি জোন, ৪টি ভবন, একাডেমিক ভবনের ৬টি তলা (GF–F5), ১১টি এলাকা, ৪০টি ডাস্টবিন, ৩টি বর্জ্য ধারা, ৩টি দৈনিক সময়সূচি এবং ৭টি ক্লিনার স্লট নিরাপদে তৈরি করে।'
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleInitBaust}
          className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50 shrink-0 min-h-[44px]"
        >
          {busy ? t('processing') : t('initBaustCampusBtn')}
        </button>
      </div>

      {initResult && (
        <div className="neo-card rounded-2xl p-4 text-xs space-y-2 border border-emerald-300/60 dark:border-emerald-800/60">
          <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {tr(
                `Created ${initResult.totalCreated} document(s); Skipped ${initResult.totalSkipped} existing document(s).`,
                `${initResult.totalCreated}টি তৈরি হয়েছে; ${initResult.totalSkipped}টি বিদ্যমান থাকায় স্কিপ করা হয়েছে।`
              )}
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <span>Zones: +{initResult.createdCounts.zones} / ~{initResult.skippedCounts.zones}</span>
            <span>Buildings: +{initResult.createdCounts.buildings} / ~{initResult.skippedCounts.buildings}</span>
            <span>Floors: +{initResult.createdCounts.floors} / ~{initResult.skippedCounts.floors}</span>
            <span>Areas: +{initResult.createdCounts.areas} / ~{initResult.skippedCounts.areas}</span>
            <span>Dustbins: +{initResult.createdCounts.dustbins} / ~{initResult.skippedCounts.dustbins}</span>
          </div>
        </div>
      )}

      {/* TAB: ZONES & BUILDINGS */}
      {activeTab === 'zones_buildings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Zone Form */}
            <form onSubmit={handleSaveZone} className="neo-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-emerald-700" />
                  {editZoneId ? tr('Edit Campus Zone', 'জোন সম্পাদনা') : tr('Add / Update Campus Zone', 'ক্যাম্পাস জোন যোগ/হালনাগাদ')}
                </h3>
                {editZoneId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditZoneId(undefined);
                      setZoneCode('');
                      setZoneName('');
                      setZoneNameBn('');
                      setZoneDesc('');
                    }}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    {tr('Reset', 'রিসেট')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  value={zoneCode}
                  onChange={(e) => setZoneCode(e.target.value)}
                  placeholder="Code (e.g., AB, ADM)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  required
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="Zone Name (EN)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  value={zoneNameBn}
                  onChange={(e) => setZoneNameBn(e.target.value)}
                  placeholder="Zone Name (BN optional)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={zoneSlots}
                  onChange={(e) => setZoneSlots(Number(e.target.value))}
                  placeholder="Proposed cleaner slots"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  value={zoneLat}
                  onChange={(e) => setZoneLat(e.target.value)}
                  placeholder="Approx Latitude"
                  className="px-3 py-2 text-xs font-mono rounded-xl neo-inset"
                />
                <input
                  value={zoneLng}
                  onChange={(e) => setZoneLng(e.target.value)}
                  placeholder="Approx Longitude"
                  className="px-3 py-2 text-xs font-mono rounded-xl neo-inset"
                />
              </div>
              <textarea
                rows={2}
                required
                value={zoneDesc}
                onChange={(e) => setZoneDesc(e.target.value)}
                placeholder={tr('Zone operational boundary description', 'জোনের পরিধি বিবরণ')}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={zoneHasFloors}
                    onChange={(e) => setZoneHasFloors(e.target.checked)}
                  />
                  {tr('Multi-Floor Building Zone', 'বহুতল ভবন জোন')}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={zoneActive}
                    onChange={(e) => setZoneActive(e.target.checked)}
                  />
                  {tr('Active', 'সক্রিয়')}
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 inline mr-1" />
                {tr('Save Zone', 'জোন সংরক্ষণ করুন')}
              </button>
            </form>

            {/* Building Form */}
            <form onSubmit={handleSaveBuilding} className="neo-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-700" />
                  {editBldId ? tr('Edit Building', 'ভবন সম্পাদনা') : tr('Add / Update Building', 'ভবন যোগ/হালনাগাদ')}
                </h3>
                {editBldId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditBldId(undefined);
                      setBldCode('');
                      setBldName('');
                      setBldNameBn('');
                      setBldDesc('');
                    }}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    {tr('Reset', 'রিসেট')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={bldZoneId || zones[0]?.id || ''}
                  onChange={(e) => setBldZoneId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {cleanDisplayText(z.name)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={bldCode}
                  onChange={(e) => setBldCode(e.target.value)}
                  placeholder="Code (e.g., BLD-AB)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  required
                  value={bldName}
                  onChange={(e) => setBldName(e.target.value)}
                  placeholder="Building Name (EN)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={bldFloors}
                  onChange={(e) => setBldFloors(Number(e.target.value))}
                  placeholder="Floor count"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
              <input
                value={bldNameBn}
                onChange={(e) => setBldNameBn(e.target.value)}
                placeholder="Building Name (BN optional)"
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <textarea
                rows={2}
                value={bldDesc}
                onChange={(e) => setBldDesc(e.target.value)}
                placeholder={tr('Notes / description', 'বিবরণ')}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={bldActive}
                  onChange={(e) => setBldActive(e.target.checked)}
                />
                {tr('Active', 'সক্রিয়')}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 inline mr-1" />
                {tr('Save Building', 'ভবন সংরক্ষণ করুন')}
              </button>
            </form>
          </div>

          {/* Zone & Building Hierarchy Table */}
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {tr('BAUST Zones & Buildings Hierarchy', 'BAUST জোন ও ভবন কাঠামো')} ({zones.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                {t('approxCoordsDisclaimer')}
              </span>
            </div>
            {hierarchySummary.length === 0 ? (
              <EmptyState
                title={tr('No zones configured yet', 'এখনো কোনো জোন সেটআপ করা হয়নি')}
                description={tr('Click "Initialize BAUST Campus Config" above to populate the 5 BAUST campus zones.', 'উপরে "BAUST ক্যাম্পাস কনফিগারেশন চালু করুন" বাটনে ক্লিক করুন।')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {hierarchySummary.map((item) => {
                  const z = item.zone;
                  return (
                    <div key={z.id} className="neo-inset rounded-2xl p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            {z.zone_code}
                          </span>
                          <h4 className="font-bold text-sm">
                            {cleanDisplayText(language === 'bn' && z.name_bn ? z.name_bn : z.name)}
                          </h4>
                        </div>
                        <StatusLabel status={z.active ? 'active' : 'inactive'} />
                      </div>
                      <p className="text-slate-500">{cleanDisplayText(z.description)}</p>
                      <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <span>Bldgs: {item.buildings.length}</span>
                        <span>Floors: {item.floors.length}</span>
                        <span>Bins: {item.activeBinsCount}/{item.bins.length}</span>
                        <span>Slots: {z.proposed_cleaner_slots}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditZoneId(z.id);
                          setZoneCode(z.zone_code);
                          setZoneName(z.name);
                          setZoneNameBn(z.name_bn || '');
                          setZoneDesc(z.description);
                          setZoneHasFloors(z.has_floors);
                          setZoneSlots(z.proposed_cleaner_slots);
                          setZoneLat(String(z.latitude));
                          setZoneLng(String(z.longitude));
                          setZoneActive(z.active);
                        }}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        {tr('Edit Zone', 'সম্পাদনা')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <CampusMap
            campusZones={zones}
            campusBuildings={buildings}
            campusFloors={floors}
            dustbins={dustbins}
          />
        </div>
      )}

      {/* TAB: FLOORS & AREAS */}
      {activeTab === 'floors_areas' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveFloor} className="neo-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-700" />
                  {tr('Add / Edit Building Floor (GF–F5)', 'ভবনের তলা যোগ/সম্পাদনা (GF–F5)')}
                </h3>
                {editFloorId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditFloorId(undefined);
                      setFloorCode('');
                      setFloorName('');
                      setFloorNameBn('');
                    }}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    {tr('Reset', 'রিসেট')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={floorZoneId || zones[0]?.id || ''}
                  onChange={(e) => setFloorZoneId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {cleanDisplayText(z.name)}
                    </option>
                  ))}
                </select>
                <select
                  value={floorBuildingId || buildings[0]?.id || ''}
                  onChange={(e) => setFloorBuildingId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.building_code} — {cleanDisplayText(b.name)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={floorCode}
                  onChange={(e) => setFloorCode(e.target.value)}
                  placeholder="Code (e.g., GF, F1..F5)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  type="number"
                  value={floorNumber}
                  onChange={(e) => setFloorNumber(Number(e.target.value))}
                  placeholder="Floor Number (0 for GF)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  required
                  value={floorName}
                  onChange={(e) => setFloorName(e.target.value)}
                  placeholder="Floor Name (EN)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  value={floorNameBn}
                  onChange={(e) => setFloorNameBn(e.target.value)}
                  placeholder="Floor Name (BN optional)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={floorActive}
                  onChange={(e) => setFloorActive(e.target.checked)}
                />
                {tr('Active', 'সক্রিয়')}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {tr('Save Floor', 'তলা সংরক্ষণ করুন')}
              </button>
            </form>

            <form onSubmit={handleSaveArea} className="neo-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">
                  {tr('Add / Edit Campus Area', 'ক্যাম্পাস এলাকা যোগ/সম্পাদনা')}
                </h3>
                {editAreaId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditAreaId(undefined);
                      setAreaCode('');
                      setAreaName('');
                      setAreaNameBn('');
                      setAreaDesc('');
                    }}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    {tr('Reset', 'রিসেট')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={areaZoneId || zones[0]?.id || ''}
                  onChange={(e) => setAreaZoneId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {cleanDisplayText(z.name)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value)}
                  placeholder="Area Code (e.g., LAW-LWN)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  required
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  placeholder="Area Name (EN)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  value={areaNameBn}
                  onChange={(e) => setAreaNameBn(e.target.value)}
                  placeholder="Area Name (BN optional)"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <select
                  value={areaBuildingId}
                  onChange={(e) => setAreaBuildingId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  <option value="">{tr('No linked building', 'নির্দিষ্ট ভবন নেই')}</option>
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.building_code} — {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={areaFloorId}
                  onChange={(e) => setAreaFloorId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  <option value="">{tr('No linked floor', 'নির্দিষ্ট তলা নেই')}</option>
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.floor_code} — {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                required
                value={areaDesc}
                onChange={(e) => setAreaDesc(e.target.value)}
                placeholder={tr('Area cleaning / garden scope description', 'এলাকার পরিচ্ছন্নতা বিবরণ')}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={areaActive}
                  onChange={(e) => setAreaActive(e.target.checked)}
                />
                {tr('Active', 'সক্রিয়')}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {tr('Save Area', 'এলাকা সংরক্ষণ করুন')}
              </button>
            </form>
          </div>

          {/* Academic Building Floor Matrix */}
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('Building Floors & Dustbin Matrix', 'ভবনের তলা ও ডাস্টবিন ম্যাট্রিক্স')} ({floors.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                    <th className="py-2 pr-3">{tr('Floor', 'তলা')}</th>
                    <th className="py-2 pr-3">{tr('Zone', 'জোন')}</th>
                    <th className="py-2 pr-3">{tr('Dustbins', 'ডাস্টবিন')}</th>
                    <th className="py-2 pr-3">{tr('Assigned Cleaners', 'নির্ধারিত ক্লিনার')}</th>
                    <th className="py-2 pr-3">{tr('Status', 'অবস্থা')}</th>
                    <th className="py-2">{tr('Action', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                  {floors.map((fl) => {
                    const binsOnFloor = dustbins.filter((d) => d.floor_id === fl.id);
                    const zone = zoneMap.get(fl.zone_id);
                    return (
                      <tr key={fl.id}>
                        <td className="py-2.5 pr-3 font-semibold">
                          <span className="font-mono text-emerald-700 dark:text-emerald-400 mr-1.5">
                            {fl.floor_code}
                          </span>
                          {language === 'bn' && fl.name_bn ? fl.name_bn : fl.name}
                        </td>
                        <td className="py-2.5 pr-3">{zone?.name || fl.zone_id}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          {binsOnFloor.filter((b) => b.status === 'active').length}/{binsOnFloor.length}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {fl.assigned_cleaner_uids?.length || 0}
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusLabel status={fl.active ? 'active' : 'inactive'} />
                        </td>
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditFloorId(fl.id);
                              setFloorCode(fl.floor_code);
                              setFloorNumber(fl.floor_number);
                              setFloorName(fl.name);
                              setFloorNameBn(fl.name_bn || '');
                              setFloorZoneId(fl.zone_id);
                              setFloorBuildingId(fl.building_id);
                              setFloorActive(fl.active);
                            }}
                            className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            {tr('Edit', 'সম্পাদনা')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Campus Areas List */}
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('Sub-Areas & Grounds', 'উপ-এলাকা ও প্রাঙ্গণ')} ({areas.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {areas.map((a) => (
                <div key={a.id} className="neo-inset rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {a.area_code}
                    </span>
                    <StatusLabel status={a.active ? 'active' : 'inactive'} />
                  </div>
                  <p className="font-semibold">
                    {language === 'bn' && a.name_bn ? a.name_bn : a.name}
                  </p>
                  <p className="text-slate-500">{cleanDisplayText(a.description)}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditAreaId(a.id);
                      setAreaCode(a.area_code);
                      setAreaName(a.name);
                      setAreaNameBn(a.name_bn || '');
                      setAreaZoneId(a.zone_id);
                      setAreaBuildingId(a.building_id || '');
                      setAreaFloorId(a.floor_id || '');
                      setAreaDesc(a.description);
                      setAreaActive(a.active);
                    }}
                    className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                  >
                    {tr('Edit Area', 'সম্পাদনা')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: DUSTBINS */}
      {activeTab === 'dustbins' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveDustbin} className="neo-surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-emerald-700" />
                {editBinId ? tr('Edit Dustbin', 'ডাস্টবিন সম্পাদনা') : tr('Register / Update Dustbin', 'ডাস্টবিন নিবন্ধন/হালনাগাদ')}
              </h3>
              {editBinId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditBinId(undefined);
                    setBinCode('');
                    setBinLocDesc('');
                    setBinNotes('');
                  }}
                  className="text-xs text-slate-500 hover:underline"
                >
                  {tr('Reset', 'রিসেট')}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={binCode}
                onChange={(e) => setBinCode(e.target.value)}
                placeholder="Bin Code (e.g., AB-GF-B01)"
                className="px-3 py-2 text-xs font-mono rounded-xl neo-inset"
              />
              <select
                value={binZoneId || zones[0]?.id || ''}
                onChange={(e) => setBinZoneId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={binBuildingId}
                onChange={(e) => setBinBuildingId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Optional Building', 'ঐচ্ছিক ভবন')}</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.building_code} — {b.name}
                  </option>
                ))}
              </select>
              <select
                value={binFloorId}
                onChange={(e) => setBinFloorId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Optional Floor', 'ঐচ্ছিক তলা')}</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.floor_code} — {f.name}
                  </option>
                ))}
              </select>
              <select
                value={binAreaId}
                onChange={(e) => setBinAreaId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Optional Area', 'ঐচ্ছিক এলাকা')}</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.area_code} — {a.name}
                  </option>
                ))}
              </select>
              <select
                value={binCompartmentMode}
                onChange={(e) => setBinCompartmentMode(e.target.value as BinCompartmentMode)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="multi">{tr('Segregated (Multi-Compartment)', 'পৃথককৃত (বহু চেম্বার)')}</option>
                <option value="single">{tr('Single Compartment', 'একক চেম্বার')}</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={binLocDesc}
                onChange={(e) => setBinLocDesc(e.target.value)}
                placeholder="Exact corridor / entrance location"
                className="sm:col-span-2 px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={binStatus}
                onChange={(e) => setBinStatus(e.target.value as DustbinStatus)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {DUSTBIN_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {getDustbinStatusLabel(language, st)}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={binNotes}
              onChange={(e) => setBinNotes(e.target.value)}
              placeholder={tr('Maintenance / condition notes (optional)', 'মন্তব্য (ঐচ্ছিক)')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={binActive}
                  onChange={(e) => setBinActive(e.target.checked)}
                />
                {tr('Active in operations', 'কার্যক্রমে সক্রিয়')}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {tr('Save Dustbin', 'ডাস্টবিন সংরক্ষণ করুন')}
              </button>
            </div>
          </form>

          {/* Dustbin Filters + Inventory Table */}
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold">
                {tr('Campus Dustbins Registry', 'ক্যাম্পাস ডাস্টবিন তালিকা')} ({filteredDustbins.length}/{dustbins.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'baust_dustbins_registry.csv',
                    ['Bin Code', 'Zone', 'Floor', 'Area', 'Location', 'Mode', 'Status', 'Notes'],
                    filteredDustbins.map((b) => [
                      b.bin_code,
                      zoneMap.get(b.zone_id)?.name || b.zone_id,
                      b.floor_id ? floorMap.get(b.floor_id)?.floor_code || b.floor_id : '',
                      b.area_id ? areaMap.get(b.area_id)?.name || b.area_id : '',
                      b.location_description,
                      b.compartment_mode,
                      b.status,
                      b.notes || '',
                    ])
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('exportCsv')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <input
                value={binSearch}
                onChange={(e) => setBinSearch(e.target.value)}
                placeholder={tr('Search bin code or location...', 'কোড বা স্থান খুঁজুন...')}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={binFilterZone}
                onChange={(e) => setBinFilterZone(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Zones', 'সকল জোন')}</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={binFilterFloor}
                onChange={(e) => setBinFilterFloor(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Floors', 'সকল তলা')}</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.floor_code}
                  </option>
                ))}
              </select>
              <select
                value={binFilterMode}
                onChange={(e) => setBinFilterMode(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Modes', 'সকল ধরন')}</option>
                <option value="multi">{tr('Multi-Compartment', 'বহু চেম্বার')}</option>
                <option value="single">{tr('Single', 'একক')}</option>
              </select>
              <select
                value={binFilterStatus}
                onChange={(e) => setBinFilterStatus(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Statuses', 'সকল অবস্থা')}</option>
                {DUSTBIN_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {getDustbinStatusLabel(language, st)}
                  </option>
                ))}
              </select>
            </div>

            {filteredDustbins.length === 0 ? (
              <EmptyState
                title={tr('No dustbins match filters', 'কোনো ডাস্টবিন পাওয়া যায়নি')}
                description={tr('Adjust filters or initialize BAUST campus config.', 'ফিল্টার পরিবর্তন করুন বা BAUST কনফিগারেশন চালু করুন।')}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                      <th className="py-2 pr-3">{tr('Bin Code', 'কোড')}</th>
                      <th className="py-2 pr-3">{tr('Zone / Floor', 'জোন / তলা')}</th>
                      <th className="py-2 pr-3">{tr('Location', 'অবস্থান')}</th>
                      <th className="py-2 pr-3">{tr('Type', 'ধরন')}</th>
                      <th className="py-2 pr-3">{tr('Status', 'অবস্থা')}</th>
                      <th className="py-2">{tr('Quick Actions', 'অ্যাকশন')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {filteredDustbins.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-emerald-800 dark:text-emerald-400">
                          {b.bin_code}
                        </td>
                        <td className="py-2.5 pr-3">
                          {zoneMap.get(b.zone_id)?.zone_code || b.zone_id}
                          {b.floor_id ? ` · ${floorMap.get(b.floor_id)?.floor_code || b.floor_id}` : ''}
                        </td>
                        <td className="py-2.5 pr-3">{cleanDisplayText(b.location_description)}</td>
                        <td className="py-2.5 pr-3 capitalize">{b.compartment_mode}</td>
                        <td className="py-2.5 pr-3">
                          <StatusLabel status={b.status} />
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <select
                              aria-label={`Change status for ${b.bin_code}`}
                              value={b.status}
                              disabled={busy}
                              onChange={(e) => void handleQuickBinStatus(b.id, e.target.value as DustbinStatus)}
                              className="px-2 py-1 text-[11px] rounded-lg neo-inset"
                            >
                              {DUSTBIN_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {getDustbinStatusLabel(language, st)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                setEditBinId(b.id);
                                setBinCode(b.bin_code);
                                setBinZoneId(b.zone_id);
                                setBinBuildingId(b.building_id || '');
                                setBinFloorId(b.floor_id || '');
                                setBinAreaId(b.area_id || '');
                                setBinLocDesc(b.location_description);
                                setBinCompartmentMode(b.compartment_mode);
                                setBinStatus(b.status);
                                setBinNotes(b.notes || '');
                                setBinActive(b.active);
                              }}
                              className="px-2 py-1 text-[11px] rounded-lg neo-btn-secondary font-semibold"
                            >
                              {tr('Edit', 'সম্পাদনা')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
