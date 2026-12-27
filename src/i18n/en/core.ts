/** 한국어 → 영어 (공통: 언어·테마 전환) */
const en: Record<string, string> = {
  "언어 바꾸기": "Change language",
  "테마 바꾸기": "Change theme",
  "시스템 테마": "System theme",
  "라이트 모드": "Light mode",
  "다크 모드": "Dark mode",
  "기본 통화": "Home currency",
  "금액을 이 통화로 대략 바꿔 보여 줘요": "Amounts are shown roughly converted to this currency",

  // 여행 날짜 (features/ui/dates.ts)
  "여행 중 · Day {n}": "On the trip · Day {n}",
  "다녀온 여행": "Past trip",
  "날짜 미정": "No dates yet",
  "yyyy. M. d (E)": "MMM d, yyyy (EEE)",
  "yyyy. M. d": "MMM d, yyyy",
  "M. d": "MMM d",
  "당일치기": "Day trip",
  "{n}박 {d}일": "{n} nights, {d} days",

  // 시간 (features/route/schedule.ts)
  "{m}분": "{m} min",
  "{h}시간 {m}분": "{h} h {m} min",
  "{h}시간": "{h} h",

  // 오류 화면·서버 오류
  "화면을 불러오다 문제가 생겼어요": "Something went wrong loading this screen",
  "잠시 뒤 다시 시도하거나 처음으로 돌아가 주세요.": "Please try again in a moment or head back home.",
  "다시 시도": "Try again",
  "댓글 불러오기에 실패했어요.": "Couldn't load comments.",
  "좋아요 불러오기에 실패했어요.": "Couldn't load votes.",
  "지도를 불러오지 못했어요": "Couldn't load the map",
};

export default en;
