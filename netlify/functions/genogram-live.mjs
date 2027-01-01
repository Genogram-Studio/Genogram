/* 가계도 실시간 공유 — 상담자가 그리는 가계도를 상대방 기기에서 '보기만' 하게 한다.

   강의 메모 공유(lecture-live)와 달리 내담자 정보가 실리므로 따로 두고 더 좁게 만든다.
   · 내용은 브라우저에서 암호화해 올라온다(AES-GCM). 열쇠는 주소의 # 뒤에만 있어 이 함수에는 오지 않는다.
   · 방 열기(open)는 접근 코드가 있어야 한다. 올리기·닫기는 그때 받은 '쓰기 열쇠(token)'로만 된다.
     보는 사람이 쓸 수 있는 동작은 하나도 없다.
   · 닫으면(close) 저장한 내용을 바로 지운다. 닫지 않고 떠나도 2시간 소식이 없거나 12시간이 지나면 끝난 것으로 보고 지운다
     (보는 쪽이 물을 때, 새 방을 열 때, 그리고 genogram-live-clean이 한 시간마다). */
import { getStore } from "@netlify/blobs";
import { randomUUID, randomInt, timingSafeEqual } from "node:crypto";
import util from "./_util.js";

const ROOM_RE = /^[a-z0-9]{10}$/;
const ROOM_CHARS = "abcdefghjkmnpqrstuvwxyz23456789";
const MAX_BYTES = 3_000_000;
const IDLE_MS = 2 * 3600 * 1000, MAX_MS = 12 * 3600 * 1000;

export const openStore = () => getStore({ name: "genogram-live", consistency: "strong" });
export const expired = (m, now = Date.now()) => !m || now - (m.at || 0) > IDLE_MS || now - (m.born || 0) > MAX_MS;
export async function sweep(store) {
  let removed = 0;
  const { blobs } = await store.list();
  for (const { key } of blobs) {
    const r = await store.getMetadata(key);
    if (r && expired(r.metadata)) { await store.delete(key); removed++; }
  }
  return removed;
}

const reply = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store" },
});
const sameToken = (a, b) => {
  const A = Buffer.from(String(a || "")), B = Buffer.from(String(b || ""));
  return A.length === B.length && A.length > 0 && timingSafeEqual(A, B);
};
const newRoom = () => Array.from({ length: 10 }, () => ROOM_CHARS[randomInt(ROOM_CHARS.length)]).join("");

export default async (request) => {
  let store;
  try { store = openStore(); } catch (e) { console.error("blobs", e); return reply(503, { error: "storage unavailable" }); }
  try { return await handle(request, store); }
  catch (e) { console.error("genogram-live", e); return reply(502, { error: "storage failed" }); }
};

async function handle(request, store) {
  /* ── 보기 ── */
  if (request.method === "GET") {
    const url = new URL(request.url);
    const room = String(url.searchParams.get("room") || "").toLowerCase();
    const after = Number(url.searchParams.get("after")) || 0;
    if (!ROOM_RE.test(room)) return reply(400, { error: "bad room" });
    /* 바뀐 것이 없을 때는 내용을 읽지 않고 판 번호만 본다 */
    const head = await store.getMetadata(room);
    if (!head) return reply(200, { ended: true });
    if (expired(head.metadata)) { await store.delete(room); return reply(200, { ended: true }); }
    if ((head.metadata.ver || 0) <= after) return reply(200, { ver: head.metadata.ver || 0 });
    const cur = await store.getWithMetadata(room, { type: "text" });
    if (!cur) return reply(200, { ended: true });
    return reply(200, { ver: cur.metadata.ver || 0, sealed: cur.data });
  }
  if (request.method !== "POST") return reply(405, { error: "GET or POST only" });

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return reply(413, { error: "too large" });
  let body;
  try { body = JSON.parse(raw || "{}"); } catch { return reply(400, { error: "bad json" }); }

  /* ── 방 열기 — 접근 코드가 맞아야 한다 ── */
  if (body?.action === "open") {
    const acc = util.resolveAccount({ headers: Object.fromEntries(request.headers) }, "none");
    if (acc.error) return new Response(acc.error.body, { status: acc.error.statusCode, headers: acc.error.headers });
    try { await sweep(store); } catch (e) { console.error("sweep", e); }
    const token = randomUUID(), now = Date.now();
    for (let i = 0; i < 4; i++) {
      const room = newRoom();
      const r = await store.set(room, "", { metadata: { token, ver: 0, at: now, born: now }, onlyIfNew: true });
      if (r?.modified !== false) return reply(200, { room, token });
    }
    return reply(503, { error: "could not allocate a room" });
  }

  /* ── 올리기·살아 있음 알리기·닫기 — 쓰기 열쇠가 맞아야 한다 ── */
  const room = String(body?.room || "").toLowerCase();
  if (!ROOM_RE.test(room)) return reply(400, { error: "bad room" });
  const touch = body.action === "touch";
  const cur = touch ? await store.getWithMetadata(room, { type: "text" }) : await store.getMetadata(room);
  if (!cur) return reply(404, { error: "ended" });
  if (!sameToken(body.token, cur.metadata.token)) return reply(403, { error: "not the owner of this room" });
  if (body.action === "close") { await store.delete(room); return reply(200, { ok: true }); }
  if (expired(cur.metadata)) { await store.delete(room); return reply(404, { error: "ended" }); }

  if (body.action === "push" || touch) {
    if (!touch && (typeof body.sealed !== "string" || !/^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(body.sealed))) return reply(400, { error: "bad content" });
    const ver = (cur.metadata.ver || 0) + (touch ? 0 : 1);
    /* 조건부 쓰기(etag) — 그 사이에 닫혀 지워졌다면 늦게 도착한 내용이 방을 되살리지 못한다 */
    const r = await store.set(room, touch ? cur.data : body.sealed, { metadata: { ...cur.metadata, ver, at: Date.now() }, onlyIfMatch: cur.etag });
    if (r?.modified === false) return reply(409, { error: "changed, try again" });
    return reply(200, { ok: true, ver });
  }
  return reply(400, { error: "unknown action" });
}
