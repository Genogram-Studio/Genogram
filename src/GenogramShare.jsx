/* 가계도 실시간 공유의 화면 — 상담자 쪽(useGenogramShare, SharePanel)과 상대방 쪽(GenogramViewer).
   가계도를 그리는 부품과 언어 함수는 App.jsx에서 받아 쓴다. 이 파일은 서버 주소를 모른다(기본판에는 api가 오지 않는다). */
import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { publicGenogram, sealShare, openShare, newShareKey, shareLink } from "./liveShareDoc.js";

const C = { ink: "#16202A", mute: "#5b6b7b", rule: "#d5dde6", pine: "#22395A", soft: "#EEF3FA", red: "#B3412E", live: "#2E9D5B" };
const OPT_KEY = "gs:gshare";
const readOpts = () => { try { return { names: false, boxes: true, ...JSON.parse(localStorage.getItem(OPT_KEY) || "{}") }; } catch { return { names: false, boxes: true }; } };
const PUSH_GAP = 700, BEAT = 10 * 60 * 1000;

/* scope: 지금 열려 있는 가계도의 번호. 다른 가계도를 열면 값이 바뀌고, 공유는 그 자리에서 끝난다
   — 다른 내담자의 가계도가 같은 링크로 나가는 일이 없게. 새로고침해도 끝난다(방 정보를 기기에 남기지 않는다). */
export function useGenogramShare({ api, doc, vis, detail, lang, scope, onEnded }) {
  const [room, setRoom] = useState(null);             // { room, token, key, scope }
  const [opts, setOptsState] = useState(readOpts);
  const [status, setStatus] = useState("idle");       // idle | sent | net | big
  const [starting, setStarting] = useState(false);
  const active = room && room.scope === scope ? room : null;
  const now = useRef({}); now.current = { active, scope, doc, vis, opts, detail, lang, onEnded };
  const st = useRef({ busy: false, again: false, last: "", at: 0, timer: null });
  const setOpts = (patch) => setOptsState((o) => { const n = { ...o, ...patch }; try { localStorage.setItem(OPT_KEY, JSON.stringify(n)); } catch {} return n; });

  const push = useCallback(async () => {
    const s = st.current; s.timer = null;
    if (s.busy) { s.again = true; return; }
    const { active: a, doc: d, vis: v, opts: o, detail: dt, lang: l } = now.current;
    if (!a) return;
    const value = { lang: l, detail: dt, doc: publicGenogram(d, v, { ...o, detail: dt }) }, body = JSON.stringify(value);
    if (body === s.last) return;
    s.busy = true; s.at = Date.now();
    try {
      const sealed = await sealShare(a.key, a.room, value);
      if (now.current.active !== a) return;                   // 암호화하는 사이에 끝났다
      if (sealed.length > 2_900_000) { setStatus("big"); return; }
      const r = await api.push(a.room, a.token, sealed);
      if (now.current.active !== a) return;
      if (r.ok) { s.last = body; setStatus("sent"); }
      else if (r.status === 404 || r.status === 403) { setRoom(null); now.current.onEnded?.("expired"); }
      else setStatus(r.status === 413 ? "big" : "net");
    } catch { if (now.current.active === a) setStatus("net"); }
    finally { s.busy = false; if (s.again) { s.again = false; schedule(); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  /* 끄는 동안에도 끊기지 않게: 멈추기를 기다리지 않고 일정 간격마다 보낸다 */
  const schedule = useCallback(() => {
    const s = st.current;
    if (!s.timer) s.timer = setTimeout(push, Math.max(60, PUSH_GAP - (Date.now() - s.at)));
  }, [push]);

  const visKey = JSON.stringify(vis);
  useEffect(() => { if (active) schedule(); }, [active, doc, visKey, opts, detail, lang, schedule]);
  useEffect(() => { if (!active || status !== "net") return; const id = setInterval(schedule, 3000); return () => clearInterval(id); }, [active, status, schedule]);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => { api.touch(active.room, active.token).catch(() => {}); }, BEAT);
    /* 창을 닫거나 새로고침하면 끝내고 지운다. 다른 앱으로 잠깐 나가는 것은 해당하지 않는다. */
    const bye = (e) => { if (!e.persisted) api.closeNow(active.room, active.token); };
    window.addEventListener("pagehide", bye);
    return () => { clearInterval(id); window.removeEventListener("pagehide", bye); };
  }, [active, api]);
  /* 다른 가계도를 열었다 */
  useEffect(() => {
    if (!room || room.scope === scope) return;
    api.close(room.room, room.token).catch(() => {});
    setRoom(null); now.current.onEnded?.("switched");
  }, [room, scope, api]);

  const start = async () => {
    if (active || starting) return false;
    setStarting(true);
    const at = scope;
    try {
      const r = await api.open();
      if (!r.ok || !r.room || !r.token) return false;
      if (now.current.scope !== at) { api.close(r.room, r.token).catch(() => {}); return false; }
      st.current.last = ""; setStatus("idle");
      setRoom({ room: r.room, token: r.token, key: newShareKey(), scope: at });
      return true;
    } catch { return false; } finally { setStarting(false); }
  };
  /* 서버가 지웠다고 답해야 true. 실패해도 화면의 공유는 끝난다(서버 쪽은 시간이 지나면 지워진다). */
  const stop = async () => {
    if (!active) return true;
    const a = active; setRoom(null); setStatus("idle");
    for (let i = 0; i < 3; i++) {
      try { const r = await api.close(a.room, a.token); if (r.ok || r.status === 404) return true; } catch {}
      await new Promise((res) => setTimeout(res, 600));
    }
    return false;
  };
  return { active: !!active, url: active ? shareLink(location, active.room, active.key) : "", status, starting, opts, setOpts, start, stop };
}

const btn = { border: `1px solid ${C.rule}`, borderRadius: 9, background: "#fff", color: C.ink, padding: "10px 14px", fontSize: 14, cursor: "pointer", fontFamily: "inherit" };

export function SharePanel({ share, tr, li, onStart, onStop, onClose, flash }) {
  const t = (en, ko, zh) => tr([en, ko, zh], li);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!share.url) { setQr(""); return; }
    let alive = true;
    import("qrcode-generator").then((m) => {
      const q = (m.default || m)(0, "M"); q.addData(share.url); q.make();
      if (alive) setQr(q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }));
    }).catch(() => {});
    return () => { alive = false; };
  }, [share.url]);
  useEffect(() => { const f = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [onClose]);
  const copy = async () => { try { await navigator.clipboard.writeText(share.url); flash(t("Link copied", "링크를 복사했습니다", "已複製連結")); } catch { window.prompt("URL", share.url); } };
  const check = (key, label, hint) => (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 0", cursor: "pointer" }}>
      <input type="checkbox" checked={!!share.opts[key]} onChange={(e) => share.setOpts({ [key]: e.target.checked })} style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0 }} />
      <span style={{ fontSize: 14, color: C.ink, lineHeight: 1.45 }}>{label}<span style={{ display: "block", fontSize: 12, color: C.mute }}>{hint}</span></span>
    </label>
  );
  return (
    <div data-noprint onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(22,32,42,.42)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
      <div role="dialog" aria-modal="true" aria-label={t("Live sharing", "실시간 공유", "即時分享")} onClick={(e) => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 14, width: 400, maxWidth: "100%", maxHeight: "94dvh", overflow: "auto", padding: 18, boxShadow: "0 18px 50px rgba(22,32,42,.3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <strong style={{ fontSize: 17, color: C.ink }}>📡 {t("Live sharing", "실시간 공유", "即時分享")}</strong>
          <button type="button" aria-label={t("Close", "닫기", "關閉")} onClick={onClose} style={{ ...btn, padding: "5px 11px" }}>✕</button>
        </div>
        <div style={{ fontSize: 13, color: C.mute, lineHeight: 1.55 }}>
          {share.active
            ? t("Scan the QR code or send the link. The other person can only watch.", "QR을 찍거나 링크를 보내 주세요. 상대방은 보기만 할 수 있습니다.", "掃描 QR 碼或傳送連結。對方只能觀看。")
            : t("The other person watches this genogram on their own device while you draw. Only you can edit.", "그리는 동안 상대방이 자기 기기에서 이 가계도를 함께 봅니다. 입력과 수정은 나만 할 수 있습니다.", "您繪製時，對方可在自己的裝置上同步觀看。只有您能編輯。")}
        </div>
        {share.active && (<>
          <div data-share-qr style={{ width: 210, height: 210, margin: "10px auto" }} dangerouslySetInnerHTML={{ __html: qr.replace("<svg ", '<svg style="width:100%;height:100%;display:block" ') }} />
          <div style={{ display: "flex", gap: 6 }}>
            <input readOnly value={share.url} aria-label={t("Link", "링크", "連結")} onFocus={(e) => e.target.select()}
              style={{ flex: 1, minWidth: 0, border: `1px solid ${C.rule}`, borderRadius: 9, padding: "8px 10px", fontSize: 12, color: C.mute }} />
            <button type="button" onClick={copy} style={btn}>{t("Copy link", "링크 복사", "複製連結")}</button>
          </div>
          <div role="status" style={{ fontSize: 12.5, marginTop: 8, color: share.status === "net" || share.status === "big" ? C.red : C.mute }}>
            {share.status === "big" ? t("Too much handwriting to share. Erase some strokes.", "필기가 너무 많아 보낼 수 없습니다. 필기를 조금 지워 주세요.", "手寫內容過多，無法分享。請擦除部分筆跡。")
              : share.status === "net" ? t("Connection problem. Trying again…", "연결이 불안정합니다. 다시 보내는 중…", "連線不穩，正在重試…")
              : share.status === "sent" ? t("✓ The latest drawing has been sent.", "✓ 지금 그림까지 보냈습니다.", "✓ 已傳送最新內容。")
              : t("Preparing…", "준비 중…", "準備中…")}
          </div>
        </>)}
        <div style={{ borderTop: `1px solid ${C.rule}`, margin: "12px 0 4px" }} />
        {check("names", t("Show names", "이름 보이기", "顯示姓名"), t("When off, names are not sent at all.", "끄면 이름을 아예 보내지 않습니다.", "關閉時完全不會傳送姓名。"))}
        {check("boxes", t("Show text boxes and handwriting", "설명 박스와 필기 보이기", "顯示說明框與手寫"), t("Turn off if they contain notes only for you.", "나만 볼 내용을 적어 두었다면 꺼 주세요.", "若內有僅供自己看的筆記，請關閉。"))}
        <div style={{ background: C.soft, borderRadius: 9, padding: "9px 12px", fontSize: 12.5, color: C.ink, lineHeight: 1.55, margin: "6px 0 14px" }}>
          {t("Person memos, relationship memos, family story, context, events and interview answers are never sent. Anyone with the link can watch, so send it only to the person concerned.",
            "인물 메모, 관계 메모, 가족 이야기, 맥락, 사건, 면담 답은 보내지 않습니다. 링크를 가진 사람은 누구나 볼 수 있으니 해당하는 분에게만 보내 주세요.",
            "人物備註、關係備註、家庭故事、脈絡、事件與訪談回答一律不會傳送。持有連結者皆可觀看，請只傳給當事人。")}
        </div>
        {share.active
          ? <button type="button" onClick={onStop} style={{ ...btn, width: "100%", color: "#fff", background: C.red, borderColor: C.red, fontWeight: 700 }}>{t("Stop sharing", "공유 끝내기", "結束分享")}</button>
          : <button type="button" onClick={onStart} disabled={share.starting} style={{ ...btn, width: "100%", color: "#fff", background: C.pine, borderColor: C.pine, fontWeight: 700, opacity: share.starting ? 0.6 : 1 }}>
              {share.starting ? t("Preparing…", "준비 중…", "準備中…") : t("Start sharing", "공유 시작", "開始分享")}</button>}
      </div>
    </div>
  );
}

/* ── 상대방 화면 — 보기만 한다. 받은 내용을 기기에 저장하지 않고, 공유가 끝나면 화면에서도 지운다. ── */
export function GenogramViewer({ api, room, linkKey, tr, langIndex, prepare, bounds, renderScene }) {
  const guess = () => { const n = (navigator.language || "").toLowerCase(); const i = langIndex(n.slice(0, 2)); return i >= 0 ? i : 0; };
  const [got, setGot] = useState(null);               // { doc, detail, li }
  const [state, setState] = useState("connecting");   // connecting | live | net | ended | badlink
  const [view, setView] = useState({ x: 0, y: 0, k: 0.6 });
  const [follow, setFollow] = useState(true);
  const svgRef = useRef(null), pts = useRef(new Map());
  const li = got ? got.li : guess();
  const t = (en, ko, zh) => tr([en, ko, zh], li);

  useEffect(() => {
    let alive = true, ver = 0, timer = null, changed = Date.now(), running = false, over = false;
    const tick = async () => {
      if (running || over) return;
      running = true; clearTimeout(timer);
      let next = null;
      try {
        const r = await api.poll(room, ver);
        if (!alive) return;
        if (r.ended) { over = true; next = "ended"; setGot(null); }
        else {
          next = "live";
          if (r.sealed) {
            let v;
            try { v = await openShare(linkKey, room, r.sealed); } catch { over = true; next = "badlink"; if (alive) setGot(null); return; }
            if (!alive) return;
            ver = r.ver; changed = Date.now();
            const i = langIndex(v.lang);
            setGot({ doc: prepare(v.doc), detail: v.detail !== false, li: i >= 0 ? i : guess() });
          } else if (!ver) next = "connecting";
        }
      } catch (e) { next = e?.status === 400 ? "badlink" : "net"; over = next === "badlink"; }
      finally {
        running = false;
        if (alive && next) setState(next);
        if (alive && !over) timer = setTimeout(tick, document.hidden ? 15000 : Date.now() - changed < 60000 ? 1200 : 2500);
      }
    };
    const wake = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", wake);
    tick();
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, linkKey]);

  const fit = useCallback(() => {
    const r = svgRef.current?.getBoundingClientRect(); if (!r || !r.width || !got) return;
    const b = bounds(got.doc), k = Math.max(0.08, Math.min(1.2, r.width / b.w, r.height / b.h));
    setView({ k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [got]);
  useLayoutEffect(() => { if (follow) fit(); }, [follow, fit]);
  useEffect(() => { const f = () => { if (follow) fit(); }; window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, [follow, fit]);

  const zoomAt = (px, py, f) => { setFollow(false); setView((v) => { const k = Math.max(0.08, Math.min(4, v.k * f)), g = k / v.k; return { k, x: px - (px - v.x) * g, y: py - (py - v.y) * g }; }); };
  const zoomMid = (f) => { const r = svgRef.current.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, f); };
  /* 휠·트랙패드: 페이지가 아니라 그림이 커지고 움직이게 한다 */
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const wheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || !e.deltaX && Math.abs(e.deltaY) >= 50) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.003)));
      else { setFollow(false); setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })); }
    };
    const stop = (e) => e.preventDefault();
    el.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("gesturestart", stop, { passive: false });
    return () => { el.removeEventListener("wheel", wheel); document.removeEventListener("gesturestart", stop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!got]);
  const down = (e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  const move = (e) => {
    const m = pts.current, prev = m.get(e.pointerId); if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY }, other = [...m.entries()].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) {
      if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 1) return;
      setFollow(false); setView((v) => ({ ...v, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
    } else {
      const r = svgRef.current.getBoundingClientRect(), mid = (a) => ({ x: (a.x + other.x) / 2 - r.left, y: (a.y + other.y) / 2 - r.top });
      const a = mid(prev), b = mid(cur), f = Math.hypot(cur.x - other.x, cur.y - other.y) / Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y));
      setFollow(false);
      setView((v) => { const k = Math.max(0.08, Math.min(4, v.k * f)), g = k / v.k; return { k, x: b.x - (a.x - v.x) * g, y: b.y - (a.y - v.y) * g }; });
    }
    m.set(e.pointerId, cur);
  };
  const up = (e) => pts.current.delete(e.pointerId);

  const empty = got && !got.doc.people.length && !got.doc.notes.length && !got.doc.ink.length;
  const message = state === "ended" ? t("Sharing has ended.", "공유가 끝났습니다.", "分享已結束。")
    : state === "badlink" ? t("This link is incomplete. Please open the full link or scan the QR code again.", "링크가 온전하지 않습니다. 링크 전체를 다시 열거나 QR을 다시 찍어 주세요.", "連結不完整。請重新開啟完整連結或再次掃描 QR 碼。")
    : !got ? (state === "net" ? t("Connection problem. Trying again…", "연결이 불안정합니다. 다시 연결하는 중…", "連線不穩，正在重試…") : t("Connecting…", "연결하는 중…", "連線中…"))
    : empty ? t("The genogram will appear here as it is drawn.", "가계도를 그리면 여기에 나타납니다.", "開始繪製後，家系圖會顯示在這裡。") : "";
  const dot = state === "live" ? "#5BD48C" : state === "net" || state === "connecting" ? "#F0B95B" : "#B9C4CF";
  const round = { ...btn, width: 44, height: 44, padding: 0, borderRadius: 22, fontSize: 21, lineHeight: 1, boxShadow: "0 2px 8px rgba(22,32,42,.16)" };
  return (
    <div data-geno-viewer={state} style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", background: "#fff", color: C.ink, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans TC', 'PingFang TC', system-ui, sans-serif" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 14px", height: 46, flexShrink: 0, background: C.pine, color: "#fff" }}>
        <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 5, background: dot }} />
        <strong style={{ fontSize: 14.5 }}>{t("Genogram", "가계도", "家系圖")}</strong>
        <span style={{ fontSize: 12.5, opacity: 0.8 }}>{got && state === "net" ? t("Reconnecting…", "다시 연결하는 중…", "重新連線中…") : t("View only", "보기 전용", "僅供觀看")}</span>
      </header>
      <main style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {got && <svg ref={svgRef} role="img" aria-label={t("Genogram", "가계도", "家系圖")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          style={{ width: "100%", height: "100%", display: "block", touchAction: "none", cursor: "grab", userSelect: "none", WebkitUserSelect: "none" }}>
          {/* 그림의 부품은 누를 수 있게 만들어져 있으므로, 여기서는 입력을 받지 않게 막는다 */}
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`} pointerEvents="none" style={{ pointerEvents: "none" }}>{renderScene(got.doc, { li: got.li, detail: got.detail, k: view.k })}</g>
        </svg>}
        {message && <div role="status" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 28, fontSize: 16, lineHeight: 1.6, color: C.mute, pointerEvents: "none" }}>{message}</div>}
        {got && !empty && <div style={{ position: "absolute", right: 14, bottom: "calc(14px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
          <button type="button" aria-label={t("Zoom in", "크게", "放大")} style={round} onClick={() => zoomMid(1.25)}>+</button>
          <button type="button" aria-label={t("Zoom out", "작게", "縮小")} style={round} onClick={() => zoomMid(0.8)}>−</button>
          {!follow && <button type="button" style={{ ...btn, borderRadius: 22, height: 44, boxShadow: round.boxShadow }} onClick={() => setFollow(true)}>⤢ {t("Show all", "전체 보기", "顯示全部")}</button>}
        </div>}
      </main>
    </div>
  );
}
