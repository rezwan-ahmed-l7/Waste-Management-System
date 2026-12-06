import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Building2,
  Crosshair,
  Info,
  Layers,
  List,
  Map as MapIcon,
  Maximize2,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getStatusLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import {
  CampusBuilding,
  CampusFloor,
  CampusZone,
  Dustbin,
  Station,
  University,
} from '../../types/models';
import { BAUST_CAMPUS_CENTER } from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { EmptyState, StatusLabel } from './DataStates';

interface CampusMapProps {
  campusZones?: CampusZone[];
  campusBuildings?: CampusBuilding[];
  campusFloors?: CampusFloor[];
  dustbins?: Dustbin[];
  onSelectZone?: (zone: CampusZone) => void;
  // Optional legacy props preserved for backwards compatibility
  stations?: Station[];
  universities?: University[];
  onSelectStation?: (station: Station) => void;
}

const SAIDPUR_CAMPUS_BOUNDS = L.latLngBounds([25.748, 88.88], [25.786, 88.934]);

function isValidCoordPair(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export const CampusMap: React.FC<CampusMapProps> = ({
  campusZones = [],
  campusBuildings = [],
  campusFloors = [],
  dustbins = [],
  onSelectZone,
}) => {
  const { language, t } = useThemeLanguage();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const campusMarkerLayerRef = useRef<L.LayerGroup | null>(null);
  const initialFitDoneRef = useRef(false);

  const [viewMode, setViewMode] = useState<'split' | 'list'>('split');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'with_floors' | 'has_issues'>('all');
  const [activeZone, setActiveZone] = useState<CampusZone | null>(null);
  const [tilesLoading, setTilesLoading] = useState(true);
  const [tileError, setTileError] = useState(false);

  const zoneSummaries = useMemo(() => {
    return campusZones.map((zone) => {
      const zBuildings = campusBuildings.filter((b) => b.zone_id === zone.id);
      const zFloors = campusFloors
        .filter((f) => f.zone_id === zone.id)
        .sort((a, b) => a.floor_number - b.floor_number);
      const zBins = dustbins.filter((d) => d.zone_id === zone.id);
      const activeBins = zBins.filter((d) => d.active && d.status === 'active').length;
      const issueBins = zBins.filter(
        (d) => d.status === 'damaged' || d.status === 'missing' || d.status === 'under_maintenance'
      ).length;
      return {
        zone,
        buildings: zBuildings,
        floors: zFloors,
        bins: zBins,
        activeBins,
        issueBins,
      };
    });
  }, [campusZones, campusBuildings, campusFloors, dustbins]);

  const filteredSummaries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return zoneSummaries.filter((item) => {
      if (filterScope === 'with_floors' && !item.zone.has_floors) return false;
      if (filterScope === 'has_issues' && item.issueBins === 0) return false;
      if (!q) return true;
      const buildingMatch = item.buildings.some((b) =>
        `${b.building_code} ${b.name} ${b.name_bn || ''}`.toLowerCase().includes(q)
      );
      const binMatch = item.bins.some((bin) =>
        `${bin.bin_code} ${bin.location_description}`.toLowerCase().includes(q)
      );
      return (
        item.zone.zone_code.toLowerCase().includes(q) ||
        cleanDisplayText(item.zone.name).toLowerCase().includes(q) ||
        cleanDisplayText(item.zone.name_bn || '').toLowerCase().includes(q) ||
        cleanDisplayText(item.zone.description).toLowerCase().includes(q) ||
        buildingMatch ||
        binMatch
      );
    });
  }, [zoneSummaries, searchTerm, filterScope]);

  const centerOnBaustMain = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setView(BAUST_CAMPUS_CENTER, 17, { animate: true });
  };

  const fitAllZones = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const valid = filteredSummaries.filter((s) =>
      isValidCoordPair(s.zone.latitude, s.zone.longitude)
    );
    if (valid.length > 0) {
      const points: [number, number][] = [
        BAUST_CAMPUS_CENTER,
        ...valid.map((s) => [s.zone.latitude as number, s.zone.longitude as number] as [number, number]),
      ];
      map.fitBounds(L.latLngBounds(points), { padding: [44, 44], maxZoom: 17 });
    } else {
      map.setView(BAUST_CAMPUS_CENTER, 16);
    }
  };

  const focusZoneOnMap = (zone: CampusZone) => {
    setActiveZone(zone);
    if (onSelectZone) onSelectZone(zone);
    const map = mapInstanceRef.current;
    if (map && isValidCoordPair(zone.latitude, zone.longitude)) {
      map.setView([zone.latitude as number, zone.longitude as number], 17, { animate: true });
    }
  };

  useEffect(() => {
    if (viewMode !== 'split' || !mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: BAUST_CAMPUS_CENTER,
        zoom: 17,
        minZoom: 13,
        maxZoom: 19,
        maxBounds: SAIDPUR_CAMPUS_BOUNDS.pad(0.25),
        maxBoundsViscosity: 0.65,
        scrollWheelZoom: false,
      });

      const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      });

      tileLayer.on('loading', () => setTilesLoading(true));
      tileLayer.on('load', () => {
        setTilesLoading(false);
        setTileError(false);
      });
      tileLayer.on('tileerror', () => {
        setTilesLoading(false);
        setTileError(true);
      });

      tileLayer.addTo(map);
      campusMarkerLayerRef.current = L.layerGroup().addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const campusLayer = campusMarkerLayerRef.current;
    const layer = markersLayerRef.current;
    const map = mapInstanceRef.current;
    if (!layer || !campusLayer || !map) return;

    campusLayer.clearLayers();
    const baustIcon = L.divIcon({
      className: 'greenfest-campus-marker',
      html: `<div style="display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:10px;background:#0f172a;color:#ffffff;border:2px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.28);font-size:11px;font-weight:700;white-space:nowrap;">
        <span>BAUST Saidpur</span>
      </div>`,
      iconSize: [96, 28],
      iconAnchor: [48, 14],
    });
    const campusMarker = L.marker(BAUST_CAMPUS_CENTER, { icon: baustIcon, zIndexOffset: 500 });
    const campusPopup = document.createElement('div');
    campusPopup.className = 'text-xs space-y-1 min-w-[200px]';
    const cTitle = document.createElement('div');
    cTitle.className = 'font-bold text-slate-900';
    cTitle.textContent = t('baustMainTitle');
    const cSub = document.createElement('div');
    cSub.className = 'text-slate-600';
    cSub.textContent = t('baustMainSub');
    const cCoord = document.createElement('div');
    cCoord.className = 'font-mono text-[11px] text-emerald-800';
    cCoord.textContent = `${BAUST_CAMPUS_CENTER[0].toFixed(4)}, ${BAUST_CAMPUS_CENTER[1].toFixed(4)}`;
    campusPopup.appendChild(cTitle);
    campusPopup.appendChild(cSub);
    campusPopup.appendChild(cCoord);
    campusMarker.bindPopup(campusPopup);
    campusMarker.addTo(campusLayer);

    layer.clearLayers();
    filteredSummaries.forEach(({ zone, bins, activeBins, issueBins }) => {
      if (!isValidCoordPair(zone.latitude, zone.longitude)) return;

      const bgColor = !zone.active
        ? '#be123c'
        : issueBins > 0
        ? '#d97706'
        : '#047857';

      const isSelected = activeZone?.id === zone.id;
      const borderStyle = isSelected ? '3px solid #0f172a' : '2px solid #ffffff';

      const badgeEl = document.createElement('div');
      badgeEl.style.cssText = `display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:10px;background:${bgColor};color:#ffffff;border:${borderStyle};box-shadow:0 3px 10px rgba(0,0,0,0.24);font-size:11px;font-weight:700;white-space:nowrap;cursor:pointer;`;
      const codeSpan = document.createElement('span');
      codeSpan.textContent = `${zone.zone_code} (${bins.length})`;
      badgeEl.appendChild(codeSpan);

      const zoneIcon = L.divIcon({
        className: 'greenfest-station-marker',
        html: badgeEl,
        iconSize: [78, 26],
        iconAnchor: [39, 13],
      });

      const marker = L.marker([zone.latitude as number, zone.longitude as number], {
        icon: zoneIcon,
      });

      const localizedName =
        language === 'bn' && zone.name_bn ? cleanDisplayText(zone.name_bn) : cleanDisplayText(zone.name);
      const localizedDesc =
        language === 'bn' && zone.description_bn
          ? cleanDisplayText(zone.description_bn)
          : cleanDisplayText(zone.description);

      const popupEl = document.createElement('div');
      popupEl.className = 'text-xs space-y-1 min-w-[200px]';
      const title = document.createElement('div');
      title.className = 'font-semibold text-slate-900';
      title.textContent = `${zone.zone_code} — ${localizedName}`;
      const desc = document.createElement('div');
      desc.className = 'text-slate-600';
      desc.textContent = localizedDesc;
      const stat = document.createElement('div');
      stat.className = 'font-medium text-emerald-800';
      stat.textContent = `${activeBins}/${bins.length} ${t('activeDustbinsLabel')}`;
      popupEl.appendChild(title);
      popupEl.appendChild(desc);
      popupEl.appendChild(stat);

      marker.bindPopup(popupEl);
      marker.on('click', () => {
        setActiveZone(zone);
        if (onSelectZone) onSelectZone(zone);
      });
      marker.addTo(layer);
    });

    requestAnimationFrame(() => {
      map.invalidateSize();
    });

    if (!initialFitDoneRef.current) {
      const validZones = campusZones.filter((z) => isValidCoordPair(z.latitude, z.longitude));
      if (validZones.length > 0) {
        const boundsPoints: [number, number][] = [
          BAUST_CAMPUS_CENTER,
          ...validZones.map((z) => [z.latitude as number, z.longitude as number] as [number, number]),
        ];
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [44, 44], maxZoom: 17 });
        initialFitDoneRef.current = true;
      } else {
        map.setView(BAUST_CAMPUS_CENTER, 16);
      }
    }
  }, [campusZones, filteredSummaries, viewMode, activeZone, language, t, onSelectZone]);

  useEffect(() => {
    return () => {
      initialFitDoneRef.current = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markersLayerRef.current = null;
        campusMarkerLayerRef.current = null;
      }
    };
  }, [viewMode]);

  const activeSummary = useMemo(
    () => (activeZone ? zoneSummaries.find((s) => s.zone.id === activeZone.id) || null : null),
    [activeZone, zoneSummaries]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                language === 'bn'
                  ? 'জোন, ভবন বা ডাস্টবিন কোড খুঁজুন...'
                  : 'Search zone, building, or dustbin code...'
              }
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#101b15] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/50"
            />
          </div>

          <select
            value={filterScope}
            onChange={(e) => setFilterScope(e.target.value as 'all' | 'with_floors' | 'has_issues')}
            className="px-3 py-2.5 text-sm rounded-xl border border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#101b15] text-slate-900 dark:text-slate-100"
          >
            <option value="all">{language === 'bn' ? 'সকল ক্যাম্পাস জোন' : 'All Campus Zones'}</option>
            <option value="with_floors">
              {language === 'bn' ? 'একাধিক তলাযুক্ত ভবন (GF–F5)' : 'Multi-Floor Buildings (GF–F5)'}
            </option>
            <option value="has_issues">
              {language === 'bn' ? 'ক্ষতিগ্রস্ত / নিখোঁজ বিনযুক্ত' : 'With Damaged / Missing Bins'}
            </option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 neo-inset rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'split'
                ? 'bg-white dark:bg-[#182920] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            {t('mapAndList')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'list'
                ? 'bg-white dark:bg-[#182920] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            {t('listOnly')}
          </button>
        </div>
      </div>

      {/* Explicit Approximate Coordinates Notice & Legend */}
      <div className="neo-inset rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          {t('approxCoordsDisclaimer')}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-700 inline-block" />
            {language === 'bn' ? 'স্বাভাবিক বিন' : 'Bins Active'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            {language === 'bn' ? 'ক্ষতিগ্রস্ত/নিখোঁজ বিন' : 'Bin Issue Reported'}
          </span>
        </div>
      </div>

      {filteredSummaries.length === 0 ? (
        <EmptyState
          title={
            campusZones.length === 0
              ? t('campusConfigUninitializedTitle')
              : language === 'bn'
              ? 'কোনো জোন পাওয়া যায়নি'
              : 'No Matching Campus Zones'
          }
          description={
            campusZones.length === 0
              ? t('campusConfigUninitializedDesc')
              : language === 'bn'
              ? 'আপনার অনুসন্ধান বা ফিল্টারের সাথে কোনো ক্যাম্পাস জোন মেলেনি।'
              : 'No campus zones match your current search or filter.'
          }
          actionLabel={campusZones.length > 0 ? t('clearFilters') : undefined}
          onAction={
            campusZones.length > 0
              ? () => {
                  setSearchTerm('');
                  setFilterScope('all');
                }
              : undefined
          }
        />
      ) : (
        <div
          className={
            viewMode === 'split'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch'
              : 'space-y-3'
          }
        >
          {viewMode === 'split' && (
            <div className="lg:col-span-7 neo-card rounded-2xl overflow-hidden min-h-[420px] flex flex-col relative">
              {tilesLoading && (
                <div className="px-4 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-medium border-b border-emerald-900/10 dark:border-emerald-400/10">
                  {t('mapLoadingTiles')}
                </div>
              )}
              {tileError && (
                <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2 border-b border-amber-500/20">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('mapTileError')}</span>
                </div>
              )}
              <div ref={mapContainerRef} className="w-full h-[390px] lg:h-full flex-1 z-0" />
              <div className="px-4 py-2.5 border-t border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7] dark:bg-[#111c16] text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  {language === 'bn'
                    ? 'বিএইউএসটি সৈয়দপুর ক্যাম্পাস · OpenStreetMap'
                    : 'BAUST Saidpur Campus · OpenStreetMap'}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={centerOnBaustMain}
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    {t('centerBaustMain')}
                  </button>
                  <button
                    type="button"
                    onClick={fitAllZones}
                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium hover:underline whitespace-nowrap shrink-0"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    {language === 'bn' ? 'সব জোন দেখান' : 'Fit Zones'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div
            className={
              viewMode === 'split'
                ? 'lg:col-span-5 space-y-2.5 max-h-[470px] overflow-y-auto pr-1'
                : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'
            }
          >
            {filteredSummaries.map(({ zone, floors, bins, activeBins, issueBins }) => {
              const isSelected = activeZone?.id === zone.id;
              const name =
                language === 'bn' && zone.name_bn
                  ? cleanDisplayText(zone.name_bn)
                  : cleanDisplayText(zone.name);
              const desc =
                language === 'bn' && zone.description_bn
                  ? cleanDisplayText(zone.description_bn)
                  : cleanDisplayText(zone.description);

              return (
                <div
                  key={zone.id}
                  onClick={() => focusZoneOnMap(zone)}
                  className={`neo-card rounded-2xl p-4 space-y-2 cursor-pointer transition-all ${
                    isSelected
                      ? 'ring-2 ring-emerald-700 dark:ring-emerald-400'
                      : 'hover:border-emerald-700/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {zone.zone_code} — {name}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {desc}
                      </p>
                    </div>
                    <StatusLabel status={zone.active ? 'active' : 'inactive'} />
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <Trash2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      {activeBins}/{bins.length} {t('activeDustbinsLabel')}
                    </span>
                    {zone.has_floors && floors.length > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        {floors.length} {language === 'bn' ? 'তলা (GF–F5)' : 'Floors (GF–F5)'}
                      </span>
                    )}
                    {issueBins > 0 && (
                      <span className="text-amber-700 dark:text-amber-400 font-semibold">
                        {issueBins} {language === 'bn' ? 'সমস্যাযুক্ত বিন' : 'bin issues'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {t('cleaningStaffSlotsLabel')}: {zone.proposed_cleaner_slots}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        focusZoneOnMap(zone);
                      }}
                      className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      {t('selectStation')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Zone Detail Panel */}
      {activeSummary && (
        <div className="neo-surface rounded-2xl p-5 space-y-4 border border-emerald-700/20 dark:border-emerald-400/20">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                {t('zoneLabel')} {activeSummary.zone.zone_code}
              </p>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {language === 'bn' && activeSummary.zone.name_bn
                  ? cleanDisplayText(activeSummary.zone.name_bn)
                  : cleanDisplayText(activeSummary.zone.name)}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {language === 'bn' && activeSummary.zone.description_bn
                  ? cleanDisplayText(activeSummary.zone.description_bn)
                  : cleanDisplayText(activeSummary.zone.description)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusLabel status={activeSummary.zone.active ? 'active' : 'inactive'} />
              <button
                type="button"
                onClick={() => setActiveZone(null)}
                aria-label={t('closeDetails')}
                className="p-1.5 rounded-xl neo-btn-secondary text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="neo-inset rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">{t('activeDustbinsLabel')}</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {activeSummary.activeBins} / {activeSummary.bins.length}
              </p>
            </div>
            <div className="neo-inset rounded-xl p-3 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {language === 'bn'
                  ? `নির্ধারিত কর্মী: ${activeSummary.zone.assigned_cleaner_uids.length} / ${activeSummary.zone.proposed_cleaner_slots} স্লট`
                  : `Assigned Cleaners: ${activeSummary.zone.assigned_cleaner_uids.length} / ${activeSummary.zone.proposed_cleaner_slots} slots`}
              </span>
            </div>
            <div className="neo-inset rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">
                {activeSummary.zone.is_approximate_coords
                  ? language === 'bn'
                    ? 'আনুমানিক স্থানাঙ্ক'
                    : 'Approximate Coordinates'
                  : language === 'bn'
                  ? 'স্থানাঙ্ক'
                  : 'Coordinates'}
              </p>
              <p className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">
                {isValidCoordPair(activeSummary.zone.latitude, activeSummary.zone.longitude)
                  ? `${(activeSummary.zone.latitude as number).toFixed(4)}, ${(
                      activeSummary.zone.longitude as number
                    ).toFixed(4)}`
                  : t('missingCoordsNotice')}
              </p>
            </div>
          </div>

          {activeSummary.floors.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('academicFloorsLabel')}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeSummary.floors.map((fl) => {
                  const flBins = activeSummary.bins.filter((b) => b.floor_id === fl.id);
                  return (
                    <div key={fl.id} className="neo-card rounded-xl p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {fl.floor_code} —{' '}
                          {language === 'bn' && fl.name_bn ? fl.name_bn : fl.name}
                        </span>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {flBins.length} {language === 'bn' ? 'বিন' : 'bins'}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400">
                        {flBins.map((b) => `${b.bin_code} (${getStatusLabel(language, b.status)})`).join(', ') ||
                          t('noDataYet')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
