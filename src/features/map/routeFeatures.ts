import type { MapPoint, RouteLeg, RouteOption, RouteStep } from "@/lib/types";
import { connectors } from "../route/geometry.ts";
import { isStale } from "../route/routeOptions.ts";

type Coords = [number, number][];
type LineFeature<P> = { type: "Feature"; properties: P; geometry: { type: "LineString"; coordinates: Coords } };
type PointFeature<P> = { type: "Feature"; properties: P; geometry: { type: "Point"; coordinates: [number, number] } };
type Collection<F> = { type: "FeatureCollection"; features: F[] };

export type LineKind = "walk" | "vehicle" | "drive" | "bike" | "estimate";

export interface RouteFeatureOverrides {
  /** 구간 id → 덮어쓸 선 색 (전체 일정 보기: Day 색) */
  legColors?: Record<string, string>;
  /** 강조할 구간 id 집합. 주어지면 여기 없는 구간은 dimmed: true (흐리게) */
  highlightLegIds?: ReadonlySet<string> | null;
}

export interface RouteFeatures {
  /** 고른 이동수단의 경로 (단계별로 나뉨) */
  lines: Collection<LineFeature<{ legId: string; color: string; kind: LineKind; dashed: boolean; dimmed: boolean }>>;
  /** 고른 구간의 다른 이동수단 경로 (흐리게) */
  alternatives: Collection<LineFeature<{ legId: string; method: RouteLeg["method"] }>>;
  /** 타고 내리는 곳 */
  transfers: Collection<PointFeature<{ color: string; dimmed: boolean }>>;
  /** 길에서 떨어진 핀까지 잇는 짧은 선 */
  connectors: Collection<LineFeature<{ dimmed: boolean }>>;
}

/** 지도 출처 표기. 처음부터 고정해 둔다 (geojson 소스의 attribution 은 나중에 바꿔도 갱신되지 않는다) */
export const ROUTE_ATTRIBUTION =
  'Routes © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · FOSSGIS Valhalla (<a href="https://www.openstreetmap.org/fixthemap">improve this map</a>) · Transit powered by <a href="https://www.odsay.com">www.ODsay.com</a>';

/** 지도를 누른 곳의 피처(맨 위부터)에서, 맨 위가 흐린 대안 경로일 때만 그 구간·이동수단 */
export function altFromHits(
  hits: { layer?: { id?: string }; properties?: Record<string, unknown> }[]
): { legId: string; method: RouteLeg["method"] } | null {
  const top = hits[0];
  if (top?.layer?.id !== "route-alt" || typeof top.properties?.legId !== "string") return null;
  return { legId: top.properties.legId, method: top.properties.method as RouteLeg["method"] };
}

export const ROUTE_COLORS = {
  walk: "#7a8597",
  drive: "#2f6fdf",
  bike: "#2a9d6a",
  estimate: "#8a94a6",
  alternative: "#c3c9d2",
} as const;
const VEHICLE_DEFAULT: Record<RouteStep["mode"], string> = {
  walk: ROUTE_COLORS.walk,
  subway: "#2f6fdf",
  bus: "#3d7be0",
  rail: "#6b5bd6",
  other: "#6b7280",
};
/** 대중교통 단계 색: 노선 색, 없으면 차량 종류별 기본색 (지도 선과 구간 카드 배지가 같은 색을 쓴다) */
export const stepColor = (step: Pick<RouteStep, "mode" | "color">) => step.color ?? VEHICLE_DEFAULT[step.mode];

const line = <P>(properties: P, coordinates: Coords): LineFeature<P> => ({
  type: "Feature",
  properties,
  geometry: { type: "LineString", coordinates },
});
const collection = <F>(features: F[]): Collection<F> => ({ type: "FeatureCollection", features });

function kindOf(method: RouteLeg["method"]): LineKind {
  if (method === "walk") return "walk";
  if (method === "bike") return "bike";
  return "drive";
}

function dimmedFirst<T extends { properties: { dimmed: boolean } }>(items: T[]): T[] {
  return [...items.filter((x) => x.properties.dimmed), ...items.filter((x) => !x.properties.dimmed)];
}

/** 구간마다 고른 이동수단의 실제 경로(없거나 낡았으면 추정 직선)와, 고른 구간의 대안 경로 */
export function buildRouteFeatures(
  points: MapPoint[],
  legs: RouteLeg[],
  options: RouteOption[],
  selectedLegId: string | null,
  overrides?: RouteFeatureOverrides
): RouteFeatures {
  const byId = new Map(points.map((p) => [p.id, p]));
  const lines: RouteFeatures["lines"]["features"] = [];
  const alternatives: RouteFeatures["alternatives"]["features"] = [];
  const transfers: RouteFeatures["transfers"]["features"] = [];
  const joins: RouteFeatures["connectors"]["features"] = [];
  const highlight = overrides?.highlightLegIds ?? null;

  for (const leg of legs) {
    const from = byId.get(leg.from_point_id);
    const to = byId.get(leg.to_point_id);
    if (!from || !to) continue;
    const fresh = options.filter((o) => o.leg_id === leg.id && o.shape.length >= 2 && !isStale(o, from, to));
    const chosen = fresh.find((o) => o.method === leg.method);
    const overrideColor = overrides?.legColors?.[leg.id];
    const dimmed = Boolean(highlight) && !highlight!.has(leg.id);

    if (!chosen) {
      lines.push(
        line(
          { legId: leg.id, color: overrideColor ?? ROUTE_COLORS.estimate, kind: "estimate" as const, dashed: true, dimmed },
          [[from.lng, from.lat], [to.lng, to.lat]]
        )
      );
    } else if (chosen.steps?.length) {
      for (const step of chosen.steps) {
        if (step.shape.length < 2) continue;
        const walk = step.mode === "walk";
        const color = overrideColor ?? (walk ? ROUTE_COLORS.walk : stepColor(step));
        lines.push(
          line(
            { legId: leg.id, color, kind: walk ? ("walk" as const) : ("vehicle" as const), dashed: Boolean(overrideColor) && walk, dimmed },
            step.shape
          )
        );
        if (!walk) {
          for (const c of [step.shape[0], step.shape[step.shape.length - 1]]) {
            transfers.push({ type: "Feature", properties: { color, dimmed }, geometry: { type: "Point", coordinates: c } });
          }
        }
      }
    } else {
      const kind = kindOf(chosen.method);
      const color = overrideColor ?? (kind === "walk" ? ROUTE_COLORS.walk : kind === "bike" ? ROUTE_COLORS.bike : ROUTE_COLORS.drive);
      lines.push(line({ legId: leg.id, color, kind, dashed: Boolean(overrideColor) && kind === "walk", dimmed }, chosen.shape));
    }
    if (chosen) for (const c of connectors(chosen.shape, from, to)) joins.push(line({ dimmed }, c));

    if (leg.id === selectedLegId) {
      for (const alt of fresh) if (alt.method !== leg.method) alternatives.push(line({ legId: leg.id, method: alt.method }, alt.shape));
    }
  }
  return {
    lines: collection(highlight ? dimmedFirst(lines) : lines),
    alternatives: collection(alternatives),
    transfers: collection(highlight ? dimmedFirst(transfers) : transfers),
    connectors: collection(highlight ? dimmedFirst(joins) : joins),
  };
}
