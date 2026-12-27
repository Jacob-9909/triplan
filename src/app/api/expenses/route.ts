import { getPool, jsonError, type Row } from "@/lib/db";
import { activityDetail, invalidPointField, listChildren, pointsBelongTo, requireEditBody } from "@/lib/crud";
import { logActivity } from "@/lib/activity";

export async function GET(request: Request) {
  return listChildren(request, "expenses", "spent_at ASC NULLS LAST, created_at ASC", "가계부");
}

export async function POST(request: Request) {
  try {
    const b = await request.json();
    for (const key of ["category", "title", "amount_local", "currency_code", "exchange_rate_krw", "amount_krw"]) {
      if (b?.[key] === undefined) return jsonError(`${key} is required`, 400);
    }
    const bad = invalidPointField(b);
    if (bad) return jsonError(bad, 400);
    const amountLocal = Number(b.amount_local);
    const exchangeRate = Number(b.exchange_rate_krw);
    const amountKrw = Number(b.amount_krw);
    if (!Number.isFinite(amountLocal) || amountLocal <= 0) return jsonError("amount_local must be positive", 400);
    if (!Number.isFinite(exchangeRate) || exchangeRate < 0) return jsonError("invalid exchange_rate_krw", 400);
    if (!Number.isFinite(amountKrw) || amountKrw < 0) return jsonError("invalid amount_krw", 400);
    if (b.day_number != null && !(Number.isInteger(b.day_number) && b.day_number >= 1 && b.day_number <= 365)) {
      return jsonError("day_number must be 1-365", 400);
    }
    const denied = await requireEditBody(request, b.trip_id);
    if (denied) return denied;
    if (b.point_id && !(await pointsBelongTo(b.trip_id, [b.point_id]))) {
      return jsonError("point must belong to the trip", 400);
    }
    const { rows } = await getPool().query<Row>(
      `INSERT INTO triplan.expenses
         (trip_id, point_id, day_number, category, title, amount_local, currency_code, exchange_rate_krw, amount_krw, spent_at, paid_by, split_with)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        b.trip_id,
        b.point_id ?? null,
        b.day_number ?? null,
        b.category,
        b.title,
        amountLocal,
        b.currency_code,
        exchangeRate,
        Math.round(amountKrw),
        b.spent_at ?? null,
        b.paid_by ?? null,
        b.split_with ?? null,
      ]
    );
    await logActivity(request, b.trip_id, "expense.add", String(rows[0].title), activityDetail(rows[0]));
    return Response.json(rows[0]);
  } catch (err) {
    console.error("POST /api/expenses failed:", err);
    return jsonError("지출 저장에 실패했어요.");
  }
}
