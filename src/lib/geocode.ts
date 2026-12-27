import type { T } from "@/i18n/translate";
import { getTripCenter } from "@/data/countryCenters";
import { inKorea } from "@/features/route/directions";
import { haversineKm, recomputeDayLegs, type ImportPlan, type ResolvedCoord } from "@/lib/tripImport";

const MAX_MISSING = 40;
const BATCH_SIZE = 4;
const MAX_DISTANCE_KM = 500;
const TIMEOUT_MS = 7000;

interface Candidate {
  lat: number;
  lng: number;
  label: string;
  source: "kakao" | "photon";
}

interface MissingItem {
  name: string;
  address: string | null;
  scope: "day" | "stay" | "bin";
  day?: number;
  apply: (lat: number, lng: number) => void;
}

export function hasMissingCoords(plan: ImportPlan): boolean {
  if (plan.stays.some((s) => s.lat === null || s.lng === null)) return true;
  if (plan.bin.some((p) => p.lat === null || p.lng === null)) return true;
  return plan.days.some((d) => d.places.some((p) => p.lat === null || p.lng === null));
}

function collectMissing(plan: ImportPlan): MissingItem[] {
  const out: MissingItem[] = [];
  plan.stays.forEach((s) => {
    if (s.lat === null || s.lng === null) {
      out.push({
        name: s.name,
        address: s.address ?? null,
        scope: "stay",
        apply: (lat, lng) => {
          s.lat = lat;
          s.lng = lng;
        },
      });
    }
  });
  plan.days.forEach((d) => {
    d.places.forEach((p) => {
      if (p.lat === null || p.lng === null) {
        out.push({
          name: p.name,
          address: p.address ?? null,
          scope: "day",
          day: d.day,
          apply: (lat, lng) => {
            p.lat = lat;
            p.lng = lng;
          },
        });
      }
    });
  });
  plan.bin.forEach((p) => {
    if (p.lat === null || p.lng === null) {
      out.push({
        name: p.name,
        address: p.address ?? null,
        scope: "bin",
        apply: (lat, lng) => {
          p.lat = lat;
          p.lng = lng;
        },
      });
    }
  });
  return out;
}

function computeBiasCenter(
  plan: ImportPlan,
  hint: { country?: string | null; region?: string | null }
): { lat: number; lng: number } | null {
  let sumLat = 0;
  let sumLng = 0;
  let count = 0;
  const add = (lat: number | null, lng: number | null) => {
    if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
      sumLat += lat;
      sumLng += lng;
      count++;
    }
  };
  plan.stays.forEach((s) => add(s.lat, s.lng));
  plan.days.forEach((d) => d.places.forEach((p) => add(p.lat, p.lng)));
  plan.bin.forEach((p) => add(p.lat, p.lng));
  if (count > 0) return { lat: sumLat / count, lng: sumLng / count };
  const center = getTripCenter(hint.country, hint.region);
  return center ? { lat: center.lat, lng: center.lng } : null;
}

async function queryKakao(q: string, center: { lat: number; lng: number } | null): Promise<Candidate[]> {
  const key = process.env.KAKAO_REST_KEY;
  if (!key) return [];
  const u = new URL("https://dapi.kakao.com/v2/local/search/keyword.json");
  u.searchParams.set("query", q);
  u.searchParams.set("size", "3");
  if (center) {
    u.searchParams.set("x", String(center.lng));
    u.searchParams.set("y", String(center.lat));
  }
  try {
    const res = await fetch(u, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      documents?: { place_name?: string; road_address_name?: string; address_name?: string; x?: string; y?: string }[];
    };
    return (data.documents ?? [])
      .map((d): Candidate | null => {
        const lat = Number(d.y);
        const lng = Number(d.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return {
          lat,
          lng,
          label: d.road_address_name || d.address_name || d.place_name || q,
          source: "kakao",
        };
      })
      .filter((x): x is Candidate => x !== null);
  } catch {
    return [];
  }
}

async function queryPhoton(q: string, center: { lat: number; lng: number } | null): Promise<Candidate[]> {
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", q);
  u.searchParams.set("limit", "3");
  if (center) {
    u.searchParams.set("lat", String(center.lat));
    u.searchParams.set("lon", String(center.lng));
    u.searchParams.set("zoom", "12");
  }
  try {
    const res = await fetch(u, {
      headers: { "User-Agent": "Triplan/1.0 (travel planner)" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string> }[];
    };
    return (data.features ?? [])
      .map((f): Candidate | null => {
        const [lng, lat] = f.geometry?.coordinates ?? [NaN, NaN];
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const p = f.properties ?? {};
        const label = [p.name, p.street, p.district, p.city, p.country].filter(Boolean).join(", ") || q;
        return { lat, lng, label, source: "photon" };
      })
      .filter((x): x is Candidate => x !== null);
  } catch {
    return [];
  }
}

function pickCandidate(candidates: Candidate[], center: { lat: number; lng: number } | null): Candidate | null {
  if (!candidates.length) return null;
  if (!center) return candidates[0];
  const scored = candidates.map((c) => ({ c, dist: haversineKm(center, c) })).sort((a, b) => a.dist - b.dist);
  const nearby = scored.find((s) => s.dist <= MAX_DISTANCE_KM);
  return nearby ? nearby.c : scored[0].c;
}

/**
 * 좌표가 비어 있는 장소를 Kakao(국내+키 있음) 또는 Photon으로 찾아 채운다.
 * 채운 뒤 해당 Day 의 이동 구간과 시간 겹침 경고를 다시 계산한다.
 */
export async function resolveMissingCoords(
  plan: ImportPlan,
  hint: { country?: string | null; region?: string | null },
  t: T
): Promise<{ resolved: ResolvedCoord[]; errors: string[]; warnings: string[] }> {
  const missing = collectMissing(plan);
  if (!missing.length) return { resolved: [], errors: [], warnings: [] };
  if (missing.length > MAX_MISSING) {
    return {
      resolved: [],
      errors: [t("좌표가 비어 있는 장소가 너무 많아요. 한 번에 최대 {n}곳까지 자동으로 찾을 수 있어요.", { n: MAX_MISSING })],
      warnings: [],
    };
  }

  const center = computeBiasCenter(plan, hint);
  const preferKakao = Boolean(process.env.KAKAO_REST_KEY) && (hint.country === "대한민국" || (center ? inKorea(center) : false));
  const areaSuffix = hint.region || hint.country || "";

  const resolved: ResolvedCoord[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const touchedDays = new Set<number>();

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (item) => {
        const queries = [
          item.address ? `${item.address}, ${item.name}` : "",
          item.address ?? "",
          item.name,
          areaSuffix ? `${item.name} ${areaSuffix}` : "",
        ]
          .map((q) => q.trim())
          .filter((q, idx, arr) => q.length > 0 && arr.indexOf(q) === idx);

        let hit: Candidate | null = null;
        for (const q of queries) {
          if (preferKakao) {
            const kakao = await queryKakao(q, center);
            hit = pickCandidate(kakao, center);
            if (hit) break;
          }
          const photon = await queryPhoton(q, center);
          hit = pickCandidate(photon, center);
          if (hit) break;
        }

        if (hit) {
          const lat = Math.round(hit.lat * 1_000_000) / 1_000_000;
          const lng = Math.round(hit.lng * 1_000_000) / 1_000_000;
          item.apply(lat, lng);
          if (item.day !== undefined) touchedDays.add(item.day);
          resolved.push({
            name: item.name,
            lat,
            lng,
            label: hit.label,
            source: hit.source,
            scope: item.scope,
            ...(item.day !== undefined ? { day: item.day } : {}),
          });
        } else {
          const label = item.scope === "day" ? `Day ${item.day} (${item.name})` : item.scope === "stay" ? `stays (${item.name})` : `bin (${item.name})`;
          errors.push(t("{label}: 좌표가 없고 지도에서도 위치를 찾지 못했어요. 주소나 좌표를 적어 주세요.", { label }));
        }
      })
    );
  }

  for (const day of plan.days) {
    if (touchedDays.has(day.day)) {
      warnings.push(...recomputeDayLegs(day, t));
    }
  }

  return { resolved, errors, warnings };
}
