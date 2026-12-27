"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BedDouble,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  ListChecks,
  Loader2,
  MapPin,
  SearchCheck,
  Sparkles,
  Upload,
} from "lucide-react";
import type { Trip } from "@/lib/types";
import { apiGet, apiPost, getTripToken } from "@/lib/api";
import {
  buildAiPrompt,
  buildTemplateJson,
  type ImportPlan,
  type ResolvedCoord,
  type TripExportJson,
} from "@/lib/tripImport";
import { fileName } from "./exportFiles";
import Sheet from "@/features/ui/Sheet";
import { toast } from "@/features/ui/Toast";
import { usePrefs } from "@/i18n/I18nProvider";

interface DryRunResponse {
  ok: boolean;
  errors: string[];
  warnings: string[];
  plan: ImportPlan | null;
  resolved: ResolvedCoord[];
  normalizedJson: TripExportJson | null;
}

interface SaveResponse {
  ok: boolean;
  trip_id: string;
  created: boolean;
  resolved_count: number;
  warnings: string[];
}

/**
 * JSON · AI로 새 여행을 만들거나 기존 여행 일정을 한꺼번에 수정하는 다이얼로그.
 * - 현재 JSON(또는 예시 템플릿)을 복사·다운로드하고 AI 프롬프트를 복사
 * - .json 파일 첨부/드래그앤드롭 또는 AI 답변 전체(코드 블록 포함) 붙여넣기
 * - 검사하기 → 누락 좌표 자동 검색(resolved) → 미리보기 → 반영
 */
export default function ImportDialog({
  open,
  onClose,
  trip = null,
}: {
  open: boolean;
  onClose: () => void;
  trip?: Trip | null;
}) {
  const { t } = usePrefs();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={trip ? t("JSON · AI로 전체 수정") : t("JSON · AI로 만들기")}
      wide
    >
      {open && <ImportForm trip={trip} onClose={onClose} />}
    </Sheet>
  );
}

function triggerDownload(obj: unknown, filename: string) {
  const blob = new Blob([`${JSON.stringify(obj, null, 2)}\n`], { type: "application/json; charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function computeMetaDiff(trip: Trip, plan: ImportPlan): { key: string; from: string; to: string }[] {
  const pairs: { key: string; from: string | null | undefined; to: string | null }[] = [
    { key: "제목", from: trip.title, to: plan.trip.title },
    { key: "대륙", from: trip.continent, to: plan.trip.continent },
    { key: "국가", from: trip.country, to: plan.trip.country },
    { key: "도시/지역", from: trip.region, to: plan.trip.region },
    { key: "가는 날", from: trip.start_date, to: plan.trip.start_date },
    { key: "오는 날", from: trip.end_date, to: plan.trip.end_date },
    { key: "현지 화폐", from: trip.base_currency, to: plan.trip.base_currency },
  ];
  return pairs
    .filter((p) => p.to !== null && p.to !== (p.from ?? ""))
    .map((p) => ({ key: p.key, from: p.from || "-", to: p.to! }));
}

function ImportForm({ trip, onClose }: { trip: Trip | null; onClose: () => void }) {
  const { t, locale } = usePrefs();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState("");
  const [attachedName, setAttachedName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loadingSource, setLoadingSource] = useState<"prompt" | "download" | "load" | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<DryRunResponse | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [applyMeta, setApplyMeta] = useState(true);

  const metaDiff = useMemo(
    () => (trip && check?.ok && check.plan ? computeMetaDiff(trip, check.plan) : []),
    [trip, check]
  );

  async function fetchCurrentJson(): Promise<TripExportJson> {
    if (!trip) return buildTemplateJson(locale);
    return apiGet<TripExportJson>(`/api/trips/${trip.id}/export`);
  }

  async function handleCopyPrompt() {
    setLoadingSource("prompt");
    try {
      const json = await fetchCurrentJson();
      const prompt = buildAiPrompt(JSON.stringify(json, null, 2), trip ? "edit" : "new", locale);
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      toast({ message: t("AI 프롬프트를 복사했어요. AI에 붙여 넣어 요청을 적어 보세요.") });
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : t("프롬프트를 복사하지 못했어요."),
        tone: "error",
      });
    } finally {
      setLoadingSource(null);
    }
  }

  async function handleDownloadJson() {
    setLoadingSource("download");
    try {
      const json = await fetchCurrentJson();
      triggerDownload(json, trip ? fileName(trip.title, "json") : "triplan-template.json");
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : t("JSON 파일을 내려받지 못했어요."),
        tone: "error",
      });
    } finally {
      setLoadingSource(null);
    }
  }

  async function handleLoadCurrent() {
    if (!trip) return;
    setLoadingSource("load");
    try {
      const json = await fetchCurrentJson();
      setText(JSON.stringify(json, null, 2));
      setAttachedName(null);
      setCheck(null);
      setSaveError(null);
      toast({ message: t("현재 일정을 불러왔어요.") });
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : t("현재 일정을 불러오지 못했어요."),
        tone: "error",
      });
    } finally {
      setLoadingSource(null);
    }
  }

  async function runCheck(rawInput: string) {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setCheck({ ok: false, errors: [t("JSON 파일이나 AI 답변을 넣어 주세요.")], warnings: [], plan: null, resolved: [], normalizedJson: null });
      return;
    }
    setChecking(true);
    setSaveError(null);
    try {
      const token = getTripToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["x-trip-token"] = token;
      const res = await fetch("/api/trips/import", {
        method: "POST",
        headers,
        body: JSON.stringify({
          data: trimmed,
          trip_id: trip?.id ?? null,
          dry_run: true,
          apply_trip_meta: applyMeta,
        }),
      });
      // 공유 링크 편집 토큰은 apiPost 와 동일한 쿠키/헤더 대신 response 그대로 파싱해야 errors 배열을 읽을 수 있다
      const data = (await res.json().catch(() => null)) as (Partial<DryRunResponse> & { error?: string }) | null;
      if (!data) {
        setCheck({ ok: false, errors: [t("검사에 실패했어요. 다시 시도해 주세요.")], warnings: [], plan: null, resolved: [], normalizedJson: null });
      } else if (typeof data.ok === "boolean") {
        const parsed = data as DryRunResponse;
        setCheck(parsed);
        if (trip && parsed.ok && parsed.plan) {
          setApplyMeta(computeMetaDiff(trip, parsed.plan).length > 0);
        }
      } else {
        setCheck({
          ok: false,
          errors: [data.error ?? t("검사에 실패했어요. 다시 시도해 주세요.")],
          warnings: [],
          plan: null,
          resolved: [],
          normalizedJson: null,
        });
      }
    } catch (err) {
      setCheck({
        ok: false,
        errors: [err instanceof Error ? err.message : t("검사에 실패했어요. 다시 시도해 주세요.")],
        warnings: [],
        plan: null,
        resolved: [],
        normalizedJson: null,
      });
    } finally {
      setChecking(false);
    }
  }

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    const content = await file.text();
    setAttachedName(file.name);
    setText(content);
    setCheck(null);
    setSaveError(null);
    await runCheck(content);
  }

  async function handleSave() {
    if (!check?.ok || !check.normalizedJson || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await apiPost<SaveResponse>("/api/trips/import", {
        data: check.normalizedJson,
        trip_id: trip?.id ?? null,
        dry_run: false,
        apply_trip_meta: metaDiff.length > 0 ? applyMeta : false,
      });
      if (trip) {
        toast({ message: t("일정을 반영했어요.") });
        onClose();
        window.location.reload();
      } else {
        router.push(`/trips/${res.trip_id}`);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("일정을 저장하지 못했어요."));
      setSaving(false);
    }
  }

  const totalStops = check?.plan?.days.reduce((sum, d) => sum + d.places.length, 0) ?? 0;

  return (
    <div className="space-y-5">
      {/* 1단계: 현재 일정/예시 서식과 AI 프롬프트 받기 */}
      <section className="rounded-2xl border border-border-subtle bg-surface-muted/70 p-4">
        <div className="flex items-start gap-2.5">
          <Sparkles size={18} className="mt-0.5 shrink-0 text-primary-strong" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-bold">
              {trip ? t("1. 현재 일정과 AI 수정 프롬프트 받기") : t("1. 예시 서식과 AI 작성 프롬프트 받기")}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-foreground/70">
              {t("프롬프트를 복사해 AI에게 수정을 부탁한 뒤, 돌아온 답장 전체나 .json 파일을 아래에 넣어 주세요. 좌표가 비어 있는 곳은 자동으로 찾아요.")}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            disabled={loadingSource !== null}
            className="btn btn-primary px-4 py-2 text-xs disabled:opacity-60"
          >
            {loadingSource === "prompt" ? (
              <Loader2 size={14} className="animate-spin" aria-hidden />
            ) : copiedPrompt ? (
              <Check size={14} aria-hidden />
            ) : (
              <Copy size={14} aria-hidden />
            )}
            {copiedPrompt ? t("복사됨") : trip ? t("AI 수정 프롬프트 복사") : t("AI 작성 프롬프트 복사")}
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadJson()}
            disabled={loadingSource !== null}
            className="btn btn-ghost px-3.5 py-2 text-xs disabled:opacity-60"
          >
            {loadingSource === "download" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Download size={14} aria-hidden />}
            {trip ? t("현재 JSON 파일 받기") : t("예시 JSON 파일 받기")}
          </button>
          {trip && (
            <button
              type="button"
              onClick={() => void handleLoadCurrent()}
              disabled={loadingSource !== null}
              className="btn btn-ghost px-3.5 py-2 text-xs disabled:opacity-60"
            >
              {loadingSource === "load" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileJson size={14} aria-hidden />}
              {t("현재 JSON 불러오기")}
            </button>
          )}
        </div>
      </section>

      {/* 2단계: 파일 첨부 / 붙여넣기 */}
      <section className="space-y-3">
        <p className="text-sm font-bold">{t("2. 수정된 .json 파일 첨부 또는 AI 답장 붙여넣기")}</p>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3 transition ${
            dragging ? "border-primary bg-primary-soft/60" : "border-border-subtle bg-surface"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <Upload size={16} className="shrink-0 text-foreground/65" aria-hidden />
            <span className="truncate text-foreground/75">
              {attachedName ? t("첨부된 파일: {name}", { name: attachedName }) : t(".json 파일을 끌어놓거나 직접 골라 주세요")}
            </span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json,text/plain"
            className="sr-only"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-ghost shrink-0 px-3.5 py-1.5 text-xs"
          >
            {t("파일 고르기")}
          </button>
        </div>

        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCheck(null);
            setSaveError(null);
          }}
          rows={9}
          spellCheck={false}
          placeholder={t("여기에 JSON 또는 ```json 코드 블록이 포함된 AI 답변 전체를 붙여 넣으세요.")}
          className="input min-h-48 resize-y font-mono text-xs leading-relaxed"
        />

        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-foreground/60">
            {t("앞뒤 설명이 붙어 있어도 코드 블록 안의 JSON을 자동으로 꺼내 검사해요.")}
          </p>
          <button
            type="button"
            onClick={() => void runCheck(text)}
            disabled={checking || !text.trim()}
            className="btn btn-ghost shrink-0 px-4 py-2 text-xs disabled:opacity-50"
          >
            {checking ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <SearchCheck size={14} aria-hidden />}
            {checking ? t("검사·위치 확인 중…") : t("검사하기")}
          </button>
        </div>
      </section>

      {/* 검사 오류 */}
      {check && !check.ok && check.errors.length > 0 && (
        <div role="alert" className="rounded-2xl bg-accent-soft p-4 text-sm text-accent">
          <p className="flex items-center gap-1.5 font-bold">
            <AlertTriangle size={15} aria-hidden /> {t("문제가 있어 반영할 수 없어요")}
          </p>
          <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-relaxed">
            {check.errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 미리보기 */}
      {check?.ok && check.plan && (
        <section className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-sm font-bold text-mint">
              <CheckCircle2 size={16} aria-hidden /> {t("검사 통과 · 반영할 수 있어요")}
            </p>
            <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
              <span className="rounded-full bg-surface-muted px-2.5 py-1">{t("{n}일", { n: check.plan.days.length })}</span>
              <span className="rounded-full bg-surface-muted px-2.5 py-1">{t("장소 {n}곳", { n: totalStops })}</span>
              {check.plan.stays.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-1">
                  <BedDouble size={12} aria-hidden /> {t("숙소 {n}", { n: check.plan.stays.length })}
                </span>
              )}
              {check.plan.bin.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-1">
                  <Bookmark size={12} aria-hidden /> {t("후보함 {n}", { n: check.plan.bin.length })}
                </span>
              )}
              {check.plan.checklist.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-1">
                  <ListChecks size={12} aria-hidden /> {t("준비물 {n}", { n: check.plan.checklist.length })}
                </span>
              )}
            </div>
          </div>

          {check.resolved.length > 0 && (
            <div className="rounded-xl bg-teal-soft px-3.5 py-3 text-xs text-mint">
              <p className="flex items-center gap-1.5 font-bold">
                <MapPin size={13} aria-hidden />
                {t("좌표가 없던 {n}곳의 위치를 자동으로 찾았어요", { n: check.resolved.length })}
              </p>
              <ul className="mt-1.5 space-y-1 text-foreground/80">
                {check.resolved.slice(0, 8).map((r, i) => (
                  <li key={`${r.name}-${i}`} className="truncate">
                    <span className="font-semibold">{r.name}</span> → {r.label} ({r.lat.toFixed(4)}, {r.lng.toFixed(4)})
                  </li>
                ))}
                {check.resolved.length > 8 && (
                  <li className="text-foreground/65">{t("외 {n}곳", { n: check.resolved.length - 8 })}</li>
                )}
              </ul>
            </div>
          )}

          {check.warnings.length > 0 && (
            <div className="rounded-xl bg-sand-soft px-3.5 py-3 text-xs text-sand-strong">
              <p className="font-bold">{t("참고할 사항")}</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 leading-relaxed">
                {check.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {check.plan.days.map((d) => (
              <div key={d.day} className="rounded-xl border border-border-subtle bg-surface-muted/40 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 font-bold text-primary-strong">
                    Day {d.day}
                  </span>
                  {d.area && <span className="font-semibold text-foreground/80">{d.area}</span>}
                  <span className="text-foreground/60">{t("{n}곳", { n: d.places.length })}</span>
                </div>
                {d.places.length > 0 && (
                  <p className="mt-1.5 text-xs leading-relaxed text-foreground/75">
                    {d.places.map((p) => (p.start_time ? `${p.start_time} ${p.name}` : p.name)).join(" → ")}
                  </p>
                )}
              </div>
            ))}
          </div>

          {trip && metaDiff.length > 0 && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border-subtle bg-surface-muted/50 px-3.5 py-3 text-xs">
              <input
                type="checkbox"
                checked={applyMeta}
                onChange={(e) => setApplyMeta(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
              />
              <span>
                <span className="block font-bold text-foreground">{t("여행 기본 정보(제목·날짜·지역·통화)도 함께 바꾸기")}</span>
                <span className="mt-1 block text-foreground/70">
                  {metaDiff.map((m) => `${t(m.key)}: ${m.from} → ${m.to}`).join(" · ")}
                </span>
              </span>
            </label>
          )}

          {trip && (
            <p className="rounded-xl bg-accent-soft/60 px-3.5 py-2.5 text-xs leading-relaxed text-foreground/80">
              {t("기존 장소·이동 구간·사진·댓글을 새 일정으로 바꿔요. 가계부·예약·일기(날씨/기분/메모)·기존 준비물 체크 상태는 그대로 남아요.")}
            </p>
          )}

          {saveError && (
            <p role="alert" className="rounded-xl bg-accent-soft px-3.5 py-2.5 text-xs text-accent">
              {saveError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost px-4 py-2.5 text-sm">
              {t("취소")}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="btn btn-primary px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <CheckCircle2 size={16} aria-hidden />}
              {trip ? t("이 일정으로 바꾸기") : t("새 여행 만들기")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
