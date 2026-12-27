import type { T } from "../i18n/translate.ts";

/**
 * 여행 일정 JSON 내보내기 / 가져오기 (AI 수정 왕복 지원).
 * Node 22가 직접 실행하는 tripImport.check.ts 에서도 쓰므로 상대 경로 .ts 타입 import 만 쓴다.
 */

export const IMPORT_CATEGORIES = [
  "attraction",
  "food",
  "cafe",
  "stay",
  "transport",
  "shopping",
  "nature",
  "culture",
  "etc",
] as const;
export type ImportCategory = (typeof IMPORT_CATEGORIES)[number];

export const IMPORT_METHODS = [
  "walk",
  "transit",
  "taxi",
  "rental-car",
  "bike",
  "plane",
  "ferry",
] as const;
export type ImportMethod = (typeof IMPORT_METHODS)[number];

export const CHECKLIST_CATEGORIES = [
  "docs",
  "electronics",
  "clothes",
  "toiletries",
  "etc",
] as const;

export const MAX_TOTAL_PLACES = 500;
export const MAX_CHECKLIST_ITEMS = 200;
const WALK_THRESHOLD_KM = 1.6;
const DEFAULT_START_MIN = 9 * 60;
const DEFAULT_STAY_MIN = 60;

const AVG_SPEED_KMH: Record<ImportMethod, number> = {
  walk: 4.5,
  transit: 22,
  taxi: 30,
  "rental-car": 40,
  bike: 14,
  plane: 700,
  ferry: 35,
};

export interface ImportMoveRaw {
  method?: string | null;
  duration_min?: number | null;
  distance_km?: number | null;
  cost?: number | null;
}

export interface ImportPlace {
  name: string;
  category: ImportCategory;
  lat: number | null;
  lng: number | null;
  address?: string | null;
  start_time: string | null;
  stay_min: number | null;
  memo: string | null;
  link_url: string | null;
  opening_hours: string | null;
  color: string | null;
  move_raw?: ImportMoveRaw | null;
}

export interface ImportStay {
  name: string;
  lat: number | null;
  lng: number | null;
  address?: string | null;
  memo: string | null;
  link_url: string | null;
  opening_hours: string | null;
  color: string | null;
}

export type StayRef =
  | { scope: "day"; day: number; index: number }
  | { scope: "stay"; index: number };

export interface ImportLeg {
  from: number;
  to: number;
  method: ImportMethod;
  duration_min: number;
  distance_km: number;
  cost: number | null;
  method_chosen: boolean;
  duration_manual: boolean;
}

export interface ImportDay {
  day: number;
  area: string | null;
  stay: StayRef | null;
  places: ImportPlace[];
  legs: ImportLeg[];
}

export interface ImportTrip {
  title: string | null;
  continent: string | null;
  country: string | null;
  region: string | null;
  start_date: string | null;
  end_date: string | null;
  base_currency: string | null;
}

export interface ImportChecklistItem {
  label: string;
  category: string;
}

export interface ImportPlan {
  trip: ImportTrip;
  stays: ImportStay[];
  days: ImportDay[];
  bin: ImportPlace[];
  checklist: ImportChecklistItem[];
}

export interface ResolvedCoord {
  name: string;
  lat: number;
  lng: number;
  label: string;
  source: "kakao" | "photon";
  scope: "day" | "stay" | "bin";
  day?: number;
}

export interface ImportResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  plan: ImportPlan | null;
}

export interface ExportMoveJson {
  method?: ImportMethod;
  duration_min?: number;
  distance_km?: number;
  cost?: number;
}

export interface ExportPlaceJson {
  name: string;
  category: ImportCategory;
  lat?: number | null;
  lng?: number | null;
  address?: string;
  start_time?: string;
  stay_min?: number;
  memo?: string;
  link_url?: string;
  opening_hours?: string;
  color?: string;
  move?: ExportMoveJson;
}

export interface ExportStayJson {
  name: string;
  lat?: number | null;
  lng?: number | null;
  address?: string;
  memo?: string;
  link_url?: string;
  opening_hours?: string;
  color?: string;
}

export interface ExportDayJson {
  day: number;
  area?: string;
  stay?: string;
  places: ExportPlaceJson[];
}

export interface TripExportJson {
  version: 1;
  trip?: Partial<{
    title: string;
    continent: string;
    country: string;
    region: string;
    start_date: string;
    end_date: string;
    base_currency: string;
  }>;
  stays?: ExportStayJson[];
  days: ExportDayJson[];
  bin?: ExportPlaceJson[];
  checklist?: (string | { label: string; category?: string })[];
}

export interface ParseImportOptions {
  allowMissingCoords?: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cleanStr(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

function isValidDateStr(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function dateSpanDays(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.round((e - s) / 86_400_000) + 1;
}

function normalizeTime(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(v.trim());
  return m ? `${m[1]}:${m[2]}` : null;
}

function timeToMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function cleanHttpUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s.slice(0, 1000) : null;
  } catch {
    return null;
  }
}

function cleanColor(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null;
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function estimateLeg(a: { lat: number; lng: number }, b: { lat: number; lng: number }, method: ImportMethod) {
  const straight = haversineKm(a, b);
  const distanceKm = Math.round(straight * 1.3 * 100) / 100;
  const speed = AVG_SPEED_KMH[method] ?? 20;
  const durationMin = Math.max(1, Math.round((distanceKm / speed) * 60));
  return { straight, distanceKm, durationMin };
}

function looksLikeTripRoot(v: unknown): boolean {
  if (!isRecord(v)) return false;
  return "days" in v || "stays" in v || "bin" in v || "trip" in v || "checklist" in v;
}

/**
 * AI 답변처럼 앞뒤 설명이 붙어 있어도 JSON 본문을 꺼낸다.
 * 1) 전체가 JSON인지 → 2) 코드 펜스(```json ... ```) 모두 확인 → 3) 첫 `{` ~ 마지막 `}`.
 */
export function extractJson(input: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false };

  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    // 코드 펜스 확인으로 이어간다
  }

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fallbackValue: unknown = undefined;
  let hasFallback = false;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(trimmed)) !== null) {
    const body = match[1].trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      if (looksLikeTripRoot(parsed)) return { ok: true, value: parsed };
      if (!hasFallback) {
        fallbackValue = parsed;
        hasFallback = true;
      }
    } catch {
      // 다음 코드 펜스를 본다
    }
  }
  if (hasFallback) return { ok: true, value: fallbackValue };

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return { ok: true, value: JSON.parse(trimmed.slice(start, end + 1)) };
    } catch {
      return { ok: false };
    }
  }

  return { ok: false };
}

function parseCoords(
  obj: Record<string, unknown>,
  label: string,
  allowMissingCoords: boolean,
  errors: string[],
  t: T
): { lat: number | null; lng: number | null } {
  const rawLat = obj.lat;
  const rawLng = obj.lng;
  const latMissing = rawLat === undefined || rawLat === null || rawLat === "";
  const lngMissing = rawLng === undefined || rawLng === null || rawLng === "";

  if (latMissing && lngMissing) {
    if (allowMissingCoords) return { lat: null, lng: null };
    errors.push(t("{label}: 좌표(lat, lng)가 없어요.", { label }));
    return { lat: null, lng: null };
  }

  if (latMissing || lngMissing) {
    if (allowMissingCoords) return { lat: null, lng: null };
    errors.push(t("{label}: lat과 lng를 모두 적어 주세요.", { label }));
    return { lat: null, lng: null };
  }

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    errors.push(t("{label}: 좌표 범위가 올바르지 않아요.", { label }));
    return { lat: null, lng: null };
  }
  return { lat, lng };
}

/** 하루의 이웃 장소 구간(이동수단·거리·시간)과 시간 겹침 경고를 다시 계산한다. */
export function recomputeDayLegs(day: ImportDay, t: T): string[] {
  const warnings: string[] = [];
  const legs: ImportLeg[] = [];

  for (let i = 0; i < day.places.length - 1; i++) {
    const from = day.places[i];
    const to = day.places[i + 1];
    const raw = to.move_raw ?? null;
    const hasCoords = from.lat !== null && from.lng !== null && to.lat !== null && to.lng !== null;

    let method: ImportMethod;
    let methodChosen = false;
    if (raw?.method && IMPORT_METHODS.includes(raw.method as ImportMethod)) {
      method = raw.method as ImportMethod;
      methodChosen = true;
    } else if (hasCoords) {
      method = haversineKm({ lat: from.lat!, lng: from.lng! }, { lat: to.lat!, lng: to.lng! }) < WALK_THRESHOLD_KM ? "walk" : "transit";
    } else {
      continue;
    }

    if (raw?.method && !methodChosen) {
      warnings.push(
        t("Day {day} {name}: 알 수 없는 이동수단 '{method}'을(를) 기본값으로 바꿨어요.", {
          day: day.day,
          name: to.name,
          method: raw.method,
        })
      );
    }

    if (!hasCoords) continue;

    const est = estimateLeg({ lat: from.lat!, lng: from.lng! }, { lat: to.lat!, lng: to.lng! }, method);
    const hasDuration =
      typeof raw?.duration_min === "number" &&
      Number.isInteger(raw.duration_min) &&
      raw.duration_min >= 0 &&
      raw.duration_min <= 1440;
    const hasDistance =
      typeof raw?.distance_km === "number" &&
      Number.isFinite(raw.distance_km) &&
      raw.distance_km >= 0 &&
      raw.distance_km <= 20000;
    const cost =
      typeof raw?.cost === "number" && Number.isFinite(raw.cost) && raw.cost >= 0 && raw.cost < 1e9 ? raw.cost : null;

    legs.push({
      from: i,
      to: i + 1,
      method,
      duration_min: hasDuration ? raw!.duration_min! : est.durationMin,
      distance_km: hasDistance ? Math.round(raw!.distance_km! * 100) / 100 : est.distanceKm,
      cost,
      method_chosen: methodChosen,
      duration_manual: hasDuration,
    });
  }

  day.legs = legs;

  let prevLeave: number | null = null;
  for (let i = 0; i < day.places.length; i++) {
    const p = day.places[i];
    const fixedAt = p.start_time ? timeToMin(p.start_time) : null;
    let arrive: number;
    if (prevLeave === null) {
      arrive = fixedAt ?? DEFAULT_START_MIN;
    } else {
      const leg = legs.find((l) => l.from === i - 1 && l.to === i);
      const reach = prevLeave + (leg?.duration_min ?? 0);
      if (fixedAt !== null && fixedAt < reach) {
        warnings.push(
          t("Day {day}: {name} 도착 시각이 앞 일정과 겹쳐요.", {
            day: day.day,
            name: p.name,
          })
        );
      }
      arrive = fixedAt !== null && fixedAt > reach ? fixedAt : reach;
    }
    prevLeave = arrive + (p.stay_min ?? DEFAULT_STAY_MIN);
  }

  return warnings;
}

function parsePlaceObject(
  raw: unknown,
  label: string,
  allowMissingCoords: boolean,
  errors: string[],
  warnings: string[],
  t: T,
  allowMove: boolean
): ImportPlace | null {
  if (!isRecord(raw)) {
    errors.push(t("{label}: 객체 형식이어야 해요.", { label }));
    return null;
  }

  const name = cleanStr(raw.name, 120);
  if (!name) {
    errors.push(t("{label}: 이름(name)이 없어요.", { label }));
    return null;
  }

  const placeLabel = `${label} (${name})`;
  let category: ImportCategory = "etc";
  if (raw.category !== undefined && raw.category !== null && raw.category !== "") {
    if (typeof raw.category === "string" && IMPORT_CATEGORIES.includes(raw.category as ImportCategory)) {
      category = raw.category as ImportCategory;
    } else {
      warnings.push(t("{label}: 알 수 없는 분류 '{cat}'은(는) 'etc'로 넣어요.", { label: placeLabel, cat: String(raw.category) }));
    }
  }

  const { lat, lng } = parseCoords(raw, placeLabel, allowMissingCoords, errors, t);

  let startTime: string | null = null;
  if (raw.start_time !== undefined && raw.start_time !== null && raw.start_time !== "") {
    startTime = normalizeTime(raw.start_time);
    if (!startTime) {
      warnings.push(t("{label}: 도착 시각(start_time)은 HH:MM 형식이어야 해서 비웠어요.", { label: placeLabel }));
    }
  }

  let stayMin: number | null = null;
  if (raw.stay_min !== undefined && raw.stay_min !== null && raw.stay_min !== "") {
    if (typeof raw.stay_min === "number" && Number.isInteger(raw.stay_min) && raw.stay_min >= 0 && raw.stay_min <= 1440) {
      stayMin = raw.stay_min;
    } else {
      warnings.push(t("{label}: 머무는 시간(stay_min)이 0~1440분 밖이라 비웠어요.", { label: placeLabel }));
    }
  }

  let linkUrl: string | null = null;
  if (raw.link_url !== undefined && raw.link_url !== null && raw.link_url !== "") {
    linkUrl = cleanHttpUrl(raw.link_url);
    if (!linkUrl) {
      warnings.push(t("{label}: http(s) 주소가 아닌 link_url은 뺐어요.", { label: placeLabel }));
    }
  }

  let color: string | null = null;
  if (raw.color !== undefined && raw.color !== null && raw.color !== "") {
    color = cleanColor(raw.color);
    if (!color) {
      warnings.push(t("{label}: color는 #rrggbb 형식이어야 해서 뺐어요.", { label: placeLabel }));
    }
  }

  let moveRaw: ImportMoveRaw | null = null;
  if (allowMove && isRecord(raw.move)) {
    moveRaw = {
      method: cleanStr(raw.move.method, 30),
      duration_min: typeof raw.move.duration_min === "number" ? raw.move.duration_min : null,
      distance_km: typeof raw.move.distance_km === "number" ? raw.move.distance_km : null,
      cost: typeof raw.move.cost === "number" ? raw.move.cost : null,
    };
  }

  return {
    name,
    category,
    lat,
    lng,
    address: cleanStr(raw.address, 200),
    start_time: startTime,
    stay_min: stayMin,
    memo: cleanStr(raw.memo, 2000),
    link_url: linkUrl,
    opening_hours: cleanStr(raw.opening_hours, 200),
    color,
    move_raw: moveRaw,
  };
}

/**
 * JSON 문자열(또는 객체)을 검사해 ImportPlan 으로 바꾼다.
 */
export function parseImport(input: unknown, t: T, options: ParseImportOptions = {}): ImportResult {
  const allowMissingCoords = options.allowMissingCoords ?? false;
  const errors: string[] = [];
  const warnings: string[] = [];

  let rootValue: unknown = input;
  if (typeof input === "string") {
    const extracted = extractJson(input);
    if (!extracted.ok) {
      return { ok: false, errors: [t("JSON 형식을 읽지 못했어요. 중괄호와 쉼표를 확인해 주세요.")], warnings, plan: null };
    }
    rootValue = extracted.value;
  }

  if (!isRecord(rootValue)) {
    return { ok: false, errors: [t("최상위 값은 JSON 객체여야 해요.")], warnings, plan: null };
  }

  if (rootValue.version !== undefined && rootValue.version !== 1) {
    errors.push(t("지원하지 않는 형식 버전이에요. (version: 1만 지원)"));
  }

  // trip 메타데이터
  const trip: ImportTrip = {
    title: null,
    continent: null,
    country: null,
    region: null,
    start_date: null,
    end_date: null,
    base_currency: null,
  };
  if (rootValue.trip !== undefined && rootValue.trip !== null) {
    if (!isRecord(rootValue.trip)) {
      errors.push(t("trip 항목은 객체여야 해요."));
    } else {
      trip.title = cleanStr(rootValue.trip.title, 100);
      trip.continent = cleanStr(rootValue.trip.continent, 40);
      trip.country = cleanStr(rootValue.trip.country, 60);
      trip.region = cleanStr(rootValue.trip.region, 60);
      if (rootValue.trip.start_date !== undefined && rootValue.trip.start_date !== null && rootValue.trip.start_date !== "") {
        const s = typeof rootValue.trip.start_date === "string" ? rootValue.trip.start_date.trim() : "";
        if (!isValidDateStr(s)) errors.push(t("시작일(start_date)은 YYYY-MM-DD 형식의 실제 날짜여야 해요."));
        else trip.start_date = s;
      }
      if (rootValue.trip.end_date !== undefined && rootValue.trip.end_date !== null && rootValue.trip.end_date !== "") {
        const e = typeof rootValue.trip.end_date === "string" ? rootValue.trip.end_date.trim() : "";
        if (!isValidDateStr(e)) errors.push(t("종료일(end_date)은 YYYY-MM-DD 형식의 실제 날짜여야 해요."));
        else trip.end_date = e;
      }
      if (trip.start_date && trip.end_date && trip.end_date < trip.start_date) {
        errors.push(t("종료일이 시작일보다 빠를 수 없어요."));
      }
      if (rootValue.trip.base_currency !== undefined && rootValue.trip.base_currency !== null && rootValue.trip.base_currency !== "") {
        const cur = typeof rootValue.trip.base_currency === "string" ? rootValue.trip.base_currency.trim().toUpperCase() : "";
        if (!/^[A-Z]{3}$/.test(cur)) {
          warnings.push(t("통화 코드(base_currency)는 3자리 영문(예: JPY, USD)이어야 해서 비웠어요."));
        } else {
          trip.base_currency = cur;
        }
      }
    }
  }

  // stays[]
  const stays: ImportStay[] = [];
  if (rootValue.stays !== undefined && rootValue.stays !== null) {
    if (!Array.isArray(rootValue.stays)) {
      errors.push(t("stays 항목은 배열이어야 해요."));
    } else {
      rootValue.stays.forEach((raw, idx) => {
        if (!isRecord(raw)) {
          errors.push(t("stays[{i}]: 객체 형식이어야 해요.", { i: idx }));
          return;
        }
        const name = cleanStr(raw.name, 120);
        if (!name) {
          errors.push(t("stays[{i}]: 이름(name)이 없어요.", { i: idx }));
          return;
        }
        const label = `stays[${idx}] (${name})`;
        const { lat, lng } = parseCoords(raw, label, allowMissingCoords, errors, t);
        let linkUrl: string | null = null;
        if (raw.link_url !== undefined && raw.link_url !== null && raw.link_url !== "") {
          linkUrl = cleanHttpUrl(raw.link_url);
          if (!linkUrl) warnings.push(t("{label}: http(s) 주소가 아닌 link_url은 뺐어요.", { label }));
        }
        let color: string | null = null;
        if (raw.color !== undefined && raw.color !== null && raw.color !== "") {
          color = cleanColor(raw.color);
          if (!color) warnings.push(t("{label}: color는 #rrggbb 형식이어야 해서 뺐어요.", { label }));
        }
        stays.push({
          name,
          lat,
          lng,
          address: cleanStr(raw.address, 200),
          memo: cleanStr(raw.memo, 2000),
          link_url: linkUrl,
          opening_hours: cleanStr(raw.opening_hours, 200),
          color,
        });
      });
    }
  }

  // days[]
  const days: ImportDay[] = [];
  const requestedStayNames = new Map<number, string>();
  const seenDays = new Set<number>();
  const span = trip.start_date && trip.end_date ? dateSpanDays(trip.start_date, trip.end_date) : null;

  if (rootValue.days !== undefined && rootValue.days !== null) {
    if (!Array.isArray(rootValue.days)) {
      errors.push(t("days 항목은 배열이어야 해요."));
    } else {
      rootValue.days.forEach((rawDay, dIdx) => {
        if (!isRecord(rawDay)) {
          errors.push(t("days[{i}]: 객체 형식이어야 해요.", { i: dIdx }));
          return;
        }
        const dayNum = rawDay.day;
        if (typeof dayNum !== "number" || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 365) {
          errors.push(t("days[{i}]: day는 1~365 정수여야 해요.", { i: dIdx }));
          return;
        }
        if (seenDays.has(dayNum)) {
          errors.push(t("Day {day}이(가) 중복되어 있어요.", { day: dayNum }));
          return;
        }
        if (span !== null && dayNum > span) {
          errors.push(t("Day {day}이(가) 여행 기간({span}일)을 넘어요.", { day: dayNum, span }));
          return;
        }
        seenDays.add(dayNum);

        const places: ImportPlace[] = [];
        if (rawDay.places !== undefined && rawDay.places !== null) {
          if (!Array.isArray(rawDay.places)) {
            errors.push(t("Day {day}: places는 배열이어야 해요.", { day: dayNum }));
          } else {
            rawDay.places.forEach((rawPlace, pIdx) => {
              const parsed = parsePlaceObject(
                rawPlace,
                `Day ${dayNum} #${pIdx + 1}`,
                allowMissingCoords,
                errors,
                warnings,
                t,
                pIdx > 0
              );
              if (parsed) places.push(parsed);
            });
          }
        }

        const stayName = cleanStr(rawDay.stay, 120);
        if (stayName) requestedStayNames.set(dayNum, stayName);

        days.push({
          day: dayNum,
          area: cleanStr(rawDay.area, 60),
          stay: null,
          places,
          legs: [],
        });
      });
    }
  }

  days.sort((a, b) => a.day - b.day);

  // stay 연결: (1) 같은 Day places → (2) stays[] → (3) 다른 Day places → (4) 지정 없으면 같은 Day 마지막 stay
  const findByName = (list: { name: string; category?: ImportCategory }[], target: string): number => {
    const key = target.toLowerCase();
    const stayHit = list.findIndex((p) => p.category === "stay" && p.name.trim().toLowerCase() === key);
    if (stayHit !== -1) return stayHit;
    return list.findIndex((p) => p.name.trim().toLowerCase() === key);
  };

  for (const d of days) {
    const requested = requestedStayNames.get(d.day);
    if (requested) {
      const inOwnDay = findByName(d.places, requested);
      if (inOwnDay !== -1) {
        d.stay = { scope: "day", day: d.day, index: inOwnDay };
        continue;
      }
      const inStays = findByName(stays, requested);
      if (inStays !== -1) {
        d.stay = { scope: "stay", index: inStays };
        continue;
      }
      let foundOther: StayRef | null = null;
      for (const other of days) {
        if (other.day === d.day) continue;
        const idx = findByName(other.places, requested);
        if (idx !== -1) {
          foundOther = { scope: "day", day: other.day, index: idx };
          break;
        }
      }
      if (foundOther) {
        d.stay = foundOther;
      } else {
        warnings.push(t("Day {day}: 숙소 '{name}'을(를) 찾지 못해 연결하지 않았어요.", { day: d.day, name: requested }));
      }
    } else {
      for (let i = d.places.length - 1; i >= 0; i--) {
        if (d.places[i].category === "stay") {
          d.stay = { scope: "day", day: d.day, index: i };
          break;
        }
      }
    }
  }

  // bin[]
  const bin: ImportPlace[] = [];
  if (rootValue.bin !== undefined && rootValue.bin !== null) {
    if (!Array.isArray(rootValue.bin)) {
      errors.push(t("bin 항목은 배열이어야 해요."));
    } else {
      rootValue.bin.forEach((rawPlace, idx) => {
        const parsed = parsePlaceObject(
          rawPlace,
          `bin[${idx}]`,
          allowMissingCoords,
          errors,
          warnings,
          t,
          false
        );
        if (parsed) bin.push(parsed);
      });
    }
  }

  // checklist[]
  const checklist: ImportChecklistItem[] = [];
  if (rootValue.checklist !== undefined && rootValue.checklist !== null) {
    if (!Array.isArray(rootValue.checklist)) {
      errors.push(t("checklist 항목은 배열이어야 해요."));
    } else {
      const seen = new Set<string>();
      for (const rawItem of rootValue.checklist) {
        let label: string | null = null;
        let category = "etc";
        if (typeof rawItem === "string") {
          label = cleanStr(rawItem, 120);
        } else if (isRecord(rawItem)) {
          label = cleanStr(rawItem.label, 120);
          const rawCat = cleanStr(rawItem.category, 30);
          if (rawCat && (CHECKLIST_CATEGORIES as readonly string[]).includes(rawCat)) {
            category = rawCat;
          }
        }
        if (!label) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        if (checklist.length >= MAX_CHECKLIST_ITEMS) {
          warnings.push(t("준비물은 최대 {n}개까지만 넣어요.", { n: MAX_CHECKLIST_ITEMS }));
          break;
        }
        seen.add(key);
        checklist.push({ label, category });
      }
    }
  }

  const scheduledCount = days.reduce((sum, d) => sum + d.places.length, 0) + bin.length;
  const totalCount = scheduledCount + stays.length;
  if (scheduledCount === 0 && errors.length === 0) {
    errors.push(t("가져올 장소가 하나도 없어요."));
  }
  if (totalCount > MAX_TOTAL_PLACES) {
    errors.push(t("장소는 한 번에 최대 {n}곳까지 넣을 수 있어요.", { n: MAX_TOTAL_PLACES }));
  }

  // 구간 재계산 및 시간 겹침 경고
  for (const d of days) {
    warnings.push(...recomputeDayLegs(d, t));
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, plan: null };
  }

  return {
    ok: true,
    errors: [],
    warnings,
    plan: { trip, stays, days, bin, checklist },
  };
}

/** DB에서 읽은 여행 전체 데이터를 내보내기 JSON 모양으로 바꾼다. */
export function buildExportJson(input: {
  trip: {
    title: string;
    continent?: string | null;
    country?: string | null;
    region?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    base_currency?: string | null;
  };
  points: {
    id: string;
    name: string;
    category: ImportCategory;
    lat: number;
    lng: number;
    day_number: number | null;
    visit_order: number | null;
    start_time?: string | null;
    stay_min?: number | null;
    memo?: string | null;
    link_url?: string | null;
    opening_hours?: string | null;
    color?: string | null;
    created_at?: string;
  }[];
  legs: {
    from_point_id: string;
    to_point_id: string;
    method: ImportMethod;
    duration_min: number | null;
    distance_km: number | null;
    cost: number | null;
    method_chosen?: boolean;
    duration_manual?: boolean;
  }[];
  days: {
    day_number: number;
    area?: string | null;
    stay_point_id?: string | null;
  }[];
  checklist: {
    label: string;
    category: string;
  }[];
}): TripExportJson {
  const { trip, points, legs, days, checklist } = input;
  const byId = new Map(points.map((p) => [p.id, p]));
  const legByPair = new Map(legs.map((l) => [`${l.from_point_id}→${l.to_point_id}`, l]));
  const dayMeta = new Map(days.map((d) => [d.day_number, d]));

  const sortOrder = (a: { visit_order: number | null; created_at?: string }, b: { visit_order: number | null; created_at?: string }) => {
    const ao = a.visit_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.visit_order ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return (a.created_at ?? "").localeCompare(b.created_at ?? "");
  };

  const tripMeta: NonNullable<TripExportJson["trip"]> = { title: trip.title };
  if (trip.continent) tripMeta.continent = trip.continent;
  if (trip.country) tripMeta.country = trip.country;
  if (trip.region) tripMeta.region = trip.region;
  if (trip.start_date) tripMeta.start_date = trip.start_date;
  if (trip.end_date) tripMeta.end_date = trip.end_date;
  if (trip.base_currency) tripMeta.base_currency = trip.base_currency;

  const unassigned = points.filter((p) => p.day_number == null).sort(sortOrder);
  const stays: ExportStayJson[] = [];
  const bin: ExportPlaceJson[] = [];

  for (const p of unassigned) {
    if (p.category === "stay") {
      const s: ExportStayJson = { name: p.name, lat: p.lat, lng: p.lng };
      if (p.memo) s.memo = p.memo;
      if (p.link_url) s.link_url = p.link_url;
      if (p.opening_hours) s.opening_hours = p.opening_hours;
      if (p.color) s.color = p.color;
      stays.push(s);
    } else {
      const item: ExportPlaceJson = { name: p.name, category: p.category, lat: p.lat, lng: p.lng };
      const st = normalizeTime(p.start_time);
      if (st) item.start_time = st;
      if (p.stay_min != null) item.stay_min = p.stay_min;
      if (p.memo) item.memo = p.memo;
      if (p.link_url) item.link_url = p.link_url;
      if (p.opening_hours) item.opening_hours = p.opening_hours;
      if (p.color) item.color = p.color;
      bin.push(item);
    }
  }

  const dayNums = new Set<number>();
  for (const p of points) {
    if (p.day_number != null && p.day_number >= 1) dayNums.add(p.day_number);
  }
  for (const d of days) {
    if (d.day_number >= 1 && (d.area || d.stay_point_id)) dayNums.add(d.day_number);
  }
  if (trip.start_date && trip.end_date && isValidDateStr(trip.start_date) && isValidDateStr(trip.end_date) && trip.end_date >= trip.start_date) {
    const span = Math.min(365, dateSpanDays(trip.start_date, trip.end_date));
    for (let i = 1; i <= span; i++) dayNums.add(i);
  }

  const exportDays: ExportDayJson[] = [...dayNums]
    .sort((a, b) => a - b)
    .map((dayNum) => {
      const meta = dayMeta.get(dayNum);
      const dayPoints = points.filter((p) => p.day_number === dayNum).sort(sortOrder);
      const places: ExportPlaceJson[] = dayPoints.map((p, idx) => {
        const item: ExportPlaceJson = { name: p.name, category: p.category, lat: p.lat, lng: p.lng };
        const st = normalizeTime(p.start_time);
        if (st) item.start_time = st;
        if (p.stay_min != null) item.stay_min = p.stay_min;
        if (p.memo) item.memo = p.memo;
        if (p.link_url) item.link_url = p.link_url;
        if (p.opening_hours) item.opening_hours = p.opening_hours;
        if (p.color) item.color = p.color;
        if (idx > 0) {
          const leg = legByPair.get(`${dayPoints[idx - 1].id}→${p.id}`);
          if (leg && (leg.method_chosen || leg.duration_manual || leg.cost != null)) {
            const mv: ExportMoveJson = {};
            if (leg.method_chosen) mv.method = leg.method;
            if (leg.duration_manual && leg.duration_min != null) mv.duration_min = leg.duration_min;
            if (leg.cost != null) mv.cost = leg.cost;
            item.move = mv;
          }
        }
        return item;
      });
      const out: ExportDayJson = { day: dayNum, places };
      if (meta?.area) out.area = meta.area;
      const stayName = meta?.stay_point_id ? byId.get(meta.stay_point_id)?.name : null;
      if (stayName) out.stay = stayName;
      return out;
    });

  const out: TripExportJson = { version: 1, trip: tripMeta, days: exportDays };
  if (stays.length) out.stays = stays;
  if (bin.length) out.bin = bin;
  if (checklist.length) {
    out.checklist = checklist.map((c) => ({ label: c.label, category: c.category }));
  }
  return out;
}

/** 검사·좌표 보완을 마친 ImportPlan 을 다시 깔끔한 JSON으로 만든다. */
export function planToJson(plan: ImportPlan): TripExportJson {
  const resolveStayName = (ref: StayRef | null): string | undefined => {
    if (!ref) return undefined;
    if (ref.scope === "stay") return plan.stays[ref.index]?.name;
    const d = plan.days.find((x) => x.day === ref.day);
    return d?.places[ref.index]?.name;
  };

  const tripMeta: NonNullable<TripExportJson["trip"]> = {};
  if (plan.trip.title) tripMeta.title = plan.trip.title;
  if (plan.trip.continent) tripMeta.continent = plan.trip.continent;
  if (plan.trip.country) tripMeta.country = plan.trip.country;
  if (plan.trip.region) tripMeta.region = plan.trip.region;
  if (plan.trip.start_date) tripMeta.start_date = plan.trip.start_date;
  if (plan.trip.end_date) tripMeta.end_date = plan.trip.end_date;
  if (plan.trip.base_currency) tripMeta.base_currency = plan.trip.base_currency;

  const toPlaceJson = (p: ImportPlace, leg?: ImportLeg): ExportPlaceJson => {
    const out: ExportPlaceJson = { name: p.name, category: p.category };
    if (p.lat !== null && p.lng !== null) {
      out.lat = p.lat;
      out.lng = p.lng;
    }
    if (p.address) out.address = p.address;
    if (p.start_time) out.start_time = p.start_time;
    if (p.stay_min != null) out.stay_min = p.stay_min;
    if (p.memo) out.memo = p.memo;
    if (p.link_url) out.link_url = p.link_url;
    if (p.opening_hours) out.opening_hours = p.opening_hours;
    if (p.color) out.color = p.color;
    if (leg && (leg.method_chosen || leg.duration_manual || leg.cost != null)) {
      const mv: ExportMoveJson = {};
      if (leg.method_chosen) mv.method = leg.method;
      if (leg.duration_manual) mv.duration_min = leg.duration_min;
      if (leg.cost != null) mv.cost = leg.cost;
      out.move = mv;
    }
    return out;
  };

  const out: TripExportJson = {
    version: 1,
    ...(Object.keys(tripMeta).length ? { trip: tripMeta } : {}),
    days: plan.days.map((d) => {
      const dayJson: ExportDayJson = {
        day: d.day,
        places: d.places.map((p, idx) => toPlaceJson(p, idx > 0 ? d.legs.find((l) => l.from === idx - 1 && l.to === idx) : undefined)),
      };
      if (d.area) dayJson.area = d.area;
      const stayName = resolveStayName(d.stay);
      if (stayName) dayJson.stay = stayName;
      return dayJson;
    }),
  };

  if (plan.stays.length) {
    out.stays = plan.stays.map((s) => {
      const sj: ExportStayJson = { name: s.name };
      if (s.lat !== null && s.lng !== null) {
        sj.lat = s.lat;
        sj.lng = s.lng;
      }
      if (s.address) sj.address = s.address;
      if (s.memo) sj.memo = s.memo;
      if (s.link_url) sj.link_url = s.link_url;
      if (s.opening_hours) sj.opening_hours = s.opening_hours;
      if (s.color) sj.color = s.color;
      return sj;
    });
  }
  if (plan.bin.length) {
    out.bin = plan.bin.map((p) => toPlaceJson(p));
  }
  if (plan.checklist.length) {
    out.checklist = plan.checklist.map((c) => ({ label: c.label, category: c.category }));
  }
  return out;
}

/** 처음 작성하거나 AI에게 넘기기 좋은 빈 예시 JSON. */
export function buildTemplateJson(locale: "ko" | "en" = "ko"): TripExportJson {
  if (locale === "en") {
    return {
      version: 1,
      trip: {
        title: "Tokyo 3-day Trip",
        continent: "아시아",
        country: "일본",
        region: "도쿄",
        start_date: "2026-11-20",
        end_date: "2026-11-22",
        base_currency: "JPY",
      },
      stays: [
        {
          name: "Shinjuku Gracery Hotel",
          address: "1-19-1 Kabukicho, Shinjuku, Tokyo",
          lat: 35.6952,
          lng: 139.7019,
          memo: "Check-in 15:00",
        },
      ],
      days: [
        {
          day: 1,
          area: "Asakusa · Ueno",
          stay: "Shinjuku Gracery Hotel",
          places: [
            {
              name: "Senso-ji Temple",
              category: "culture",
              lat: 35.7148,
              lng: 139.7967,
              start_time: "09:30",
              stay_min: 90,
              memo: "Morning walk before the crowd",
            },
            {
              name: "Ueno Park",
              category: "nature",
              address: "Uenokoen, Taito City, Tokyo",
              stay_min: 60,
              move: { method: "transit", duration_min: 20 },
            },
          ],
        },
        {
          day: 2,
          area: "Shibuya · Harajuku",
          stay: "Shinjuku Gracery Hotel",
          places: [
            {
              name: "Meiji Jingu",
              category: "culture",
              address: "1-1 Yoyogikamizonocho, Shibuya, Tokyo",
              start_time: "10:00",
              stay_min: 60,
            },
          ],
        },
      ],
      bin: [
        {
          name: "Tsukiji Outer Market",
          category: "food",
          address: "Tsukiji, Chuo City, Tokyo",
          memo: "Optional breakfast spot",
        },
      ],
      checklist: [
        { label: "Passport", category: "docs" },
        { label: "Universal adapter", category: "electronics" },
      ],
    };
  }

  return {
    version: 1,
    trip: {
      title: "도쿄 2박 3일 여행",
      continent: "아시아",
      country: "일본",
      region: "도쿄",
      start_date: "2026-11-20",
      end_date: "2026-11-22",
      base_currency: "JPY",
    },
    stays: [
      {
        name: "신주쿠 그레이서리 호텔",
        address: "東京都新宿区歌舞伎町1-19-1",
        lat: 35.6952,
        lng: 139.7019,
        memo: "체크인 15:00",
      },
    ],
    days: [
      {
        day: 1,
        area: "아사쿠사 · 우에노",
        stay: "신주쿠 그레이서리 호텔",
        places: [
          {
            name: "센소지",
            category: "culture",
            lat: 35.7148,
            lng: 139.7967,
            start_time: "09:30",
            stay_min: 90,
            memo: "아침에 가야 한적함",
          },
          {
            name: "우에노 공원",
            category: "nature",
            address: "東京都台東区上野公園",
            stay_min: 60,
            move: { method: "transit", duration_min: 20 },
          },
        ],
      },
      {
        day: 2,
        area: "시부야 · 하라주쿠",
        stay: "신주쿠 그레이서리 호텔",
        places: [
          {
            name: "메이지 신궁",
            category: "culture",
            address: "東京都渋谷区代々木神園町1-1",
            start_time: "10:00",
            stay_min: 60,
          },
        ],
      },
    ],
    bin: [
      {
        name: "츠키지 장외시장",
        category: "food",
        address: "東京都中央区築地4丁目",
        memo: "시간 남으면 아침 식사 후보",
      },
    ],
    checklist: [
      { label: "여권", category: "docs" },
      { label: "멀티 어댑터", category: "electronics" },
    ],
  };
}

/** AI에게 복사해 붙여 넣을 프롬프트. 응답이 단일 ```json 코드 블록으로 오게 유도한다. */
export function buildAiPrompt(json: string, mode: "edit" | "new", locale: "ko" | "en" = "ko"): string {
  if (locale === "en") {
    const task =
      mode === "edit"
        ? "Edit the Triplan trip JSON below according to my instructions. Keep unchanged days, places, and coordinates intact."
        : "Create a complete Triplan trip JSON based on the template below and my trip request.";
    return `${task}

Rules:
- Reply with ONLY a single \`\`\`json ... \`\`\` code block (no extra text or explanations outside if possible).
- Keep \`"version": 1\`.
- Allowed \`category\`: ${IMPORT_CATEGORIES.join(" | ")}
- Allowed \`move.method\`: ${IMPORT_METHODS.join(" | ")} (put \`move\` on the destination place to describe getting there from the previous place).
- Provide exact \`lat\` and \`lng\` when known; if unsure, omit them and write a clear \`address\` (street/area/city) so Triplan can auto-locate it.
- Keep hotels used across multiple days inside \`stays[]\` and reference them by exact \`name\` in \`day.stay\`.
- Put unscheduled ideas inside \`bin[]\`.
- Optional \`checklist[]\` items use \`{ "label": "...", "category": "docs|electronics|clothes|toiletries|etc" }\`.
- Use \`start_time\` as \`"HH:MM"\` (24h), \`stay_min\` in minutes, \`color\` as \`"#rrggbb"\`, \`start_date\`/\`end_date\` as \`"YYYY-MM-DD"\`, \`base_currency\` as a 3-letter code.

My request:
(Write what you want to change or plan here)

Current JSON:
\`\`\`json
${json}
\`\`\``;
  }

  const task =
    mode === "edit"
      ? "아래 Triplan 여행 일정 JSON을 내 요청에 맞게 수정해 줘. 바꾸지 않아도 되는 Day·장소·좌표는 그대로 유지해 줘."
      : "아래 Triplan 여행 일정 JSON 서식에 맞춰 내 여행 요청을 반영한 전체 일정을 만들어 줘.";
  return `${task}

규칙:
- 답장은 반드시 단일 \`\`\`json ... \`\`\` 코드 블록 하나에 전체 JSON을 담아 줘.
- \`"version": 1\` 을 유지해 줘.
- 허용되는 \`category\`: ${IMPORT_CATEGORIES.join(" | ")}
- 허용되는 \`move.method\`: ${IMPORT_METHODS.join(" | ")} (\`move\` 는 앞 장소에서 이 장소로 오는 이동 정보).
- 좌표(\`lat\`, \`lng\`)를 정확히 알면 숫자로 적어 주고, 잘 모르면 생략하고 \`address\`(현지 도로명/지역/도시 주소)를 적어 줘. 앱이 자동으로 위치를 찾아요.
- 여러 날 묵는 숙소는 \`stays[]\` 에 두고 각 Day 의 \`stay\` 에 숙소 이름(\`name\`)을 정확히 맞춰 적어 줘.
- 아직 날을 정하지 않은 후보 장소는 \`bin[]\` 에 넣어 줘.
- \`checklist[]\` 항목은 \`{ "label": "준비물", "category": "docs|electronics|clothes|toiletries|etc" }\` 형식.
- \`start_time\` 은 \`"HH:MM"\`(24시간), \`stay_min\` 은 분 단위 정수, \`color\` 는 \`"#rrggbb"\`, 날짜는 \`"YYYY-MM-DD"\`, \`base_currency\` 는 3자리 영문 코드(예: JPY, KRW, USD).

수정/작성 요청:
(여기에 원하는 일정 수정 내용이나 여행 조건을 적어 주세요)

현재 JSON:
\`\`\`json
${json}
\`\`\``;
}
