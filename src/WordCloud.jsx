/* ══ 단어 구름 ══════════════════════════════════════════════════════
   강의 메모의 '질문' 페이지에서 쓴다. 청중이 보낸 답을 단어별로 세어
   많이 나온 말일수록 크게, 가운데에 놓는다.

   놓는 법: 큰 말부터 가운데에 두고, 나머지는 가운데에서 바깥으로 도는 나선을 따라가며
   다른 말과 겹치지 않는 첫 자리에 놓는다(가로로 조금 넓은 타원 나선 → 구름 모양).
   작은 말 일부는 세로로 세워 빈틈을 메운다. 다 놓은 뒤 칸 크기에 맞게 통째로 줄이거나 키운다.
   같은 답이면 어느 화면에서나 같은 모양이 나온다(무작위 없음). */
import React, { useEffect, useMemo, useRef, useState } from "react";

const PALETTE = ["#1B3350", "#3B82C4", "#A67C34", "#2E8B57", "#C2452D", "#6F55A3", "#2C6E8E", "#D14F7C"];
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', 'Noto Sans TC', 'PingFang TC', 'Noto Sans Khmer', 'Khmer Sangam MN', 'Noto Sans Thai', 'Thonburi', sans-serif";
const hash = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) | 0; return Math.abs(h); };

let measureCtx = null;
function measure(text, px, weight) {
  try {
    measureCtx ||= document.createElement("canvas").getContext("2d");
    measureCtx.font = `${weight} ${px}px ${FONT}`;
    return measureCtx.measureText(text).width;
  } catch { return text.length * px * 0.62; }
}

/* words: [{ label, count, variants? }] → 놓인 자리 [{…, x, y, w, h, px, vertical, color}] (가운데가 0,0) */
function layoutCloud(words) {
  const sorted = [...words].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 120);
  const max = sorted[0]?.count || 1, min = sorted[sorted.length - 1]?.count || 1;
  const placed = [], PAD = 6;
  const hits = (r) => placed.some((p) => r.x < p.x + p.w + PAD && r.x + r.w + PAD > p.x && r.y < p.y + p.h + PAD && r.y + r.h + PAD > p.y);
  sorted.forEach((w, i) => {
    /* 크기: 1명 ~ 가장 많은 수 사이를 제곱근으로 — 1명짜리도 읽을 수 있게 */
    const t = max === min ? 1 : (w.count - min) / (max - min);
    const px = Math.round(20 + 80 * Math.sqrt(t) + (max === min ? 10 : 0));
    const weight = px > 48 ? 800 : 700;
    const tw = measure(w.label, px, weight), th = px * 1.12;
    /* 작은 영어 낱말 일부만 세로로 세운다 — 한글·한자·태국어·크메르어는 눕히면 읽기 어려워 늘 가로로 */
    const vertical = i > 2 && px < 44 && hash(w.label) % 4 === 0 && /^[A-Za-z' -]{2,12}$/.test(w.label);
    const bw = vertical ? th : tw, bh = vertical ? tw : th;
    let pos = null;
    for (let s = 0; s < 6000 && !pos; s++) {
      const a = s * 0.21, r = 2.2 * a;
      const cx = r * Math.cos(a) * 1.55, cy = r * Math.sin(a);
      const rect = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
      if (!hits(rect)) pos = rect;
    }
    if (!pos) return;
    placed.push({ ...w, ...pos, px, weight, vertical, color: PALETTE[hash(w.label) % PALETTE.length] });
  });
  return placed;
}

export default function WordCloud({ words = [], big = false, showCounts = false, emptyText = "" }) {
  const boxRef = useRef(null);
  const [box, setBox] = useState({ w: 800, h: 400 });
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const read = () => setBox({ w: el.clientWidth || 800, h: el.clientHeight || 400 });
    read();
    if (typeof ResizeObserver === "undefined") { window.addEventListener("resize", read); return () => window.removeEventListener("resize", read); }
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const placed = useMemo(() => layoutCloud(words), [words]);
  const bounds = useMemo(() => {
    if (!placed.length) return null;
    const x0 = Math.min(...placed.map((p) => p.x)), y0 = Math.min(...placed.map((p) => p.y));
    const x1 = Math.max(...placed.map((p) => p.x + p.w)), y1 = Math.max(...placed.map((p) => p.y + p.h));
    return { x0, y0, w: x1 - x0, h: y1 - y0 };
  }, [placed]);
  /* 칸에 맞게 통째로 줄이거나 키운다(너무 커지지는 않게) */
  const pad = big ? 40 : 20;
  const scale = bounds ? Math.min((box.w - pad * 2) / bounds.w, (box.h - pad * 2) / bounds.h, big ? 2.2 : 1.5) : 1;

  return (
    <div ref={boxRef} style={{ position: "absolute", inset: 0, overflow: "hidden", fontFamily: FONT }}>
      {!placed.length ? (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#7A8896", fontSize: big ? 22 : 15, textAlign: "center", padding: 16 }}>{emptyText}</div>
      ) : (
        <div style={{ position: "absolute", left: "50%", top: "50%", width: bounds.w, height: bounds.h,
          transform: `translate(-50%, -50%) scale(${Math.max(0.2, scale)})`, transformOrigin: "50% 50%", transition: "transform .5s ease" }}>
          {placed.map((p) => (
            <span key={p.label} title={`${p.label} · ${p.count}${p.variants?.length > 1 ? `\n${p.variants.join(", ")}` : ""}`}
              style={{ position: "absolute", left: p.x - bounds.x0 + p.w / 2, top: p.y - bounds.y0 + p.h / 2,
                transform: `translate(-50%, -50%)${p.vertical ? " rotate(-90deg)" : ""}`,
                fontSize: p.px, fontWeight: p.weight, color: p.color, whiteSpace: "nowrap", lineHeight: 1,
                transition: "left .5s ease, top .5s ease, font-size .5s ease" }}>
              {p.label}
              {showCounts && <sup style={{ fontSize: Math.max(12, Math.round(p.px * 0.32)), fontWeight: 600, color: "#8A97A5", marginLeft: 3 }}>{p.count}</sup>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
