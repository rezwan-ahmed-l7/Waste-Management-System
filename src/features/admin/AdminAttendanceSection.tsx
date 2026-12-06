import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Lock, Unlock } from 'lucide-react';
import { getCampusAttendanceStatusLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  closeAttendanceWindow,
  correctAttendanceRecord,
  openAttendanceWindow,
  saveAttendanceWindow,
} from '../../services/firestore/attendanceService';
import {
  AttendanceShiftType,
  AttendanceWindow,
  CampusAttendanceRecord,
  CampusAttendanceStatus,
  VolunteerProfile,
} from '../../types/models';
import { computeWindowCleanerState, formatLocalDateYmd } from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { downloadCsv } from '../../utils/exportCsv';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminAttendanceSectionProps {
  windows: AttendanceWindow[];
  records: CampusAttendanceRecord[];
  volunteers: VolunteerProfile[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminAttendanceSection: React.FC<AdminAttendanceSectionProps> = ({
  windows,
  records,
  volunteers,
  onSuccess,
  onError,
}) => {
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);

  // Create/Edit Window Form
  const [winDate, setWinDate] = useState(formatLocalDateYmd());
  const [winShift, setWinShift] = useState<AttendanceShiftType>('morning');
  const [winTitle, setWinTitle] = useState('Morning Roll Call');
  const [winOpen, setWinOpen] = useState('06:45');
  const [winLate, setWinLate] = useState('07:15');
  const [winClose, setWinClose] = useState('08:00');
  const [winInitialStatus, setWinInitialStatus] = useState<'scheduled' | 'open'>('open');

  const [selectedWindowId, setSelectedWindowId] = useState('');
  const [correctModal, setCorrectModal] = useState<{
    windowItem: AttendanceWindow;
    cleanerUid: string;
    cleanerName: string;
    existingRecord: CampusAttendanceRecord | null;
    currentStatus: CampusAttendanceStatus;
  } | null>(null);
  const [correctStatus, setCorrectStatus] = useState<CampusAttendanceStatus>('present');
  const [correctReason, setCorrectReason] = useState('');

  const approvedCleaners = useMemo(
    () => volunteers.filter((v) => v.volunteer_status === 'approved' && !v.is_deleted),
    [volunteers]
  );

  const activeWindow = useMemo(
    () => windows.find((w) => w.id === selectedWindowId) || windows[0] || null,
    [windows, selectedWindowId]
  );

  const recordByCleanerForWindow = useMemo(() => {
    const map = new Map<string, CampusAttendanceRecord>();
    if (!activeWindow) return map;
    records
      .filter((r) => r.window_id === activeWindow.id)
      .forEach((r) => map.set(r.cleaner_uid, r));
    return map;
  }, [records, activeWindow]);

  const handleSaveWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await saveAttendanceWindow({
        date: winDate,
        shift: winShift,
        title: winTitle,
        opening_time: winOpen,
        closing_time: winClose,
        late_threshold: winLate,
        applicable_zone_ids: [],
        applicable_cleaner_uids: [],
        status: winInitialStatus,
      });
      setSelectedWindowId(id);
      onSuccess(tr('Attendance window created.', 'উপস্থিতি উইন্ডো তৈরি হয়েছে।'));
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleWindow = async (win: AttendanceWindow, action: 'open' | 'close') => {
    setBusy(true);
    try {
      if (action === 'open') {
        await openAttendanceWindow(win);
        onSuccess(tr(`Opened "${win.title}".`, `"${win.title}" চালু করা হয়েছে।`));
      } else {
        await closeAttendanceWindow(win);
        onSuccess(tr(`Closed "${win.title}".`, `"${win.title}" বন্ধ করা হয়েছে।`));
      }
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctModal) return;
    setBusy(true);
    try {
      await correctAttendanceRecord({
        windowItem: correctModal.windowItem,
        cleanerUid: correctModal.cleanerUid,
        cleanerName: correctModal.cleanerName,
        existingRecord: correctModal.existingRecord,
        nextStatus: correctStatus,
        reason: correctReason,
      });
      onSuccess(tr('Attendance record updated with audit note.', 'উপস্থিতি রেকর্ড সংশোধিত হয়েছে।'));
      setCorrectModal(null);
      setCorrectReason('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveWindow} className="neo-surface rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-emerald-700" />
          {tr('Create Attendance Window', 'উপস্থিতি উইন্ডো তৈরি করুন')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="date"
            required
            value={winDate}
            onChange={(e) => setWinDate(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl neo-inset"
          />
          <select
            value={winShift}
            onChange={(e) => setWinShift(e.target.value as AttendanceShiftType)}
            className="px-3 py-2 text-xs rounded-xl neo-inset"
          >
            <option value="morning">{tr('Morning Shift', 'সকাল শিফট')}</option>
            <option value="afternoon">{tr('Afternoon Shift', 'বিকাল শিফট')}</option>
            <option value="full_day">{tr('Full Day', 'সারাদিন')}</option>
          </select>
          <input
            required
            value={winTitle}
            onChange={(e) => setWinTitle(e.target.value)}
            placeholder="Window title"
            className="px-3 py-2 text-xs rounded-xl neo-inset"
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{tr('Open Time', 'শুরু')}</label>
            <input
              type="time"
              required
              value={winOpen}
              onChange={(e) => setWinOpen(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{tr('Late After', 'বিলম্ব সীমা')}</label>
            <input
              type="time"
              required
              value={winLate}
              onChange={(e) => setWinLate(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{tr('Close Time', 'বন্ধের সময়')}</label>
            <input
              type="time"
              required
              value={winClose}
              onChange={(e) => setWinClose(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{tr('Initial Status', 'অবস্থা')}</label>
            <select
              value={winInitialStatus}
              onChange={(e) => setWinInitialStatus(e.target.value as 'scheduled' | 'open')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            >
              <option value="open">{tr('Open Immediately', 'এখনই চালু করুন')}</option>
              <option value="scheduled">{tr('Scheduled', 'নির্ধারিত')}</option>
            </select>
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
        >
          {tr('Save Attendance Window', 'উইন্ডো সংরক্ষণ করুন')}
        </button>
      </form>

      {/* Windows List */}
      <div className="neo-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{tr('Attendance Windows', 'উপস্থিতি উইন্ডোসমূহ')} ({windows.length})</h3>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'baust_attendance_records.csv',
                ['Date', 'Shift', 'Cleaner', 'Status', 'Correction Reason'],
                records.map((r) => [
                  r.date,
                  r.shift,
                  r.cleaner_name,
                  r.status,
                  r.correction_reason || '',
                ])
              )
            }
            className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
          >
            {t('exportCsv')}
          </button>
        </div>

        {windows.length === 0 ? (
          <EmptyState
            title={tr('No attendance windows created', 'কোনো উপস্থিতি উইন্ডো নেই')}
            description={tr('Create an attendance window above so cleaners can check in.', 'ক্লিনারদের উপস্থিতির জন্য উপরে একটি উইন্ডো তৈরি করুন।')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {windows.map((w) => {
              const selected = activeWindow?.id === w.id;
              return (
                <div
                  key={w.id}
                  onClick={() => setSelectedWindowId(w.id)}
                  className={`cursor-pointer rounded-xl p-3.5 border transition-colors ${
                    selected
                      ? 'border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-emerald-900/10 dark:border-white/10 neo-inset'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold">{w.date}</span>
                    <StatusLabel status={w.status} />
                  </div>
                  <p className="font-bold text-sm mt-1">{cleanDisplayText(w.title)}</p>
                  <p className="text-slate-500 font-mono text-[11px]">
                    {w.opening_time} → Late {w.late_threshold} → Close {w.closing_time}
                  </p>
                  <div className="flex gap-2 mt-3" onClick={(e) => e.stopPropagation()}>
                    {w.status !== 'open' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleWindow(w, 'open')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-800 text-white font-semibold"
                      >
                        <Unlock className="w-3 h-3 inline mr-1" />
                        {tr('Open', 'চালু')}
                      </button>
                    )}
                    {w.status !== 'closed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleWindow(w, 'close')}
                        className="px-2.5 py-1 rounded-lg bg-slate-700 text-white font-semibold"
                      >
                        <Lock className="w-3 h-3 inline mr-1" />
                        {tr('Close', 'বন্ধ')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Window Cleaner Monitor & Corrections */}
      {activeWindow && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                {tr('Roll Call Monitor:', 'উপস্থিতি পর্যবেক্ষণ:')} {cleanDisplayText(activeWindow.title)} ({activeWindow.date})
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  'Cleaners can submit once while open. Only Admins may adjust statuses with a mandatory audit reason.',
                  'উইন্ডো চালু থাকা অবস্থায় ক্লিনার একবার উপস্থিতি দিতে পারেন। অ্যাডমিন কারণসহ সংশোধন করতে পারবেন।'
                )}
              </p>
            </div>
            <StatusLabel status={activeWindow.status} />
          </div>

          {approvedCleaners.length === 0 ? (
            <EmptyState
              title={tr('No approved cleaners yet', 'কোনো অনুমোদিত ক্লিনার নেই')}
              description={tr('Approve cleaner applications in the Cleaners tab first.', 'প্রথমে ক্লিনার আবেদন অনুমোদন করুন।')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                    <th className="py-2 pr-3">{tr('Cleaner', 'ক্লিনার')}</th>
                    <th className="py-2 pr-3">{tr('Computed Status', 'অবস্থা')}</th>
                    <th className="py-2 pr-3">{tr('Correction History', 'সংশোধন ইতিহাস')}</th>
                    <th className="py-2">{tr('Admin Action', 'অ্যাডমিন অ্যাকশন')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                  {approvedCleaners.map((cl) => {
                    const rec = recordByCleanerForWindow.get(cl.uid) || null;
                    const computed = computeWindowCleanerState(activeWindow, rec);
                    return (
                      <tr key={cl.uid}>
                        <td className="py-2.5 pr-3 font-semibold">{cleanDisplayText(cl.display_name)}</td>
                        <td className="py-2.5 pr-3">
                          <StatusLabel status={computed} />
                        </td>
                        <td className="py-2.5 pr-3 text-slate-500">
                          {rec?.correction_reason
                            ? `${rec.correction_reason} (${rec.correction_history?.length || 1})`
                            : '—'}
                        </td>
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectModal({
                                windowItem: activeWindow,
                                cleanerUid: cl.uid,
                                cleanerName: cleanDisplayText(cl.display_name),
                                existingRecord: rec,
                                currentStatus: computed,
                              });
                              setCorrectStatus(computed);
                              setCorrectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg neo-btn-secondary font-semibold"
                          >
                            {tr('Correct Status', 'সংশোধন করুন')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Attendance Correction Modal */}
      {correctModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSubmitCorrection} className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold">
              {tr('Correct Cleaner Attendance', 'ক্লিনার উপস্থিতি সংশোধন')}
            </h3>
            <p className="text-xs text-slate-500">
              {correctModal.cleanerName} · {correctModal.windowItem.date}
            </p>
            <select
              value={correctStatus}
              onChange={(e) => setCorrectStatus(e.target.value as CampusAttendanceStatus)}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            >
              {(['present', 'late', 'absent', 'excused', 'pending'] as CampusAttendanceStatus[]).map((st) => (
                <option key={st} value={st}>
                  {getCampusAttendanceStatusLabel(language, st)}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              required
              minLength={3}
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder={tr('Mandatory reason (logged to audit history)', 'সংশোধনের কারণ লিখুন (বাধ্যতামূলক)')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectModal(null)}
                className="px-4 py-2 text-xs rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {tr('Save Correction', 'সংশোধন সংরক্ষণ করুন')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
