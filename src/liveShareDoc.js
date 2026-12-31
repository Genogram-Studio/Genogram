/* 가계도 실시간 공유 — 상대방에게 보낼 내용을 고르고 암호화한다(화면 없음, 시험하기 쉽게 따로 둔다).

   · '빼는 목록'이 아니라 '보내는 목록'으로 고른다. 앞으로 가계도에 새 칸이 생겨도 여기 적지 않으면 나가지 않는다.
   · 늘 빠지는 것: 인물 메모, 관계·삼각관계 메모, 가족 이야기, 맥락, 사건, 면담 답, 가계도 이름(사례명).
   · 화면에서 꺼 둔 층(가구·삼각관계·관계선·필기·설명 박스·척도)도 보내지 않는다.
   · 암호 열쇠는 주소의 # 뒤에만 있다. # 뒤는 브라우저가 서버로 보내지 않으므로 서버는 내용을 읽을 수 없다. */

const NOTE_MARK = "\u200B";       // 설명 박스의 원문과 번역을 가르는 표시(App.jsx와 같다)
const pick = (o, keys) => { const r = {}; for (const k of keys) if (o?.[k] !== undefined && o[k] !== null && o[k] !== "") r[k] = o[k]; return r; };
const list = (v) => (Array.isArray(v) ? v : []);

const PERSON = ["id", "x", "y", "gender", "birth", "death", "deceased", "proband", "orient", "phys", "ment", "addi", "addiKind",
  "puid", "link", "twin", "twinType", "preg", "objKind", "nameSize", "infoSize", "noteSize", "roleSize", "occupationSize", "religionSize", "scaleSize"];
const UNION = ["id", "a", "b", "type", "mYear", "eYear", "fontSize"];
const SEGMENT = ["id", "type", "kind", "from", "to", "rev", "emphasize"];
const NOTE = ["id", "x", "y", "color", "size", "font", "wrap", "anchor", "anchors", "connector"];
const INK = ["id", "color", "w", "hi", "inkStyle", "shapeEnabled", "shape", "pts"];

/* opts: { names: 이름을 보일지, boxes: 설명 박스와 필기를 보일지, detail: 편집 화면의 '자세히' }
   vis: 지금 켜져 있는 층(ALL_ON + doc.viewPrefs) */
export function publicGenogram(doc, vis = {}, opts = {}) {
  const names = !!opts.names, boxes = opts.boxes !== false, detail = opts.detail !== false;
  /* 이름을 가리면 설명 박스나 역할에 적힌 같은 이름도 ○○로 바꾼다. 한 글자 이름은 다른 낱말까지 망가뜨리므로 두 글자부터. */
  const known = names ? [] : [...new Set(list(doc.people).map((p) => String(p.name || "").trim()).filter((n) => [...n].length > 1))].sort((a, b) => b.length - a.length);
  const mask = (v) => known.reduce((s, n) => s.split(n).join("○○"), String(v || ""));
  const text = (v) => (v ? mask(v) : undefined);

  const people = list(doc.people).map((p) => {
    const q = { ...pick(p, PERSON), addiOther: text(p.addiOther) };
    if (names) q.name = p.name || "";
    if (detail) { q.role = text(p.role); q.occupation = text(p.occupation); q.religion = text(p.religion); }
    if (vis.attr !== false && p.attrs) q.attrs = p.attrs;
    return q;
  });
  const showNotes = boxes && vis.note !== false;
  return {
    v: 2, textSettingsVersion: 2, textScale: doc.textScale || 1,
    people,
    unions: list(doc.unions).map((u) => pick(u, UNION)),
    bonds: vis.bond === false ? [] : list(doc.bonds).map((b) => ({
      ...pick(b, ["id", "a", "b", "type", "kind", "from", "to", "fontSize"]), segments: list(b.segments).map((s) => pick(s, SEGMENT)),
    })),
    households: vis.hh === false ? [] : list(doc.households).map((h) => ({ ...pick(h, ["id", "year", "color", "members"]), ...(names ? { name: h.name || "" } : {}) })),
    triangles: vis.tri === false ? [] : list(doc.triangles).map((t) => ({ ...pick(t, ["id", "ids", "type", "src", "showDistant", "colorIdx"]), typeCustom: text(t.typeCustom) })),
    attrLayers: vis.attr === false ? [] : list(doc.attrLayers).map((l) => pick(l, ["id", "name"])),
    notes: !showNotes ? [] : list(doc.notes).map((n) => {
      const raw = String(n.text || ""), i = raw.indexOf(NOTE_MARK);
      /* 화면에 번역만 보이고 있으면 숨은 원문은 보내지 않는다 */
      return { ...pick(n, NOTE), text: mask(doc.viewPrefs?.noteSrc || i < 0 ? raw : raw.slice(i + 1).replace(/^\s+/, "")) };
    }),
    ink: !boxes || vis.ink === false ? [] : list(doc.ink).map((s) => pick(s, INK)),
    viewPrefs: { ...pick(vis, ["hh", "tri", "bond", "ink", "note", "band", "attr", "label", "bandColor"]), noteSrc: !!doc.viewPrefs?.noteSrc },
  };
}

/* ── 암호화(AES-GCM 256) ── */
const toB64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toUrl = (s) => s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromUrl = (s) => s.replace(/-/g, "+").replace(/_/g, "/");

export const newShareKey = () => toUrl(toB64(crypto.getRandomValues(new Uint8Array(32))));
const importKey = (key) => crypto.subtle.importKey("raw", fromB64(fromUrl(key)), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function sealShare(key, room, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), enc = new TextEncoder();
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(room) }, await importKey(key), enc.encode(JSON.stringify(value)));
  return `${toB64(iv)}.${toB64(data)}`;
}
export async function openShare(key, room, sealed) {
  const [iv, data] = String(sealed).split(".");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv), additionalData: new TextEncoder().encode(room) }, await importKey(key), fromB64(data));
  return JSON.parse(new TextDecoder().decode(plain));
}

/* ── 주소: ?gview=방코드#열쇠 ── */
export const shareLink = (loc, room, key) => `${loc.origin}${loc.pathname}?gview=${room}#${key}`;
export function readShareLink(loc) {
  const room = new URLSearchParams(loc.search).get("gview");
  return room == null ? null : { room: room.toLowerCase(), key: String(loc.hash || "").replace(/^#/, "") };
}
