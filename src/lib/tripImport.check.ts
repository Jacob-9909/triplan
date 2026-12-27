// 여행 JSON 내보내기·가져오기 자체 점검: node src/lib/tripImport.check.ts
import assert from "node:assert/strict";
import {
  buildAiPrompt,
  buildExportJson,
  buildTemplateJson,
  extractJson,
  parseImport,
  planToJson,
  recomputeDayLegs,
} from "./tripImport.ts";

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? key.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : key;

// 1. 정상 파싱 + HH:MM:SS 허용 + stays/cross-day stay/bin/opening_hours/color/checklist
const rich = {
  version: 1,
  trip: {
    title: "도쿄 여행",
    continent: "아시아",
    country: "일본",
    region: "도쿄",
    start_date: "2026-11-20",
    end_date: "2026-11-22",
    base_currency: "jpy",
  },
  stays: [{ name: "신주쿠 호텔", lat: 35.6952, lng: 139.7019, opening_hours: "24/7", color: "#1A2B3C" }],
  days: [
    {
      day: 1,
      area: "아사쿠사",
      stay: "신주쿠 호텔",
      places: [
        { name: "센소지", category: "culture", lat: 35.7148, lng: 139.7967, start_time: "09:30:00", stay_min: 90, link_url: "https://example.com" },
        { name: "나카미세 거리", category: "shopping", lat: 35.7115, lng: 139.7964, stay_min: 30 },
        { name: "우에노 공원", category: "nature", lat: 35.7146, lng: 139.7732, start_time: "12:00", move: { method: "transit", duration_min: 18, cost: 200 } },
      ],
    },
    {
      day: 2,
      area: "시부야",
      stay: "시부야 숙소", // Day 3에 있는 숙소를 역참조
      places: [{ name: "스크램블 교차로", category: "attraction", lat: 35.6595, lng: 139.7005 }],
    },
    {
      day: 3,
      places: [{ name: "시부야 숙소", category: "stay", lat: 35.658, lng: 139.7016 }],
    },
  ],
  bin: [{ name: "츠키지 시장", category: "food", lat: 35.6655, lng: 139.7707, memo: "아침" }],
  checklist: ["여권", { label: "여권", category: "docs" }, { label: "어댑터", category: "electronics" }],
};

const r1 = parseImport(JSON.stringify(rich), t);
assert.equal(r1.ok, true);
assert.ok(r1.plan);
assert.equal(r1.plan.trip.base_currency, "JPY");
assert.equal(r1.plan.stays[0].color, "#1a2b3c");
assert.equal(r1.plan.stays[0].opening_hours, "24/7");
assert.equal(r1.plan.days[0].places[0].start_time, "09:30");
assert.deepEqual(r1.plan.days[0].stay, { scope: "stay", index: 0 });
assert.deepEqual(r1.plan.days[1].stay, { scope: "day", day: 3, index: 0 });
assert.deepEqual(r1.plan.days[2].stay, { scope: "day", day: 3, index: 0 });
assert.equal(r1.plan.days[0].legs[0].method, "walk"); // 약 0.37km → 도보
assert.equal(r1.plan.days[0].legs[1].method, "transit");
assert.equal(r1.plan.days[0].legs[1].duration_min, 18);
assert.equal(r1.plan.days[0].legs[1].duration_manual, true);
assert.equal(r1.plan.days[0].legs[1].cost, 200);
assert.equal(r1.plan.bin.length, 1);
assert.deepEqual(r1.plan.checklist, [
  { label: "여권", category: "etc" },
  { label: "어댑터", category: "electronics" },
]);

// 2. 앞뒤 설명이 붙은 AI 답변 코드 펜스 추출
const aiReply = `좋아요! 일정을 수정했습니다.\n\n\`\`\`json\n${JSON.stringify(rich, null, 2)}\n\`\`\`\n\n확인해 보세요!`;
const ext = extractJson(aiReply);
assert.equal(ext.ok, true);
const r2 = parseImport(aiReply, t);
assert.equal(r2.ok, true);
assert.equal(r2.plan?.days.length, 3);

// 3. allowMissingCoords + 좌표 채운 뒤 recomputeDayLegs
const missingCoordInput = {
  version: 1,
  days: [
    {
      day: 1,
      places: [
        { name: "센소지", category: "culture", address: "Asakusa" },
        { name: "시부야역", category: "transport", lat: 35.658, lng: 139.7016 },
      ],
    },
  ],
};
assert.equal(parseImport(missingCoordInput, t).ok, false);
const r3 = parseImport(missingCoordInput, t, { allowMissingCoords: true });
assert.equal(r3.ok, true);
assert.equal(r3.plan?.days[0].places[0].lat, null);
assert.equal(r3.plan?.days[0].legs.length, 0);
r3.plan!.days[0].places[0].lat = 35.7148;
r3.plan!.days[0].places[0].lng = 139.7967;
recomputeDayLegs(r3.plan!.days[0], t);
assert.equal(r3.plan!.days[0].legs.length, 1);
assert.equal(r3.plan!.days[0].legs[0].method, "transit"); // 10km+ → 대중교통

// 4. 시간 겹침 경고 + 잘못된 link_url / color 경고 후 제거
const overlap = parseImport(
  {
    version: 1,
    days: [
      {
        day: 1,
        places: [
          { name: "A", category: "food", lat: 35.7, lng: 139.7, start_time: "10:00", stay_min: 90, link_url: "javascript:alert(1)", color: "red" },
          { name: "B", category: "cafe", lat: 35.701, lng: 139.701, start_time: "10:30" },
        ],
      },
    ],
  },
  t
);
assert.equal(overlap.ok, true);
assert.equal(overlap.plan?.days[0].places[0].link_url, null);
assert.equal(overlap.plan?.days[0].places[0].color, null);
assert.ok(overlap.warnings.some((w) => w.includes("겹쳐요")));
assert.ok(overlap.warnings.some((w) => w.includes("link_url")));
assert.ok(overlap.warnings.some((w) => w.includes("color")));

// 5. 오류 케이스
assert.equal(parseImport("{bad json", t).ok, false);
assert.equal(parseImport({ version: 2, days: [] }, t).ok, false);
assert.equal(parseImport({ version: 1, trip: { start_date: "2026-02-30" }, days: [{ day: 1, places: [{ name: "A", lat: 0, lng: 0 }] }] }, t).ok, false);
assert.equal(parseImport({ version: 1, trip: { start_date: "2026-11-22", end_date: "2026-11-20" }, days: [{ day: 1, places: [{ name: "A", lat: 0, lng: 0 }] }] }, t).ok, false);
assert.equal(parseImport({ version: 1, trip: { start_date: "2026-11-20", end_date: "2026-11-21" }, days: [{ day: 3, places: [{ name: "A", lat: 0, lng: 0 }] }] }, t).ok, false);
assert.equal(parseImport({ version: 1, days: [{ day: 1, places: [{ name: "A", lat: 0, lng: 0 }] }, { day: 1, places: [{ name: "B", lat: 0, lng: 0 }] }] }, t).ok, false);
assert.equal(parseImport({ version: 1, days: [{ day: 1, places: [{ name: "A", lat: 999, lng: 0 }] }] }, t).ok, false);
assert.equal(parseImport({ version: 1, days: [] }, t).ok, false);
assert.equal(
  parseImport(
    { version: 1, days: [{ day: 1, places: Array.from({ length: 501 }, (_, i) => ({ name: `P${i}`, lat: 35, lng: 139 })) }] },
    t
  ).ok,
  false
);

// 6. buildExportJson -> parseImport -> planToJson 왕복
const exported = buildExportJson({
  trip: {
    title: "오사카 여행",
    continent: "아시아",
    country: "일본",
    region: "오사카",
    start_date: "2026-10-01",
    end_date: "2026-10-02",
    base_currency: "JPY",
  },
  points: [
    { id: "p-stay", name: "난바 호텔", category: "stay", lat: 34.666, lng: 135.5, day_number: null, visit_order: null },
    { id: "p-bin", name: "쿠로몬 시장", category: "food", lat: 34.665, lng: 135.506, day_number: null, visit_order: null, memo: "먹방" },
    { id: "p-1", name: "오사카성", category: "culture", lat: 34.6873, lng: 135.5262, day_number: 1, visit_order: 0, start_time: "09:00:00", stay_min: 90 },
    { id: "p-2", name: "도톤보리", category: "food", lat: 34.6687, lng: 135.5013, day_number: 1, visit_order: 1, stay_min: 120 },
  ],
  legs: [{ from_point_id: "p-1", to_point_id: "p-2", method: "taxi", duration_min: 15, distance_km: 3.8, cost: 1600, method_chosen: true, duration_manual: true }],
  days: [{ day_number: 1, area: "주오", stay_point_id: "p-stay" }],
  checklist: [{ label: "여권", category: "docs" }],
});
assert.equal(exported.stays?.length, 1);
assert.equal(exported.bin?.length, 1);
assert.equal(exported.days.length, 2);
assert.equal(exported.days[0].stay, "난바 호텔");
assert.deepEqual(exported.days[0].places[1].move, { method: "taxi", duration_min: 15, cost: 1600 });

const rt = parseImport(exported, t);
assert.equal(rt.ok, true);
const normalized = planToJson(rt.plan!);
assert.equal(normalized.stays?.[0].name, "난바 호텔");
assert.equal(normalized.days[0].stay, "난바 호텔");
assert.equal(normalized.days[0].places[1].move?.method, "taxi");

// 7. 템플릿 + AI 프롬프트
const tpl = buildTemplateJson("ko");
assert.equal(parseImport(tpl, t, { allowMissingCoords: true }).ok, true);
const prompt = buildAiPrompt(JSON.stringify(exported, null, 2), "edit", "ko");
assert.ok(prompt.includes("```json"));
assert.ok(prompt.includes("오사카 여행"));
assert.ok(prompt.includes("stays[]"));

const enPrompt = buildAiPrompt(JSON.stringify(buildTemplateJson("en"), null, 2), "new", "en");
assert.ok(enPrompt.includes("```json"));
assert.ok(enPrompt.includes("Create a complete Triplan trip JSON"));

console.log("tripImport ok");
