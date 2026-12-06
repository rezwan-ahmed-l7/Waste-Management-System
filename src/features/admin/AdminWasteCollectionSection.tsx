import React, { useMemo, useState } from 'react';
import { CheckCircle2, Info, Recycle, Truck } from 'lucide-react';
import { getCampusWasteCategoryLabel } from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  createCollectionPointTransfer,
  verifyCollectionPointTransfer,
  verifyWasteCollectionRecord,
} from '../../services/firestore/collectionPointService';
import {
  CampusSystemSettings,
  CampusZone,
  CollectionPointTransfer,
  WasteCategoryCode,
  WasteCollectionRecord,
  WasteQuantityUnit,
} from '../../types/models';
import { formatLocalDateYmd } from '../../utils/campusOps';
import { downloadCsv } from '../../utils/exportCsv';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminWasteCollectionSectionProps {
  activeTab: 'waste_collection' | 'collection_point';
  collectionRecords: WasteCollectionRecord[];
  transfers: CollectionPointTransfer[];
  zones: CampusZone[];
  campusSettings: CampusSystemSettings | null;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const STREAM_CODES: WasteCategoryCode[] = ['organic_compostable', 'recyclable', 'non_recyclable'];

export const AdminWasteCollectionSection: React.FC<AdminWasteCollectionSectionProps> = ({
  activeTab,
  collectionRecords,
  transfers,
  zones,
  campusSettings,
  onSuccess,
  onError,
}) => {
  const { profile } = useAuth();
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);
  const [zoneFilter, setZoneFilter] = useState('all');
  const [verifyFilter, setVerifyFilter] = useState('all');

  // Stage 2 Transfer Form
  const [trDate, setTrDate] = useState(formatLocalDateYmd());
  const [trCategory, setTrCategory] = useState<WasteCategoryCode>('recyclable');
  const [trQty, setTrQty] = useState('1');
  const [trUnit, setTrUnit] = useState<WasteQuantityUnit>('bags');
  const [trDest, setTrDest] = useState('Saidpur Municipal / Authorized Collector');
  const [trNotes, setTrNotes] = useState('');

  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const filteredRecords = useMemo(() => {
    return collectionRecords
      .filter((r) => (zoneFilter === 'all' ? true : r.zone_id === zoneFilter))
      .filter((r) => (verifyFilter === 'all' ? true : r.verification_status === verifyFilter));
  }, [collectionRecords, zoneFilter, verifyFilter]);

  const streamStats = useMemo(() => {
    const map: Record<WasteCategoryCode, { stage1Count: number; transferCount: number }> = {
      organic_compostable: { stage1Count: 0, transferCount: 0 },
      recyclable: { stage1Count: 0, transferCount: 0 },
      non_recyclable: { stage1Count: 0, transferCount: 0 },
    };
    collectionRecords.forEach((r) => {
      if (map[r.waste_category_code]) map[r.waste_category_code].stage1Count += 1;
    });
    transfers.forEach((trItem) => {
      if (map[trItem.waste_category_code]) map[trItem.waste_category_code].transferCount += 1;
    });
    return map;
  }, [collectionRecords, transfers]);

  const handleVerifyRecord = async (rec: WasteCollectionRecord, decision: 'verified' | 'flagged') => {
    setBusy(true);
    try {
      await verifyWasteCollectionRecord({
        record: rec,
        verification_status: decision,
        verifier_name: profile?.full_name || 'Admin',
      });
      onSuccess(
        tr(
          `Stage 1 collection record ${rec.id} marked ${decision}.`,
          `বর্জ্য সংগ্রহ রেকর্ড ${rec.id} "${decision}" হিসেবে সংরক্ষিত হয়েছে।`
        )
      );
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createCollectionPointTransfer({
        transfer_date: trDate,
        waste_category_code: trCategory,
        quantity: Number(trQty) || 0,
        unit: trUnit,
        destination: trDest,
        transfer_notes: trNotes || undefined,
        responsible_name: profile?.full_name || 'Admin',
        markVerified: true,
      });
      onSuccess(tr('Stage 2 collection-point transfer recorded.', 'ধাপ ২ বর্জ্য স্থানান্তর রেকর্ড হয়েছে।'));
      setTrNotes('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTransfer = async (transferId: string) => {
    setBusy(true);
    try {
      await verifyCollectionPointTransfer(transferId);
      onSuccess(tr('Collection-point transfer verified.', 'স্থানান্তর রেকর্ড যাচাইকৃত হয়েছে।'));
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {activeTab === 'waste_collection' && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Recycle className="w-4 h-4 text-emerald-700" />
                {tr('Stage 1 Zone Waste Collection Logs', 'ধাপ ১ জোন বর্জ্য সংগ্রহ লগ')} ({filteredRecords.length})
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  'Cleaners submit segregated collections carried to Central Campus Collection Point; Admins or Verification-Duty Cleaners verify.',
                  'ক্লিনাররা জোন থেকে বর্জ্য এনে কেন্দ্রীয় সংগ্রহ পয়েন্টে জমা দেওয়ার পর অ্যাডমিন বা যাচাই দায়িত্বপ্রাপ্ত ক্লিনার যাচাই করেন।'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'baust_stage1_waste_collections.csv',
                  ['Date', 'Round', 'Zone', 'Cleaner', 'Category', 'Quantity', 'Unit', 'Status', 'Verified By'],
                  filteredRecords.map((r) => [
                    r.date,
                    r.round,
                    zoneMap.get(r.zone_id)?.name || r.zone_id,
                    r.cleaner_name,
                    r.waste_category_code,
                    r.quantity ?? 'unweighed',
                    r.unit,
                    r.verification_status,
                    r.verified_by_name || '',
                  ])
                )
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
            >
              {t('exportCsv')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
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
              value={verifyFilter}
              onChange={(e) => setVerifyFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl neo-inset"
            >
              <option value="all">{tr('All Verification States', 'সকল অবস্থা')}</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="flagged">Flagged</option>
            </select>
          </div>

          {filteredRecords.length === 0 ? (
            <EmptyState
              title={tr('No Stage 1 waste collection logs', 'কোনো বর্জ্য সংগ্রহ লগ নেই')}
              description={tr('Cleaner Stage 1 waste logs appear here in real time.', 'ক্লিনারদের জমাকৃত সংগ্রহ রেকর্ড এখানে দেখা যাবে।')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                    <th className="py-2 pr-3">{tr('Date / Round', 'তারিখ / রাউন্ড')}</th>
                    <th className="py-2 pr-3">{tr('Zone & Cleaner', 'জোন ও ক্লিনার')}</th>
                    <th className="py-2 pr-3">{tr('Waste Stream', 'বর্জ্য ধারা')}</th>
                    <th className="py-2 pr-3">{tr('Quantity', 'পরিমাণ')}</th>
                    <th className="py-2 pr-3">{tr('Verification', 'যাচাই')}</th>
                    <th className="py-2">{tr('Actions', 'অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                  {filteredRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-mono">
                        {r.date} ({r.round})
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{zoneMap.get(r.zone_id)?.name || r.zone_id}</div>
                        <div className="text-[11px] text-slate-500">{r.cleaner_name}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {getCampusWasteCategoryLabel(language, r.waste_category_code)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        {r.quantity !== null && r.quantity !== undefined ? `${r.quantity} ${r.unit}` : tr('Unweighed', 'ওজনহীন')}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusLabel status={r.verification_status} />
                      </td>
                      <td className="py-2.5">
                        {r.verification_status === 'pending' ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleVerifyRecord(r, 'verified')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-800 text-white font-semibold"
                            >
                              {tr('Verify', 'যাচাই')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleVerifyRecord(r, 'flagged')}
                              className="px-2.5 py-1 rounded-lg bg-amber-700 text-white font-semibold"
                            >
                              {tr('Flag', 'ফ্ল্যাগ')}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">{r.verified_by_name || 'Verified'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'collection_point' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STREAM_CODES.map((code) => (
              <div key={code} className="neo-card rounded-2xl p-4 space-y-1 text-xs">
                <p className="font-semibold text-emerald-800 dark:text-emerald-400">
                  {getCampusWasteCategoryLabel(language, code)}
                </p>
                <p className="font-mono text-lg font-bold">
                  {streamStats[code].stage1Count} {tr('Stage 1', 'ধাপ ১')} · {streamStats[code].transferCount} {tr('Stage 2', 'ধাপ ২')}
                </p>
              </div>
            ))}
          </div>

          <div className="neo-card rounded-2xl p-4 text-xs flex items-start gap-2.5 border border-sky-200 dark:border-sky-900/60">
            <Info className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
            <p className="text-slate-600 dark:text-slate-300">
              {t('saidpurRecyclingDisclaimer')} ({campusSettings?.default_collection_point || 'Central Campus Waste Collection Point'})
            </p>
          </div>

          <form onSubmit={handleCreateTransfer} className="neo-surface rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-700" />
              {tr('Log Stage 2 Collection-Point Transfer / Handover', 'ধাপ ২ কেন্দ্রীয় সংগ্রহ পয়েন্ট স্থানান্তর লগ')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="date"
                required
                value={trDate}
                onChange={(e) => setTrDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={trCategory}
                onChange={(e) => setTrCategory(e.target.value as WasteCategoryCode)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {STREAM_CODES.map((c) => (
                  <option key={c} value={c}>
                    {getCampusWasteCategoryLabel(language, c)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.1"
                min="0"
                required
                value={trQty}
                onChange={(e) => setTrQty(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-xl neo-inset"
              />
              <select
                value={trUnit}
                onChange={(e) => setTrUnit(e.target.value as WasteQuantityUnit)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="bags">Bags</option>
                <option value="bins">Bins</option>
                <option value="kg">kg</option>
                <option value="estimated_load">Estimated Load</option>
              </select>
            </div>
            <input
              required
              value={trDest}
              onChange={(e) => setTrDest(e.target.value)}
              placeholder="Destination collector / municipal site"
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <textarea
              rows={2}
              value={trNotes}
              onChange={(e) => setTrNotes(e.target.value)}
              placeholder={tr('Transfer notes (optional)', 'স্থানান্তর নোট')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Record Transfer', 'স্থানান্তর সংরক্ষণ করুন')}
            </button>
          </form>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('Stage 2 Collection-Point Transfer History', 'ধাপ ২ স্থানান্তর ইতিহাস')} ({transfers.length})
            </h3>
            {transfers.length === 0 ? (
              <EmptyState
                title={tr('No transfers logged yet', 'এখনো কোনো স্থানান্তর লগ নেই')}
                description={tr('Record municipal or external recycler transfers above.', 'উপরে বর্জ্য স্থানান্তর লগ যোগ করুন।')}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                      <th className="py-2 pr-3">{tr('Date', 'তারিখ')}</th>
                      <th className="py-2 pr-3">{tr('Stream', 'ধারা')}</th>
                      <th className="py-2 pr-3">{tr('Quantity', 'পরিমাণ')}</th>
                      <th className="py-2 pr-3">{tr('Destination', 'গন্তব্য')}</th>
                      <th className="py-2">{tr('Verification', 'যাচাই')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                    {transfers.map((trItem) => (
                      <tr key={trItem.id}>
                        <td className="py-2.5 pr-3 font-mono">{trItem.transfer_date}</td>
                        <td className="py-2.5 pr-3">
                          {getCampusWasteCategoryLabel(language, trItem.waste_category_code)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {trItem.quantity} {trItem.unit}
                        </td>
                        <td className="py-2.5 pr-3">{trItem.destination}</td>
                        <td className="py-2.5">
                          {trItem.verified_by ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
                              Verified
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleVerifyTransfer(trItem.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-800 text-white font-semibold"
                            >
                              {tr('Verify Transfer', 'যাচাই করুন')}
                            </button>
                          )}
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
