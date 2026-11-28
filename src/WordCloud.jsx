/* ══ 단어 구름 ══════════════════════════════════════════════════════
   강의 메모의 '질문' 페이지에서 쓴다. 청중이 보낸 답을 단어별로 세어
   많이 나온 말일수록 크게 보인다. 가장 큰 말이 가운데 오도록 늘어놓는다.
   (모양을 맞추려고 글자를 돌리거나 겹치지 않는다 — 여러 언어 글자가 섞여도 읽기 쉽게) */
import React, { useMemo } from "react";

const PALETTE = ["#1B3350", "#3B82C4", "#A67C34", "#2E8B57", "#C2452D", "#6F55A3", "#2C6E8E", "#D14F7C"];
const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) | 0; return Math.abs(h); };

/* words: [{ label, count, variants? }] */
export default function WordCloud({ words = [], big = false, showCounts = false, emptyText = "" }) {
  const laid = useMemo(() => {
    const sorted = [...words].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    const max = sorted[0]?.count || 1;
    const minPx = big ? 22 : 16, maxPx = big ? 120 : 72;
    /* 큰 말을 가운데로: 차례로 오른쪽·왼쪽에 번갈아 붙인다 */
    const row = [];
    sorted.forEach((w, i) => { (i % 2 ? row.unshift : row.push).call(row, w); });
    return row.map((w) => ({
      ...w,
      px: Math.round(minPx + (maxPx - minPx) * Math.sqrt(w.count / max)),
      color: PALETTE[hash(w.label) % PALETTE.length],
    }));
  }, [words, big]);

  if (!laid.length) return <div style={{ color: "#7A8896", fontSize: big ? 22 : 15, textAlign: "center", padding: "40px 16px" }}>{emptyText}</div>;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", alignContent: "center", gap: big ? "10px 28px" : "6px 18px", padding: big ? "20px 32px" : "12px 16px", lineHeight: 1.05 }}>
      {laid.map((w) => (
        <span key={w.label} title={`${w.label} · ${w.count}${w.variants?.length > 1 ? `\n${w.variants.join(", ")}` : ""}`}
          style={{ fontSize: w.px, fontWeight: w.px > 40 ? 800 : 700, color: w.color, whiteSpace: "nowrap", letterSpacing: w.px > 50 ? "-0.01em" : 0, transition: "font-size .4s ease" }}>
          {w.label}
          {showCounts && <sup style={{ fontSize: Math.max(11, Math.round(w.px * 0.3)), fontWeight: 600, color: "#8A97A5", marginLeft: 3 }}>{w.count}</sup>}
        </span>
      ))}
    </div>
  );
}
