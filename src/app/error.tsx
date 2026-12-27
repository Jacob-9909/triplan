"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { useT } from "@/i18n/I18nProvider";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const t = useT();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <AlertTriangle size={30} aria-hidden />
      </div>
      <h1 className="mt-5 text-2xl font-extrabold tracking-tight">{t("화면을 불러오다 문제가 생겼어요")}</h1>
      <p className="mt-2 max-w-sm text-sm text-foreground/68">
        {t("잠시 뒤 다시 시도하거나 처음으로 돌아가 주세요.")}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={() => retry()} className="btn btn-primary px-5 py-2.5 text-sm">
          <RotateCcw size={15} aria-hidden />
          {t("다시 시도")}
        </button>
        <Link href="/" className="btn btn-ghost px-5 py-2.5 text-sm">
          {t("처음으로")}
        </Link>
      </div>
    </main>
  );
}
