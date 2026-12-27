import { getPool, jsonError, UUID_RE } from "@/lib/db";
import { requireTrip } from "@/lib/auth";
import { buildExportJson, type ImportCategory, type ImportMethod } from "@/lib/tripImport";
import { fileName } from "@/features/trip/exportFiles";

type Ctx = { params: Promise<{ id: string }> };

/**
 * 여행 일정 전체 JSON 내보내기 (AI에게 수정 맡기기 / 백업용).
 * 보기 권한 이상이면 호출 가능. ?download=1 이면 파일로 내려받는다.
 */
export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError("invalid id", 400);
  const access = await requireTrip(request, id, "view");
  if (access instanceof Response) return access;

  try {
    const pool = getPool();
    const [tripRes, pointsRes, legsRes, daysRes, checklistRes] = await Promise.all([
      pool.query<{
        title: string;
        continent: string | null;
        country: string | null;
        region: string | null;
        start_date: string | null;
        end_date: string | null;
        base_currency: string | null;
      }>(
        "SELECT title, continent, country, region, start_date, end_date, base_currency FROM triplan.trips WHERE id = $1",
        [id]
      ),
      pool.query<{
        id: string;
        name: string;
        category: ImportCategory;
        lat: number;
        lng: number;
        day_number: number | null;
        visit_order: number | null;
        start_time: string | null;
        stay_min: number | null;
        memo: string | null;
        link_url: string | null;
        opening_hours: string | null;
        color: string | null;
        created_at: string;
      }>(
        `SELECT id, name, category, lat, lng, day_number, visit_order, start_time, stay_min, memo, link_url, opening_hours, color, created_at
           FROM triplan.map_points WHERE trip_id = $1
          ORDER BY day_number ASC NULLS LAST, visit_order ASC NULLS LAST, created_at ASC`,
        [id]
      ),
      pool.query<{
        from_point_id: string;
        to_point_id: string;
        method: ImportMethod;
        duration_min: number | null;
        distance_km: number | null;
        cost: number | null;
        method_chosen: boolean;
        duration_manual: boolean;
      }>(
        `SELECT from_point_id, to_point_id, method, duration_min, distance_km, cost, method_chosen, duration_manual
           FROM triplan.route_legs WHERE trip_id = $1`,
        [id]
      ),
      pool.query<{
        day_number: number;
        area: string | null;
        stay_point_id: string | null;
      }>(
        "SELECT day_number, area, stay_point_id FROM triplan.trip_days WHERE trip_id = $1 ORDER BY day_number ASC",
        [id]
      ),
      pool.query<{
        label: string;
        category: string;
      }>(
        "SELECT label, category FROM triplan.checklist_items WHERE trip_id = $1 ORDER BY sort_order ASC, label ASC",
        [id]
      ),
    ]);

    const trip = tripRes.rows[0];
    if (!trip) return jsonError("not found", 404);

    const payload = buildExportJson({
      trip,
      points: pointsRes.rows,
      legs: legsRes.rows,
      days: daysRes.rows,
      checklist: checklistRes.rows,
    });

    const download = new URL(request.url).searchParams.get("download") === "1";
    if (download) {
      const encoded = encodeURIComponent(fileName(trip.title, "json"));
      return new Response(`${JSON.stringify(payload, null, 2)}\n`, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="triplan.json"; filename*=UTF-8''${encoded}`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    return Response.json(payload, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("GET /api/trips/[id]/export failed:", err);
    return jsonError("일정을 내보내지 못했어요.");
  }
}
