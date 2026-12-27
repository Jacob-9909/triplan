"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="ko" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          textAlign: "center",
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "light-dark(#fbf7f1, #0f1726)",
          color: "light-dark(#14233b, #ece6dc)",
        }}
      >
        <title>Triplan</title>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 800, margin: 0 }}>문제가 생겼어요</h1>
        <p style={{ marginTop: "0.75rem", maxWidth: "24rem", fontSize: "0.9375rem", opacity: 0.72 }}>
          화면을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            marginTop: "1.5rem",
            minHeight: "2.5rem",
            padding: "0 1.25rem",
            borderRadius: "9999px",
            border: "none",
            background: "#cc4126",
            color: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          다시 시도
        </button>
      </body>
    </html>
  );
}
