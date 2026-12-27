"use client";

import dynamic from "next/dynamic";
import type { Expense, MapPoint, RouteLeg, RouteOption } from "@/lib/types";
import type { PointDraft } from "./AddPointDialog";
import { useT } from "@/i18n/I18nProvider";

export interface TripMapProps {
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
  /** 포인트에 연결된 지출 (팝업 정보 카드용) */
  expenses?: Expense[];
  selectedPointId?: string | null;
  /** 변경되면 해당 핀으로 flyTo (PointListMini와 연결용) */
  focusPointId?: string | null;
  /** 지도 빈 곳 클릭 시 latlng 콜백 */
  onMapClick?: (
    latlng: { lat: number; lng: number },
    poi?: { name: string; category: MapPoint["category"] }
  ) => void;
  onPointClick?: (id: string) => void;
  /** 팝업의 자세히 버튼: 장소 상세(사진·링크·메모) 열기 */
  onPointOpen?: (id: string) => void;
  /** true면 지도 클릭으로 포인트 추가 플로우 시작 */
  editable?: boolean;
  /** AddPointDialog에서 저장 시 호출 (editable일 때만 동작) */
  onPointCreate?: (draft: PointDraft) => void;
  /** false면 핀 사이 경로선을 그리지 않는다 (위시리스트 지도) */
  showRoute?: boolean;
  /** false면 핀 위 순번을 숨긴다 */
  numbered?: boolean;
  /** 지도 높이 클래스 덮어쓰기 */
  heightClass?: string;
  /** 포인트가 없을 때 사용할 기본 중심 좌표 (여행 국가) */
  defaultCenter?: { lat: number; lng: number; zoom?: number } | null;
  /** 여행 나라 (지도 라벨 한국어 번역의 원문 언어 힌트) */
  labelCountry?: string | null;
}

/**
 * 지도 모듈 메인 엔트리.
 * 지도 엔진(maplibre-gl / mapbox-gl)은 브라우저 전용이므로 SSR 차단을 위해 동적 import.
 * 토큰 유무와 무관하게 정상 렌더링된다 (분기는 TripMapClient 내부에서 처리).
 */
const TripMapClient = dynamic(() => import("./TripMapClient"), {
  ssr: false,
  loading: () => <MapLoading />,
});

function MapLoading() {
  const t = useT();
  return (
    <div className="card flex h-full min-h-[320px] items-center justify-center">
      <p className="animate-pulse text-sm font-semibold text-foreground/68">{t("지도를 불러오는 중…")}</p>
    </div>
  );
}

export default function TripMap(props: TripMapProps) {
  return <TripMapClient {...props} />;
}
