"use client";

import { useMemo, useState } from "react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { CalendarDays, Loader2, MapPin, Save, X } from "lucide-react";
import type { Trip } from "@/lib/types";
import type { DestinationSelection } from "@/data/world";
import DestinationSelector from "@/features/destination/DestinationSelector";
import Sheet from "@/features/ui/Sheet";
import { toast } from "@/features/ui/Toast";
import { HOME_CURRENCIES } from "@/i18n/translate";
import { useT } from "@/i18n/I18nProvider";

/**
 * 여행 기본 정보(제목·목적지·날짜·현지 통화) 수정 다이얼로그.
 */
export default function EditTripDialog({
  trip,
  open,
  onClose,
  onSave,
}: {
  trip: Trip;
  open: boolean;
  onClose: () => void;
  onSave: (patch: Partial<Trip>) => Promise<void>;
}) {
  const t = useT();
  return (
    <Sheet open={open} onClose={onClose} title={t("여행 정보 수정")} wide>
      {open && <EditTripForm trip={trip} onClose={onClose} onSave={onSave} />}
    </Sheet>
  );
}

function diffNights(start: string, end: string): number | null {
  if (!start || !end) return null;
  const s = parseISO(start);
  const e = parseISO(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  return differenceInCalendarDays(e, s);
}

function EditTripForm({
  trip,
  onClose,
  onSave,
}: {
  trip: Trip;
  onClose: () => void;
  onSave: (patch: Partial<Trip>) => Promise<void>;
}) {
  const t = useT();
  const [title, setTitle] = useState(trip.title);
  const [continent, setContinent] = useState(trip.continent ?? "");
  const [country, setCountry] = useState(trip.country ?? "");
  const [region, setRegion] = useState(trip.region ?? "");
  const [startDate, setStartDate] = useState(trip.start_date ?? "");
  const [endDate, setEndDate] = useState(trip.end_date ?? "");
  const [currency, setCurrency] = useState(trip.base_currency || "KRW");
  const [pickingDest, setPickingDest] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nights = useMemo(() => diffNights(startDate, endDate), [startDate, endDate]);
  const invalidRange = nights !== null && nights < 0;
  const currencyOptions = useMemo(() => {
    const list: string[] = [...HOME_CURRENCIES];
    if (trip.base_currency && !list.includes(trip.base_currency)) {
      list.unshift(trip.base_currency);
    }
    if (currency && !list.includes(currency)) {
      list.unshift(currency);
    }
    return list;
  }, [trip.base_currency, currency]);

  function handlePickDestination(sel: DestinationSelection) {
    setContinent(sel.continent.name);
    setCountry(sel.country.name);
    setRegion(sel.city.name);
    setCurrency(sel.country.currency);
    setPickingDest(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) return setError(t("여행 제목을 입력해 주세요."));
    if (invalidRange) return setError(t("종료일이 시작일보다 빠를 수 없어요."));
    if ((startDate && !endDate) || (!startDate && endDate)) {
      return setError(t("시작일과 종료일을 모두 입력하거나 모두 비워 주세요."));
    }

    const patch: Partial<Trip> = {
      title: trimmedTitle,
      continent: continent.trim() || null,
      country: country.trim() || null,
      region: region.trim() || null,
      start_date: startDate || null,
      end_date: endDate || null,
      base_currency: currency.trim().toUpperCase() || "KRW",
    };

    setSaving(true);
    try {
      await onSave(patch);
      toast({ message: t("여행 정보를 저장했어요.") });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("여행 정보를 저장하지 못했어요."));
      setSaving(false);
    }
  }

  const summary = [continent, country, region].filter(Boolean).map((s) => t(s)).join(" · ");

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <label htmlFor="edit-trip-title" className="field-label">
            {t("여행 이름")}
          </label>
          <input
            id="edit-trip-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("예: 도쿄 맛집 투어")}
            className="input"
          />
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface-muted/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-foreground/65">{t("목적지")}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
                <MapPin size={14} className="shrink-0 text-primary-strong" aria-hidden />
                {summary || t("지정되지 않음")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickingDest((v) => !v)}
              className="btn btn-ghost px-3.5 py-2 text-xs"
            >
              {pickingDest ? (
                <>
                  <X size={14} aria-hidden /> {t("선택 닫기")}
                </>
              ) : (
                t("목록에서 고르기")
              )}
            </button>
          </div>

          {pickingDest && (
            <div className="mt-4 border-t border-border-subtle pt-4">
              <DestinationSelector onComplete={handlePickDestination} />
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-trip-country" className="field-label">
                {t("국가")}
              </label>
              <input
                id="edit-trip-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder={t("예: 일본")}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="edit-trip-region" className="field-label">
                {t("도시/지역")}
              </label>
              <input
                id="edit-trip-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder={t("예: 도쿄")}
                className="input"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="edit-trip-start" className="field-label">
              {t("가는 날")}
            </label>
            <input
              id="edit-trip-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="edit-trip-end" className="field-label">
              {t("오는 날")}
            </label>
            <input
              id="edit-trip-end"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="input"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {nights !== null && !invalidRange ? (
            <p className="flex items-center gap-1.5 font-medium text-primary-strong">
              <CalendarDays size={14} aria-hidden />
              {nights === 0 ? t("당일치기 여행이에요") : t("{nights}박 {days}일 여행이에요", { nights, days: nights + 1 })}
            </p>
          ) : (
            <p className="text-foreground/65">{t("날짜는 나중에 정해도 돼요.")}</p>
          )}
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate("");
                setEndDate("");
              }}
              className="text-xs font-semibold text-foreground/65 underline-offset-4 hover:text-foreground hover:underline"
            >
              {t("날짜 비우기")}
            </button>
          )}
        </div>

        <div>
          <label htmlFor="edit-trip-currency" className="field-label">
            {t("현지 화폐")}
          </label>
          <select
            id="edit-trip-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="input font-mono"
          >
            {currencyOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {(error || invalidRange) && (
          <p role="alert" className="rounded-xl bg-accent-soft px-4 py-2.5 text-sm text-accent">
            {error ?? t("종료일이 시작일보다 빠를 수 없어요.")}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-ghost px-4 py-2.5 text-sm">
            {t("취소")}
          </button>
          <button type="submit" disabled={saving || invalidRange} className="btn btn-primary px-5 py-2.5 text-sm disabled:opacity-60">
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Save size={16} aria-hidden />}
            {t("저장하기")}
          </button>
        </div>
      </div>
    </form>
  );
}
