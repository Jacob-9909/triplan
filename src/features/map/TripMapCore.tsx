"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Expense, MapPoint, RouteLeg, RouteOption } from "@/lib/types";
import PinMarker from "./PinMarker";
import RouteLine, { makeArrowImage, ROUTE_ALT_LAYER, ROUTE_ARROW_IMAGE } from "./RouteLine";
import { altFromHits } from "./routeFeatures";
import { getCategoryLabel } from "./categories";
import { pointColor } from "./pointStyle";
import { sortPointsByOrder } from "./sort";
import { poiCategoryGuess, TRIPOI_LAYER_IDS } from "./poiLayers";
import { useKoreanLabels } from "./useKoreanLabels";
import type { MapCameraRef, MapClickEvent, MapKit } from "./mapKit";
import { usePrefs } from "@/i18n/I18nProvider";

export interface TripMapCoreProps {
  points: MapPoint[];
  /** 경로선 그리기용 이동 구간 */
  legs?: RouteLeg[];
  /** 구간별 실제 경로 (저장본 + 이 화면에서 받은 대중교통) */
  routeOptions?: RouteOption[];
  /** 펼친 구간: 지도를 그 구간에 맞추고 다른 이동수단 경로를 흐리게 보여 준다 */
  selectedLegId?: string | null;
  /** 흐린 대안 경로를 누르면 그 이동수단으로 */
  onRouteOptionClick?: (legId: string, method: RouteLeg["method"]) => void;
  /** 핀 색 덮어쓰기 (후보함 구역 보기: 장소 id → 구역 색) */
  pinColors?: Record<string, string>;
  /** 핀 번호 덮어쓰기 (장소 id → 그날 안에서의 순번, null 이면 번호 없음: 숙소) */
  pinLabels?: Record<string, number | null>;
  /** 구간 선 색 덮어쓰기 (전체 일정 보기: 구간 id → Day 색) */
  legColors?: Record<string, string>;
  /** 강조할 구간 id 집합 (나머지 구간 흐리게) */
  highlightLegIds?: ReadonlySet<string> | null;
  /** 강조할 핀 id 집합 (나머지 핀 흐리게) */
  highlightPointIds?: ReadonlySet<string> | null;
  /** 대안 경로를 펼치지 않고 카메라만 맞출 구간 id */
  focusLegId?: string | null;
  /** 팝업 닫기 버튼을 누르면 호출 */
  onPopupClose?: () => void;
  /** 포인트에 연결된 지출 (팝업 정보 카드에 합계 표시용) */
  expenses?: Expense[];
  selectedPointId?: string | null;
  /** 변경되면 해당 핀으로 flyTo */
  focusPointId?: string | null;
  /** 지도 빈 곳 클릭 시 latlng 콜백. editable일 때 POI 라벨을 누르면 두 번째 인자로 장소 정보가 전달된다 */
  onMapClick?: (
    latlng: { lat: number; lng: number },
    poi?: { name: string; category: MapPoint["category"] }
  ) => void;
  onPointClick?: (id: string) => void;
  /** 팝업의 자세히 버튼: 장소 상세(사진·링크·메모) 열기 */
  onPointOpen?: (id: string) => void;
  /** true면 지도 클릭으로 포인트 추가 플로우 시작 */
  editable?: boolean;
  /** 엔진별 지도 컴포넌트 세트 */
  kit: MapKit;
  /** <Map>에 전달할 스타일 (URL 또는 스타일 객체) */
  mapStyle: string | Record<string, unknown>;
  /** 포인트가 없을 때 사용할 기본 중심 좌표 (여행 국가) */
  defaultCenter?: { lat: number; lng: number; zoom?: number } | null;
  /** false면 핀 사이 경로선을 그리지 않는다 (위시리스트 지도) */
  showRoute?: boolean;
  /** false면 핀 위 순번을 숨긴다 */
  numbered?: boolean;
  /** 지도 높이 클래스 덮어쓰기 */
  heightClass?: string;
  /** 클릭 시 장소 정보를 읽어 올 POI 레이어 (지도 스타일마다 다름) */
  poiLayerIds?: string[];
  /** mapbox 클라우드 모드에서만 사용하는 액세스 토큰 */
  accessToken?: string;
  /** true면 한국어 이름이 없는 지도 라벨을 번역해 보여 준다 (OpenMapTiles 스키마 지도) */
  translateLabels?: boolean;
  /** 여행 나라 (라벨 번역의 원문 언어 힌트) */
  labelCountry?: string | null;
}

const DEFAULT_VIEW = { latitude: 20, longitude: 0, zoom: 2 };

export default function TripMapCore({
  points,
  legs = [],
  routeOptions = [],
  selectedLegId = null,
  onRouteOptionClick,
  pinColors,
  pinLabels,
  legColors,
  highlightLegIds = null,
  highlightPointIds = null,
  focusLegId = null,
  onPopupClose,
  expenses = [],
  selectedPointId = null,
  focusPointId = null,
  onMapClick,
  onPointClick,
  onPointOpen,
  editable = false,
  kit,
  mapStyle,
  accessToken,
  defaultCenter = null,
  showRoute = true,
  numbered = true,
  heightClass = "h-[380px] sm:h-[440px] lg:h-[520px]",
  poiLayerIds = TRIPOI_LAYER_IDS,
  translateLabels = false,
  labelCountry = null,
}: TripMapCoreProps) {
  const { Map, Marker, Popup, NavigationControl } = kit;
  const { t, locale, money } = usePrefs();
  const wrapRef = useRef<HTMLDivElement>(null);
  // MapLibre 는 마커 감싸개 div 에 aria-label="Map marker" 를 붙인다 (역할 없는 div 라 접근성 오류).
  // 안쪽 핀 버튼에 장소 이름이 있으므로 감싸개 쪽 라벨은 지운다
  useEffect(() => {
    wrapRef.current
      ?.querySelectorAll(".maplibregl-marker[aria-label], .mapboxgl-marker[aria-label]")
      .forEach((el) => el.removeAttribute("aria-label"));
  });
  const mapRef = useRef<MapCameraRef>(null);
  const [popupId, setPopupId] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  /** 지도 크기가 바뀐 뒤 화면 맞추기를 한 번 더 부르는 신호 */
  const [fit, setFit] = useState(0);

  // 한국어 화면에서만 라벨을 번역한다. 영어 화면은 name:en (없으면 현지 이름)
  useKoreanLabels(mapRef, mapReady, translateLabels && locale === "ko", labelCountry);

  const sortedPoints = useMemo(() => sortPointsByOrder(points), [points]);
  const popupPoint = useMemo(() => points.find((p) => p.id === popupId) ?? null, [points, popupId]);
  const popupExpenseTotal = useMemo(
    () =>
      popupPoint
        ? expenses
            .filter((e) => e.point_id === popupPoint.id)
            .reduce((sum, e) => sum + e.amount_krw, 0)
        : 0,
    [expenses, popupPoint]
  );

  const cameraLegId = focusLegId ?? selectedLegId;
  const prevCameraLegId = useRef<string | null>(null);
  const prevFocusPointId = useRef<string | null>(null);

  useEffect(() => {
    if (!focusPointId || cameraLegId || !mapRef.current) return;
    const target = points.find((p) => p.id === focusPointId);
    if (!target) return;
    mapRef.current.flyTo({ center: [target.lng, target.lat], zoom: Math.max(mapRef.current.getZoom(), 14), duration: 900 });
  }, [focusPointId, cameraLegId, points]);

  // 핀 구성이 바뀌거나(Day 전환 등) 지도 크기가 바뀌면 전체 핀이 보이게 화면을 맞춘다
  const pointsKey = sortedPoints.map((p) => p.id).join(",");
  const lastHeight = useRef(heightClass);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || sortedPoints.length === 0) return;
    // 크기가 바뀐 직후에는 지도가 아직 예전 크기라, 다시 그린 뒤에 맞춘다
    if (lastHeight.current !== heightClass) {
      lastHeight.current = heightClass;
      const id = setTimeout(() => setFit((n) => n + 1), 120);
      return () => clearTimeout(id);
    }
    if (sortedPoints.length === 1) {
      const p = sortedPoints[0];
      map.flyTo({ center: [p.lng, p.lat], zoom: showRoute ? 13 : 3, duration: 600 });
      return;
    }
    const lngs = sortedPoints.map((p) => p.lng);
    const lats = sortedPoints.map((p) => p.lat);
    map.fitBounds?.(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: showRoute ? 70 : 60, maxZoom: showRoute ? 15 : 4, duration: 600 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 핀 id 구성이나 지도 크기가 바뀔 때만 맞춤
  }, [mapReady, pointsKey, showRoute, heightClass, fit]);

  // 선 안 화살표 이미지: 스타일을 바꾸면 지도 이미지가 지워지므로 없다고 할 때마다 다시 등록한다
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map?.addImage) return;
    const add = () => {
      const img = makeArrowImage();
      if (img && !map.hasImage?.(ROUTE_ARROW_IMAGE)) map.addImage!(ROUTE_ARROW_IMAGE, img, { pixelRatio: 2 });
    };
    add();
    const onMissing = (e: { id?: string }) => e.id === ROUTE_ARROW_IMAGE && add();
    map.on?.("styleimagemissing", onMissing);
    return () => map.off?.("styleimagemissing", onMissing);
  }, [mapReady]);

  // 구간을 펼치거나 목적지를 골라 들어오는 경로를 강조하면 그 구간이 다 보이게 맞춘다. 해제하면 하루 전체로 돌아온다
  const cameraLegOptionsCount = cameraLegId ? routeOptions.filter((o) => o.leg_id === cameraLegId).length : 0;
  useEffect(() => {
    const map = mapRef.current;
    const hadFocus = Boolean(prevCameraLegId.current || prevFocusPointId.current);
    prevCameraLegId.current = cameraLegId;
    prevFocusPointId.current = focusPointId ?? null;
    if (!mapReady || !map) return;
    if (!cameraLegId) {
      if (!focusPointId && hadFocus) setFit((n) => n + 1);
      return;
    }
    const leg = legs.find((l) => l.id === cameraLegId);
    if (!leg) return;
    const matchingOptions = routeOptions.filter(
      (o) => o.leg_id === leg.id && (cameraLegId === selectedLegId || o.method === leg.method)
    );
    const coords: [number, number][] = matchingOptions.flatMap((o) => o.shape);
    for (const p of points) if (p.id === leg.from_point_id || p.id === leg.to_point_id) coords.push([p.lng, p.lat]);
    if (coords.length < 2) return;
    const lngs = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    map.fitBounds?.(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 70, maxZoom: 16, duration: 600 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 포커스한 구간이 바뀌거나 그 구간 경로가 새로 올 때만
  }, [mapReady, cameraLegId, selectedLegId, focusPointId, cameraLegOptionsCount]);

  // 개발 환경 CDP 검증용
  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      (window as unknown as { __tripMap?: MapCameraRef | null }).__tripMap = mapRef.current;
    }
  }, [mapReady]);

  const handleMapClick = useCallback(
    (e: MapClickEvent) => {
      const latlng = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      setPopupId(null);

      // 흐린 대안 경로를 누르면 그 이동수단으로 바꾼다
      if (onRouteOptionClick && e.point) {
        // 진한 선 아래 깔린 대안은 무시: 맨 위에 보이는 게 흐린 선일 때만
        const alt = altFromHits(
          mapRef.current?.queryRenderedFeatures?.([e.point.x, e.point.y], {
            layers: [ROUTE_ALT_LAYER, "route-casing", "route-line", "route-estimate"],
          }) ?? []
        );
        if (alt) {
          onRouteOptionClick(alt.legId, alt.method);
          return;
        }
      }
      if (!editable) {
        onMapClick?.(latlng);
        return;
      }

      // POI 라벨(식당·명소)을 클릭했다면 그 장소 정보를 미리 채워 핀 추가 시작
      const poi = mapRef.current
        ?.queryRenderedFeatures?.(
          e.point ? [e.point.x, e.point.y] : [0, 0],
          { layers: poiLayerIds }
        )
        ?.find((f) => typeof f.properties?.name === "string" && (f.properties!.name as string).length > 0);
      if (poi) {
        const props = poi.properties!;
        const [lng, lat] = poi.geometry?.coordinates ?? [latlng.lng, latlng.lat];
        // 지도에 보이는 것과 같은 이름(한국어 화면은 한국어, 영어 화면은 영문 이름이 있으면 영문)으로 채운다
        const name = (props[locale === "en" ? "name:en" : "name:ko"] as string | undefined) ?? (props.name as string);
        onMapClick?.({ lat, lng }, { name, category: poiCategoryGuess(props.class ?? props.kind) });
        return;
      }

      onMapClick?.(latlng);
    },
    [editable, onMapClick, onRouteOptionClick, poiLayerIds, locale]
  );

  return (
    <div ref={wrapRef} className={`relative w-full overflow-hidden rounded-[var(--radius-card)] ${heightClass}`}>
      <Map
        ref={mapRef}
        mapStyle={mapStyle}
        mapboxAccessToken={accessToken}
        initialViewState={{
          ...DEFAULT_VIEW,
          ...(!showRoute
            ? { latitude: 25, longitude: 110, zoom: 1.4 }
            : sortedPoints.length > 0
            ? { latitude: sortedPoints[0].lat, longitude: sortedPoints[0].lng }
            : defaultCenter
              ? { latitude: defaultCenter.lat, longitude: defaultCenter.lng, zoom: defaultCenter.zoom ?? DEFAULT_VIEW.zoom }
              : {}),
        }}
        style={{ width: "100%", height: "100%" }}
        // 출처 표기를 (i) 버튼으로 접어 지도를 덜 가린다 (펼치면 OSM·OpenFreeMap 표기)
        attributionControl={{ compact: true }}
        cursor={editable ? "crosshair" : "grab"}
        onClick={handleMapClick}
        onLoad={() => {
          setMapReady(true);
          // MapLibre 는 넓은 화면에서 출처 표기를 펼친 채 시작한다. 처음엔 접어 둔다 ((i) 를 누르면 펼쳐짐)
          wrapRef.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        }}
        onError={(e: { error?: { message?: string } }) =>
          setMapError(e?.error?.message ?? "지도를 불러오지 못했어요")
        }
      >
        <NavigationControl position="top-right" showCompass={false} />

        {showRoute && (
          <RouteLine
            points={sortedPoints}
            legs={legs}
            options={routeOptions}
            selectedLegId={selectedLegId}
            legColors={legColors}
            highlightLegIds={highlightLegIds}
            kit={kit}
          />
        )}

        {sortedPoints.map((point, i) => {
          const dimmed = Boolean(highlightPointIds) && !highlightPointIds!.has(point.id);
          return (
            <Marker
              key={point.id}
              latitude={point.lat}
              longitude={point.lng}
              anchor="bottom"
              offset={[0, 6]}
              style={{ zIndex: dimmed ? 1 : point.id === selectedPointId ? 30 : 10 }}
            >
              <div
                className={`pin-drop flex cursor-pointer flex-col items-center gap-1 transition-[opacity,transform] duration-200 ${
                  dimmed ? "scale-90 opacity-25" : "opacity-100"
                }`}
                style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
              >
                <PinMarker
                  category={point.category}
                  color={pinColors?.[point.id] ?? point.color}
                  label={numbered ? (pinLabels && point.id in pinLabels ? (pinLabels[point.id] ?? undefined) : i + 1) : undefined}
                  name={point.name}
                  selected={point.id === selectedPointId}
                  onClick={() => {
                    setPopupId((cur) => (point.id === selectedPointId && cur === point.id ? null : point.id));
                    onPointClick?.(point.id);
                  }}
                />
                {/* 항상 보이는 이름 라벨 — 클릭하면 상세 정보 팝업 */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPopupId((cur) => (point.id === selectedPointId && cur === point.id ? null : point.id));
                    onPointClick?.(point.id);
                  }}
                  className={`max-w-28 truncate rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow-sm transition-colors ${
                    point.id === selectedPointId
                      ? "border-primary bg-primary text-white"
                      : "border-border-subtle bg-surface/95 text-foreground/80 hover:border-primary hover:text-primary-strong"
                  }`}
                >
                  {point.name}
                </button>
              </div>
            </Marker>
          );
        })}

        {popupPoint && (
          <Popup
            latitude={popupPoint.lat}
            longitude={popupPoint.lng}
            anchor="bottom"
            offset={[0, -54]}
            closeButton={false}
            closeOnClick={false}
            maxWidth="280px"
          >
            <div className="w-[248px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {(() => {
                    const popupLabel =
                      pinLabels && popupPoint.id in pinLabels
                        ? pinLabels[popupPoint.id]
                        : sortedPoints.findIndex((p) => p.id === popupPoint.id) + 1;
                    if (!numbered || popupLabel == null) return null;
                    return (
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: pinColors?.[popupPoint.id] ?? pointColor(popupPoint) }}
                      >
                        {popupLabel}
                      </span>
                    );
                  })()}
                  <p className="truncate text-sm font-bold leading-snug">{popupPoint.name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPopupId(null);
                    onPopupClose?.();
                  }}
                  aria-label={t("닫기")}
                  className="-mr-1 -mt-0.5 shrink-0 rounded-full p-1 text-foreground/68 hover:bg-surface-muted hover:text-foreground"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">

                <span
                  className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                  style={{ borderColor: pointColor(popupPoint), color: pointColor(popupPoint) }}
                >
                  {t(getCategoryLabel(popupPoint.category))}
                </span>
                {popupPoint.day_number != null && (
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary-strong">
                    Day {popupPoint.day_number}
                  </span>
                )}
                {popupExpenseTotal > 0 && (
                  <span className="text-[11px] font-semibold text-foreground/72">{t("지출 {amount}", { amount: money(popupExpenseTotal) })}</span>
                )}
              </div>
              {popupPoint.memo && (
                <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-foreground/72">{popupPoint.memo}</p>
              )}
              {onPointOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setPopupId(null);
                    onPointOpen(popupPoint.id);
                  }}
                  className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-full bg-primary-soft py-1.5 text-xs font-bold text-primary-strong transition hover:bg-primary hover:text-white"
                >
                  {t("사진·링크·메모 보기")}
                </button>
              )}
              <div className="mt-2.5 flex items-center gap-3 border-t border-border-subtle pt-2 text-[11px] font-semibold text-primary-strong">
                <a
                  href={`https://map.naver.com/p/search/${encodeURIComponent(popupPoint.name)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline"
                >
                  {t("네이버지도")}
                </a>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${popupPoint.name} ${popupPoint.lat},${popupPoint.lng}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline"
                >
                  {t("구글지도")}
                </a>
              </div>
            </div>
          </Popup>
        )}
      </Map>

      {/* 지도 로딩/에러 상태 오버레이 */}
      {(mapError || !mapReady) && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-surface-muted/80 text-sm text-foreground/72">
          {mapError ? (
            <>
              <span className="font-semibold text-accent">{t("지도를 표시할 수 없어요")}</span>
              <span className="max-w-xs break-words text-center text-xs">{t(mapError)}</span>
            </>
          ) : (
            <span>{t("지도를 불러오는 중…")}</span>
          )}
        </div>
      )}
    </div>
  );
}
