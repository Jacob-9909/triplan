import { useId } from "react";
import { format, parseISO } from "date-fns";
import type { Trip } from "@/lib/types";
import { flagOf } from "@/data/world";
import { stayLabel } from "@/features/ui/dates";
import { usePrefs } from "@/i18n/I18nProvider";
import { stampLook } from "./stamp";

/** 화면 도장 잉크: 다크 카드에서도 잘 보이도록 light-dark() 로 짝을 둔다 (PNG 회고 카드는 stamp.ts INKS 그대로) */
const DARK_INK: Record<string, string> = {
  "#cc4126": "#f3836b",
  "#0d6b63": "#4dd4c2",
  "#2f5d8a": "#7cb4e8",
  "#6d5bd0": "#b3a6f7",
  "#a16207": "#f0b956",
  "#c2417a": "#f07eb0",
};

type StampTrip = Pick<Trip, "id" | "title" | "country" | "region" | "start_date" | "end_date">;

/** 다녀온 여행의 여권 도장 (SVG). 모양·색·기울기는 여행 id 로 정해진다 */
export default function TripStamp({ trip, className = "" }: { trip: StampTrip; className?: string }) {
  const { t, locale } = usePrefs();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const name = (s: string | null) => s && t(s);
  const { seed: h, ink: baseInk, round, tilt } = stampLook(trip.id);
  const ink = `light-dark(${baseInk}, ${DARK_INK[baseInk] ?? baseInk})`;
  const place = name(trip.region) || name(trip.country) || trip.title;
  const top = (name(trip.country) || trip.title).toUpperCase();
  const date = trip.start_date ? format(parseISO(trip.start_date), "yyyy.MM.dd") : "";
  const stay = stayLabel(trip, locale) ?? "";
  const flag = flagOf(trip.country);

  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label={t("{place} 여행 도장 {date}", { place, date })}
      className={className}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <defs>
        {/* 찍힌 잉크처럼 가장자리를 살짝 흔든다 */}
        <filter id={`ink-${uid}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={h % 100} />
          <feDisplacementMap in="SourceGraphic" scale="2.5" />
        </filter>
        <path id={`top-${uid}`} d="M 34 100 A 66 66 0 0 1 166 100" />
        <path id={`bottom-${uid}`} d="M 30 100 A 70 70 0 0 0 170 100" />
      </defs>
      <g filter={`url(#ink-${uid})`} style={{ fill: ink, stroke: ink }} opacity={0.88}>
        {round ? (
          <>
            <circle cx="100" cy="100" r="92" fill="none" strokeWidth="5" />
            <circle cx="100" cy="100" r="80" fill="none" strokeWidth="1.5" />
            <text fontSize="14" fontWeight="800" letterSpacing="3" stroke="none">
              <textPath href={`#top-${uid}`} startOffset="50%" textAnchor="middle">
                {top}
              </textPath>
            </text>
            <text fontSize="12" fontWeight="700" letterSpacing="2" stroke="none" dominantBaseline="hanging">
              <textPath href={`#bottom-${uid}`} startOffset="50%" textAnchor="middle">
                {date}
              </textPath>
            </text>
            <text x="38" y="105" fontSize="12" stroke="none" textAnchor="middle">★</text>
            <text x="162" y="105" fontSize="12" stroke="none" textAnchor="middle">★</text>
          </>
        ) : (
          <>
            <rect x="10" y="34" width="180" height="132" rx="14" fill="none" strokeWidth="5" />
            <rect x="20" y="44" width="160" height="112" rx="8" fill="none" strokeWidth="1.5" />
            <text x="100" y="64" fontSize="11" fontWeight="800" letterSpacing="3" stroke="none" textAnchor="middle">
              {top}
            </text>
            <text x="100" y="146" fontSize="11" fontWeight="700" letterSpacing="2" stroke="none" textAnchor="middle">
              {date}
            </text>
          </>
        )}
        <text x="100" y={round ? 96 : 98} fontSize="30" stroke="none" textAnchor="middle" fill="currentColor">
          {flag}
        </text>
        <text x="100" y={round ? 124 : 122} fontSize="18" fontWeight="800" stroke="none" textAnchor="middle">
          {place.length > 9 ? `${place.slice(0, 8)}…` : place}
        </text>
        {stay && (
          <text x="100" y={round ? 142 : 136} fontSize="10" fontWeight="600" stroke="none" textAnchor="middle">
            {stay}
          </text>
        )}
      </g>
    </svg>
  );
}
