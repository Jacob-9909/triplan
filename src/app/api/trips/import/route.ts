import { getPool, jsonError, UUID_RE, type Row } from "@/lib/db";
import { canUseExternalApis, newToken, ownerOf, requireActor, requireTrip } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { getT } from "@/i18n/server";
import { hasMissingCoords, resolveMissingCoords } from "@/lib/geocode";
import { dateSpanDays, parseImport, planToJson, type StayRef } from "@/lib/tripImport";

/**
 * 여행 일정 JSON 가져오기 (새 여행 생성 또는 기존 여행 전체 교체).
 * body: { data, trip_id?, dry_run?, apply_trip_meta? }
 * - dry_run: 저장하지 않고 검사 결과, 자동 보완된 좌표(resolved), 정규화된 JSON(normalizedJson)만 돌려준다.
 * - 기존 여행 교체 시 장소·이동구간·구역·숙소 연결을 교체하고, 가계부·예약·일기(날씨/기분/메모)·기존 준비물 체크 상태는 보존한다.
 */
export async function POST(request: Request) {
  const t = await getT();
  const body = (await request.json().catch(() => null)) as {
    data?: unknown;
    trip_id?: unknown;
    dry_run?: unknown;
    apply_trip_meta?: unknown;
  } | null;

  if (!body || !("data" in body)) {
    return jsonError(t("가져올 JSON 데이터가 없어요."), 400);
  }

  const tripId = typeof body.trip_id === "string" && body.trip_id.trim() ? body.trip_id.trim() : null;
  const dryRun = Boolean(body.dry_run);
  const applyMeta = Boolean(body.apply_trip_meta);

  let actor: Awaited<ReturnType<typeof requireActor>> | null = null;
  if (tripId) {
    if (!UUID_RE.test(tripId)) return jsonError("invalid trip_id", 400);
    const access = await requireTrip(request, tripId, "edit");
    if (access instanceof Response) return access;
  } else {
    actor = await requireActor();
    if (actor instanceof Response) return actor;
  }

  const parsed = parseImport(body.data, t, { allowMissingCoords: true });
  if (!parsed.ok || !parsed.plan) {
    return Response.json(
      { ok: false, errors: parsed.errors, warnings: parsed.warnings, plan: null, resolved: [], normalizedJson: null },
      { status: 400 }
    );
  }

  const plan = parsed.plan;
  const errors = [...parsed.errors];
  const warnings = [...parsed.warnings];

  if (!tripId && !plan.trip.title) {
    errors.push(t("새 여행을 만들 때는 trip.title(여행 이름)이 필요해요."));
    return Response.json({ ok: false, errors, warnings, plan, resolved: [], normalizedJson: null }, { status: 400 });
  }

  let existing: {
    title: string;
    continent: string | null;
    country: string | null;
    region: string | null;
    start_date: string | null;
    end_date: string | null;
    base_currency: string;
  } | null = null;

  if (tripId) {
    const { rows } = await getPool().query<{
      title: string;
      continent: string | null;
      country: string | null;
      region: string | null;
      start_date: string | null;
      end_date: string | null;
      base_currency: string;
    }>(
      "SELECT title, continent, country, region, start_date, end_date, base_currency FROM triplan.trips WHERE id = $1",
      [tripId]
    );
    if (!rows[0]) return jsonError("not found", 404);
    existing = rows[0];
  }

  // 좌표가 비어 있는 곳은 지도 검색(Kakao/Photon)으로 채운다
  let resolved: Awaited<ReturnType<typeof resolveMissingCoords>>["resolved"] = [];
  if (hasMissingCoords(plan)) {
    if (!(await canUseExternalApis(request))) {
      return jsonError(t("좌표를 자동으로 찾으려면 로그인하거나 편집 링크가 필요해요."), 403);
    }
    const hintCountry = (applyMeta && plan.trip.country) || existing?.country || plan.trip.country;
    const hintRegion = (applyMeta && plan.trip.region) || existing?.region || plan.trip.region;
    const geo = await resolveMissingCoords(plan, { country: hintCountry, region: hintRegion }, t);
    resolved = geo.resolved;
    warnings.push(...geo.warnings);
    errors.push(...geo.errors);
    if (errors.length > 0) {
      return Response.json({ ok: false, errors, warnings, plan, resolved, normalizedJson: null }, { status: 400 });
    }
  }

  // 실제 적용될 여행 기간과 Day 번호가 맞는지 확인
  const effectiveStart = existing
    ? applyMeta
      ? (plan.trip.start_date ?? existing.start_date)
      : existing.start_date
    : plan.trip.start_date;
  const effectiveEnd = existing
    ? applyMeta
      ? (plan.trip.end_date ?? existing.end_date)
      : existing.end_date
    : plan.trip.end_date;

  if (effectiveStart && effectiveEnd) {
    if (effectiveEnd < effectiveStart) {
      errors.push(t("종료일이 시작일보다 빠를 수 없어요."));
    } else {
      const span = dateSpanDays(effectiveStart, effectiveEnd);
      const maxDay = Math.max(0, ...plan.days.map((d) => d.day));
      if (maxDay > span) {
        errors.push(t("Day {day}이(가) 여행 기간({span}일)을 넘어요.", { day: maxDay, span }));
      }
    }
  }

  if (errors.length > 0) {
    return Response.json({ ok: false, errors, warnings, plan, resolved, normalizedJson: null }, { status: 400 });
  }

  const normalizedJson = planToJson(plan);
  if (dryRun) {
    return Response.json({ ok: true, errors: [], warnings, plan, resolved, normalizedJson });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    let targetTripId = tripId;
    let finalTitle = plan.trip.title ?? existing?.title ?? "";

    if (tripId) {
      const { rows: locked } = await client.query<Row>("SELECT id, title FROM triplan.trips WHERE id = $1 FOR UPDATE", [tripId]);
      if (!locked[0]) {
        await client.query("ROLLBACK");
        return jsonError("not found", 404);
      }
      finalTitle = String(locked[0].title);

      if (applyMeta) {
        const sets: string[] = [];
        const vals: unknown[] = [];
        const fields: [string, string | null][] = [
          ["title", plan.trip.title],
          ["continent", plan.trip.continent],
          ["country", plan.trip.country],
          ["region", plan.trip.region],
          ["start_date", plan.trip.start_date],
          ["end_date", plan.trip.end_date],
          ["base_currency", plan.trip.base_currency],
        ];
        for (const [col, val] of fields) {
          if (val !== null) {
            sets.push(`${col} = $${sets.length + 1}`);
            vals.push(val);
            if (col === "title") finalTitle = val;
          }
        }
        if (sets.length > 0) {
          vals.push(tripId);
          await client.query(`UPDATE triplan.trips SET ${sets.join(", ")} WHERE id = $${vals.length}`, vals);
        }
      }

      // 장소만 비운다 (route_legs/route_options/point_photos 등은 FK CASCADE; 가계부/예약/일기 본문은 보존)
      await client.query("DELETE FROM triplan.map_points WHERE trip_id = $1", [tripId]);
      await client.query("UPDATE triplan.trip_days SET area = NULL, stay_point_id = NULL, updated_at = now() WHERE trip_id = $1", [tripId]);
    } else {
      const { rows: created } = await client.query<{ id: string }>(
        `INSERT INTO triplan.trips
           (title, continent, country, region, start_date, end_date, base_currency, edit_token, view_token, owner_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [
          plan.trip.title,
          plan.trip.continent,
          plan.trip.country,
          plan.trip.region,
          plan.trip.start_date,
          plan.trip.end_date,
          plan.trip.base_currency ?? "KRW",
          newToken(),
          newToken(),
          actor && !(actor instanceof Response) ? ownerOf(actor) : null,
        ]
      );
      targetTripId = created[0].id;
    }

    // 1. 공용 숙소(stays[])
    const stayIds: string[] = [];
    for (let i = 0; i < plan.stays.length; i++) {
      const s = plan.stays[i];
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO triplan.map_points
           (trip_id, name, category, memo, lat, lng, day_number, visit_order, link_url, opening_hours, color)
         VALUES ($1,$2,'stay',$3,$4,$5,NULL,$6,$7,$8,$9) RETURNING id`,
        [targetTripId, s.name, s.memo, s.lat, s.lng, i, s.link_url, s.opening_hours, s.color]
      );
      stayIds.push(rows[0].id);
    }

    // 2. Day별 장소
    const dayPointIds = new Map<number, string[]>();
    for (const d of plan.days) {
      const ids: string[] = [];
      for (let i = 0; i < d.places.length; i++) {
        const p = d.places[i];
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO triplan.map_points
             (trip_id, name, category, memo, lat, lng, day_number, visit_order, link_url, start_time, stay_min, opening_hours, color)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [
            targetTripId,
            p.name,
            p.category,
            p.memo,
            p.lat,
            p.lng,
            d.day,
            i,
            p.link_url,
            p.start_time,
            p.stay_min,
            p.opening_hours,
            p.color,
          ]
        );
        ids.push(rows[0].id);
      }
      dayPointIds.set(d.day, ids);
    }

    // 3. 이동 구간
    for (const d of plan.days) {
      const ids = dayPointIds.get(d.day) ?? [];
      for (const leg of d.legs) {
        const fromId = ids[leg.from];
        const toId = ids[leg.to];
        if (!fromId || !toId) continue;
        await client.query(
          `INSERT INTO triplan.route_legs
             (trip_id, from_point_id, to_point_id, method, duration_min, distance_km, cost, method_chosen, duration_manual)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            targetTripId,
            fromId,
            toId,
            leg.method,
            leg.duration_min,
            leg.distance_km,
            leg.cost,
            leg.method_chosen,
            leg.duration_manual,
          ]
        );
      }
    }

    // 4. 후보함(bin[])
    for (let i = 0; i < plan.bin.length; i++) {
      const p = plan.bin[i];
      await client.query(
        `INSERT INTO triplan.map_points
           (trip_id, name, category, memo, lat, lng, day_number, visit_order, link_url, start_time, stay_min, opening_hours, color)
         VALUES ($1,$2,$3,$4,$5,$6,NULL,$7,$8,$9,$10,$11,$12)`,
        [
          targetTripId,
          p.name,
          p.category,
          p.memo,
          p.lat,
          p.lng,
          plan.stays.length + i,
          p.link_url,
          p.start_time,
          p.stay_min,
          p.opening_hours,
          p.color,
        ]
      );
    }

    // 5. Day 구역 & 숙소 연결 (일기·날씨·기분 유지)
    const resolveStayId = (ref: StayRef | null): string | null => {
      if (!ref) return null;
      if (ref.scope === "stay") return stayIds[ref.index] ?? null;
      return dayPointIds.get(ref.day)?.[ref.index] ?? null;
    };

    for (const d of plan.days) {
      const stayPointId = resolveStayId(d.stay);
      if (d.area || stayPointId) {
        await client.query(
          `INSERT INTO triplan.trip_days (trip_id, day_number, area, stay_point_id)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (trip_id, day_number)
           DO UPDATE SET area = EXCLUDED.area, stay_point_id = EXCLUDED.stay_point_id, updated_at = now()`,
          [targetTripId, d.day, d.area, stayPointId]
        );
      }
    }

    // 6. 준비물(기존 항목과 중복되지 않는 것만 추가, 기존 체크 상태 보존)
    if (plan.checklist.length > 0) {
      const { rows: existingChecklist } = await client.query<{ label: string; sort_order: number }>(
        "SELECT label, sort_order FROM triplan.checklist_items WHERE trip_id = $1",
        [targetTripId]
      );
      const seenLabels = new Set(existingChecklist.map((r) => r.label.trim().toLowerCase()));
      let nextOrder = existingChecklist.reduce((max, r) => Math.max(max, r.sort_order), -1) + 1;

      for (const item of plan.checklist) {
        const key = item.label.trim().toLowerCase();
        if (seenLabels.has(key)) continue;
        seenLabels.add(key);
        await client.query(
          `INSERT INTO triplan.checklist_items (trip_id, label, category, is_checked, sort_order)
           VALUES ($1,$2,$3,false,$4)`,
          [targetTripId, item.label, item.category, nextOrder++]
        );
      }
    }

    await client.query("COMMIT");

    if (tripId && targetTripId) {
      await logActivity(request, targetTripId, "trip.edit", finalTitle, { fields: ["json_import"] });
    }

    return Response.json({
      ok: true,
      trip_id: targetTripId,
      created: !tripId,
      resolved_count: resolved.length,
      warnings,
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => null);
    console.error("POST /api/trips/import failed:", err);
    return jsonError(t("일정을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."));
  } finally {
    client.release();
  }
}
