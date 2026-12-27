import { getPool, jsonError, UUID_RE, type Row } from "@/lib/db";
import { requireTrip, tripIdOf, type Access } from "@/lib/auth";
import { logActivity, type ActivityAction } from "@/lib/activity";

/** 지우면 변경 기록에 남기는 표 */
const DELETE_ACTIONS: Partial<Record<ChildTable, ActivityAction>> = {
  map_points: "point.delete",
  expenses: "expense.delete",
  travel_docs: "doc.delete",
};

/** 변경 기록에 덧붙일 값: 지출은 원화 금액, 장소는 Day */
export function activityDetail(row: Row): Record<string, unknown> | undefined {
  if (row.amount_krw != null) return { amount_krw: Number(row.amount_krw) };
  if (row.day_number !== undefined && row.lat !== undefined) return { day: row.day_number };
  return undefined;
}

/** 여행 하위 테이블 (trip_id를 가진 테이블) */
export type ChildTable =
  | "map_points"
  | "route_legs"
  | "expenses"
  | "checklist_items"
  | "travel_docs"
  | "point_photos"
  | "trip_days"
  | "route_options"
  | "point_comments"
  | "point_votes";

/** 핀 색상·도착 시각·머무는 시간 형식 검사. 문제가 있으면 오류 메시지 */
export function invalidPointField(b: Record<string, unknown> | null): string | null {
  if (!b) return null;
  if (b.color != null && !(typeof b.color === "string" && /^#[0-9a-f]{6}$/i.test(b.color))) return "color must be #rrggbb";
  if (b.start_time != null && !(typeof b.start_time === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(b.start_time))) {
    return "start_time must be HH:MM";
  }
  if (b.stay_min != null && !(Number.isInteger(b.stay_min) && (b.stay_min as number) >= 0 && (b.stay_min as number) <= 1440)) {
    return "stay_min must be 0-1440";
  }
  if (b.rating != null && !(Number.isInteger(b.rating) && (b.rating as number) >= 1 && (b.rating as number) <= 5)) {
    return "rating must be 1-5";
  }
  if (b.review != null && !(typeof b.review === "string" && b.review.length <= 500)) return "review must be 500 chars or less";
  if (b.opening_hours != null && !(typeof b.opening_hours === "string" && b.opening_hours.length <= 200)) {
    return "opening_hours must be 200 chars or less";
  }
  if (b.paid_by != null && !(typeof b.paid_by === "string" && b.paid_by.length <= 20)) return "paid_by must be a name";
  if (b.split_with != null && !isNameList(b.split_with)) return "split_with must be a list of names";
  return null;
}

/** 동행자 이름 목록: 20명까지, 이름은 1~20자 */
export function isNameList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= 20 && v.every((n) => typeof n === "string" && n.length >= 1 && n.length <= 20);
}

/** 링크 값은 http(s)만 허용 (빈 값은 링크 삭제) */
export function cleanUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : undefined;
}

/** GET ?trip_id= 목록 조회 (보기 권한 이상) */
export async function listChildren(
  request: Request,
  table: ChildTable,
  orderBy: string,
  label: string,
  transform?: (rows: Row[], access: Access) => Row[],
  /** SELECT 목록 (기본 *). 하위 질의는 테이블 이름으로 바깥 행을 가리킨다 */
  columns = "*"
) {
  const tripId = new URL(request.url).searchParams.get("trip_id") ?? "";
  if (!UUID_RE.test(tripId)) return jsonError("invalid trip_id", 400);
  const access = await requireTrip(request, tripId, "view");
  if (access instanceof Response) return access;
  try {
    const { rows } = await getPool().query<Row>(
      `SELECT ${columns} FROM triplan.${table} WHERE trip_id = $1 ORDER BY ${orderBy}`,
      [tripId]
    );
    return Response.json(transform ? transform(rows, access) : rows);
  } catch (err) {
    console.error(`GET ${table} failed:`, err);
    return jsonError(`${label} 불러오기에 실패했어요.`); // i18n-ignore
  }
}

/** POST 본문의 trip_id에 편집 권한이 있는지 확인 */
export async function requireEditBody(request: Request, tripId: unknown) {
  if (typeof tripId !== "string" || !UUID_RE.test(tripId)) return jsonError("invalid trip_id", 400);
  const access = await requireTrip(request, tripId, "edit");
  return access instanceof Response ? access : null;
}

/** [id] 라우트 공통: id 검증 + 행의 여행에 대한 편집 권한 */
async function guardRow(request: Request, table: ChildTable, id: string): Promise<{ tripId: string } | Response> {
  if (!UUID_RE.test(id)) return jsonError("invalid id", 400);
  const tripId = await tripIdOf(table, id);
  if (!tripId) return jsonError("not found", 404);
  const access = await requireTrip(request, tripId, "edit");
  return access instanceof Response ? access : { tripId };
}

/** PATCH: 허용된 컬럼만 갱신 */
export async function patchChild(
  request: Request,
  table: ChildTable,
  id: string,
  allowed: readonly string[]
) {
  const guarded = await guardRow(request, table, id);
  if (guarded instanceof Response) return guarded;
  try {
    const b = await request.json().catch(() => null);
    if (!b || typeof b !== "object") return jsonError("invalid json", 400);
    if ("link_url" in b) {
      const url = cleanUrl(b.link_url);
      if (url === undefined) return jsonError("link_url must start with http:// or https://", 400);
      b.link_url = url;
    }
    if ("url" in b) {
      const url = cleanUrl(b.url);
      if (url === undefined) return jsonError("url must start with http:// or https://", 400);
      b.url = url;
    }
    if (table === "map_points") {
      if (b.lat !== undefined) {
        const lat = Number(b.lat);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) return jsonError("invalid coordinates", 400);
        b.lat = lat;
      }
      if (b.lng !== undefined) {
        const lng = Number(b.lng);
        if (!Number.isFinite(lng) || lng < -180 || lng > 180) return jsonError("invalid coordinates", 400);
        b.lng = lng;
      }
    }
    if (table === "expenses" && b.point_id != null && !(await pointsBelongTo(guarded.tripId, [b.point_id]))) {
      return jsonError("point must belong to the trip", 400);
    }
    const bad = invalidPointField(b);
    if (bad) return jsonError(bad, 400);
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const key of allowed) {
      if (b?.[key] !== undefined) {
        sets.push(`${key} = $${sets.length + 1}`);
        vals.push(b[key]);
      }
    }
    if (!sets.length) return jsonError("no fields to update", 400);
    // 장소를 다른 Day(후보함)로 옮기면 변경 기록에 남긴다. 순서만 바뀐 건 남기지 않는다
    const before =
      table === "map_points" && b.day_number !== undefined
        ? (await getPool().query<{ trip_id: string; name: string; day_number: number | null }>(
            "SELECT trip_id, name, day_number FROM triplan.map_points WHERE id = $1",
            [id]
          )).rows[0]
        : undefined;
    vals.push(id);
    await getPool().query(
      `UPDATE triplan.${table} SET ${sets.join(", ")} WHERE id = $${vals.length}`,
      vals
    );
    if (before && before.day_number !== b.day_number) {
      await logActivity(request, before.trip_id, "point.move", before.name, { from: before.day_number, to: b.day_number });
    }
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`PATCH ${table} failed:`, err);
    return jsonError("업데이트에 실패했어요.");
  }
}

export async function deleteChild(request: Request, table: ChildTable, id: string) {
  const guarded = await guardRow(request, table, id);
  if (guarded instanceof Response) return guarded;
  try {
    const { rows } = await getPool().query<Row>(`DELETE FROM triplan.${table} WHERE id = $1 RETURNING *`, [id]);
    const row = rows[0];
    const action = DELETE_ACTIONS[table];
    if (row && action) {
      await logActivity(request, String(row.trip_id), action, String(row.name ?? row.title ?? ""), activityDetail(row));
    }
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`DELETE ${table} failed:`, err);
    return jsonError("삭제에 실패했어요.");
  }
}

/** 핀 id들이 모두 해당 여행 소속인지 (다른 여행 데이터 참조 방지) */
export async function pointsBelongTo(tripId: string, pointIds: string[]) {
  const ids = pointIds.filter(Boolean);
  if (!ids.length) return true;
  if (!ids.every((id) => UUID_RE.test(id))) return false;
  const { rows } = await getPool().query<{ n: string }>(
    "SELECT count(*)::text AS n FROM triplan.map_points WHERE trip_id = $1 AND id = ANY($2::uuid[])",
    [tripId, ids]
  );
  return Number(rows[0]?.n) === new Set(ids).size;
}
