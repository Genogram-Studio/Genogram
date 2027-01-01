/* 가계도 실시간 공유 시험 — 보내는 내용 고르기, 암호화, 서버 함수(진짜 Netlify Blobs 로컬 서버로) */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import { publicGenogram, newShareKey, sealShare, openShare, shareLink, readShareLink } from "../src/liveShareDoc.js";

/* ── 1. 보내는 내용 ── */
const doc = {
  id: "case1", title: "SECRET-title", savedAt: "x", v: 2, answers: { q1: "SECRET-answer" }, culture: "SECRET-culture",
  people: [
    { id: "p1", x: 0, y: 0, gender: "male", name: "김철수", role: "김철수 아버지", occupation: "교사", note: "SECRET-memo", birth: "1960", addi: true, addiKind: "other", addiOther: "쇼핑", attrs: { diff: 40 }, futureField: "SECRET-future" },
    { id: "p2", x: 200, y: 0, gender: "female", name: "이", role: "이모" },
  ],
  unions: [{ id: "u1", a: "p1", b: "p2", type: "married", mYear: "1985", note: "SECRET-union" }],
  bonds: [{ id: "b1", a: "p1", b: "p2", type: "conflict", note: "SECRET-bond", segments: [{ id: "s1", type: "conflict", from: "1990", to: "", note: "SECRET-seg" }] }],
  households: [{ id: "h1", name: "김철수네", color: "#123456", members: ["p1"] }],
  triangles: [{ id: "t1", ids: ["p1", "p2", "p1"], type: ["a", "b", "c"], note: "SECRET-tri" }],
  events: [{ id: "e1", personId: "p1", year: 2000, title: "SECRET-event" }], transitions: [{ id: "x", title: "SECRET-transition" }],
  story: { problem: "SECRET-story", note: "" }, context: { vert: [], horiz: [], note: "SECRET-context" },
  attrLayers: [{ id: "a1", name: "공감" }], cardPos: {}, storySplit: true,
  notes: [{ id: "n1", x: 0, y: 0, text: "SECRET-original\n\u200B김철수 is here" }], ink: [{ id: "i1", pts: [[0, 0]], color: "#000", w: 2 }], viewPrefs: {},
};
const hidden = publicGenogram(doc), text = JSON.stringify(hidden);
assert.ok(!text.includes("SECRET"), "상담자만 볼 내용이 섞였다: " + text.match(/SECRET[-\w]*/)?.[0]);
assert.ok(!text.includes("김철수"), "이름을 가렸는데 이름이 남았다");
assert.equal(hidden.people[0].role, "○○ 아버지");
assert.equal(hidden.people[1].role, "이모", "한 글자 이름이 다른 낱말을 망가뜨리면 안 된다");
assert.equal(hidden.notes[0].text, "○○ is here");
assert.ok(!text.includes('"name":""') && hidden.people.every((p) => !("name" in p)));
const shown = publicGenogram(doc, {}, { names: true });
assert.equal(shown.people[0].name, "김철수"); assert.equal(shown.households[0].name, "김철수네");
assert.ok(!JSON.stringify(shown).includes("SECRET"));
const plain = publicGenogram(doc, {}, { boxes: false, detail: false });
assert.equal(plain.notes.length + plain.ink.length, 0); assert.equal(plain.people[0].occupation, undefined);
const off = publicGenogram(doc, { hh: false, tri: false, bond: false, ink: false, note: false, attr: false });
assert.equal(off.households.length + off.triangles.length + off.bonds.length + off.ink.length + off.notes.length + off.attrLayers.length, 0);
assert.equal(off.people[0].attrs, undefined);

/* ── 2. 암호화와 주소 ── */
const key = newShareKey(), sealed = await sealShare(key, "abcdefghjk", { a: "가계도" });
assert.ok(!sealed.includes("가계도"));
assert.deepEqual(await openShare(key, "abcdefghjk", sealed), { a: "가계도" });
await assert.rejects(openShare(newShareKey(), "abcdefghjk", sealed));
await assert.rejects(openShare(key, "abcdefghjm", sealed), "다른 방의 내용은 풀리지 않아야 한다");
const url = new URL(shareLink({ origin: "https://x.test", pathname: "/" }, "abcdefghjk", key));
assert.ok(!url.search.includes(key), "열쇠가 서버로 가는 자리에 있으면 안 된다");
assert.deepEqual(readShareLink(url), { room: "abcdefghjk", key });
assert.equal(readShareLink(new URL("https://x.test/?live=abcdef")), null);

/* ── 3. 서버 함수 ── */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "geno-live-"));
const server = new BlobsServer({ directory: dir, token: "t" });
const { port } = await server.start();
const edgeURL = `http://localhost:${port}`;
setEnvironmentContext({ edgeURL, uncachedEdgeURL: edgeURL, siteID: "site", token: "t" });
delete process.env.USER_ACCOUNTS; process.env.ACCESS_CODE = "code-1234";
const realNow = Date.now;
try {
  const { default: handler, sweep, openStore } = await import("../netlify/functions/genogram-live.mjs");
  const post = async (body, headers = {}) => { const r = await handler(new Request("https://x.test/f", { method: "POST", headers, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
  const get = async (room, after = 0) => { const r = await handler(new Request(`https://x.test/f?room=${room}&after=${after}`)); return { status: r.status, ...(await r.json()) }; };
  const open = () => post({ action: "open" }, { "x-access-code": "code-1234" });

  assert.equal((await post({ action: "open" })).status, 401, "접근 코드 없이 방을 열 수 없어야 한다");
  const a = await open(); assert.equal(a.status, 200); assert.match(a.room, /^[a-z0-9]{10}$/);
  assert.deepEqual(await get(a.room), { status: 200, ver: 0 });
  assert.equal((await post({ action: "push", room: a.room, token: "nope", sealed })).status, 403, "보는 사람은 고칠 수 없어야 한다");
  assert.equal((await post({ action: "close", room: a.room })).status, 403);
  assert.equal((await post({ action: "push", room: a.room, token: a.token, sealed: "{plain}" })).status, 400);
  assert.equal((await post({ action: "push", room: a.room, token: a.token, sealed })).ver, 1);
  const seen = await get(a.room);
  assert.equal(seen.sealed, sealed); assert.ok(!JSON.stringify(seen).includes(a.token), "쓰기 열쇠가 보는 쪽으로 나가면 안 된다");
  assert.deepEqual(await get(a.room, 1), { status: 200, ver: 1 }, "바뀐 것이 없으면 내용을 다시 보내지 않는다");
  assert.equal((await post({ action: "touch", room: a.room, token: a.token })).ver, 1);
  assert.equal((await get(a.room)).sealed, sealed, "살아 있음 알리기가 내용을 바꾸면 안 된다");
  assert.equal((await post({ action: "close", room: a.room, token: a.token })).status, 200);
  assert.deepEqual(await get(a.room), { status: 200, ended: true });
  assert.equal((await post({ action: "push", room: a.room, token: a.token, sealed })).status, 404, "끝난 방에 늦게 도착한 내용이 남으면 안 된다");
  assert.equal((await openStore().list()).blobs.length, 0, "끝내면 저장한 내용이 지워져야 한다");

  const b = await open(); await post({ action: "push", room: b.room, token: b.token, sealed });
  const c = await open();
  Date.now = () => realNow() + 2.1 * 3600 * 1000;
  assert.deepEqual(await get(b.room), { status: 200, ended: true }, "두 시간 소식이 없으면 끝난 것");
  assert.equal(await sweep(openStore()), 1, "남은 방(c)을 청소한다");
  assert.equal((await openStore().list()).blobs.length, 0); assert.ok(c.room);
} finally { Date.now = realNow; await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log("✓ 가계도 실시간 공유: 상담자 메모·이름 제외, 암호화, 보기 전용, 종료·방치 시 삭제");
