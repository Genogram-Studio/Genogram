/* ══ 강의 메모 ══════════════════════════════════════════════════════
   강의하다가 가계도 대신 강의안을 써야 할 때 쓰는 빈 화면.
   가계도의 설명 상자·필기·형광펜·연결을 떼어 와 단순하게 다시 짰다.

   · 메모 상자: 한글(또는 영어·중국어 등)로 적으면, 통역판에서는 고른 언어
     (영어·크메르어·태국어·중국어)로 번역해 상자 안에 함께 보여 준다.
     기본판에서는 번역 없이 필기 전용으로 쓴다(translate가 null).
   · 필기·형광펜·지우개: 애플 펜슬 손바닥 걸러내기와 필압은 가계도와 같은 규칙.
   · 연결: 상자와 상자를 화살표로 잇는다.
   · 메모는 강의별로 이 기기에 자동 저장되고, 파일로 내보내고 열 수 있다.
   가계도 문서와는 따로 보관하므로, 가계도 ⇄ 강의 메모를 오가도 서로 지워지지 않는다. */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BASE_LANG_COUNT, packText } from "./locales.js";
import { inkHit, stepFont } from "./drawingTools.js";
import WordCloud from "./WordCloud.jsx";

const C = {
  ink: "#14243A", ink2: "#2D435D", mute: "#3D5064", faint: "#A6B4C2",
  paper: "#EDF1F5", canvas: "#FBFCFD", grid: "#E2E9EF", rule: "#DCE4EB",
  pine: "#1B3350", pine2: "#2C4A6E", sage: "#5C7A96", sageSoft: "#E6EEF5",
  gold: "#A67C34", goldSoft: "#F6EFE0", red: "#A8412C",
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', 'Noto Sans TC', 'PingFang TC', 'Noto Sans Khmer', 'Khmer Sangam MN', 'Khmer MN', 'Noto Sans Thai', 'Thonburi', sans-serif";

const COLORS = [
  { id: "ink", c: "#1F2937" }, { id: "blue", c: "#3B82C4" }, { id: "red", c: "#D14836" },
  { id: "green", c: "#3FA66B" }, { id: "pink", c: "#E4557F" }, { id: "yellow", c: "#F2C230" },
];
const PEN_W = [2, 3.5, 6];
const HI_W = [12, 20, 30];

/* 메모에 쓰는 언어. gpt는 번역 함수가 알아보는 이름(중국어는 앱 전체가 번체를 쓴다). */
export const MEMO_LANGS = [
  { id: "ko", label: "한국어", tag: "한", gpt: "한국어" },
  { id: "en", label: "English", tag: "EN", gpt: "English" },
  { id: "km", label: "ខ្មែរ", tag: "KM", gpt: "ភាសាខ្មែរ" },
  { id: "th", label: "ไทย", tag: "TH", gpt: "ภาษาไทย" },
  { id: "zh", label: "中文", tag: "中", gpt: "繁體中文" },
];
const LANG_BY_ID = Object.fromEntries(MEMO_LANGS.map((l) => [l.id, l]));
const DEFAULT_SHOW = { ko: false, en: true, km: true, th: true, zh: true };

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* 상자에 적은 글이 어느 언어인지 — 글자 수가 가장 많은 문자군으로 정한다 */
export function detectMemoLang(text) {
  const s = String(text || "");
  const n = (re) => (s.match(re) || []).length;
  const counts = {
    ko: n(/[ㄱ-ㆎ가-힣]/g),
    zh: n(/[㐀-鿿]/g),
    th: n(/[ก-ฺเ-๎]/g) / 2,
    km: n(/[ក-៓៝]/g) / 2,
    en: n(/[A-Za-z]/g) / 2,
  };
  let best = "ko", max = 0;
  for (const k of ["ko", "zh", "th", "km", "en"]) if (counts[k] > max) { max = counts[k]; best = k; }
  return best;
}

export function emptyMemo() {
  return { kind: "lecture-memo", version: 1, id: uid(), title: "", cards: [], links: [], ink: [], show: { ...DEFAULT_SHOW }, src: "small", questions: [], page: "memo", savedAt: "" };
}
export function normalizeMemo(d) {
  if (!d || typeof d !== "object") return emptyMemo();
  return {
    ...emptyMemo(), ...d,
    id: d.id || uid(),
    cards: Array.isArray(d.cards) ? d.cards.filter((c) => c && c.id).map((c) => ({ w: 300, size: 18, color: COLORS[0].c, text: "", tr: {}, ...c, x: +c.x || 0, y: +c.y || 0 })) : [],
    links: Array.isArray(d.links) ? d.links.filter((l) => l && l.a && l.b) : [],
    ink: Array.isArray(d.ink) ? d.ink.filter((s) => s && Array.isArray(s.pts)) : [],
    show: { ...DEFAULT_SHOW, ...(d.show || {}) },
    /* 원문(내가 친 글) 보이기: small(작게, 기본) · normal(보통) · hide(숨김) — 번역이 붙는 상자에만 적용 */
    src: ["small", "normal", "hide"].includes(d.src) ? d.src : "small",
    /* 질문(단어 구름) 페이지: [{id, text, lang}] — lang이 있으면 답을 그 언어로 번역해 모은다 */
    questions: Array.isArray(d.questions) ? d.questions.filter((q) => q && q.id).map((q) => ({ id: String(q.id), text: String(q.text || ""), lang: q.lang || "", ...(q.tr ? { tr: q.tr } : {}) })) : [],
    page: typeof d.page === "string" ? d.page : "memo",
    ...(d.clouds && typeof d.clouds === "object" ? { clouds: d.clouds } : {}),
  };
}
const hasContent = (d) => !!(d.title || d.cards.length || d.ink.length);

/* 점을 부드러운 곡선으로 잇는다(가계도의 필기와 같은 방식) */
function inkPath(pts) {
  if (!pts.length) return "";
  if (pts.length < 3) return `M ${pts.map((q) => `${q[0]} ${q[1]}`).join(" L ")}`;
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q ${pts[i][0]} ${pts[i][1]} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L ${last[0]} ${last[1]}`;
}

/* 상자 가운데에서 다른 상자 쪽으로 뻗은 선이 상자 테두리와 만나는 점 */
function edgeToward(r, tx, ty, pad = 6) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? (r.w / 2 + pad) / Math.abs(dx) : Infinity, sy = dy ? (r.h / 2 + pad) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

/* 번역 결과는 기기 메모리에 모아 둔다 — 되돌리기·다시 열기 때 같은 글을 다시 부르지 않게 */
const TR_CACHE = new Map();
const MAX_PARALLEL = 4;
/* 화면을 오가도(가계도 ⇄ 강의 메모) 그리던 메모가 그대로 남도록 */
let MEM = null;

const IDX_KEY = "gs:lec:index", LAST_KEY = "gs:lec:last", DOC_KEY = (id) => `gs:lec:${id}`;
/* 보는 사람(QR로 들어온 사람)의 기기에 남기는 것: 자기 메모, 마지막으로 받은 강사 메모 */
const VIEW_OWN_KEY = (room) => `gs:lec:view:${room}`, VIEW_HOST_KEY = (room) => `gs:lec:viewhost:${room}`;
const SHARE_KEY = "gs:lec:share";
function loadViewerOwn(room) {
  try { const v = localStorage.getItem(VIEW_OWN_KEY(room)); if (v) { const d = JSON.parse(v); return { ...normalizeMemo(d), savedId: d.savedId || null, subNo: d.subNo || null }; } } catch {}
  return emptyMemo();
}
function loadViewerHost(room) {
  try { const v = localStorage.getItem(VIEW_HOST_KEY(room)); if (v) return normalizeMemo(JSON.parse(v)); } catch {}
  return null;
}
/* 공유로 내보내는 내용 — 화면 상태(선택 등)는 빼고 그림과 번역만 */
const publicDoc = (d) => ({
  title: d.title, show: d.show, src: d.src, links: d.links, ink: d.ink, page: d.page || "memo",
  cards: d.cards.map(({ id, x, y, w, size, color, text, tr, from }) => ({ id, x, y, w, size, color, text, tr, ...(from ? { from } : {}) })),
});
let SHARE = null;
function downloadMemo(d) {
  const blob = new Blob([JSON.stringify({ ...d, savedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `${(d.title || "lecture-memo").replace(/[\\/:*?"<>|]/g, "_")}.lecture.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* role: "host"(강사 — 쓰고 공유한다) | "viewer"(QR로 들어온 사람 — 강사 메모를 보면서 자기 메모를 더하고 저장한다)
   liveApi: 실시간 공유 함수(통역판에서만 넘어온다). 기본판에서는 null이라 공유 단추가 없다. */
export default function LectureMemo({ li = 1, storage = null, translate = null, flash = () => {}, role = "host", room = null, liveApi = null, projector = false }) {
  const tx = (v) => (li < BASE_LANG_COUNT ? v[li] ?? v[0] : packText(v, li) ?? v[0]);
  const viewer = role === "viewer";

  /* ── 문서와 되돌리기 ─────────────────────────────── */
  const [hist, setHist] = useState(() => ({ past: [], present: viewer ? loadViewerOwn(room) : (MEM?.doc || emptyMemo()), future: [] }));
  const doc = hist.present;
  const apply = useCallback((updater, record = true) => {
    setHist((h) => {
      const next = typeof updater === "function" ? updater(h.present) : updater;
      if (!next || next === h.present) return h;
      return record ? { past: [...h.past, h.present].slice(-80), present: next, future: [] } : { ...h, present: next };
    });
  }, []);
  const undo = () => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h));
  const redo = () => setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));
  const openDoc = (d) => { setHist({ past: [], present: normalizeMemo(d), future: [] }); setSel(null); setEditing(null); setPendingLink(null); setNeedFit(true); };

  /* ── 화면 상태 ─────────────────────────────── */
  const [view, setView] = useState(() => (!viewer && MEM?.view) || { x: 40, y: 30, k: 1 });
  const viewRef = useRef(view); viewRef.current = view;
  const [mode, setMode] = useState("select");            // select | text | connect | pen | hi | erase
  const [color, setColor] = useState(COLORS[0].c);
  const [hiColor, setHiColor] = useState(COLORS[5].c);
  const [widthIdx, setWidthIdx] = useState(1);
  const [sel, setSel] = useState(null);                   // {kind:'card'|'link', id}
  const [editing, setEditing] = useState(null);           // {id, value}
  const [pendingLink, setPendingLink] = useState(null);   // 연결을 시작한 상자 id
  const [live, setLive] = useState(null);                 // 긋고 있는 획
  const [sizes, setSizes] = useState({});                 // 상자의 실제 크기(연결선·맞춤용)
  const [index, setIndex] = useState([]);                 // 저장된 강의 메모 목록
  const [drawer, setDrawer] = useState(false);
  /* projector: 발표 화면(청중용) — 도구 없이 강사 메모(번역)만 크게. 강사가 치는 글은 '완료' 전까지 보이지 않는다 */
  const [present, setPresent] = useState(!!projector);
  const [needFit, setNeedFit] = useState(false);
  const [tick, setTick] = useState(0);                    // 번역 진행 상태가 바뀔 때 다시 그린다
  const boardRef = useRef(null), rootRef = useRef(null), fileRef = useRef(null);
  const cardEls = useRef({});
  const gesture = useRef(null);
  const pointers = useRef(new Map());
  const penSeen = useRef(false);
  const inflight = useRef(new Set());
  const failed = useRef(new Set());
  const loadedRef = useRef(!!MEM || viewer);

  useEffect(() => { if (!viewer) MEM = { doc, view }; }, [doc, view, viewer]);

  /* ── 보는 사람: 강사 메모를 받아 온다 ─────────────────────────────── */
  const [host, setHost] = useState(() => (viewer ? loadViewerHost(room) : null));
  const [liveState, setLiveState] = useState("connecting");     // connecting | live | closed | gone | error
  const [viewShow, setViewShow] = useState(null);                 // 보는 사람이 고른 표시 언어(없으면 강사 설정)
  /* 따라가기: 강사 메모가 바뀔 때마다 전체가 보이게 맞춘다. 직접 밀거나 확대하면 멈추고, ⤢ 맞춤으로 다시 켠다 */
  const [follow, setFollow] = useState(true);
  const followRef = useRef(true); followRef.current = follow;
  const stopFollow = () => { if (viewer && followRef.current) setFollow(false); };
  const [savedId, setSavedId] = useState(() => (viewer ? loadViewerOwn(room).savedId || null : null));
  /* 모두가 보낸 메모 — 보낸 사람 기기에만 있던 메모를 방 안의 모두가 함께 본다 */
  const [subs, setSubs] = useState([]);
  const svRef = useRef(0);
  const [subsOpen, setSubsOpen] = useState(false);
  const [peek, setPeek] = useState([]);                  // 화면에 겹쳐 보는 보낸 메모 번호들
  const [mySubNo, setMySubNo] = useState(() => (viewer ? loadViewerOwn(room).subNo || null : null));
  const mySubNoRef = useRef(mySubNo); mySubNoRef.current = mySubNo;
  /* 새로 오거나 바뀐 보낸 메모는 알림으로 알리고, 강사 화면에서는 '모두의 메모' 칸을 연다 */
  const seenSubs = useRef(new Map());
  const takeSubs = (r) => {
    if (!(r && Number.isFinite(r.sv) && Array.isArray(r.subs) && r.sv > svRef.current)) return;
    svRef.current = r.sv;
    const fresh = r.subs.filter((x) => seenSubs.current.get(x.no) !== x.at);
    seenSubs.current = new Map(r.subs.map((x) => [x.no, x.at]));
    setSubs(r.subs);
    const others = fresh.filter((x) => !(viewer && x.no === mySubNoRef.current));   // 내가 보낸 것은 이미 내 화면에 있다
    setPeek((p) => p.filter((no) => r.subs.some((x) => x.no === no)));
    if (!viewer && others.length) setSubsOpen(true);        // 강사 화면에는 '모두의 메모' 칸이 저절로 열린다
    if (others.length) flash(`👥 ${tx(["New memo", "새 메모", "新筆記"])}: ${others.map((x) => x.name || `${tx(["Anonymous", "익명", "匿名"])} ${x.no}`).join(", ")}`);
  };
  /* 단어 구름 답(강사 화면) — 질문별 {people, words:[[단어, 낸 사람 수]]} */
  const [answers, setAnswers] = useState({});
  const avRef = useRef(0);
  const takeAnswers = (r) => { if (r && Number.isFinite(r.av) && r.answers && r.av > avRef.current) { avRef.current = r.av; setAnswers(r.answers); } };
  useEffect(() => {
    if (!viewer || !liveApi || !room) return;
    let alive = true, ver = 0, timer = null, lastChange = Date.now(), first = true, state = "connecting";
    const tick = async () => {
      try {
        const r = await liveApi.poll(room, ver, svRef.current);
        if (!alive) return;
        takeSubs(r);
        if (r.gone) state = "gone";
        else if (r.closed) state = "closed";
        else {
          state = "live";
          if (r.doc && r.ver > ver) {
            ver = r.ver; lastChange = Date.now();
            const d = normalizeMemo({ ...r.doc, id: "host-" + room });
            setHost(d);
            try { localStorage.setItem(VIEW_HOST_KEY(room), JSON.stringify(d)); } catch {}
            if (first || followRef.current) { first = false; setNeedFit(true); }
          }
        }
      } catch { state = "error"; }
      if (!alive) return;
      setLiveState(state);
      const idle = Date.now() - lastChange;
      const delay = state === "closed" || state === "gone" ? 20000 : document.hidden ? 8000 : idle < 30000 ? 1200 : 3000;
      timer = setTimeout(tick, delay);
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [viewer, room, liveApi]);
  useEffect(() => {
    if (!viewer || !room) return;
    const t = setTimeout(() => { try { localStorage.setItem(VIEW_OWN_KEY(room), JSON.stringify({ ...doc, savedId, subNo: mySubNo })); } catch {} }, 500);
    return () => clearTimeout(t);
  }, [doc, viewer, room, savedId, mySubNo]);

  /* ── 불러오기와 자동 저장 ─────────────────────────────── */
  useEffect(() => {
    if (!storage) return;
    let alive = true;
    (async () => {
      try { const r = await storage.get(IDX_KEY); if (alive && r?.value) setIndex(JSON.parse(r.value) || []); } catch {}
      if (loadedRef.current) return;
      try {
        const last = await storage.get(LAST_KEY);
        const r = last?.value ? await storage.get(DOC_KEY(last.value)) : null;
        if (alive && r?.value && !loadedRef.current) openDoc(JSON.parse(r.value));
      } catch {}
      loadedRef.current = true;
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage]);

  useEffect(() => {
    if (viewer || !storage || !hasContent(doc)) return;
    const id = setTimeout(async () => {
      const savedAt = new Date().toISOString();
      try {
        await storage.set(DOC_KEY(doc.id), JSON.stringify({ ...doc, savedAt }));
        await storage.set(LAST_KEY, doc.id);
        setIndex((idx) => {
          const next = [{ id: doc.id, title: doc.title, savedAt }, ...idx.filter((m) => m.id !== doc.id)];
          storage.set(IDX_KEY, JSON.stringify(next)).catch?.(() => {});
          return next;
        });
      } catch {}
    }, 700);
    return () => clearTimeout(id);
  }, [doc, storage, viewer]);

  /* 화면에 그릴 전체 — 보는 사람은 강사 메모(고칠 수 없음) 위에 자기 메모를 얹는다 */
  /* 겹쳐 보는 보낸 메모 — 번호를 붙여 이름이 겹치지 않게 하고, 고칠 수 없게(ro) 한다 */
  const peekSubs = useMemo(() => subs.filter((x) => peek.includes(x.no)), [subs, peek]);
  const cachedTr = (text) => {
    const t = String(text || "").trim(), tr = {};
    for (const l of MEMO_LANGS) { const k = `${l.id}\u0001${t}`; if (TR_CACHE.has(k)) tr[l.id] = { key: k, text: TR_CACHE.get(k) }; }
    return tr;
  };
  const peekCards = useMemo(() => peekSubs.flatMap((x) => x.cards.map((c) => ({ ...c, id: `s${x.no}-${c.id}`, ro: true, peekNo: x.no, tr: cachedTr(c.text) }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [peekSubs, tick]);
  const peekLinks = useMemo(() => peekSubs.flatMap((x) => x.links.map((l) => ({ ...l, id: `s${x.no}-${l.id}`, a: x.cards.some((c) => c.id === l.a) ? `s${x.no}-${l.a}` : l.a, b: x.cards.some((c) => c.id === l.b) ? `s${x.no}-${l.b}` : l.b }))), [peekSubs]);
  const peekInk = useMemo(() => peekSubs.flatMap((x) => x.ink.map((st) => ({ ...st, id: `s${x.no}-${st.id}` }))), [peekSubs]);
  const hostCards = useMemo(() => [...(viewer && host ? host.cards.map((c) => ({ ...c, ro: true })) : []), ...peekCards], [viewer, host, peekCards]);
  const allCards = useMemo(() => (hostCards.length ? [...hostCards, ...doc.cards] : doc.cards), [hostCards, doc.cards]);
  const hostLinks = [...(viewer && host ? host.links : []), ...peekLinks];
  const hostInk = [...(viewer && host ? host.ink : []), ...peekInk];
  const showSet = viewer ? (viewShow || host?.show || DEFAULT_SHOW) : doc.show;

  /* ── 좌표 ─────────────────────────────── */
  const toWorld = (cx, cy) => {
    const r = boardRef.current.getBoundingClientRect(), v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
  };
  const rectOf = (c) => ({ x: c.x, y: c.y, w: sizes[c.id]?.w || c.w, h: sizes[c.id]?.h || 60 });

  /* 상자의 실제 크기를 재 둔다 — 글 길이와 번역 줄 수에 따라 높이가 달라진다 */
  useLayoutEffect(() => {
    let changed = false; const next = { ...sizes };
    for (const c of allCards) {
      const el = cardEls.current[c.id]; if (!el) continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (Math.abs((next[c.id]?.w || 0) - w) > 0.5 || Math.abs((next[c.id]?.h || 0) - h) > 0.5) { next[c.id] = { w, h }; changed = true; }
    }
    if (changed) setSizes(next);
  });

  const fitView = useCallback(() => {
    const el = boardRef.current; if (!el) return;
    const boxes = allCards.map(rectOf);
    [...hostInk, ...doc.ink].forEach((s) => { const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]); boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }); });
    if (!boxes.length) { setView({ x: 40, y: 30, k: 1 }); return; }
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const W = el.clientWidth, H = el.clientHeight, pad = 40;
    const k = clamp(Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, y1 - y0)), 0.25, 2.5);
    setView({ k, x: (W - (x1 - x0) * k) / 2 - x0 * k, y: (H - (y1 - y0) * k) / 2 - y0 * k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, sizes, allCards, hostInk]);
  useEffect(() => { if (needFit) { const t = setTimeout(() => { fitView(); setNeedFit(false); }, 60); return () => clearTimeout(t); } }, [needFit, fitView]);

  const zoomAt = (factor, cx, cy) => {
    const el = boardRef.current; if (!el) return;
    stopFollow();
    const r = el.getBoundingClientRect();
    const px = cx ?? r.left + r.width / 2, py = cy ?? r.top + r.height / 2;
    setView((v) => {
      const k = clamp(v.k * factor, 0.25, 4);
      const wx = (px - r.left - v.x) / v.k, wy = (py - r.top - v.y) / v.k;
      return { k, x: px - r.left - wx * k, y: py - r.top - wy * k };
    });
  };

  /* ── 번역 ─────────────────────────────── */
  const targetsOf = (card) => {
    const src = detectMemoLang(card.text);
    return MEMO_LANGS.filter((l) => l.id !== src && showSet[l.id]).map((l) => l.id);
  };
  const keyOf = (lang, text) => `${lang}\u0001${text}`;

  useEffect(() => {
    if (!translate) return;
    const fills = [];
    const wanted = [];
    for (const card of doc.cards) {
      const text = card.text.trim(); if (!text) continue;
      if (editing?.id === card.id) continue;
      const src = detectMemoLang(text);
      for (const lang of targetsOf(card)) {
        const key = keyOf(lang, text);
        if (card.tr?.[lang]?.key === key) continue;
        if (TR_CACHE.has(key)) { fills.push([card.id, lang, key, TR_CACHE.get(key)]); continue; }
        if (inflight.current.has(key) || failed.current.has(key)) continue;
        wanted.push({ key, text, src, lang });
      }
    }
    /* 질문 글은 켠 언어로, 단어 구름 답은 질문에 정한 '모으는 언어'로 번역해 둔다(TR_CACHE에만) */
    if (!viewer) for (const q of doc.questions || []) {
      const qt = q.text.trim();
      if (qt) { const src = detectMemoLang(qt); for (const lang of targetsOf({ text: qt })) { const key = keyOf(lang, qt); if (!TR_CACHE.has(key) && !inflight.current.has(key) && !failed.current.has(key)) wanted.push({ key, text: qt, src, lang }); } }
      if (q.lang) for (const [w] of answers[q.id]?.words || []) {
        const src = detectMemoLang(w); if (src === q.lang) continue;
        const key = keyOf(q.lang, w);
        if (!TR_CACHE.has(key) && !inflight.current.has(key) && !failed.current.has(key)) wanted.push({ key, text: w, src, lang: q.lang });
      }
    }
    /* 강사 화면: 사람들이 보낸 메모(자기 언어로 쓴 것)도 강사가 켠 언어로 번역해 둔다 — 문서에는 넣지 않고 TR_CACHE에만 */
    if (!viewer) for (const x of subs) for (const card of x.cards) {
      const text = String(card.text || "").trim(); if (!text) continue;
      const src = detectMemoLang(text);
      for (const lang of targetsOf(card)) {
        const key = keyOf(lang, text);
        if (TR_CACHE.has(key) || inflight.current.has(key) || failed.current.has(key)) continue;
        wanted.push({ key, text, src, lang });
      }
    }
    if (fills.length) {
      apply((d) => ({ ...d, cards: d.cards.map((c) => {
        const mine = fills.filter((f) => f[0] === c.id); if (!mine.length) return c;
        const tr = { ...(c.tr || {}) }; mine.forEach(([, lang, key, text]) => { tr[lang] = { key, text }; });
        return { ...c, tr };
      }) }), false);
    }
    const room = MAX_PARALLEL - inflight.current.size;
    wanted.filter((w, i, a) => a.findIndex((x) => x.key === w.key) === i).slice(0, Math.max(0, room)).forEach((w) => {
      inflight.current.add(w.key);
      Promise.resolve()
        .then(() => translate(w.text, LANG_BY_ID[w.src].gpt, LANG_BY_ID[w.lang].gpt))
        .then((out) => { if (!out || !String(out).trim()) throw new Error("empty"); TR_CACHE.set(w.key, String(out).trim()); })
        .catch(() => { failed.current.add(w.key); })
        .finally(() => { inflight.current.delete(w.key); setTick((t) => t + 1); });
    });
    if (wanted.length) setTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.cards, doc.show, translate, tick, editing?.id, subs, doc.questions, answers]);

  const retry = (key) => { failed.current.delete(key); setTick((t) => t + 1); };

  /* ── 상자 편집 ─────────────────────────────── */
  const editingRef = useRef(null); editingRef.current = editing;
  const commitEdit = useCallback(() => {
    const ed = editingRef.current;
    if (!ed) return;
    editingRef.current = null; setEditing(null);
    {
      const value = ed.value.replace(/\s+$/, "");
      apply((d) => {
        const exists = d.cards.find((c) => c.id === ed.id);
        if (!value.trim()) {
          if (!exists) return d;
          return { ...d, cards: d.cards.filter((c) => c.id !== ed.id), links: d.links.filter((l) => l.a !== ed.id && l.b !== ed.id) };
        }
        if (!exists) return { ...d, cards: [...d.cards, { ...ed.card, text: value }] };
        if (exists.text === value) return d;
        return { ...d, cards: d.cards.map((c) => (c.id === ed.id ? { ...c, text: value } : c)) };
      });
    }
  }, [apply]);
  const editCard = (c) => { if (editing?.id === c.id) return; if (editing) commitEdit(); setSel({ kind: "card", id: c.id }); setEditing({ id: c.id, value: c.text }); };
  const newCardAt = (w) => {
    if (editing) commitEdit();
    stopFollow();
    const card = { id: uid(), x: Math.round(w.x), y: Math.round(w.y), w: 300, size: 18, color, text: "", tr: {} };
    setSel({ kind: "card", id: card.id });
    setEditing({ id: card.id, value: "", card });
  };
  const updateCard = (id, patch) => apply((d) => ({ ...d, cards: d.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const deleteSel = () => {
    if (!sel) return;
    if (sel.kind === "card") apply((d) => ({ ...d, cards: d.cards.filter((c) => c.id !== sel.id), links: d.links.filter((l) => l.a !== sel.id && l.b !== sel.id) }));
    if (sel.kind === "link") apply((d) => ({ ...d, links: d.links.filter((l) => l.id !== sel.id) }));
    setSel(null); setEditing(null);
  };

  /* ── 펜 ─────────────────────────────── */
  const inkMode = mode === "pen" || mode === "hi" || mode === "erase";
  /* 펜슬을 한 번이라도 본 기기에서는 손가락·손바닥으로 긋지 않는다(손가락은 화면 이동) */
  const acceptsInk = (e) => {
    if (!inkMode) return false;
    if (e.pointerType === "pen") { penSeen.current = true; return true; }
    if (e.pointerType === "mouse") return true;
    return !penSeen.current;
  };
  const inkPoint = (e) => {
    const w = toWorld(e.clientX, e.clientY);
    const pr = e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.5;
    return [Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10, Math.round(pr * 100) / 100];
  };
  const eraseAt = (e, record) => {
    const w = toWorld(e.clientX, e.clientY), r = 12 / viewRef.current.k;
    apply((d) => { const ink = d.ink.filter((s) => !inkHit(s, w.x, w.y, r)); return ink.length === d.ink.length ? d : { ...d, ink }; }, record);
  };

  /* ── 포인터 ─────────────────────────────── */
  const startPinch = () => {
    const pts = [...pointers.current.values()].slice(0, 2);
    const v = viewRef.current;
    gesture.current = { kind: "pinch", d0: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, m0: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, v0: v };
  };
  const onDown = (e) => {
    if (e.button && e.button !== 0) return;
    if (e.target.closest?.("[data-lm-ui]")) return;           // 상자 위의 단추·글칸은 제 일을 한다
    const board = boardRef.current;
    try { board.setPointerCapture(e.pointerId); } catch {}
    const ink = acceptsInk(e);
    if (!ink) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!ink && pointers.current.size >= 2) { if (gesture.current?.kind === "stroke") { setLive(null); } startPinch(); return; }

    if (ink) {
      if (editing) commitEdit();
      stopFollow();
      if (mode === "erase") { gesture.current = { kind: "erase", id: e.pointerId }; eraseAt(e, true); return; }
      const hi = mode === "hi";
      const st = { id: uid(), color: hi ? hiColor : color, w: hi ? HI_W[widthIdx] : PEN_W[widthIdx], hi, pts: [inkPoint(e)] };
      gesture.current = { kind: "stroke", id: e.pointerId, st };
      setLive(st);
      return;
    }

    const cardEl = e.target.closest?.("[data-card-id]");
    const linkEl = e.target.closest?.("[data-link-id]");
    const w = toWorld(e.clientX, e.clientY);
    const base = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };

    if (cardEl && !inkMode) {
      const card = allCards.find((c) => c.id === cardEl.dataset.cardId);
      /* 강사 상자는 옮기거나 고칠 수 없다 — 연결의 끝으로만 쓸 수 있고, 그 밖에는 화면 이동으로 넘긴다 */
      if (card && (!card.ro || mode === "connect")) {
        if (editing && editing.id !== card.id) commitEdit();
        gesture.current = { ...base, kind: "card", card, dx: card.x - w.x, dy: card.y - w.y, wasSelected: sel?.kind === "card" && sel.id === card.id };
        return;
      }
    }
    if (linkEl && mode === "select") {
      if (editing) commitEdit();
      setSel({ kind: "link", id: linkEl.dataset.linkId });
      gesture.current = { ...base, kind: "none" };
      return;
    }
    if (editing) commitEdit();
    gesture.current = { ...base, kind: "pan", v0: viewRef.current, w };
  };
  const onMove = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current; if (!g) return;
    if (g.kind === "pinch") {
      const pts = [...pointers.current.values()].slice(0, 2); if (pts.length < 2) return;
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), m = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const k = clamp(g.v0.k * d / g.d0, 0.25, 4);
      const r = boardRef.current.getBoundingClientRect();
      const wx = (g.m0.x - r.left - g.v0.x) / g.v0.k, wy = (g.m0.y - r.top - g.v0.y) / g.v0.k;
      setView({ k, x: m.x - r.left - wx * k, y: m.y - r.top - wy * k });
      stopFollow();
      return;
    }
    if (g.id !== e.pointerId) return;
    if (g.kind === "stroke") {
      const pt = inkPoint(e), pts = g.st.pts, last = pts[pts.length - 1];
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) * viewRef.current.k < 1.5) return;
      g.st = { ...g.st, pts: [...pts, pt] }; setLive(g.st); return;
    }
    if (g.kind === "erase") { eraseAt(e, false); return; }
    const dist = Math.hypot(e.clientX - g.sx, e.clientY - g.sy);
    if (!g.moved && dist < 6) return;
    const first = !g.moved; g.moved = true;
    if (g.kind === "card" && mode !== "connect" && !g.card.ro) {
      const w = toWorld(e.clientX, e.clientY);
      const x = Math.round(w.x + g.dx), y = Math.round(w.y + g.dy);
      apply((d) => ({ ...d, cards: d.cards.map((c) => (c.id === g.card.id ? { ...c, x, y } : c)) }), first);
      return;
    }
    if (g.kind === "pan" || (g.kind === "card" && mode === "connect")) {
      if (g.kind === "card") return;
      if (first) stopFollow();
      setView({ ...g.v0, x: g.v0.x + e.clientX - g.sx, y: g.v0.y + e.clientY - g.sy });
    }
  };
  const onUp = (e) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current; if (!g) return;
    if (g.kind === "pinch") { if (pointers.current.size < 2) gesture.current = null; return; }
    if (g.id !== e.pointerId) return;
    gesture.current = null;
    if (g.kind === "stroke") {
      setLive(null);
      const st = g.st; if (st.pts.length < 2) return;
      const avg = st.pts.reduce((n, q) => n + q[2], 0) / st.pts.length;
      apply((d) => ({ ...d, ink: [...d.ink, { ...st, w: st.hi ? st.w : +(st.w * (0.55 + avg)).toFixed(1) }] }));
      return;
    }
    if (g.kind === "erase" || g.kind === "none") return;
    if (g.moved) return;
    /* 누르고 바로 뗀 경우 — 모드에 따라 고르기·만들기·잇기 */
    if (g.kind === "card") {
      const card = g.card;
      if (mode === "connect") {
        if (!pendingLink) { setPendingLink(card.id); setSel({ kind: "card", id: card.id }); return; }
        if (pendingLink === card.id) { setPendingLink(null); return; }
        const exists = [...hostLinks, ...doc.links].some((l) => (l.a === pendingLink && l.b === card.id) || (l.a === card.id && l.b === pendingLink));
        if (!exists) apply((d) => ({ ...d, links: [...d.links, { id: uid(), a: pendingLink, b: card.id }] }));
        setPendingLink(null); setSel({ kind: "card", id: card.id });
        return;
      }
      if (mode === "text" || g.wasSelected) { editCard(card); return; }
      setSel({ kind: "card", id: card.id });
      return;
    }
    if (g.kind === "pan") {
      if (mode === "text") { newCardAt(g.w); return; }
      if (mode === "connect") { setPendingLink(null); return; }
      setSel(null);
    }
  };
  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey) { zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return; }
    stopFollow();
    setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
  };
  useEffect(() => {
    const el = boardRef.current; if (!el) return;
    const stop = (ev) => ev.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    el.addEventListener("gesturestart", stop);
    return () => { el.removeEventListener("wheel", stop); el.removeEventListener("gesturestart", stop); };
  }, []);

  /* ── 단축키 ─────────────────────────────── */
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || e.target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (typing) return;
      if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); deleteSel(); }
      if (e.key === "Escape") { setPendingLink(null); setSel(null); if (present) setPresent(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ── 발표 보기 ─────────────────────────────── */
  const togglePresent = () => {
    const el = rootRef.current;
    if (!present) {
      setPresent(true);
      try { (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {}); } catch {}
    } else {
      setPresent(false);
      try { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch {}
    }
  };
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) setPresent(false); };
    document.addEventListener("fullscreenchange", f); document.addEventListener("webkitfullscreenchange", f);
    return () => { document.removeEventListener("fullscreenchange", f); document.removeEventListener("webkitfullscreenchange", f); };
  }, []);

  /* ── 메모 목록·파일 ─────────────────────────────── */
  const newMemo = () => { if (editing) commitEdit(); openDoc(emptyMemo()); setDrawer(false); setView({ x: 40, y: 30, k: 1 }); setNeedFit(false); };
  const openMemo = async (id) => {
    if (!storage) return;
    try { const r = await storage.get(DOC_KEY(id)); if (r?.value) { openDoc(JSON.parse(r.value)); setDrawer(false); storage.set(LAST_KEY, id); } } catch {}
  };
  const deleteMemo = async (m) => {
    if (!window.confirm(tx([`Delete “${m.title || "Untitled"}”?`, `“${m.title || "제목 없음"}”을(를) 지울까요?`, `要刪除「${m.title || "未命名"}」嗎？`]))) return;
    try {
      await storage?.delete(DOC_KEY(m.id));
      const next = index.filter((x) => x.id !== m.id);
      setIndex(next); await storage?.set(IDX_KEY, JSON.stringify(next));
    } catch {}
    if (m.id === doc.id) openDoc(emptyMemo());
  };
  const exportFile = () => downloadMemo(doc);
  const importFile = (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const d = JSON.parse(fr.result);
        if (!d || !Array.isArray(d.cards)) throw new Error("not a memo");
        openDoc(index.some((m) => m.id === d.id) && d.id !== doc.id ? { ...d, id: uid() } : d);
        setDrawer(false);
        flash(tx(["Memo opened", "메모를 열었습니다", "已開啟筆記"]));
      } catch { flash(tx(["This is not a lecture memo file.", "강의 메모 파일이 아닙니다.", "這不是講課筆記檔案。"])); }
    };
    fr.readAsText(f);
  };

  /* ── 실시간 공유(강사) ─────────────────────────────── */
  const [share, setShare] = useState(() => {
    if (viewer || !liveApi) return null;
    if (SHARE) return SHARE;
    try { const v = JSON.parse(localStorage.getItem(SHARE_KEY) || "null"); if (v?.room && v?.token) return (SHARE = v); } catch {}
    return null;
  });
  const [shareOpen, setShareOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState({ at: 0, error: "" });
  const [qrSvg, setQrSvg] = useState("");
  const docRef = useRef(doc); docRef.current = doc;

  /* ── 질문 페이지(단어 구름) ─────────────────────────────── */
  const questionsPub = useMemo(() => (doc.questions || []).map((q) => {
    const all = cachedTr(q.text), tr = {};
    MEMO_LANGS.forEach((l) => { if (doc.show[l.id] && all[l.id]) tr[l.id] = all[l.id].text; });
    return { id: q.id, text: q.text, lang: q.lang, tr };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [doc.questions, doc.show, tick]);
  /* 답을 단어별로 모은다 — '모으는 언어'가 정해져 있으면 번역한 말끼리 합친다(예: family · 家庭 → 가족) */
  const cloudsMemo = useMemo(() => {
    const out = {};
    for (const q of doc.questions || []) {
      const a = answers[q.id]; if (!a) continue;
      const groups = new Map();
      for (const [w, c] of a.words) {
        let label = w;
        if (q.lang && detectMemoLang(w) !== q.lang) { const t = TR_CACHE.get(keyOf(q.lang, w)); if (t) label = t.replace(/[.。]$/, ""); }
        const k = label.normalize("NFC").toLowerCase();
        const g = groups.get(k) || { label, count: 0, variants: [] };
        g.count += c; if (!g.variants.includes(w)) g.variants.push(w);
        groups.set(k, g);
      }
      out[q.id] = { people: a.people, answers: a.words.reduce((n, [, c]) => n + c, 0), words: [...groups.values()].sort((x, y) => y.count - x.count).slice(0, 150) };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.questions, answers, tick]);
  const liveExtra = viewer ? null : { questions: questionsPub, clouds: cloudsMemo };
  const liveExtraKey = viewer ? "" : JSON.stringify(liveExtra);
  const liveExtraRef = useRef(liveExtra); liveExtraRef.current = liveExtra;
  const [viewPage, setViewPage] = useState(null);         // 보는 사람이 직접 고른 페이지(없으면 강사 화면을 따른다)
  const qList = viewer ? (host?.questions || []) : questionsPub;
  const cloudData = viewer ? (host?.clouds || {}) : cloudsMemo;
  const hostPage = viewer ? (host?.page || "memo") : doc.page;
  let page = viewer && !projector && viewPage ? viewPage : hostPage;
  if (page !== "memo" && !qList.some((q) => q.id === page)) page = "memo";
  const curQ = qList.find((q) => q.id === page) || null;
  const [qDraft, setQDraft] = useState(null);             // 새 질문을 적는 중
  const [qEdit, setQEdit] = useState(null);               // 질문 글을 고치는 중
  const [showCounts, setShowCounts] = useState(false);
  const setPage = (id) => {
    if (editing) commitEdit();
    if (viewer) setViewPage(id === hostPage ? null : id);
    else apply((d) => ({ ...d, page: id }), false);
  };
  const addQuestion = (text) => {
    const t = String(text || "").trim(); setQDraft(null); if (!t) return;
    const id = "q" + uid();
    apply((d) => ({ ...d, questions: [...d.questions, { id, text: t, lang: "" }], page: id }));
  };
  const updateQ = (id, patch) => apply((d) => ({ ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) }));
  const deleteQ = (id) => {
    if (!window.confirm(tx(["Delete this question page? (Answers already sent stay on the server until sharing ends.)", "이 질문 페이지를 지울까요? (이미 받은 답은 공유를 끝낼 때 함께 지워집니다.)", "要刪除此問題頁嗎？（已收到的回答會在結束分享時一併刪除。）"]))) return;
    apply((d) => ({ ...d, questions: d.questions.filter((q) => q.id !== id), page: "memo" }));
  };
  const shareRef = useRef(share); shareRef.current = share;
  const pushing = useRef({ busy: false, again: false, last: "" });
  const shareUrl = share ? `${location.origin}${location.pathname}?live=${share.room}` : "";
  const saveShare = (v) => { SHARE = v; try { v ? localStorage.setItem(SHARE_KEY, JSON.stringify(v)) : localStorage.removeItem(SHARE_KEY); } catch {} setShare(v); };
  const pushNow = useCallback(async () => {
    const sh = shareRef.current, ps = pushing.current; if (!sh || !liveApi) return;
    const body = JSON.stringify({ ...publicDoc(docRef.current), ...liveExtraRef.current });
    if (body === ps.last) return;
    if (body.length > 1_700_000) { setShareStatus({ at: 0, error: "big" }); return; }
    if (ps.busy) { ps.again = true; return; }
    ps.busy = true;
    try {
      const r = await liveApi.push(sh.room, sh.token, JSON.parse(body));
      if (r?.error === "gone" || r?.status === 403 || r?.status === 404) { saveShare(null); setShareStatus({ at: 0, error: "" }); flash(tx(["Live sharing ended.", "실시간 공유가 끝났습니다.", "即時分享已結束。"])); return; }
      if (r?.ok) { ps.last = body; setShareStatus({ at: Date.now(), error: "" }); } else setShareStatus((s) => ({ ...s, error: "net" }));
    } catch { setShareStatus((s) => ({ ...s, error: "net" })); }
    finally { ps.busy = false; if (ps.again) { ps.again = false; setTimeout(pushNow, 200); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveApi]);
  useEffect(() => { if (!share) return; const t = setTimeout(pushNow, 350); return () => clearTimeout(t); }, [doc, share, pushNow, liveExtraKey]);
  /* 연결이 잠깐 끊겼다면 다시 보낸다 */
  useEffect(() => { if (!share || !shareStatus.error || shareStatus.error === "big") return; const t = setTimeout(pushNow, 3000); return () => clearTimeout(t); }, [share, shareStatus, pushNow]);
  useEffect(() => {
    if (!shareOpen || !shareUrl) return;
    let alive = true;
    import("qrcode-generator").then((m) => {
      const qr = (m.default || m)(0, "M"); qr.addData(shareUrl); qr.make();
      if (alive) setQrSvg(qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }));
    }).catch(() => {});
    return () => { alive = false; };
  }, [shareOpen, shareUrl]);
  const startShare = async () => {
    if (editing) commitEdit();
    try {
      const r = await liveApi.open();
      if (!r?.room || !r?.token) throw new Error(r?.error || "open failed");
      pushing.current.last = "";
      saveShare({ room: r.room, token: r.token, startedAt: Date.now() });
      setShareOpen(true);
    } catch (e) {
      flash(tx(["Could not start live sharing. Check the access code and network.", "실시간 공유를 시작하지 못했습니다. 접근 코드와 인터넷 연결을 확인해 주세요.", "無法開始即時分享，請確認存取碼與網路。"]));
    }
  };
  const stopShare = async () => {
    if (!window.confirm(tx(["End live sharing? People watching will keep what they already saved.", "실시간 공유를 끝낼까요? 보던 사람들이 이미 저장한 메모는 남습니다.", "要結束即時分享嗎？觀看者已儲存的筆記會保留。"]))) return;
    const sh = share; saveShare(null); setShareOpen(false);
    try { await liveApi.close(sh.room, sh.token); } catch {}
  };
  const copyLink = async () => { try { await navigator.clipboard.writeText(shareUrl); flash(tx(["Link copied", "링크를 복사했습니다", "已複製連結"])); } catch { window.prompt("URL", shareUrl); } };
  const [nowTick, setNowTick] = useState(0);
  useEffect(() => { if (!share) return; const t = setInterval(() => setNowTick((n) => n + 1), 5000); return () => clearInterval(t); }, [share]);

  /* 강사도 공유하는 동안 보낸 메모를 받아 본다(3초마다) */
  useEffect(() => {
    if (viewer || !share || !liveApi) return;
    let alive = true, timer = null;
    const tick = async () => {
      try { const r = await liveApi.poll(share.room, 1e12, svRef.current, avRef.current); if (alive) { takeSubs(r); takeAnswers(r); } } catch {}
      if (alive) timer = setTimeout(tick, document.hidden ? 8000 : (docRef.current.page || "memo") !== "memo" ? 2000 : 3000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, share, liveApi]);
  useEffect(() => { if (!share && !viewer) { setSubs([]); svRef.current = 0; setPeek([]); setAnswers({}); avRef.current = 0; } }, [share, viewer]);
  const subName = (x) => x.name || `${tx(["Anonymous", "익명", "匿名"])} ${x.no}`;

  /* 보는 사람: 내 메모 보내기 — 가명은 안 써도 된다. 보낸 메모는 방 안의 모두가 본다 */
  const [nick, setNick] = useState(() => { try { return localStorage.getItem("gs:lec:nick") || ""; } catch { return ""; } });
  const [sending, setSending] = useState(false);
  const cidOf = () => {
    try {
      let v = localStorage.getItem(`gs:lec:cid:${room}`);
      if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : uid() + uid() + uid()); localStorage.setItem(`gs:lec:cid:${room}`, v); }
      return v;
    } catch { return (window.__lmCid ||= uid() + uid() + uid()); }
  };
  /* 아래쪽 보내기 칸 — 적고 [보내기]만 누르면 된다(상자 만들기·도구 고르기 없이) */
  const [quick, setQuick] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);       // 보는 사람: 필기 도구는 필요할 때만 펼친다
  const [sendState, setSendState] = useState(null);       // {kind:'busy'|'ok'|'err', msg}
  const submitDoc = async (d) => {
    setSendState({ kind: "busy" });
    try {
      try { localStorage.setItem("gs:lec:nick", nick.trim()); } catch {}
      const r = await liveApi.submit(room, cidOf(), nick.trim(), { cards: d.cards, links: d.links, ink: d.ink });
      if (!r.ok) throw Object.assign(new Error(r.error || "send"), { status: r.status });
      setMySubNo(r.no); svRef.current = Math.min(svRef.current, r.sv - 1);
      setSendState({ kind: "ok", at: Date.now() });
      return true;
    } catch (e) {
      const msg = e.status === 410 || e.message === "closed" ? tx(["Sharing has ended — memos can no longer be sent.", "공유가 끝나서 더 보낼 수 없습니다.", "分享已結束，無法再送出。"])
        : e.status === 413 ? tx(["Too long — please shorten it.", "너무 깁니다 — 조금 줄여 주세요.", "太長了，請縮短。"])
        : `${tx(["Could not send — tap Send again.", "보내지 못했습니다 — [보내기]를 다시 눌러 주세요.", "無法送出 — 請再按一次送出。"])}${e.status ? ` (${e.status})` : ""}`;
      setSendState({ kind: "err", msg });
      return false;
    }
  };
  /* 질문 페이지에서는 보내기 칸이 '답 보내기'가 된다 — 한 질문에 10개까지, 같은 말은 한 번만 센다 */
  const [myAns, setMyAns] = useState(() => { try { return JSON.parse(localStorage.getItem(`gs:lec:ans:${room}`) || "{}") || {}; } catch { return {}; } });
  useEffect(() => { if (viewer && room) { try { localStorage.setItem(`gs:lec:ans:${room}`, JSON.stringify(myAns)); } catch {} } }, [myAns, viewer, room]);
  const sendAnswer = async () => {
    const text = quick.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!text || !curQ) { setSendState({ kind: "err", msg: tx(["Type an answer first.", "먼저 답을 적어 주세요.", "請先輸入回答。"]) }); return; }
    setSendState({ kind: "busy" });
    try {
      const r = await liveApi.answer(room, cidOf(), curQ.id, text);
      if (!r.ok) throw Object.assign(new Error(r.error || "answer"), { status: r.status });
      setMyAns((m) => ({ ...m, [curQ.id]: [...(m[curQ.id] || []).filter((w) => w.toLowerCase() !== text.toLowerCase()), text] }));
      setQuick(""); setSendState({ kind: "ok", answer: true });
    } catch (e) {
      setSendState({ kind: "err", msg: e.status === 409 ? tx(["Up to 10 answers per question.", "한 질문에 10개까지 보낼 수 있습니다.", "每個問題最多 10 個回答。"])
        : e.status === 410 ? tx(["Sharing has ended.", "공유가 끝났습니다.", "分享已結束。"])
        : `${tx(["Could not send — try again.", "보내지 못했습니다 — 다시 해 주세요.", "無法送出 — 請再試一次。"])}${e.status ? ` (${e.status})` : ""}` });
    }
  };
  useEffect(() => { setSendState(null); }, [curQ?.id]);   // 페이지가 바뀌면 지난 '보냈습니다' 표시를 지운다
  const removeAnswer = async (w) => {
    if (!curQ) return;
    try { const r = await liveApi.unanswer(room, cidOf(), curQ.id, w); if (r.ok) setMyAns((m) => ({ ...m, [curQ.id]: (m[curQ.id] || []).filter((x) => x !== w) })); } catch {}
  };
  const sendQuick = async () => {
    if (editing) commitEdit();
    const text = quick.trim();
    let next = docRef.current;
    if (text) {
      /* 새 상자는 내 화면의 강사 메모 아래에 차례로 쌓는다 */
      const all = [...(host?.cards || []), ...next.cards];
      const bottom = all.length ? Math.max(...all.map((c) => c.y + (sizes[c.id]?.h || 70))) : 40;
      const left = all.length ? Math.min(...all.map((c) => c.x)) : 40;
      const card = { id: uid(), x: Math.round(left), y: Math.round(bottom + 24), w: 300, size: 18, color: COLORS[1].c, text, tr: {} };
      next = { ...next, cards: [...next.cards, card] };
      apply(next);
      setQuick("");
      if (followRef.current) setNeedFit(true);
    }
    if (!next.cards.some((c) => c.text.trim()) && !next.ink.length) { setSendState({ kind: "err", msg: tx(["Type a memo first.", "먼저 메모를 적어 주세요.", "請先輸入筆記。"]) }); return; }
    await submitDoc(next);
  };
  const unsendMine = async () => {
    if (!window.confirm(tx(["Take back the memo you sent?", "보낸 메모를 거둘까요?", "要收回已送出的筆記嗎？"]))) return;
    try { const r = await liveApi.unsubmit(room, cidOf()); if (r.ok) { setMySubNo(null); svRef.current = 0; setSendState(null); } } catch {}
  };
  /* 강사: 보낸 메모를 내 메모로 가져오기(모두의 화면에 뜨고 번역도 붙는다) · 내리기 */
  const importSub = (x) => {
    const xs = [...doc.cards.map((c) => c.x + (sizes[c.id]?.w || c.w)), 0], ys = doc.cards.map((c) => c.y);
    const minX = Math.min(...x.cards.map((c) => c.x), ...x.ink.flatMap((st) => st.pts.map((p) => p[0])), 0);
    const minY = Math.min(...x.cards.map((c) => c.y), ...x.ink.flatMap((st) => st.pts.map((p) => p[1])), 0);
    const dx = Math.max(...xs) + 60 - minX, dy = (ys.length ? Math.min(...ys) : 40) - minY;
    const map = {};
    const cards = x.cards.map((c) => { const id = uid(); map[c.id] = id; return { ...c, id, x: c.x + dx, y: c.y + dy, tr: {}, from: subName(x) }; });
    const links = x.links.filter((l) => map[l.a] && map[l.b]).map((l) => ({ id: uid(), a: map[l.a], b: map[l.b] }));
    const ink = x.ink.map((st) => ({ ...st, id: uid(), pts: st.pts.map((p) => [p[0] + dx, p[1] + dy, p[2]]) }));
    apply((d) => ({ ...d, cards: [...d.cards, ...cards], links: [...d.links, ...links], ink: [...d.ink, ...ink] }));
    setNeedFit(true);
    setPeek((p) => p.filter((n) => n !== x.no));          // 가져온 뒤에는 겹쳐 보기를 꺼서 같은 상자가 두 번 보이지 않게
    flash(tx(["Added to your memo.", "내 메모에 가져왔습니다.", "已加入我的筆記。"]));
  };
  const removeSub = async (x) => {
    if (!window.confirm(tx([`Remove ${subName(x)}’s memo for everyone?`, `${subName(x)}의 메모를 모두의 화면에서 내릴까요?`, `要從所有人的畫面移除 ${subName(x)} 的筆記嗎？`]))) return;
    try { await liveApi.remove(share.room, share.token, x.no); svRef.current = 0; } catch {}
  };

  /* ── 보는 사람: 내 메모로 저장 ─────────────────────────────── */
  const mergedForViewer = () => {
    const h = host || emptyMemo();
    const title = `${h.title || tx(["Lecture", "강의", "講課"])} · ${tx(["my notes", "내 메모", "我的筆記"])}`;
    return normalizeMemo({ id: savedId || uid(), title, cards: [...h.cards, ...doc.cards], links: [...h.links, ...doc.links], ink: [...h.ink, ...doc.ink], show: showSet });
  };
  const saveMine = async () => {
    if (editing) commitEdit();
    const m = { ...mergedForViewer(), savedAt: new Date().toISOString() };
    try {
      localStorage.setItem(DOC_KEY(m.id), JSON.stringify(m));
      let idx = []; try { idx = JSON.parse(localStorage.getItem(IDX_KEY) || "[]") || []; } catch {}
      idx = [{ id: m.id, title: m.title, savedAt: m.savedAt }, ...idx.filter((x) => x.id !== m.id)];
      localStorage.setItem(IDX_KEY, JSON.stringify(idx));
      localStorage.setItem(LAST_KEY, m.id);
      setSavedId(m.id);
      flash(tx(["Saved on this device — find it in Lecture memo › Memos.", "이 기기에 저장했습니다 — 강의 메모의 ‘메모 목록’에서 열 수 있습니다.", "已儲存在此裝置 — 可在講課筆記的「筆記列表」開啟。"]));
    } catch { flash(tx(["This browser cannot save. Use “Save as file”.", "이 브라우저에서는 저장할 수 없습니다. ‘파일로 저장’을 쓰세요.", "此瀏覽器無法儲存，請使用「存成檔案」。"])); }
  };
  const exportMine = () => downloadMemo(mergedForViewer());

  /* ── 글로 복사 — 메모를 읽기 쉬운 글로 만들어 카카오톡·메모 앱에 붙여 넣게 한다 ── */
  const [textOut, setTextOut] = useState(null);           // 미리 보기 창에 띄울 글
  const cardsAsText = (cards, { srcShown, langs }) => [...cards]
    .filter((c) => c.text.trim())
    .sort((a, b) => (Math.abs(a.y - b.y) > 30 ? a.y - b.y : a.x - b.x))     // 위에서 아래로, 같은 줄이면 왼쪽부터
    .map((c) => {
      const src = detectMemoLang(c.text), key = (lang) => keyOf(lang, c.text.trim());
      const trs = langs.filter((l) => l !== src).map((l) => {
        const e = c.tr?.[l]; return e?.text && e.key === key(l) ? `   ${LANG_BY_ID[l].tag}: ${e.text}` : null;
      }).filter(Boolean);
      const head = srcShown || !trs.length ? `• ${c.text.trim()}` : `•${trs.shift().replace(/^ {2}/, "")}`;
      return [head, ...trs].join("\n");
    }).join("\n\n");
  const buildText = () => {
    const date = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
    const langs = MEMO_LANGS.map((l) => l.id).filter((id) => showSet[id]);
    if (viewer) {
      const h = host || emptyMemo();
      const parts = [`${h.title || tx(["Lecture memo", "강의 메모", "講課筆記"])} — ${date}`];
      const hostText = cardsAsText(h.cards, { srcShown: h.src !== "hide", langs });
      if (hostText) parts.push(`[${tx(["Lecturer’s memo", "강사 메모", "講師筆記"])}]\n${hostText}`);
      const mine = cardsAsText(doc.cards, { srcShown: true, langs: [] });
      if (mine) parts.push(`[${tx(["My notes", "내 메모", "我的筆記"])}]\n${mine}`);
      return parts.join("\n\n");
    }
    const body = cardsAsText(doc.cards, { srcShown: true, langs: translate ? langs : [] });
    return [`${doc.title || tx(["Lecture memo", "강의 메모", "講課筆記"])} — ${date}`, body].filter(Boolean).join("\n\n");
  };
  const openTextOut = () => { if (editing) commitEdit(); setTextOut(buildText()); setDrawer(false); };
  const copyText = async () => {
    try { await navigator.clipboard.writeText(textOut); flash(tx(["Copied — paste it into a chat or notes app.", "복사했습니다 — 카카오톡이나 메모 앱에 붙여 넣으세요.", "已複製 — 可貼到聊天或筆記 App。"])); setTextOut(null); }
    catch { flash(tx(["Select the text and copy it.", "글을 길게 눌러 전체 선택 후 복사해 주세요.", "請長按全選後複製。"])); }
  };
  const shareText = async () => { try { await navigator.share({ text: textOut }); setTextOut(null); } catch {} };

  /* ── 그리기 ─────────────────────────────── */
  const selCard = sel?.kind === "card" ? doc.cards.find((c) => c.id === sel.id) : null;
  const selLink = sel?.kind === "link" ? doc.links.find((l) => l.id === sel.id) : null;
  const cardById = useMemo(() => Object.fromEntries(allCards.map((c) => [c.id, c])), [allCards]);
  const editingNew = editing && !doc.cards.some((c) => c.id === editing.id) ? editing.card : null;
  const cardsToDraw = editingNew ? [...allCards, editingNew] : allCards;

  const linkGeom = (l) => {
    const a = cardById[l.a], b = cardById[l.b]; if (!a || !b) return null;
    const ra = rectOf(a), rb = rectOf(b);
    const p = edgeToward(ra, rb.x + rb.w / 2, rb.y + rb.h / 2, 4), q = edgeToward(rb, ra.x + ra.w / 2, ra.y + ra.h / 2, 10);
    return { p, q, mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } };
  };

  const toolBtn = (id, label, icon) => (
    <button type="button" key={id} aria-pressed={mode === id} title={label}
      onClick={() => { if (editing) commitEdit(); setMode(id); setPendingLink(null); if (id === "pen" || id === "hi" || id === "erase") setSel(null); }}
      style={{ ...S.tool, ...(mode === id ? S.toolOn : null) }}>
      <span style={{ fontSize: 15, lineHeight: 1 }}>{icon}</span><span className="lm-tool-label">{label}</span>
    </button>
  );
  const curInkColor = mode === "hi" ? hiColor : color;
  const pickColor = (c) => {
    if (mode === "hi") setHiColor(c); else setColor(c);
    if (selCard && !inkMode) updateCard(selCard.id, { color: c });
  };

  const hint = mode === "text" ? tx(["Tap an empty spot to add a memo box. Tap a box to edit it.", "빈 곳을 누르면 메모 상자가 생깁니다. 상자를 누르면 고칩니다.", "點選空白處新增筆記框；點選筆記框可編輯。"])
    : mode === "connect" ? (pendingLink ? tx(["Now tap the box to connect to.", "이어 줄 상자를 누르세요.", "請點選要連接的筆記框。"]) : tx(["Tap the first box, then the second.", "첫 상자를 누르고, 이어서 둘째 상자를 누르세요.", "先點第一個筆記框，再點第二個。"]))
    : null;

  return (
    <div ref={rootRef} className="lm-root" data-notrans="" style={{ ...S.root, ...(present ? S.rootPresent : null) }}>
      <style>{CSS}</style>

      {!present && (
        <div className="lm-toolbar" style={S.toolbar}>
          {viewer ? (
            <div style={S.group}>
              <span style={{ ...S.liveDot, background: liveState === "live" ? "#2E9D5B" : liveState === "connecting" ? C.gold : C.faint }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, padding: "0 4px", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {host?.title || tx(["Live lecture memo", "실시간 강의 메모", "即時講課筆記"])}
              </span>
              <span style={{ fontSize: 11.5, color: C.mute, paddingRight: 6, whiteSpace: "nowrap" }}>
                {liveState === "live" ? tx(["live", "실시간", "即時"]) : liveState === "connecting" ? tx(["connecting…", "연결 중…", "連線中…"]) : liveState === "error" ? tx(["reconnecting…", "다시 연결 중…", "重新連線中…"]) : tx(["sharing ended", "공유 끝남", "分享已結束"])}
              </span>
            </div>
          ) : (
            <div style={S.group}>
              <button type="button" style={S.tool} onClick={() => setDrawer((v) => !v)} title={tx(["My lecture memos", "내 강의 메모", "我的講課筆記"])}>
                <span style={{ fontSize: 15 }}>📂</span><span className="lm-tool-label">{tx(["Memos", "메모 목록", "筆記列表"])}</span>
              </button>
              <input value={doc.title} onChange={(e) => apply((d) => ({ ...d, title: e.target.value }), false)}
                placeholder={tx(["Lecture title", "강의 제목", "講課標題"])} style={S.title} />
            </div>
          )}
          {viewer && (
            <div style={S.group}>
              <button type="button" style={{ ...S.tool, background: C.pine, color: "#fff" }} onClick={saveMine}>💾 <span>{savedId ? tx(["Save again", "다시 저장", "再次儲存"]) : tx(["Save my memo", "내 메모 저장", "儲存我的筆記"])}</span></button>
              <button type="button" style={{ ...S.tool, fontWeight: 700 }} onClick={openTextOut}>📝 <span>{tx(["Copy as text", "글로 복사", "複製文字"])}</span></button>
              <button type="button" style={S.tool} onClick={exportMine} title={tx(["Save as file", "파일로 저장", "存成檔案"])}>⬇<span className="lm-tool-label">{tx(["File", "파일", "檔案"])}</span></button>
              {savedId && <button type="button" style={S.tool} onClick={() => { location.href = `${location.pathname}?lecture=1`; }}>📂<span className="lm-tool-label">{tx(["My memos", "내 메모 목록", "我的筆記"])}</span></button>}
            </div>
          )}
          {viewer && liveState !== "gone" && (
            <div style={S.group}>
              <button type="button" aria-pressed={subsOpen} style={{ ...S.tool, ...(subsOpen ? S.toolOn : null) }} onClick={() => setSubsOpen((v) => !v)}>👥 <span>{subs.length}</span></button>
            </div>
          )}
          {!viewer && liveApi && (
            <div style={S.group}>
              {share ? (
                <button type="button" style={{ ...S.tool, color: "#1F7A45", fontWeight: 700 }} onClick={() => setShareOpen(true)} title={tx(["Live sharing", "실시간 공유", "即時分享"])}>
                  <span style={{ ...S.liveDot, background: shareStatus.error ? C.red : "#2E9D5B" }} />📡 {share.room.toUpperCase()}
                </button>
              ) : null}
              {share ? (
                <button type="button" aria-pressed={subsOpen} style={{ ...S.tool, ...(subsOpen ? S.toolOn : null) }} onClick={() => setSubsOpen((v) => !v)} title={tx(["Memos sent by viewers", "보는 사람들이 보낸 메모", "觀看者送出的筆記"])}>👥 <span>{subs.length}</span></button>
              ) : (
                <button type="button" style={S.tool} onClick={startShare} title={tx(["Show this memo live on other screens via QR", "QR로 다른 화면에 실시간으로 보여 주기", "以 QR 碼在其他畫面即時顯示"])}>📡<span className="lm-tool-label">{tx(["Live share", "실시간 공유", "即時分享"])}</span></button>
              )}
            </div>
          )}
          {viewer && (
            <div style={S.group}>
              <button type="button" aria-pressed={toolsOpen} style={{ ...S.tool, ...(toolsOpen ? S.toolOn : null) }} onClick={() => { setToolsOpen((v) => !v); if (toolsOpen) setMode("select"); }}>✎ <span>{tx(["Draw", "필기", "手寫"])}</span></button>
            </div>
          )}
          {page === "memo" && (!viewer || toolsOpen) && <>
          <div style={S.group}>
            {toolBtn("select", tx(["Select", "선택", "選取"]), "↖")}
            {toolBtn("text", tx(["Memo box", "메모 상자", "筆記框"]), "▭")}
            {toolBtn("connect", tx(["Connect", "연결", "連接"]), "↗")}
          </div>
          <div style={S.group}>
            {toolBtn("pen", tx(["Pen", "펜", "筆"]), "✎")}
            {toolBtn("hi", tx(["Highlighter", "형광펜", "螢光筆"]), "▮")}
            {toolBtn("erase", tx(["Eraser", "지우개", "橡皮擦"]), "⌫")}
          </div>
          <div style={S.group}>
            {COLORS.map((c) => (
              <button type="button" key={c.id} aria-label={c.id} onClick={() => pickColor(c.c)}
                style={{ ...S.dot, background: c.c, boxShadow: (selCard && !inkMode ? selCard.color : curInkColor) === c.c ? `0 0 0 2px #fff, 0 0 0 4px ${C.ink}` : "none" }} />
            ))}
            {inkMode && mode !== "erase" && [0, 1, 2].map((i) => (
              <button type="button" key={i} aria-pressed={widthIdx === i} onClick={() => setWidthIdx(i)} title={tx([["Thin", "Medium", "Thick"][i], ["얇게", "보통", "굵게"][i], ["細", "中", "粗"][i]])}
                style={{ ...S.tool, ...(widthIdx === i ? S.toolOn : null), padding: "0 8px" }}>
                <span style={{ display: "inline-block", width: 18, height: Math.max(2, (mode === "hi" ? HI_W : PEN_W)[i] / (mode === "hi" ? 3 : 1)), borderRadius: 3, background: widthIdx === i ? "#fff" : C.ink2 }} />
              </button>
            ))}
          </div>
          <div style={S.group}>
            <button type="button" style={S.tool} onClick={undo} disabled={!hist.past.length} title={tx(["Undo", "되돌리기", "復原"])}>↶</button>
            <button type="button" style={S.tool} onClick={redo} disabled={!hist.future.length} title={tx(["Redo", "다시 하기", "重做"])}>↷</button>
          </div>
          </>}
          <div style={S.group}>
            <button type="button" style={S.tool} onClick={() => zoomAt(1 / 1.2)}>−</button>
            <button type="button" style={{ ...S.tool, minWidth: 52 }} onClick={() => setView((v) => ({ ...v, k: 1 }))}>{Math.round(view.k * 100)}%</button>
            <button type="button" style={S.tool} onClick={() => zoomAt(1.2)}>＋</button>
            <button type="button" style={{ ...S.tool, ...(viewer && follow ? S.toolOn : null) }} onClick={() => { fitView(); if (viewer) setFollow(true); }} title={viewer ? tx(["Follow the lecturer (always fit)", "강사 화면 따라가기(늘 전체 보기)", "跟隨講師（永遠顯示全部）"]) : tx(["Fit to screen", "화면에 맞추기", "符合畫面"])}>⤢<span className="lm-tool-label">{viewer ? tx(["Follow", "따라가기", "跟隨"]) : tx(["Fit", "맞춤", "符合"])}</span></button>
            <button type="button" style={S.tool} onClick={togglePresent} title={tx(["Presentation view", "발표 보기", "簡報檢視"])}>⛶<span className="lm-tool-label">{tx(["Present", "발표 보기", "簡報"])}</span></button>
          </div>
          {viewer ? (
            <div style={S.group} title={tx(["Languages to show", "보여 줄 언어", "顯示語言"])}>
              <span style={S.groupLabel}>🌐</span>
              {MEMO_LANGS.filter((l) => (host?.show || DEFAULT_SHOW)[l.id] || host?.cards.some((c) => detectMemoLang(c.text) === l.id)).map((l) => (
                <button type="button" key={l.id} aria-pressed={!!showSet[l.id]}
                  onClick={() => setViewShow({ ...showSet, [l.id]: !showSet[l.id] })}
                  style={{ ...S.chip, ...(showSet[l.id] ? S.chipOn : null) }}>{l.label}</button>
              ))}
            </div>
          ) : translate ? (
            <div style={S.group} title={tx(["Languages shown under each memo box", "메모 상자 아래 보여 줄 번역 언어", "筆記框下方顯示的翻譯語言"])}>
              <span style={S.groupLabel}>🌐 {tx(["Translate", "번역", "翻譯"])}</span>
              {MEMO_LANGS.map((l) => (
                <button type="button" key={l.id} aria-pressed={!!doc.show[l.id]}
                  onClick={() => apply((d) => ({ ...d, show: { ...d.show, [l.id]: !d.show[l.id] } }))}
                  style={{ ...S.chip, ...(doc.show[l.id] ? S.chipOn : null) }}>{l.label}</button>
              ))}
            </div>
          ) : null}
          {!viewer && translate && (
            <div style={S.group} title={tx(["How the text you typed is shown when a translation is attached", "번역이 붙을 때 내가 친 글(원문)을 어떻게 보일지", "附上翻譯時，原文如何顯示"])}>
              <span style={S.groupLabel}>{tx(["Original", "원문", "原文"])}</span>
              {[["small", tx(["Small", "작게", "小"])], ["normal", tx(["Normal", "보통", "一般"])], ["hide", tx(["Hide", "숨김", "隱藏"])]].map(([id, label]) => (
                <button type="button" key={id} aria-pressed={doc.src === id} onClick={() => apply((d) => ({ ...d, src: id }))}
                  style={{ ...S.chip, ...(doc.src === id ? S.chipOn : null) }}>{label}</button>
              ))}
            </div>
          )}
          {viewer || translate ? null : (
            <div style={{ ...S.group, borderStyle: "dashed", color: C.faint, fontSize: 12, padding: "0 10px" }}>
              🌐 {tx(["Translation is in the interpreter edition", "번역은 통역판에서 쓸 수 있습니다", "翻譯功能在口譯版中提供"])}
            </div>
          )}
        </div>
      )}

      {/* 페이지 탭 — 📝 메모 + 질문(단어 구름)들. 이전 질문도 지우지 않고 바로 다시 본다 */}
      {!present && liveApi && (!viewer || qList.length > 0) && (
        <div className="lm-tabs" style={S.tabs} data-lm-ui="">
          <button type="button" aria-pressed={page === "memo"} onClick={() => setPage("memo")} style={{ ...S.tab, ...(page === "memo" ? S.tabOn : null) }}>📝 {tx(["Memo", "메모", "筆記"])}</button>
          {qList.map((q, i) => (
            <button type="button" key={q.id} aria-pressed={page === q.id} onClick={() => setPage(q.id)} title={q.text}
              style={{ ...S.tab, ...(page === q.id ? S.tabOn : null), ...(viewer && hostPage === q.id && page !== q.id ? { borderColor: C.gold } : null) }}>
              ☁ {i + 1}. {q.text.length > 18 ? q.text.slice(0, 17) + "…" : q.text}{(cloudData[q.id]?.people || 0) > 0 ? ` · ${cloudData[q.id].people}` : ""}
            </button>
          ))}
          {!viewer && (qDraft == null
            ? <button type="button" onClick={() => setQDraft("")} style={{ ...S.tab, borderStyle: "dashed", color: C.gold, fontWeight: 700 }}>＋ {tx(["Question (word cloud)", "질문 (단어 구름)", "問題（文字雲）"])}</button>
            : <input autoFocus value={qDraft} onChange={(e) => setQDraft(e.target.value)} placeholder={tx(["Type the question and press Enter", "질문을 적고 엔터", "輸入問題後按 Enter"])}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); addQuestion(qDraft); } if (e.key === "Escape") setQDraft(null); }}
                onBlur={() => addQuestion(qDraft)} style={{ ...S.title, width: 280, fontSize: 13 }} />)}
          {viewer && viewPage && <button type="button" onClick={() => setViewPage(null)} style={{ ...S.tab, color: C.gold, borderColor: C.gold }}>↺ {tx(["Follow the lecturer", "강사 화면 따라가기", "跟隨講師"])}</button>}
        </div>
      )}

      {page !== "memo" && curQ && (() => {
        const cd = cloudData[curQ.id] || { people: 0, answers: 0, words: [] };
        const big = present;
        const trLines = Object.entries(curQ.tr || {}).filter(([l]) => (viewer ? showSet[l] : true) && l !== detectMemoLang(curQ.text));
        return (
          <div className="lm-cloudpage" style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", background: C.canvas, position: "relative" }}>
            <div style={{ textAlign: "center", padding: big ? "34px 28px 6px" : "18px 16px 4px" }}>
              {!viewer && qEdit != null
                ? <input autoFocus value={qEdit} onChange={(e) => setQEdit(e.target.value)} onBlur={() => { if (qEdit.trim()) updateQ(curQ.id, { text: qEdit.trim() }); setQEdit(null); }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur(); if (e.key === "Escape") setQEdit(null); }}
                    style={{ ...S.title, width: "min(720px, 90%)", fontSize: 22, textAlign: "center" }} />
                : <div style={{ fontSize: big ? 44 : 26, fontWeight: 800, color: C.ink, lineHeight: 1.25, wordBreak: "break-word" }}>{curQ.text}</div>}
              {trLines.map(([l, t]) => <div key={l} style={{ fontSize: big ? 26 : 16, color: C.ink2, marginTop: 4, lineHeight: l === "th" || l === "km" ? 1.7 : 1.35 }}><span style={{ ...S.tag, marginRight: 6, verticalAlign: "middle" }}>{LANG_BY_ID[l].tag}</span>{t}</div>)}
              <div style={{ fontSize: big ? 16 : 12.5, color: C.mute, marginTop: 8 }}>
                {tx(["People", "참여", "參與"])} {cd.people || 0} · {tx(["Answers", "답", "回答"])} {cd.answers || 0}
                {viewer && liveState === "live" && !projector ? ` · ${tx(["Answer below ↓", "아래에서 답을 보내세요 ↓", "請在下方回答 ↓"])}` : ""}
              </div>
            </div>
            <div style={{ flex: 1, minHeight: 160, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <WordCloud words={cd.words} big={big} showCounts={showCounts}
                emptyText={viewer ? tx(["No answers yet — be the first!", "아직 답이 없습니다 — 첫 답을 보내 보세요!", "還沒有回答 — 來當第一個吧！"]) : share ? tx(["Waiting for answers… (QR on 📡)", "답을 기다리는 중… (📡에서 QR을 보여 주세요)", "等待回答中…（在 📡 顯示 QR 碼）"]) : ""} />
            </div>
            {!viewer && !present && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center", padding: "10px 12px 14px", borderTop: `1px solid ${C.rule}`, background: "#fff" }}>
                {!share && <button type="button" onClick={startShare} style={{ ...S.small, background: C.pine, color: "#fff", borderColor: C.pine, fontWeight: 700 }}>📡 {tx(["Start live sharing to receive answers", "답을 받으려면 실시간 공유 시작", "開始即時分享以接收回答"])}</button>}
                {translate && <div style={{ ...S.group, minHeight: 34 }} title={tx(["Translate answers into one language and merge the same words", "답을 한 언어로 번역해 같은 말끼리 합치기", "把回答翻成同一語言並合併相同的詞"])}>
                  <span style={S.groupLabel}>{tx(["Merge in", "모으는 언어", "合併語言"])}</span>
                  {[["", tx(["As typed", "원래 말 그대로", "原文"])], ...MEMO_LANGS.map((l) => [l.id, l.label])].map(([id, label]) => (
                    <button type="button" key={id || "raw"} aria-pressed={(curQ.lang || "") === id} onClick={() => updateQ(curQ.id, { lang: id })}
                      style={{ ...S.chip, ...((curQ.lang || "") === id ? S.chipOn : null) }}>{label}</button>
                  ))}
                </div>}
                <button type="button" aria-pressed={showCounts} onClick={() => setShowCounts((v) => !v)} style={{ ...S.small, ...(showCounts ? { background: C.sageSoft, borderColor: C.sage } : null) }}># {tx(["Counts", "숫자 보기", "顯示次數"])}</button>
                <button type="button" onClick={() => setQEdit(curQ.text)} style={S.small}>✎ {tx(["Edit question", "질문 고치기", "編輯問題"])}</button>
                <button type="button" onClick={() => deleteQ(curQ.id)} style={{ ...S.small, color: C.red }}>🗑 {tx(["Delete page", "페이지 지우기", "刪除此頁"])}</button>
              </div>
            )}
          </div>
        );
      })()}

      <div ref={boardRef} className="lm-board" style={{ ...S.board, cursor: mode === "text" ? "copy" : inkMode ? "crosshair" : "default", ...(page !== "memo" && curQ ? { display: "none" } : null) }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
        <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          {/* 연결선 — 상자 아래에 깐다 */}
          <svg style={S.svg}>
            <g transform={`translate(${SVG_HALF} ${SVG_HALF})`}>
            <defs>
              <marker id="lm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={C.sage} />
              </marker>
              <marker id="lm-arrow-on" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={C.gold} />
              </marker>
            </defs>
            {[...hostLinks.map((l) => ({ ...l, ro: true })), ...doc.links].map((l) => {
              const g = linkGeom(l); if (!g) return null;
              const on = selLink?.id === l.id;
              return <g key={l.id} data-link-id={l.ro ? undefined : l.id} style={{ cursor: l.ro ? "default" : "pointer" }}>
                <line x1={g.p.x} y1={g.p.y} x2={g.q.x} y2={g.q.y} stroke="transparent" strokeWidth={18} pointerEvents="stroke" />
                <line x1={g.p.x} y1={g.p.y} x2={g.q.x} y2={g.q.y} stroke={on ? C.gold : C.sage} strokeWidth={on ? 2.6 : 2} markerEnd={`url(#${on ? "lm-arrow-on" : "lm-arrow"})`} />
              </g>;
            })}
            </g>
          </svg>

          {cardsToDraw.map((c) => {
            const isSel = sel?.kind === "card" && sel.id === c.id, isEdit = editing?.id === c.id;
            const liveTr = !c.ro || (c.peekNo && translate);      // 강사 화면에서 겹쳐 본 보낸 메모도 번역을 기다린다
            const lines = (translate || c.ro) && c.text.trim() && !isEdit ? targetsOf(c).filter((lang) => liveTr || c.tr?.[lang]?.text) : [];
            /* 번역이 붙으면 원문은 강사 설정대로(작게·보통·숨김), 번역은 크게 */
            const srcMode = lines.length ? ((c.ro && !c.peekNo ? host?.src : viewer ? "normal" : doc.src) || "small") : "normal";
            const trSize = srcMode === "normal" ? Math.round(c.size * 0.8) : c.size;
            return (
              <div key={c.id} data-card-id={c.id} ref={(el) => { if (el) cardEls.current[c.id] = el; else delete cardEls.current[c.id]; }}
                className="lm-card"
                style={{ ...S.card, left: c.x, top: c.y, width: c.w, borderLeftColor: c.color, ...(c.ro ? { cursor: mode === "connect" ? "pointer" : "default", background: "#FBFCFE" } : null), ...(c.peekNo ? { borderStyle: "dashed", borderColor: C.gold, borderLeftStyle: "solid", background: "#FFFDF7" } : null),
                  outline: pendingLink === c.id ? `2.5px dashed ${C.gold}` : isSel ? `2px solid ${C.pine2}` : "none", outlineOffset: 2 }}
                onDoubleClick={() => { if (!inkMode && !c.ro) editCard(c); }}>
                {isEdit ? (
                  <textarea data-lm-ui="" autoFocus value={editing.value} rows={Math.max(2, editing.value.split("\n").length)}
                    placeholder={tx(["Type here (Korean, English, …)", "여기에 적으세요", "在此輸入"])}
                    onChange={(e) => { const value = e.target.value; if (editingRef.current) editingRef.current = { ...editingRef.current, value }; setEditing((ed) => (ed ? { ...ed, value } : ed)); }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); commitEdit(); } if (e.key === "Escape") { e.preventDefault(); commitEdit(); } }}
                    style={{ ...S.textarea, fontSize: Math.min(c.size, 16), color: c.color }} />
                ) : (
                  <>
                    {(c.peekNo || c.from) && <div style={S.fromTag}>✎ {c.peekNo ? subName(subs.find((x) => x.no === c.peekNo) || { no: c.peekNo }) : c.from}</div>}
                    {srcMode !== "hide" && <div style={srcMode === "small"
                      ? { fontSize: Math.max(11, Math.round(c.size * 0.6)), fontWeight: 500, color: C.mute, whiteSpace: "pre-wrap", lineHeight: 1.35, wordBreak: "break-word" }
                      : { fontSize: c.size, fontWeight: 600, color: c.color, whiteSpace: "pre-wrap", lineHeight: 1.4, wordBreak: "break-word" }}>{c.text}</div>}
                  </>
                )}
                {isEdit && (
                  <div data-lm-ui="" style={{ display: "flex", gap: 6, marginTop: 6, justifyContent: "flex-end" }}>
                    <button type="button" style={S.small} onClick={commitEdit}>✓ {tx(["Done", "완료", "完成"])}</button>
                  </div>
                )}
                {lines.length > 0 && (
                  <div style={srcMode === "hide" ? { display: "grid", gap: 6 } : { marginTop: 6, borderTop: `1px solid ${C.rule}`, paddingTop: 5, display: "grid", gap: srcMode === "small" ? 6 : 4 }}>
                    {lines.map((lang) => {
                      const key = keyOf(lang, c.text.trim()), entry = c.tr?.[lang];
                      const ok = entry?.key === key, bad = !ok && liveTr && failed.current.has(key);
                      if (!liveTr && !ok && !entry?.text) return null;
                      return (
                        <div key={lang} style={{ display: "flex", gap: 7, alignItems: "baseline", fontSize: trSize, fontWeight: srcMode === "normal" ? 400 : 600, lineHeight: lang === "th" || lang === "km" ? 1.65 : 1.4 }}>
                          <span style={S.tag}>{LANG_BY_ID[lang].tag}</span>
                          {ok ? <span style={{ color: srcMode === "normal" ? C.ink2 : c.color, whiteSpace: "pre-wrap", wordBreak: "break-word", flex: 1 }}>{entry.text}</span>
                            : bad ? <span style={{ color: C.red, fontSize: 12 }}>{tx(["Translation failed", "번역 실패", "翻譯失敗"])} <button type="button" data-lm-ui="" style={S.small} onClick={() => retry(key)}>↻ {tx(["Retry", "다시", "重試"])}</button></span>
                            : <span className="lm-wait" style={{ color: C.faint }}>{entry?.text ? <span style={{ opacity: 0.55 }}>{entry.text} </span> : null}…</span>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* 필기 — 맨 위에 얹는다(형광펜이 글자 위에 칠해지도록) */}
          {[true, false].map((hiLayer) => (
            <svg key={hiLayer ? "hi" : "pen"} style={{ ...S.svg, ...(hiLayer ? { mixBlendMode: "multiply" } : null) }}>
              <g transform={`translate(${SVG_HALF} ${SVG_HALF})`}>
                {[...hostInk, ...doc.ink, ...(live ? [live] : [])].filter((s) => !!s.hi === hiLayer).map((s) => (
                  <path key={s.id} d={inkPath(s.pts)} fill="none" stroke={s.color} strokeWidth={s.w}
                    strokeLinecap={s.hi ? "butt" : "round"} strokeLinejoin="round" opacity={s.hi ? 0.4 : 0.95} />
                ))}
              </g>
            </svg>
          ))}
        </div>

        {/* 고른 상자의 작은 도구 막대 */}
        {selCard && !editing && !inkMode && mode !== "connect" && (
          <div data-lm-ui="" style={{ ...S.float, left: Math.max(6, view.x + selCard.x * view.k), top: Math.max(6, view.y + selCard.y * view.k - 46) }}>
            <button type="button" style={S.small} onClick={() => editCard(selCard)}>✎ {tx(["Edit", "고치기", "編輯"])}</button>
            <button type="button" style={S.small} onClick={() => updateCard(selCard.id, { size: stepFont(selCard.size, -1) })}>A−</button>
            <button type="button" style={S.small} onClick={() => updateCard(selCard.id, { size: stepFont(selCard.size, 1) })}>A+</button>
            <button type="button" style={S.small} title={tx(["Narrower", "좁게", "變窄"])} onClick={() => updateCard(selCard.id, { w: Math.max(160, selCard.w - 40) })}>⟷−</button>
            <button type="button" style={S.small} title={tx(["Wider", "넓게", "變寬"])} onClick={() => updateCard(selCard.id, { w: Math.min(760, selCard.w + 40) })}>⟷+</button>
            <button type="button" style={S.small} onClick={() => { setMode("connect"); setPendingLink(selCard.id); }}>↗ {tx(["Connect", "연결", "連接"])}</button>
            <button type="button" style={{ ...S.small, color: C.red }} onClick={deleteSel}>🗑</button>
          </div>
        )}
        {selLink && (() => { const g = linkGeom(selLink); if (!g) return null; return (
          <div data-lm-ui="" style={{ ...S.float, left: view.x + g.mid.x * view.k - 40, top: view.y + g.mid.y * view.k - 44 }}>
            <button type="button" style={{ ...S.small, color: C.red }} onClick={deleteSel}>🗑 {tx(["Remove line", "연결 지우기", "刪除連線"])}</button>
          </div>); })()}

        {hint && !present && <div style={S.hint}>{hint}</div>}
        {viewer && (liveState === "closed") && !present && <div style={{ ...S.hint, top: hint ? 46 : 10, background: C.gold }}>{tx(["The lecturer ended sharing. Your notes are still here — save them with 💾.", "강사가 공유를 끝냈습니다. 내 메모는 남아 있으니 💾로 저장하세요.", "講師已結束分享。你的筆記仍在，請用 💾 儲存。"])}</div>}
        {!allCards.length && !doc.ink.length && !hostInk.length && !editing && (
          <div style={S.empty}>
            <div style={{ fontSize: 28, marginBottom: 8 }}>📝</div>
            <div style={{ fontWeight: 700, color: C.ink2, marginBottom: 6 }}>{tx(["Lecture memo", "강의 메모", "講課筆記"])}</div>
            <div>{viewer
              ? (liveState === "gone" ? tx(["This live memo was not found. Check the link or QR code.", "이 실시간 메모를 찾을 수 없습니다. 링크나 QR을 확인해 주세요.", "找不到此即時筆記，請確認連結或 QR 碼。"])
                : tx(["Waiting for the lecturer’s memo… You can add your own boxes and pen notes, then save them with 💾.", "강사 메모를 기다리는 중입니다… 내 메모 상자와 필기를 더하고 💾로 저장할 수 있습니다.", "正在等待講師的筆記… 你可以加入自己的筆記框與手寫，並用 💾 儲存。"]))
              : translate
              ? tx(["Choose ▭ Memo box and tap the page. Type in Korean — the languages chosen under 🌐 appear below.", "▭ 메모 상자를 고르고 화면을 누르세요. 한글로 적으면 🌐에서 고른 언어 번역이 아래에 붙습니다.", "選擇 ▭ 筆記框後點選畫面。以韓文輸入，🌐 所選語言的翻譯會顯示在下方。"])
              : tx(["Choose ▭ Memo box and tap the page, or write with ✎ Pen and ▮ Highlighter.", "▭ 메모 상자를 고르고 화면을 누르거나, ✎ 펜과 ▮ 형광펜으로 적으세요.", "選擇 ▭ 筆記框後點選畫面，或用 ✎ 筆與 ▮ 螢光筆書寫。"])}</div>
          </div>
        )}

        {projector && (
          <button type="button" data-lm-ui="" className="lm-fs" title={tx(["Full screen", "전체 화면", "全螢幕"])}
            onClick={() => { const el = document.documentElement; try { (document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen || el.webkitRequestFullscreen).call(el))?.catch?.(() => {}); } catch {} }}
            style={{ ...S.tool, position: "absolute", right: 10, bottom: 10, zIndex: 6, background: "rgba(255,255,255,.9)", border: `1px solid ${C.rule}` }}>⛶</button>
        )}
        {present && !projector && (
          <div data-lm-ui="" style={S.presentBar}>
            {[["select", "↖"], ["text", "▭"], ["pen", "✎"], ["hi", "▮"], ["erase", "⌫"]].map(([id, icon]) => (
              <button type="button" key={id} aria-pressed={mode === id} onClick={() => { if (editing) commitEdit(); setMode(id); }} style={{ ...S.tool, ...(mode === id ? S.toolOn : null) }}>{icon}</button>
            ))}
            <button type="button" style={S.tool} onClick={undo}>↶</button>
            <button type="button" style={S.tool} onClick={() => { fitView(); if (viewer) setFollow(true); }}>⤢</button>
            <button type="button" style={{ ...S.tool, fontWeight: 700 }} onClick={togglePresent}>✕ {tx(["Exit", "나가기", "離開"])}</button>
          </div>
        )}
      </div>

      {viewer && !present && liveState !== "gone" && (
        <div className="lm-sendbar" style={S.sendBar} data-lm-ui="">
          {curQ && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: C.gold, fontWeight: 700, marginBottom: 4 }}>☁ {tx(["Question", "질문", "問題"])}: <span style={{ color: C.ink }}>{curQ.text}</span></div>
              {(myAns[curQ.id] || []).length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {(myAns[curQ.id] || []).map((w) => <span key={w} style={{ ...S.chip, display: "inline-flex", alignItems: "center", gap: 4, background: C.goldSoft, borderColor: C.gold, color: C.ink }}>
                  {w}<button type="button" aria-label="remove" onClick={() => removeAnswer(w)} style={{ border: "none", background: "transparent", cursor: "pointer", color: C.mute, padding: 0, fontSize: 13 }}>×</button></span>)}
              </div>}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <textarea value={quick} rows={curQ ? 1 : Math.min(4, Math.max(1, quick.split("\n").length))} disabled={liveState === "closed"}
              onChange={(e) => { setQuick(e.target.value); if (sendState?.kind !== "busy") setSendState(null); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); curQ ? sendAnswer() : sendQuick(); } }}
              placeholder={curQ ? tx(["Your answer (a word or short phrase)", "답을 적으세요 (한 단어나 짧은 말)", "輸入回答（一個詞或短句）"]) : tx(["Write a memo here", "여기에 메모를 적으세요", "在此輸入筆記"])}
              style={S.sendInput} />
            <button type="button" onClick={curQ ? sendAnswer : sendQuick} disabled={sendState?.kind === "busy" || liveState === "closed"} style={{ ...S.sendBtn, ...(curQ ? { background: C.gold } : null) }}>
              {sendState?.kind === "busy" ? "…" : curQ ? tx(["Answer", "답 보내기", "送出回答"]) : tx(["Send", "보내기", "送出"])}
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
            {!curQ && <input value={nick} maxLength={24} onChange={(e) => setNick(e.target.value)} placeholder={tx(["Nickname (optional)", "가명 (안 써도 됨)", "暱稱（可不填）"])} style={S.nickInput} />}
            <span style={{ fontSize: 12, flex: 1, minWidth: 120, color: sendState?.kind === "err" ? C.red : sendState?.kind === "ok" ? "#1F7A45" : C.mute }}>
              {sendState?.kind === "err" ? sendState.msg
                : sendState?.kind === "ok" && sendState.answer ? `✓ ${tx(["Sent — it joins the word cloud in a few seconds", "보냈습니다 — 몇 초 뒤 단어 구름에 더해집니다", "已送出 — 幾秒後加入文字雲"])}`
                : sendState?.kind === "ok" ? `✓ ${tx(["Sent — on the lecturer’s screen", "보냈습니다 — 강사 화면에 나타납니다", "已送出 — 會顯示在講師畫面"])}`
                : curQ ? tx(["You can send several answers. Tap × to take one back.", "여러 개 보낼 수 있습니다. ×를 누르면 거둡니다.", "可送出多個回答，點 × 可收回。"])
                : liveState === "closed" ? tx(["Sharing has ended.", "공유가 끝났습니다.", "分享已結束。"])
                : mySubNo ? tx(["New memos are added to what you sent.", "새로 적으면 보낸 메모에 더해집니다.", "新筆記會加到已送出的內容。"]) : tx(["Everyone in the lecture sees sent memos. No nickname = anonymous.", "보낸 메모는 모두가 봅니다. 가명을 비우면 ‘익명’.", "送出的筆記大家都看得到。暱稱留空即匿名。"])}
            </span>
            <button type="button" style={{ ...S.small, fontWeight: 700 }} onClick={() => setSubsOpen((v) => !v)}>👥 {tx(["Everyone", "모두의 메모", "大家的筆記"])} {subs.length}</button>
          </div>
        </div>
      )}

      {textOut != null && (
        <div style={S.modalBack} onClick={() => setTextOut(null)}>
          <div style={{ ...S.modal, width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong style={{ fontSize: 16, color: C.ink }}>📝 {tx(["Copy as text", "글로 복사", "複製文字"])}</strong>
              <button type="button" style={S.small} onClick={() => setTextOut(null)}>✕</button>
            </div>
            <textarea readOnly value={textOut} onFocus={(e) => e.target.select()} rows={12}
              style={{ ...S.textarea, fontWeight: 400, fontSize: 14, resize: "vertical", width: "100%", minHeight: 200 }} />
            <div style={{ fontSize: 11.5, color: C.mute, margin: "6px 2px 12px" }}>
              {viewer ? tx(["Languages follow your 🌐 choice.", "번역 언어는 🌐에서 고른 언어를 따릅니다.", "翻譯語言依照 🌐 的選擇。"]) : tx(["Translations follow the 🌐 languages that are on.", "번역은 🌐에서 켠 언어가 들어갑니다.", "翻譯依照 🌐 已開啟的語言。"])}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              {typeof navigator !== "undefined" && navigator.share && <button type="button" style={S.small} onClick={shareText}>{tx(["Share…", "공유…", "分享…"])}</button>}
              <button type="button" style={{ ...S.small, background: C.pine, color: "#fff", borderColor: C.pine, fontWeight: 700 }} onClick={copyText}>{tx(["Copy", "복사", "複製"])}</button>
            </div>
          </div>
        </div>
      )}

      {subsOpen && !present && (viewer || share) && (
        <div style={S.subsPanel}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
            <strong style={{ color: C.ink }}>👥 {tx(["Everyone’s memos", "모두의 메모", "大家的筆記"])} · {subs.length}</strong>
            <div style={{ display: "flex", gap: 4 }}>
              {subs.length > 0 && <button type="button" style={S.small} onClick={() => setPeek(peek.length === subs.length ? [] : subs.map((x) => x.no))}>{peek.length === subs.length ? tx(["Hide all", "모두 감추기", "全部隱藏"]) : tx(["Overlay all", "모두 겹쳐 보기", "全部疊加"])}</button>}
              <button type="button" style={S.small} onClick={() => setSubsOpen(false)}>✕</button>
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: C.mute, lineHeight: 1.5, marginBottom: 8 }}>
            {viewer ? tx(["Memos people chose to send. Tap 👁 to lay one over the lecture.", "사람들이 보낸 메모입니다. 👁을 누르면 강의 화면 위에 겹쳐 봅니다.", "大家送出的筆記。點 👁 可疊加在講課畫面上。"])
              : tx(["Tap 👁 to lay a memo over yours, ⤵ to bring it into your memo (shown to everyone, with translation).", "👁은 겹쳐 보기, ⤵는 내 메모로 가져오기입니다(모두의 화면에 뜨고 번역도 붙습니다).", "👁 疊加檢視，⤵ 帶入我的筆記（所有人可見並附翻譯）。"])}
          </div>
          <div style={{ display: "grid", gap: 8, overflow: "auto", flex: 1, minHeight: 0, alignContent: "start" }}>
            {subs.length ? [...subs].sort((a, b) => b.at - a.at).map((x) => (
              <div key={x.no} style={{ ...S.memoRow, alignItems: "flex-start", flexDirection: "column", gap: 6, ...(peek.includes(x.no) ? { borderColor: C.gold, background: C.goldSoft } : null) }}>
                <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 6 }}>
                  <strong style={{ fontSize: 13, color: C.ink, flex: 1 }}>{subName(x)}{viewer && mySubNo === x.no ? ` (${tx(["me", "나", "我"])})` : ""}</strong>
                  <span style={{ fontSize: 10.5, color: C.mute }}>{new Date(x.at).toTimeString().slice(0, 5)}</span>
                  <button type="button" aria-pressed={peek.includes(x.no)} style={{ ...S.small, ...(peek.includes(x.no) ? { background: C.gold, color: "#fff", borderColor: C.gold } : null) }}
                    onClick={() => { setPeek((p) => (p.includes(x.no) ? p.filter((n) => n !== x.no) : [...p, x.no])); setNeedFit(true); }}>👁</button>
                  {!viewer && <button type="button" style={S.small} title={tx(["Bring into my memo", "내 메모로 가져오기", "帶入我的筆記"])} onClick={() => importSub(x)}>⤵</button>}
                  {!viewer && <button type="button" style={{ ...S.small, color: C.red }} title={tx(["Remove", "내리기", "移除"])} onClick={() => removeSub(x)}>🗑</button>}
                </div>
                {viewer && mySubNo === x.no && <button type="button" style={{ ...S.small, color: C.red, alignSelf: "flex-start" }} onClick={unsendMine}>{tx(["Take back", "보낸 메모 거두기", "收回"])}</button>}
                {x.cards.slice(0, 8).map((c) => {
                  const trs = !viewer && translate ? targetsOf(c).map((l) => [l, TR_CACHE.get(keyOf(l, String(c.text || "").trim()))]).filter((p) => p[1]) : [];
                  return <div key={c.id} style={{ borderLeft: `3px solid ${c.color || C.sage}`, paddingLeft: 7, display: "grid", gap: 2 }}>
                    <div style={{ fontSize: trs.length ? 12.5 : viewer ? 13.5 : 15.5, color: trs.length ? C.mute : c.color || C.ink2, whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.45 }}>{c.text}</div>
                    {trs.map(([l, t]) => <div key={l} style={{ fontSize: 15, fontWeight: 600, color: C.ink, lineHeight: 1.45, wordBreak: "break-word" }}><span style={{ ...S.tag, marginRight: 6 }}>{LANG_BY_ID[l].tag}</span>{t}</div>)}
                  </div>;
                })}
                {(x.cards.length > 8 || x.ink.length > 0) && <div style={{ fontSize: 11, color: C.mute }}>{x.cards.length > 8 ? `+${x.cards.length - 8} ` : ""}{x.ink.length ? `✎ ${tx(["pen", "필기", "手寫"])} ${x.ink.length}` : ""}</div>}
              </div>
            )) : <div style={{ fontSize: 12.5, color: C.mute }}>{tx(["No memos sent yet.", "아직 보낸 메모가 없습니다.", "尚無送出的筆記。"])}</div>}
          </div>
        </div>
      )}

      {shareOpen && share && (
        <div style={S.modalBack} onClick={() => setShareOpen(false)}>
          <div style={S.modal} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <strong style={{ fontSize: 16, color: C.ink }}>📡 {tx(["Live sharing", "실시간 공유", "即時分享"])}</strong>
              <button type="button" style={S.small} onClick={() => setShareOpen(false)}>✕</button>
            </div>
            <div style={{ fontSize: 12.5, color: C.mute, lineHeight: 1.55, marginBottom: 10 }}>
              {tx(["Scan with a phone camera. What you write here appears on those screens within a second or two. Viewers can add their own notes and save them on their device.",
                "휴대폰 카메라로 찍으면 열립니다. 여기서 쓰는 내용이 1~2초 안에 그 화면에 나타납니다. 보는 사람은 자기 메모를 더해 자기 기기에 저장할 수 있습니다.",
                "用手機相機掃描即可開啟。你在這裡寫的內容會在一兩秒內出現在那些畫面上。觀看者可加入自己的筆記並存在自己的裝置。"])}
            </div>
            <div className="lm-qr" style={S.qr} dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <div style={{ textAlign: "center", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 26, letterSpacing: ".18em", fontWeight: 700, color: C.pine, margin: "8px 0 2px" }}>{share.room.toUpperCase()}</div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "8px 0" }}>
              <input readOnly value={shareUrl} onFocus={(e) => e.target.select()} style={{ ...S.title, flex: 1, width: "auto", fontSize: 12 }} />
              <button type="button" style={S.small} onClick={copyLink}>{tx(["Copy", "복사", "複製"])}</button>
            </div>
            <div style={{ fontSize: 12, color: shareStatus.error ? C.red : C.mute, marginBottom: 12 }} data-tick={nowTick}>
              {shareStatus.error === "big" ? tx(["The memo is too large to share. Erase some pen strokes or start a new memo.", "메모가 너무 커서 보낼 수 없습니다. 필기를 조금 지우거나 새 메모로 시작해 주세요.", "筆記太大無法分享，請擦除部分手寫或開新筆記。"])
                : shareStatus.error ? tx(["Connection problem — retrying…", "연결이 불안정합니다 — 다시 보내는 중…", "連線不穩 — 正在重試…"])
                : shareStatus.at ? `✓ ${tx(["Sent", "보냄", "已傳送"])} · ${Math.max(0, Math.round((Date.now() - shareStatus.at) / 1000))}${tx(["s ago", "초 전", "秒前"])}`
                : tx(["Preparing…", "준비 중…", "準備中…"])}
            </div>
            <button type="button" style={{ ...S.wide, fontWeight: 700, color: C.pine, borderColor: C.sage, background: C.sageSoft }}
              onClick={() => window.open(`${shareUrl}&view=screen`, "lecture-screen", "popup,width=1280,height=800")}>
              🖥 {tx(["Open the audience screen (new window)", "청중용 발표 화면 열기 (새 창)", "開啟聽眾畫面（新視窗）"])}
            </button>
            <div style={{ fontSize: 11.5, color: C.mute, lineHeight: 1.5, margin: "0 2px 12px" }}>
              {tx(["Move that window to the projector (extended display). The audience sees only finished boxes and translations — not what you are typing.",
                "그 창을 프로젝터 화면(확장 모니터)으로 옮기세요. 청중에게는 완성된 상자와 번역만 보이고, 지금 치는 글은 보이지 않습니다.",
                "把該視窗移到投影畫面（延伸螢幕）。聽眾只會看到完成的筆記框與翻譯，看不到你正在輸入的文字。"])}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
              <button type="button" style={{ ...S.small, color: C.red }} onClick={stopShare}>{tx(["End sharing", "공유 끝내기", "結束分享"])}</button>
              <button type="button" style={{ ...S.small, background: C.pine, color: "#fff", borderColor: C.pine }} onClick={() => setShareOpen(false)}>{tx(["Keep sharing", "계속 공유", "繼續分享"])}</button>
            </div>
          </div>
        </div>
      )}

      {drawer && !present && (
        <div style={S.drawer}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <strong style={{ color: C.ink }}>{tx(["My lecture memos", "내 강의 메모", "我的講課筆記"])}</strong>
            <button type="button" style={S.small} onClick={() => setDrawer(false)}>✕</button>
          </div>
          <button type="button" style={{ ...S.wide, background: C.pine, color: "#fff", borderColor: C.pine }} onClick={newMemo}>＋ {tx(["New memo", "새 메모", "新增筆記"])}</button>
          <div style={{ fontSize: 11.5, color: C.mute, margin: "8px 2px 10px", lineHeight: 1.5 }}>
            {storage ? tx(["Memos save automatically on this device.", "메모는 이 기기에 자동으로 저장됩니다.", "筆記會自動儲存在此裝置。"]) : tx(["This browser cannot keep memos. Use “Save as file”.", "이 브라우저에서는 메모를 보관할 수 없습니다. ‘파일로 저장’을 쓰세요.", "此瀏覽器無法保存筆記，請使用「存成檔案」。"])}
          </div>
          <div style={{ display: "grid", gap: 6, maxHeight: "50vh", overflow: "auto" }}>
            {index.length ? index.map((m) => (
              <div key={m.id} style={{ ...S.memoRow, ...(m.id === doc.id ? { borderColor: C.pine2, background: C.sageSoft } : null) }}>
                <button type="button" onClick={() => openMemo(m.id)} style={{ flex: 1, textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0, fontFamily: FONT, color: C.ink }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.title || tx(["Untitled", "제목 없음", "未命名"])}</div>
                  <div style={{ fontSize: 11, color: C.mute }}>{(m.savedAt || "").slice(0, 16).replace("T", " ")}</div>
                </button>
                <button type="button" style={{ ...S.small, color: C.red }} onClick={() => deleteMemo(m)}>🗑</button>
              </div>
            )) : <div style={{ fontSize: 12.5, color: C.mute }}>{tx(["No saved memos yet.", "저장된 메모가 아직 없습니다.", "尚無已儲存的筆記。"])}</div>}
          </div>
          <div style={{ height: 1, background: C.rule, margin: "12px 0" }} />
          <button type="button" style={S.wide} onClick={openTextOut}>📝 {tx(["Copy as text", "글로 복사", "複製文字"])}</button>
          <button type="button" style={S.wide} onClick={exportFile}>⬇ {tx(["Save as file", "파일로 저장", "存成檔案"])}</button>
          <button type="button" style={S.wide} onClick={() => fileRef.current?.click()}>📄 {tx(["Open a memo file", "메모 파일 열기", "開啟筆記檔案"])}</button>
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={importFile} style={{ display: "none" }} />
        </div>
      )}
    </div>
  );
}

const SVG_HALF = 20000;
const S = {
  tabs: { display: "flex", gap: 6, alignItems: "center", padding: "6px 10px", background: "#F6F8FB", borderBottom: `1px solid ${C.rule}`, overflowX: "auto", flexShrink: 0, scrollbarWidth: "thin" },
  tab: { flexShrink: 0, border: `1px solid ${C.rule}`, borderRadius: 16, padding: "5px 12px", background: "#fff", color: C.ink2, fontSize: 12.5, fontFamily: FONT, cursor: "pointer", whiteSpace: "nowrap" },
  tabOn: { background: C.pine, color: "#fff", borderColor: C.pine, fontWeight: 700 },
  sendBar: { flexShrink: 0, background: "#fff", borderTop: `1px solid ${C.rule}`, padding: "10px 12px calc(10px + env(safe-area-inset-bottom))", boxShadow: "0 -4px 14px rgba(22,32,42,.08)", zIndex: 25 },
  sendInput: { flex: 1, minWidth: 0, border: `1.5px solid ${C.sage}`, borderRadius: 12, padding: "10px 12px", fontSize: 16, fontFamily: FONT, lineHeight: 1.4, resize: "none", boxSizing: "border-box", background: "#FCFEFF", color: C.ink },
  sendBtn: { flexShrink: 0, height: 46, padding: "0 20px", border: "none", borderRadius: 12, background: C.pine, color: "#fff", fontSize: 16, fontWeight: 700, fontFamily: FONT, cursor: "pointer" },
  nickInput: { width: 150, border: `1px solid ${C.rule}`, borderRadius: 8, padding: "6px 9px", fontSize: 14, fontFamily: FONT, color: C.ink, background: "#fff" },
  subsPanel: { position: "absolute", right: 10, top: 64, bottom: 10, width: 330, maxWidth: "calc(100% - 20px)", background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 12, boxShadow: "0 12px 30px rgba(22,32,42,.22)", padding: 12, zIndex: 20, display: "flex", flexDirection: "column" },
  fromTag: { fontSize: 10.5, fontWeight: 700, color: C.gold, marginBottom: 3 },
  liveDot: { display: "inline-block", width: 9, height: 9, borderRadius: "50%", margin: "0 4px 0 6px", flexShrink: 0 },
  modalBack: { position: "absolute", inset: 0, background: "rgba(20,36,58,.35)", zIndex: 30, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
  modal: { background: "#fff", borderRadius: 14, padding: 18, width: 380, maxWidth: "100%", maxHeight: "100%", overflow: "auto", boxShadow: "0 18px 40px rgba(20,36,58,.3)" },
  qr: { width: 240, height: 240, margin: "0 auto", background: "#fff" },
  root: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", position: "relative", background: C.paper, fontFamily: FONT, color: C.ink },
  rootPresent: { position: "fixed", inset: 0, zIndex: 80 },
  toolbar: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "8px 10px", background: "#fff", borderBottom: `1px solid ${C.rule}`, flexShrink: 0 },
  group: { display: "flex", alignItems: "center", gap: 4, border: `1px solid ${C.rule}`, borderRadius: 10, padding: 3, background: "#fff", minHeight: 40 },
  groupLabel: { fontSize: 12, color: C.mute, padding: "0 4px 0 6px", whiteSpace: "nowrap" },
  tool: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, minWidth: 34, height: 32, padding: "0 9px", border: "1px solid transparent", borderRadius: 8, background: "transparent", color: C.ink2, fontSize: 13, fontFamily: FONT, cursor: "pointer", whiteSpace: "nowrap" },
  toolOn: { background: C.pine, color: "#fff", borderColor: C.pine },
  dot: { width: 22, height: 22, borderRadius: "50%", border: "1px solid rgba(0,0,0,.15)", cursor: "pointer", margin: "0 2px", padding: 0 },
  title: { border: `1px solid ${C.rule}`, borderRadius: 8, padding: "6px 10px", fontSize: 14, fontFamily: FONT, width: 200, minWidth: 0, color: C.ink, background: "#fff" },
  chip: { border: `1px solid ${C.rule}`, borderRadius: 14, padding: "4px 9px", background: "#fff", color: C.mute, fontSize: 12.5, fontFamily: FONT, cursor: "pointer", whiteSpace: "nowrap" },
  chipOn: { background: C.sageSoft, color: C.pine, borderColor: C.sage, fontWeight: 700 },
  board: { flex: 1, minHeight: 0, position: "relative", overflow: "hidden", touchAction: "none", background: C.canvas,
    backgroundImage: `radial-gradient(${C.grid} 1.2px, transparent 1.2px)`, backgroundSize: "22px 22px", userSelect: "none", WebkitUserSelect: "none" },
  svg: { position: "absolute", left: -SVG_HALF, top: -SVG_HALF, width: SVG_HALF * 2, height: SVG_HALF * 2, overflow: "visible", pointerEvents: "none" },
  card: { position: "absolute", background: "#fff", border: "1px solid #C9D6E3", borderLeft: "5px solid", borderRadius: 10, padding: "9px 12px 10px", boxShadow: "0 2px 8px rgba(22,32,42,.08)", cursor: "grab", boxSizing: "border-box" },
  textarea: { width: "100%", border: `1px solid ${C.sage}`, borderRadius: 6, padding: "6px 8px", fontFamily: FONT, fontWeight: 500, lineHeight: 1.4, resize: "vertical", boxSizing: "border-box", background: "#FCFEFF", userSelect: "text", WebkitUserSelect: "text" },
  tag: { flexShrink: 0, minWidth: 22, textAlign: "center", fontSize: 10.5, fontWeight: 700, color: C.sage, background: C.sageSoft, borderRadius: 5, padding: "1px 5px", lineHeight: 1.5 },
  small: { border: `1px solid ${C.rule}`, borderRadius: 7, background: "#fff", color: C.ink2, padding: "4px 8px", fontSize: 12.5, fontFamily: FONT, cursor: "pointer", whiteSpace: "nowrap" },
  float: { position: "absolute", display: "flex", gap: 4, padding: 4, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 10, boxShadow: "0 6px 18px rgba(22,32,42,.16)", zIndex: 5 },
  hint: { position: "absolute", left: "50%", top: 10, transform: "translateX(-50%)", background: C.pine, color: "#fff", padding: "6px 14px", borderRadius: 16, fontSize: 12.5, pointerEvents: "none", whiteSpace: "nowrap", maxWidth: "92%", overflow: "hidden", textOverflow: "ellipsis" },
  empty: { position: "absolute", left: "50%", top: "40%", transform: "translate(-50%,-50%)", textAlign: "center", color: C.mute, fontSize: 13.5, lineHeight: 1.6, maxWidth: 420, padding: "0 20px", pointerEvents: "none" },
  presentBar: { position: "absolute", right: 12, bottom: 12, display: "flex", gap: 4, padding: 5, background: "rgba(255,255,255,.95)", border: `1px solid ${C.rule}`, borderRadius: 12, boxShadow: "0 6px 18px rgba(22,32,42,.18)", zIndex: 6 },
  drawer: { position: "absolute", left: 10, top: 64, width: 300, maxWidth: "calc(100% - 20px)", background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 12, boxShadow: "0 12px 30px rgba(22,32,42,.22)", padding: 14, zIndex: 20 },
  wide: { display: "block", width: "100%", textAlign: "left", border: `1px solid ${C.rule}`, borderRadius: 8, background: "#fff", color: C.ink2, padding: "8px 10px", fontSize: 13, fontFamily: FONT, cursor: "pointer", marginBottom: 6 },
  memoRow: { display: "flex", alignItems: "center", gap: 8, border: `1px solid ${C.rule}`, borderRadius: 8, padding: "7px 9px" },
};
const CSS = `
.lm-root button:disabled{opacity:.35;cursor:default}
.lm-root button:focus:not(:focus-visible){outline:none}
.lm-root button[aria-pressed="true"].lm-chip{font-weight:700}
.lm-qr svg{width:100%;height:100%;display:block}
.lm-fs{opacity:.15;transition:opacity .2s}.lm-fs:hover{opacity:1}
.lm-card:hover{box-shadow:0 4px 14px rgba(22,32,42,.14)}
.lm-wait{animation:lmPulse 1.2s ease-in-out infinite}
@keyframes lmPulse{0%,100%{opacity:.4}50%{opacity:1}}
@media (max-width: 900px){ .lm-tool-label{display:none} }
@media (max-width: 700px){ .lm-toolbar{flex-wrap:nowrap !important;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none} .lm-toolbar::-webkit-scrollbar{display:none} .lm-toolbar>div{flex-shrink:0} }
`;
