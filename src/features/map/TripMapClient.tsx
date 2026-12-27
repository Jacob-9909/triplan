"use client";

import dynamic from "next/dynamic";
import type { TripMapProps } from "./TripMap";
import { useT } from "@/i18n/I18nProvider";

function MapLoading() {
  const t = useT();
  return (
    <div className="card flex h-full min-h-[320px] items-center justify-center">
      <p className="animate-pulse text-sm font-semibold text-foreground/68">{t("지도를 불러오는 중…")}</p>
    </div>
  );
}

const loading = () => <MapLoading />;

/**
 * 토큰이 있으면 mapbox 클라우드 모드(outdoors-v12), 없으면
 * maplibre + 무료 Carto Voyager 스타일로 렌더링 — 토큰 없이도 정상 동작.
 * env는 빌드 타임에 인라인되므로 분기가 안전하다.
 */
const TripMapImpl = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
  ? dynamic(() => import("./TripMapMapbox"), { ssr: false, loading })
  : dynamic(() => import("./TripMapLibre"), { ssr: false, loading });

export default function TripMapClient(props: TripMapProps) {
  return <TripMapImpl {...props} />;
}
