import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from "lucide-react";

/** Lucide 와 같은 props 를 받는 공용 아이콘 타입 (lucide-react 와 better-icons/Iconify 컴포넌트 호환) */
export type IconProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  strokeWidth?: number;
};
export type AppIcon = ComponentType<IconProps>;

function outlineIcon(name: string, paths: ReactNode): AppIcon {
  function Icon({ size = 24, strokeWidth = 2, className, ...props }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        {...props}
      >
        {paths}
      </svg>
    );
  }
  Icon.displayName = name;
  return Icon;
}

/* better-icons(Iconify)에서 찾은 24×24 outline SVG 경로. fill="none" stroke="currentColor" 로 통일 */

/** tabler:e-passport — 여권·서류 */
export const PassportIcon = outlineIcon(
  "PassportIcon",
  <>
    <path d="M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" />
    <path d="M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0m0 0H2m13 0h7" />
  </>
);

/** tabler:nfc — 비접촉 IC 교통카드 터치 */
export const IcCardIcon = outlineIcon(
  "IcCardIcon",
  <>
    <path d="M11 20a3 3 0 0 1-3-3V6l5 5" />
    <path d="M13 4a3 3 0 0 1 3 3v11l-5-5" />
    <path d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" />
  </>
);

/** lucide:toothbrush — 세면도구 */
export const ToiletriesIcon = outlineIcon(
  "ToiletriesIcon",
  <>
    <path d="M15 11c-2 2-4 2-6 4l-7 7" />
    <path d="m22 4l-7.414 7.414l-2-2A2 2 0 0 1 14 6c0-.512.196-1.024.586-1.414A2 2 0 0 1 16 4a2 2 0 0 1 3.262-1.552l2.152 2.138" />
  </>
);

/** tabler:backpack — 배낭·기타 준비물 */
export const BackpackIcon = outlineIcon(
  "BackpackIcon",
  <>
    <path d="M5 18v-6a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3m5-12V5a2 2 0 1 1 4 0v1" />
    <path d="M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4m-4-11h2" />
  </>
);

/** tabler:mood-spark — 기분: 최고 */
export const MoodGreatIcon = outlineIcon(
  "MoodGreatIcon",
  <>
    <path d="M21 12a9 9 0 1 0-8.994 9M9 10h.01M15 10h.01" />
    <path d="M9.5 15a3.5 3.5 0 0 0 5 0m4.5 7.5a4.75 4.75 0 0 1 3.5-3.5a4.75 4.75 0 0 1-3.5-3.5a4.75 4.75 0 0 1-3.5 3.5a4.75 4.75 0 0 1 3.5 3.5" />
  </>
);

/** tabler:mood-happy — 기분: 좋음 */
export const MoodGoodIcon = outlineIcon(
  "MoodGoodIcon",
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m6-3h.01M15 9h.01" />
    <path d="M8 13a4 4 0 1 0 8 0z" />
  </>
);

/** tabler:mood-smile — 기분: 보통 */
export const MoodOkayIcon = outlineIcon(
  "MoodOkayIcon",
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m6-2h.01M15 10h.01" />
    <path d="M9.5 15a3.5 3.5 0 0 0 5 0" />
  </>
);

/** tabler:mood-unamused — 기분: 피곤 */
export const MoodTiredIcon = outlineIcon(
  "MoodTiredIcon",
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m8 4l4-1.5" />
    <path d="M10 10c-.5-1-2.5-1-3 0m10 0c-.5-1-2.5-1-3 0" />
  </>
);

/** tabler:mood-sad — 기분: 별로 */
export const MoodBadIcon = outlineIcon(
  "MoodBadIcon",
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m6-2h.01M15 10h.01" />
    <path d="M9.5 15.25a3.5 3.5 0 0 1 5 0" />
  </>
);

export type WeatherKind = "clear" | "partly-cloudy" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export const WEATHER_ICON: Record<WeatherKind, AppIcon> = {
  clear: Sun,
  "partly-cloudy": CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

export function WeatherIcon({ kind, ...props }: IconProps & { kind: WeatherKind }) {
  const Icon = WEATHER_ICON[kind];
  return <Icon {...props} />;
}
