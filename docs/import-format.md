# Triplan 여행 일정 JSON 형식 (`version: 1`)

여행 일정을 `.json` 파일로 내려받아 AI에게 수정·작성을 맡긴 뒤 다시 첨부하거나 붙여 넣어 한 번에 반영할 수 있는 형식입니다.

## 엔드포인트

- 내보내기: `GET /api/trips/[id]/export` (`?download=1` 이면 `.json` 첨부 다운로드)
- 가져오기 / 검사: `POST /api/trips/import`
  ```json
  {
    "data": "...JSON 문자열 또는 AI 답변 전체(코드 블록 포함)...",
    "trip_id": "기존 여행 UUID (없으면 새 여행 생성)",
    "dry_run": true,
    "apply_trip_meta": true
  }
  ```

## 최상위 구조

```json
{
  "version": 1,
  "trip": {
    "title": "도쿄 2박 3일 여행",
    "continent": "아시아",
    "country": "일본",
    "region": "도쿄",
    "start_date": "2026-11-20",
    "end_date": "2026-11-22",
    "base_currency": "JPY"
  },
  "stays": [
    {
      "name": "신주쿠 그레이서리 호텔",
      "address": "東京都新宿区歌舞伎町1-19-1",
      "lat": 35.6952,
      "lng": 139.7019,
      "memo": "체크인 15:00",
      "link_url": "https://example.com",
      "opening_hours": "24/7",
      "color": "#1a2b3c"
    }
  ],
  "days": [
    {
      "day": 1,
      "area": "아사쿠사 · 우에노",
      "stay": "신주쿠 그레이서리 호텔",
      "places": [
        {
          "name": "센소지",
          "category": "culture",
          "lat": 35.7148,
          "lng": 139.7967,
          "start_time": "09:30",
          "stay_min": 90,
          "memo": "아침에 가야 한적함"
        },
        {
          "name": "우에노 공원",
          "category": "nature",
          "address": "東京都台東区上野公園",
          "stay_min": 60,
          "move": {
            "method": "transit",
            "duration_min": 20,
            "cost": 200
          }
        }
      ]
    }
  ],
  "bin": [
    {
      "name": "츠키지 장외시장",
      "category": "food",
      "address": "東京都中央区築地4丁目",
      "memo": "시간 남으면 아침 식사 후보"
    }
  ],
  "checklist": [
    { "label": "여권", "category": "docs" },
    { "label": "멀티 어댑터", "category": "electronics" }
  ]
}
```

## 필드 규칙

- `version`: 생략하거나 `1`.
- `trip`: 선택(새 여행 생성 시 `title` 필수). 기존 여행 교체 시 `apply_trip_meta: true` 일 때만 값이 들어 있는 항목을 반영합니다.
- `stays[]`: 여러 날 묵는 공용 숙소(`day_number = NULL`, `category = 'stay'`). `days[].stay` 에 `name` 을 적어 연결합니다.
- `days[]`: `day` 는 1~365 중복 없는 정수. 여행 날짜가 지정되어 있으면 기간(`start_date`~`end_date`) 안이어야 합니다.
  - `stay`: 같은 Day `places` → `stays[]` → 다른 Day `places` 순으로 이름으로 찾습니다. 생략하면 같은 Day의 마지막 `category: "stay"` 장소를 연결합니다.
- `places[]` / `bin[]`:
  - `category`: `attraction | food | cafe | stay | transport | shopping | nature | culture | etc` (모르는 값은 경고 후 `etc`).
  - `lat`, `lng`: 정확히 알면 숫자로 기입. 비워 두면 `address` 와 `name` 으로 서버가 자동 검색(국내+키 설정 시 Kakao, 그 외 Photon)해 채웁니다. 한 번에 최대 40곳.
  - `start_time`: `"HH:MM"` (`"HH:MM:SS"` 도 허용).
  - `stay_min`: `0`~`1440` 정수(분).
  - `link_url`: `http://` 또는 `https://`.
  - `opening_hours`: 최대 200자.
  - `color`: `#rrggbb`.
  - `move`: 앞 장소에서 현재 장소로 오는 이동 정보 (`method`: `walk | transit | taxi | rental-car | bike | plane | ferry`, `duration_min`, `distance_km`, `cost`). 생략하면 거리 기준 1.6km 미만은 `walk`, 이상은 `transit` 으로 추정합니다.
- `checklist[]`: 문자열 또는 `{ label, category }` (`docs | electronics | clothes | toiletries | etc`). 기존 준비물과 대소문자 무시 중복 제거 후 추가되며 기존 체크 상태는 유지됩니다.
- 제한: `days + bin` 최소 1곳, 전체(`stays + days + bin`) 최대 500곳, 준비물 최대 200개.

## 보존되는 데이터 (기존 여행 교체 시)

- 교체됨: 장소(`map_points`), 이동 구간(`route_legs`), 경로 캐시(`route_options`), 장소 사진·댓글·투표, Day 구역·숙소 연결.
- 보존됨: 가계부(`expenses`), 예약·문서(`travel_docs`), Day 일기(`weather`, `mood`, `note`), 기존 준비물(`checklist_items`) 및 체크 상태.
