"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { addDays, format, parseISO } from "date-fns";
import { Maximize2, Minimize2 } from "lucide-react";
import type { Expense, MapPoint, RouteLeg, RouteOption, TravelDoc, Trip, TripDay } from "@/lib/types";
import { ApiError, apiGet, apiPatch } from "@/lib/api";
import { TripMap, AddPointDialog } from "@/features/map";
import PlaceSearch, { type PickedPlace } from "@/features/map/PlaceSearch";
import { getTripCenter } from "@/data/countryCenters";
import DayTabs, { BIN_DAY, OVERVIEW_DAY } from "@/features/route/DayTabs";
import TripOverview, { dayColor } from "@/features/route/TripOverview";
import StaySheet from "@/features/route/StaySheet";
import SuggestSheet from "@/features/route/SuggestSheet";
import { optimizeOrder } from "@/features/route/optimize";
import { useRouteFetcher } from "@/features/route/useRouteFetcher";
import DayPlan from "@/features/route/DayPlan";
import LegCard from "@/features/route/LegCard";
import LegSheetBody from "@/features/route/LegSheet";
import AreaGroups from "@/features/route/AreaGroups";
import { useAreaGrouping } from "@/features/route/useAreaGrouping";
import { mergeArea } from "@/features/route/areaName";
import { chipMethods } from "@/features/route/routeOptions";
import { fetchDirections } from "@/features/route/directions";
import { adjacentLegs } from "@/features/route/schedule";
import NowCard from "@/features/route/NowCard";
import { useForecast } from "@/features/route/weather";
import { useOpeningHours } from "@/features/route/useOpeningHours";
import DayBookings from "@/features/prep/DayBookings";
import Sheet from "@/features/ui/Sheet";
import { nights } from "@/features/ui/dates";
import { usePrefs } from "@/i18n/I18nProvider";
import PlaceDetail from "./PlaceDetail";
import { ensureLeg, updateLeg } from "./useTripData";
import { dayStays, planDays } from "./itinerary";
import { dayMoves, movePays } from "./transport";
import { useCollab } from "./useCollab";
import type { TripDays } from "./useTripDays";
import type { PointActions } from "./usePointActions";

/** 휴대폰 지도 높이 단계 (화면 높이 %). 손잡이를 끌거나 눌러 바꾼다 */
const MOBILE_SNAPS = [28, 42, 64];
const MOBILE_MIN_PX = 180;

function readStored<T>(key: string, parse: (v: string | null) => T): T {
  try {
    return parse(typeof window !== "undefined" ? localStorage.getItem(key) : null);
  } catch {
    return parse(null);
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/**
 * 일정 탭: Day 고르기 + 지도 + 하루 일정(또는 후보함·구역 묶기) + 장소·구간 편집 창.
 * 휴대폰에서는 지도를 탭 바 아래에 붙여 두고 목록이 그 아래로 지나가게 한다 (지도와 일정을 함께 보기).
 */
export default function PlanTab({
  tripId,
  trip,
  points,
  legs,
  savedRoutes,
  setLegs,
  setRouteOptions,
  actions,
  canEdit,
  day,
  onDayChange,
  todayDay,
  past,
  expenses,
  docs,
  tripDayData,
}: {
  tripId: string;
  trip: Trip;
  points: MapPoint[];
  legs: RouteLeg[];
  savedRoutes: RouteOption[];
  setLegs: Dispatch<SetStateAction<RouteLeg[]>>;
  setRouteOptions: Dispatch<SetStateAction<RouteOption[]>>;
  actions: PointActions;
  canEdit: boolean;
  day: number;
  onDayChange: (day: number) => void;
  todayDay: number | null;
  /** 다녀온 여행: 경로를 새로 받지 않는다 */
  past: boolean;
  expenses: Expense[];
  /** 예약 (그날 걸린 항공·숙소를 일정 위에) */
  docs: TravelDoc[];
  /** Day 별 구역 이름·밤 숙소 */
  tripDayData: TripDays;
}) {
  const { t, locale, df } = usePrefs();
  const inBin = day === BIN_DAY;
  /** 전체 일정 보기: 모든 Day 의 장소를 Day 색으로 한 지도에. 여기서는 장소를 새로 넣지 않는다 */
  const inOverview = day === OVERVIEW_DAY;
  const tripDays = (nights(trip) ?? -1) + 1;
  const dateOf = (d: number) => (trip.start_date && d >= 1 ? format(addDays(parseISO(trip.start_date), d - 1), "yyyy-MM-dd") : null);
  const collab = useCollab(tripId);

  // Day 별 구역 이름·밤 숙소 (trip_days). 인쇄 일정표와 같이 쓰려고 여행 화면에서 받아 온다
  const { dayRecords, setDayRecords, loadDays, stayByNight } = tripDayData;
  const areaByDay = useMemo(
    () => Object.fromEntries(dayRecords.filter((d) => d.area).map((d) => [d.day_number, d.area!])) as Record<number, string>,
    [dayRecords]
  );
  /** 하루 기록 행을 화면에서 먼저 고친다 (없으면 만든다) */
  function patchDaysLocal(days: number[], patch: Partial<TripDay>) {
    setDayRecords((prev) => {
      let next = prev;
      for (const d of days)
        next = next.some((r) => r.day_number === d)
          ? next.map((r) => (r.day_number === d ? { ...r, ...patch } : r))
          : [...next, { id: `local-${d}`, trip_id: tripId, day_number: d, weather: null, mood: null, note: null, ...patch }];
      return next;
    });
  }
  async function saveArea(d: number, area: string | null) {
    patchDaysLocal([d], { area });
    await apiPatch("/api/trip-days", { trip_id: tripId, day_number: d, area }).catch(() => void loadDays());
  }
  const stayIds = useMemo(() => new Set(Object.values(stayByNight)), [stayByNight]);
  /** 여러 밤의 숙소를 한 번에. 실패하면 서버 값으로 되돌리고 오류 메시지 */
  async function saveStay(pointId: string | null, nightList: number[]) {
    patchDaysLocal(nightList, { stay_point_id: pointId });
    try {
      for (const n of nightList) await apiPatch("/api/trip-days", { trip_id: tripId, day_number: n, stay_point_id: pointId });
      return null;
    } catch (e) {
      void loadDays();
      return e instanceof Error ? e.message : t("저장하지 못했어요.");
    }
  }
  const [stayNight, setStayNight] = useState<number | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [hiddenDays, setHiddenDays] = useState<Set<number>>(() => new Set());
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [focusedDay, setFocusedDay] = useState<number | null>(null);

  function toggleOverviewDay(d: number) {
    setHiddenDays((prev) => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d);
      else {
        next.add(d);
        if (focusedDay === d) setFocusedDay(null);
        if (hoveredDay === d) setHoveredDay(null);
      }
      return next;
    });
  }

  /** Day 마다 장소·시각·구간·숙소 (전체 일정 보기에 쓴다) */
  const plan = useMemo(() => planDays(trip, points, legs, areaByDay, stayByNight), [trip, points, legs, areaByDay, stayByNight]);
  const visibleOverviewDays = useMemo(() => plan.filter((d) => !hiddenDays.has(d.day)), [plan, hiddenDays]);
  // 후보함에는 숙소로 지정한 곳을 빼고 보여 준다 (숙소는 Day 맨 앞·뒤에 붙는다)
  const dayPoints = useMemo(
    () =>
      inOverview
        ? visibleOverviewDays.flatMap((d) => d.stops.map((s) => s.point))
        : inBin
          ? actions.pointsOf(null).filter((p) => !stayIds.has(p.id))
          : actions.pointsOf(day),
    [points, day, inBin, inOverview, visibleOverviewDays, stayIds] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // 후보함은 순서가 없으니 이동 구간도 없다
  const dayLegs = useMemo(
    () => (inBin ? [] : inOverview ? visibleOverviewDays.flatMap((d) => d.legs) : adjacentLegs(dayPoints, legs)),
    [legs, dayPoints, inBin, inOverview, visibleOverviewDays]
  );
  // 이 Day 의 이동(열차·택시)과 결제: 일정 머리의 합계, 여행 당일 "다음 이동" 카드에 쓴다
  const planDay = inBin || inOverview ? undefined : plan.find((d) => d.day === day);
  const dayPays = useMemo(() => (planDay ? dayMoves(planDay).flatMap(movePays) : undefined), [planDay]);
  const binCount = points.filter((p) => p.day_number == null && !stayIds.has(p.id)).length;
  /** 그날 출발 숙소(전날 밤)·돌아갈 숙소(오늘 밤)와 첫·마지막 장소를 잇는 구간 */
  const stays = useMemo(
    () =>
      inBin || inOverview ? { start: null, end: null } : dayStays(day, dayPoints, stayByNight, new Map(points.map((p) => [p.id, p])), legs),
    [inBin, inOverview, day, dayPoints, stayByNight, points, legs]
  );
  /** 경로를 받고 지도에 그릴 구간: 숙소 → 첫 장소 … 마지막 장소 → 숙소 */
  const routeLegs = useMemo(() => [stays.start?.leg, ...dayLegs, stays.end?.leg].filter((l): l is RouteLeg => !!l), [stays, dayLegs]);
  // 이웃한 장소 사이, 숙소와 첫·마지막 장소 사이 구간이 아직 없으면 만든다 (순서를 바꾸거나 숙소를 바꿀 때마다).
  // 장소를 한꺼번에 넣으면(가져오기 등) 구간 없이 들어오므로, 여기서 빠진 구간을 채운다
  const ensuringStay = useRef(new Set<string>());
  useEffect(() => {
    if (!canEdit || inBin || inOverview) return;
    const first = dayPoints[0];
    const last = dayPoints[dayPoints.length - 1];
    const have = new Set(legs.map((l) => `${l.from_point_id}>${l.to_point_id}`));
    const pairs: [string, string][] = [];
    for (let i = 1; i < dayPoints.length; i++) {
      if (!have.has(`${dayPoints[i - 1].id}>${dayPoints[i].id}`)) pairs.push([dayPoints[i - 1].id, dayPoints[i].id]);
    }
    if (stays.start && first && !stays.start.leg && first.id !== stays.start.point.id) pairs.push([stays.start.point.id, first.id]);
    if (stays.end && last && !stays.end.leg && last.id !== stays.end.point.id) pairs.push([last.id, stays.end.point.id]);
    for (const [a, b] of pairs) {
      const key = `${a}>${b}`;
      if (ensuringStay.current.has(key)) continue;
      ensuringStay.current.add(key);
      void ensureLeg(tripId, a, b).then((leg) => {
        ensuringStay.current.delete(key);
        if (leg) setLegs((prev) => [...prev.filter((l) => l.id !== leg.id), leg]);
      });
    }
  }, [stays, dayPoints, legs, canEdit, inBin, inOverview, tripId, setLegs]);
  /** 지도 핀: 그날 장소 + 숙소 (전체 보기면 보이는 Day 에 걸린 숙소만). 숙소는 번호 없이 */
  const mapPoints = useMemo(() => {
    const visibleStayIds = inOverview
      ? new Set(visibleOverviewDays.flatMap((d) => [d.start?.point.id, d.end?.point.id].filter((id): id is string => Boolean(id))))
      : null;
    const extras = inOverview ? points.filter((p) => visibleStayIds!.has(p.id)) : [stays.start?.point, stays.end?.point];
    const extra = extras.filter(
      (p, i, arr): p is MapPoint => !!p && arr.findIndex((q) => q?.id === p.id) === i && !dayPoints.some((d) => d.id === p.id)
    );
    return [...dayPoints, ...extra];
  }, [dayPoints, stays, inOverview, points, visibleOverviewDays]);
  /** 전체 보기: Day 색 핀·경로선, 번호는 그날 안 순서, 호버/고정한 Day 만 강조 */
  const overviewMap = useMemo(() => {
    if (!inOverview) return null;
    const colors: Record<string, string> = {};
    const labels: Record<string, number> = {};
    const legColors: Record<string, string> = {};
    for (const d of visibleOverviewDays) {
      const c = dayColor(d.day);
      d.stops.forEach((s, i) => {
        colors[s.point.id] = c;
        labels[s.point.id] = i + 1;
      });
      for (const l of d.legs) legColors[l.id] = c;
    }
    const activeDayNum = hoveredDay ?? focusedDay;
    const activeDay = activeDayNum != null ? visibleOverviewDays.find((d) => d.day === activeDayNum) : null;
    let highlightLegIds: Set<string> | null = null;
    let highlightPointIds: Set<string> | null = null;
    if (activeDay) {
      highlightLegIds = new Set(activeDay.legs.map((l) => l.id));
      highlightPointIds = new Set(activeDay.stops.map((s) => s.point.id));
      if (activeDay.start?.point) highlightPointIds.add(activeDay.start.point.id);
      if (activeDay.end?.point) highlightPointIds.add(activeDay.end.point.id);
    }
    return { colors, labels, legColors, highlightLegIds, highlightPointIds };
  }, [inOverview, visibleOverviewDays, hoveredDay, focusedDay]);
  const pinLabels = useMemo(() => {
    const base: Record<string, number | null> | undefined = overviewMap?.labels;
    if (mapPoints.length === dayPoints.length) return base;
    const out = { ...(base ?? Object.fromEntries(dayPoints.map((p, i) => [p.id, i + 1]))) };
    for (const p of mapPoints) if (!(p.id in out)) out[p.id] = null;
    return out;
  }, [overviewMap, mapPoints, dayPoints]);

  const center = getTripCenter(trip.country, trip.region);
  const forecast = useForecast(center?.lat, center?.lng, trip.start_date, trip.end_date);

  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  /** 펼친 구간: 지도에 다른 이동수단 경로를 흐리게 보여 준다 */
  const [selectedLegId, setSelectedLegId] = useState<string | null>(null);

  function handleDayChange(nextDay: number) {
    setSelectedPointId(null);
    setSelectedLegId(null);
    setHoveredDay(null);
    setFocusedDay(null);
    onDayChange(nextDay);
  }

  /** 개별 Day 보기 포커스: 구간을 펼쳤거나 목적지를 고르면 이전 목적지→해당 목적지 경로만 선명하게 비춘다 */
  const dayFocus = useMemo(() => {
    if (inOverview || inBin) return null;
    const byId = new Map(mapPoints.map((p) => [p.id, p]));
    if (selectedLegId) {
      const leg = routeLegs.find((l) => l.id === selectedLegId);
      if (!leg) return null;
      return {
        leg,
        focusLegId: leg.id,
        highlightLegIds: new Set([leg.id]),
        highlightPointIds: new Set([leg.from_point_id, leg.to_point_id]),
        from: byId.get(leg.from_point_id) ?? null,
        to: byId.get(leg.to_point_id) ?? null,
      };
    }
    if (selectedPointId && byId.has(selectedPointId)) {
      const incoming = routeLegs.find((l) => l.to_point_id === selectedPointId) ?? null;
      if (incoming) {
        return {
          leg: incoming,
          focusLegId: incoming.id,
          highlightLegIds: new Set([incoming.id]),
          highlightPointIds: new Set([incoming.from_point_id, incoming.to_point_id]),
          from: byId.get(incoming.from_point_id) ?? null,
          to: byId.get(incoming.to_point_id) ?? null,
        };
      }
      return {
        leg: null,
        focusLegId: null,
        highlightLegIds: new Set<string>(),
        highlightPointIds: new Set([selectedPointId]),
        from: null,
        to: byId.get(selectedPointId) ?? null,
      };
    }
    return null;
  }, [inOverview, inBin, mapPoints, routeLegs, selectedLegId, selectedPointId]);
  const [pendingLatLng, setPendingLatLng] = useState<{ lat: number; lng: number } | null>(null);
  /** 지도 POI 라벨이나 검색 결과로 미리 채울 장소 정보 */
  const [poiPrefill, setPoiPrefill] = useState<{ name: string; category: MapPoint["category"] } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [legEditId, setLegEditId] = useState<string | null>(null);
  const detailPoint = points.find((p) => p.id === detailId) ?? null;
  const editingLeg = legs.find((l) => l.id === legEditId) ?? null;

  // 지도 크기. 데스크톱은 크게 보기(일정은 지도 아래), 휴대폰은 높이 단계. 이 기기에만 기억한다
  // ponytail: 서버 렌더는 비행기 로딩 화면만 그리므로 첫 값을 바로 localStorage 에서 읽어도 화면이 어긋나지 않는다
  const [mapBig, setMapBig] = useState(() => readStored("triplan:mapBig", (v) => v === "1"));
  const [snap, setSnap] = useState(() =>
    readStored("triplan:mapSnap", (v) => {
      const n = Number(v);
      return v != null && Number.isInteger(n) && n >= 0 && n < MOBILE_SNAPS.length ? n : 1;
    })
  );
  function toggleMapBig() {
    setMapBig((big) => {
      store("triplan:mapBig", big ? "0" : "1");
      return !big;
    });
  }
  function chooseSnap(i: number) {
    setSnap(i);
    store("triplan:mapSnap", String(i));
  }

  // 후보함 구역 제안
  const [areaOpen, setAreaOpen] = useState(false);
  const grouping = useAreaGrouping({ tripId, trip, points: dayPoints, active: areaOpen && inBin, locale });
  const [movingArea, setMovingArea] = useState<number | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  /** 동선 정리 직후 되돌리기용: 정리 전·후 순서 */
  const [undo, setUndo] = useState<{ day: number; before: string[]; after: string[] } | null>(null);
  const canUndo = undo?.day === day && undo.after.join() === dayPoints.map((p) => p.id).join();

  // 실제 경로: 다녀온 여행은 새로 받지 않는다
  const routes = useRouteFetcher({
    tripId,
    legs: routeLegs,
    points,
    options: savedRoutes,
    setOptions: setRouteOptions,
    setLegs,
    // 전체 보기에서 모든 Day 경로를 한꺼번에 받지 않는다 (Valhalla 초당 1건). 저장된 경로만 그린다
    enabled: canEdit && !past && !inOverview,
  });

  // 영업시간을 모르는 장소는 OpenStreetMap 에서 조금씩 찾아 둔다 (일정표의 휴무일·영업시간 밖 경고용)
  useOpeningHours({
    points: dayPoints,
    enabled: canEdit && !inBin && !inOverview && !past,
    onFound: (id, hours) => actions.patchLocal(id, { opening_hours: hours }),
  });

  // 보고 있는 Day(후보함)의 장소 사진·연락처를 하나씩 찾아 둔다 (목록 썸네일, 장소 상세).
  // Nominatim 이용 정책(초당 1건)에 맞춰 1.2초 간격, 한 번 찾아본 곳(info_checked_at)은 다시 찾지 않는다
  const infoTried = useRef(new Set<string>());
  const infoLastAt = useRef(0);
  const infoTodo = mapPoints.filter((p) => !p.info_checked_at).map((p) => p.id);
  useEffect(() => {
    if (!canEdit || inOverview || infoTodo.length === 0) return;
    let stop = false;
    void (async () => {
      for (const id of infoTodo) {
        // 효과가 다시 시작돼도 간격은 지킨다 (마지막 요청 시각 기준)
        const wait = infoLastAt.current + 1200 - Date.now();
        if (wait > 0) await new Promise((res) => setTimeout(res, wait));
        if (stop) return;
        if (infoTried.current.has(id)) continue;
        infoTried.current.add(id);
        infoLastAt.current = Date.now();
        try {
          const r = await apiGet<{ point: Partial<MapPoint> | null }>(`/api/places/info?point_id=${id}&locale=${locale}`);
          if (r.point) actions.patchLocal(id, r.point);
        } catch {
          return;
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [infoTodo.join(), canEdit, inOverview]); // eslint-disable-line react-hooks/exhaustive-deps

  // 구간을 펼치면 비교할 이동수단 경로를 받는다 (한국 대중교통은 이때만)
  const openLeg = routeLegs.find((l) => l.id === selectedLegId);
  useEffect(() => {
    if (!openLeg) return;
    for (const m of chipMethods(openLeg)) routes.ensure(openLeg.id, m);
  }, [openLeg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 시간이 비어 있는 구간은 우선 거리 기반 추정치로 채운다 (실제 경로가 오면 그 시간으로 바뀐다)
  // 구간 id → 채운 추정치 (null 이면 계산 중). 막 만든 구간은 실시간 재조회가 저장 전 값(빈 시간)으로
  // 덮을 수 있어서, 이미 채운 구간이 다시 비어 보이면 저장 없이 화면에만 다시 채운다
  const estimated = useRef(new Map<string, Partial<RouteLeg> | null>());
  useEffect(() => {
    if (!canEdit || inOverview) return;
    for (const leg of routeLegs) {
      if (leg.duration_min != null) continue;
      if (estimated.current.has(leg.id)) {
        const done = estimated.current.get(leg.id);
        if (done) setLegs((prev) => prev.map((l) => (l.id === leg.id && l.duration_min == null ? { ...l, ...done } : l)));
        continue;
      }
      const from = points.find((p) => p.id === leg.from_point_id);
      const to = points.find((p) => p.id === leg.to_point_id);
      if (!from || !to) continue;
      estimated.current.set(leg.id, null);
      void fetchDirections(from, to, leg.method).then((r) => {
        const patch = { duration_min: r.durationMin, distance_km: r.distanceKm };
        estimated.current.set(leg.id, patch);
        setLegs((prev) => prev.map((l) => (l.id === leg.id ? { ...l, ...patch } : l)));
        void updateLeg(leg.id, patch);
      });
    }
  }, [routeLegs, points, canEdit, inOverview, setLegs]);

  // 구간 수정: 화면은 바로 바꾸고, 저장은 입력이 멈춘 뒤 한 번만
  const legSaveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const legPending = useRef(new Map<string, Partial<RouteLeg>>());
  function changeLeg(id: string, patch: Partial<RouteLeg>) {
    setLegs((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    // 이동수단·시간·비용을 연달아 바꿔도 모두 저장되게 합쳐 둔다
    legPending.current.set(id, { ...legPending.current.get(id), ...patch });
    const timer = legSaveTimers.current.get(id);
    if (timer) clearTimeout(timer);
    legSaveTimers.current.set(
      id,
      setTimeout(() => {
        const merged = legPending.current.get(id);
        legPending.current.delete(id);
        legSaveTimers.current.delete(id);
        if (merged) void updateLeg(id, merged);
      }, 500)
    );
  }

  /** 이동 거리가 짧은 순서로. 출발 숙소가 있으면 숙소에서 시작해 첫 장소도 바뀔 수 있다. 이미 그 순서면 false */
  function handleOptimize() {
    const before = dayPoints.map((p) => p.id);
    const from = stays.start?.point;
    const after = (
      from && !dayPoints.some((p) => p.id === from.id) ? optimizeOrder([from, ...dayPoints]).slice(1) : optimizeOrder(dayPoints)
    ).map((p) => p.id);
    if (before.join() === after.join()) return false;
    setUndo({ day, before, after });
    void actions.reorder(after, inBin);
    return true;
  }

  const mapCenter =
    dayPoints.length > 0
      ? {
          lat: dayPoints.reduce((s, p) => s + p.lat, 0) / dayPoints.length,
          lng: dayPoints.reduce((s, p) => s + p.lng, 0) / dayPoints.length,
        }
      : center;
  const date = inBin || inOverview ? null : dateOf(day);

  return (
    <div className="space-y-4">
      <DayTabs
        trip={trip}
        value={day}
        onChange={handleDayChange}
        forecast={forecast}
        today={todayDay}
        bin={canEdit || binCount > 0 ? binCount : undefined}
        areas={areaByDay}
        overview={tripDays > 1}
      />
      {day === todayDay && (
        <NowCard points={dayPoints} legs={dayLegs} startTravel={stays.start?.leg?.duration_min ?? 0} planDay={planDay} />
      )}
      {date && <DayBookings docs={docs} date={date} />}
      {/* 데스크톱: 지도·일정을 본문보다 넓게(최대 1440px) 펼치고, 일정은 제 칸 안에서만 스크롤해 바깥 스크롤은 페이지가 받는다 */}
      <div
        className={`grid grid-cols-1 gap-4 lg:gap-6 ${
          mapBig ? "" : "lg:grid-cols-12 lg:items-start xl:mx-[calc((100%_-_min(1440px,100vw_-_4rem))/2)]"
        }`}
      >
        {/* 휴대폰: 탭 바 아래 붙어 있고 목록이 아래로 지나간다. 데스크톱: 목록을 내려도 지도는 그 자리에 */}
        <div
          className={`sticky top-[calc(3.5625rem-1px)] z-20 -mx-4 bg-background px-4 pb-1 pt-1 md:top-36 md:mx-0 md:px-0 ${
            mapBig ? "lg:static lg:z-auto" : "lg:col-span-7 lg:pb-0 lg:pt-0"
          }`}
        >
          <MapPane
            snap={snap}
            onSnap={chooseSnap}
            mapBig={mapBig}
            onToggleBig={toggleMapBig}
            search={
              canEdit && !inOverview ? (
                <PlaceSearch
                  center={mapCenter}
                  onPick={(place: PickedPlace) => {
                    setPendingLatLng({ lat: place.lat, lng: place.lng });
                    setPoiPrefill({ name: place.name, category: place.category });
                  }}
                />
              ) : null
            }
          >
            {(heightClass) => (
              <TripMap
                points={mapPoints}
                legs={routeLegs}
                routeOptions={routes.options}
                selectedLegId={selectedLegId}
                onRouteOptionClick={canEdit ? routes.choose : undefined}
                pinColors={overviewMap?.colors ?? grouping.pinColors}
                pinLabels={pinLabels}
                legColors={overviewMap?.legColors}
                highlightLegIds={overviewMap?.highlightLegIds ?? dayFocus?.highlightLegIds ?? null}
                highlightPointIds={overviewMap?.highlightPointIds ?? dayFocus?.highlightPointIds ?? null}
                focusLegId={dayFocus?.focusLegId ?? null}
                expenses={expenses}
                defaultCenter={center}
                labelCountry={trip.country}
                selectedPointId={selectedPointId}
                focusPointId={selectedPointId}
                onMapClick={
                  canEdit && !inOverview
                    ? (latlng: { lat: number; lng: number }, poi) => {
                        setPendingLatLng(latlng);
                        setPoiPrefill(poi ?? null);
                      }
                    : undefined
                }
                onPointClick={(id: string) => {
                  setSelectedLegId(null);
                  setSelectedPointId((cur) => (cur === id ? null : id));
                }}
                onPopupClose={() => {
                  setSelectedPointId(null);
                  setSelectedLegId(null);
                }}
                onPointOpen={(id: string) => setDetailId(id)}
                editable={canEdit && !inOverview}
                heightClass={heightClass}
              />
            )}
          </MapPane>
          {!inOverview && !inBin && dayFocus && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface px-3 py-1.5 text-xs">
              <span className="min-w-0 truncate font-semibold text-foreground">
                {dayFocus.from && dayFocus.to ? `${dayFocus.from.name} → ${dayFocus.to.name}` : dayFocus.to?.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedPointId(null);
                  setSelectedLegId(null);
                }}
                className="shrink-0 rounded-full px-2.5 py-1 font-semibold text-primary-strong transition hover:bg-primary-soft"
              >
                {t("전체 경로 보기")}
              </button>
            </div>
          )}
          {inOverview && plan.length > 1 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
              <div role="group" aria-label={t("표시할 Day 선택")} className="flex flex-wrap items-center gap-1.5">
                {plan.map((d) => {
                  const hidden = hiddenDays.has(d.day);
                  const focused = focusedDay === d.day;
                  return (
                    <button
                      key={d.day}
                      type="button"
                      aria-pressed={!hidden}
                      onClick={() => toggleOverviewDay(d.day)}
                      onMouseEnter={() => !hidden && setHoveredDay(d.day)}
                      onMouseLeave={() => setHoveredDay((cur) => (cur === d.day ? null : cur))}
                      className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                        hidden
                          ? "border-border-subtle bg-surface-muted/60 text-foreground/45 line-through"
                          : "border-border-subtle bg-surface text-foreground hover:border-ink"
                      } ${focused ? "ring-1 ring-primary/50" : ""}`}
                    >
                      <span
                        aria-hidden
                        className={`h-2 w-2 shrink-0 rounded-full ${hidden ? "opacity-40" : ""}`}
                        style={{ backgroundColor: dayColor(d.day) }}
                      />
                      Day {d.day}
                    </button>
                  );
                })}
                {hiddenDays.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setHiddenDays(new Set())}
                    className="min-h-8 rounded-full px-2.5 py-1 text-xs font-semibold text-primary-strong transition hover:bg-primary-soft"
                  >
                    {t("모두 보기")}
                  </button>
                )}
              </div>
              <p className="inline-flex items-center gap-2 text-[11px] text-foreground/60">
                <span aria-hidden className="inline-block h-0.5 w-3.5 rounded-full bg-foreground/60" />
                <span aria-hidden className="inline-block w-3.5 border-t-2 border-dashed border-foreground/60" />
                <span>{t("실선 탈것 · 점선 도보")}</span>
              </p>
            </div>
          )}
        </div>
        <div
          className={
            mapBig
              ? ""
              : "lg:sticky lg:top-36 lg:col-span-5 lg:max-h-[max(560px,calc(100dvh-12.75rem))] lg:overflow-y-auto lg:overscroll-contain lg:rounded-[var(--radius-card)]"
          }
        >
          {inOverview ? (
            <TripOverview
              days={plan}
              binCount={binCount}
              hiddenDays={hiddenDays}
              focusedDay={focusedDay}
              onHoverDay={setHoveredDay}
              onToggleFocusDay={(d) => {
                setHiddenDays((prev) => {
                  if (!prev.has(d)) return prev;
                  const next = new Set(prev);
                  next.delete(d);
                  return next;
                });
                setFocusedDay((cur) => (cur === d ? null : d));
              }}
              onPickDay={handleDayChange}
              onOpen={(p) => {
                setDetailId(p.id);
                setSelectedPointId(p.id);
              }}
            />
          ) : grouping.areas ? (
            <AreaGroups
              groups={grouping.areas.groups}
              loose={grouping.areas.loose}
              names={grouping.names}
              error={moveError}
              days={Array.from({ length: tripDays }, (_, i) => ({
                day: i + 1,
                label: trip.start_date
                  ? `Day ${i + 1} · ${format(addDays(parseISO(trip.start_date), i), t("M/d(E)"), { locale: df })}`
                  : `Day ${i + 1}`,
              }))}
              busy={movingArea}
              onMove={async (gi, target) => {
                setMovingArea(gi);
                setMoveError(null);
                // 옮기면 구역이 다시 계산되므로 이름을 먼저 잡아 둔다. 대체 이름("구역 N")은 저장하지 않는다
                const ids = grouping.areas!.groups[gi].points.map((p) => p.id);
                const name = grouping.nameOf(ids);
                try {
                  await actions.moveGroup(ids, target);
                  const merged = mergeArea(areaByDay[target], name);
                  if (merged !== (areaByDay[target] ?? null)) await saveArea(target, merged);
                } catch (e) {
                  setMoveError(e instanceof ApiError ? e.message : t("저장하지 못했어요."));
                } finally {
                  setMovingArea(null);
                }
              }}
              onOpen={(p) => setDetailId(p.id)}
              onClose={() => setAreaOpen(false)}
            />
          ) : (
            <DayPlan
              points={dayPoints}
              legs={dayLegs}
              bin={inBin}
              date={date}
              selectedPointId={selectedPointId}
              onOpen={(p) => {
                setDetailId(p.id);
                setSelectedPointId(p.id);
              }}
              onFocus={(p) => {
                setSelectedLegId(null);
                setSelectedPointId((cur) => (cur === p.id ? null : p.id));
              }}
              onReorder={canEdit ? (ids) => void actions.reorder(ids, inBin) : undefined}
              onDelete={canEdit ? actions.removePoint : undefined}
              renderLeg={(leg, from, to) => (
                <LegCard
                  leg={leg}
                  from={from}
                  to={to}
                  options={routes.options.filter((o) => o.leg_id === leg.id)}
                  status={routes.status}
                  open={selectedLegId === leg.id}
                  onToggle={() => {
                    setSelectedPointId(null);
                    setSelectedLegId((cur) => (cur === leg.id ? null : leg.id));
                  }}
                  onChoose={canEdit ? (m) => routes.choose(leg.id, m) : undefined}
                  onEdit={canEdit ? () => setLegEditId(leg.id) : undefined}
                />
              )}
              onOptimize={canEdit ? handleOptimize : undefined}
              onUndo={
                canUndo && undo
                  ? () => {
                      void actions.reorder(undo.before, inBin);
                      setUndo(null);
                    }
                  : undefined
              }
              onGroup={canEdit ? () => setAreaOpen(true) : undefined}
              onSuggest={canEdit && inBin ? () => setSuggestOpen(true) : undefined}
              area={inBin ? null : areaByDay[day]}
              onClearArea={canEdit ? () => void saveArea(day, null) : undefined}
              start={stays.start}
              end={stays.end}
              onPickStay={canEdit && !inBin && day < tripDays ? () => setStayNight(day) : undefined}
              social={collab.byPoint}
              pays={dayPays}
            />
          )}
        </div>
      </div>

      {canEdit && (
        <AddPointDialog
          open={pendingLatLng !== null}
          latlng={pendingLatLng}
          prefill={poiPrefill ?? undefined}
          country={trip.country}
          onCancel={() => {
            setPendingLatLng(null);
            setPoiPrefill(null);
          }}
          onSave={async (draft) => {
            if (pendingLatLng) await actions.createPoint(draft, pendingLatLng, inBin ? null : day);
            setPendingLatLng(null);
            setPoiPrefill(null);
          }}
        />
      )}

      <PlaceDetail
        point={detailPoint}
        canEdit={canEdit}
        onClose={() => setDetailId(null)}
        onSave={actions.savePoint}
        dayCount={tripDays}
        onMove={actions.movePoint}
        onPointPatch={actions.patchLocal}
        collab={collab}
        travelers={trip.travelers ?? []}
      />

      {canEdit && (
        <StaySheet
          night={stayNight}
          lastNight={tripDays - 1}
          stayByNight={stayByNight}
          candidates={points.filter((p) => p.category === "stay" || stayIds.has(p.id))}
          center={mapCenter}
          onClose={() => setStayNight(null)}
          onSet={saveStay}
          onCreate={(place) => actions.createPoint({ name: place.name, category: "stay", color: null, memo: null, lat: place.lat, lng: place.lng }, place, null)}
        />
      )}

      {canEdit && (
        <SuggestSheet
          open={suggestOpen}
          tripId={tripId}
          onClose={() => setSuggestOpen(false)}
          onAdd={async (places) => {
            // 하나씩 저장한다. 추천 이유는 메모로 남긴다
            let added = 0;
            for (const p of places) {
              if (await actions.createPoint({ name: p.name, category: p.category, color: null, memo: p.reason || null, lat: p.lat, lng: p.lng }, p, null)) added++;
            }
            return added;
          }}
        />
      )}

      <Sheet open={editingLeg !== null} onClose={() => setLegEditId(null)} title={t("이동 구간")}>
        {editingLeg && (
          <LegSheetBody
            leg={editingLeg}
            points={points}
            route={routes.options.find((o) => o.leg_id === editingLeg.id && o.method === editingLeg.method)}
            onChange={changeLeg}
            onChoose={routes.choose}
            onDone={() => setLegEditId(null)}
          />
        )}
      </Sheet>
    </div>
  );
}

/**
 * 지도 틀: 검색창·크게 보기(데스크톱)·높이 손잡이(휴대폰).
 * 휴대폰 높이는 CSS 변수 --map-h 로 넘겨, 끄는 동안 지도 높이가 손가락을 따라온다
 */
function MapPane({
  snap,
  onSnap,
  mapBig,
  onToggleBig,
  search,
  children,
}: {
  snap: number;
  onSnap: (i: number) => void;
  mapBig: boolean;
  onToggleBig: () => void;
  search: React.ReactNode;
  children: (heightClass: string) => React.ReactNode;
}) {
  const t = usePrefs().t;
  /** 끄는 중의 높이(px). null 이면 단계 높이 */
  const [dragPx, setDragPx] = useState<number | null>(null);
  const drag = useRef<{ startY: number; startH: number; moved: boolean } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const snapPx = (i: number) => Math.max(MOBILE_MIN_PX, (window.innerHeight * MOBILE_SNAPS[i]) / 100);
  function nearest(px: number) {
    let best = 0;
    MOBILE_SNAPS.forEach((_, i) => {
      if (Math.abs(snapPx(i) - px) < Math.abs(snapPx(best) - px)) best = i;
    });
    return best;
  }

  const heightClass = mapBig
    ? "h-[var(--map-h)] lg:h-[max(76dvh,680px)]"
    : "h-[var(--map-h)] lg:h-[max(560px,calc(100dvh-12.75rem))]";
  const mapH = dragPx != null ? `${dragPx}px` : `max(${MOBILE_MIN_PX}px, ${MOBILE_SNAPS[snap]}dvh)`;

  return (
    <div ref={boxRef} style={{ "--map-h": mapH } as React.CSSProperties}>
      <div className="relative overflow-hidden rounded-[var(--radius-card)] shadow-card">
        {search && <div className="absolute left-3 right-14 top-3 z-10 sm:right-auto">{search}</div>}
        {children(heightClass)}
        <button
          type="button"
          onClick={onToggleBig}
          aria-pressed={mapBig}
          className="absolute bottom-3 left-3 z-10 hidden items-center gap-1.5 rounded-full bg-surface/95 px-3 py-2 text-xs font-semibold text-foreground shadow-lift backdrop-blur transition hover:bg-surface lg:inline-flex"
        >
          {mapBig ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
          {mapBig ? t("지도 작게 보기") : t("지도 크게 보기")}
        </button>
      </div>
      {/* 휴대폰 높이 손잡이: 끌어서 맞추고, 누르면 다음 단계 */}
      <button
        type="button"
        aria-label={t("지도 높이 조절")}
        className="flex h-6 w-full touch-none items-center justify-center lg:hidden"
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const h = boxRef.current?.firstElementChild?.getBoundingClientRect().height ?? snapPx(snap);
          drag.current = { startY: e.clientY, startH: h, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dy = e.clientY - d.startY;
          if (Math.abs(dy) > 4) d.moved = true;
          if (d.moved) setDragPx(Math.max(MOBILE_MIN_PX, Math.min(window.innerHeight * 0.8, d.startH + dy)));
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          if (d.moved && dragPx != null) onSnap(nearest(dragPx));
          else onSnap((snap + 1) % MOBILE_SNAPS.length);
          setDragPx(null);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragPx(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") onSnap(Math.min(MOBILE_SNAPS.length - 1, snap + 1));
          else if (e.key === "ArrowUp") onSnap(Math.max(0, snap - 1));
          else return;
          e.preventDefault();
        }}
      >
        <span className="h-1.5 w-12 rounded-full bg-foreground/25" aria-hidden />
      </button>
    </div>
  );
}
