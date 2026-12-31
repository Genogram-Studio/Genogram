/* OpenAI 읽어 주기(tts.js + _realtime-tts.js) — 가짜 실시간 서버로 보내는 내용과 실패 처리를 검사한다.
   실제 발음은 여기서 알 수 없다. 배포 미리보기에서 들어 봐야 한다. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
const require = createRequire(import.meta.url);

for (const k of ["USER_ACCOUNTS", "ACCESS_CODE", "OPENAI_TTS_VOICE", "OPENAI_REALTIME_TTS_MODEL"]) delete process.env[k];
process.env.OPENAI_API_KEY = "sk-test";
process.env.OPENAI_TTS_MODEL = "gpt-4o-mini-tts";   // 예전 값이 남아 있어도 무시해야 한다
global.fetch = async () => { throw new Error("예전 /v1/audio/speech를 부르면 안 된다"); };

let plan = [], calls = [];
class FakeWS extends EventEmitter {
  constructor(url, opts) {
    super(); this.sent = []; this.step = plan.shift() || {}; calls.push({ url, opts, ws: this });
    setImmediate(() => this.step.http ? this.emit("unexpected-response", {}, { statusCode: this.step.http })
      : this.step.drop ? this.emit("close") : this.reply({ type: "session.created" }));
  }
  reply(m) { this.emit("message", Buffer.from(JSON.stringify(m))); }
  send(raw) {
    const m = JSON.parse(raw); this.sent.push(m);
    if (m.type !== "response.create") return;
    setImmediate(() => {
      if (this.step.error) return this.reply({ type: "error", error: { code: this.step.error } });
      const text = this.step.say ?? this.sent.find((x) => x.type === "conversation.item.create").item.content[0].text;
      this.reply({ type: "response.output_audio.delta", delta: Buffer.alloc(48000).toString("base64") });
      this.reply({ type: "response.output_audio_transcript.done", transcript: text });
      this.reply({ type: "response.done", response: { status: "completed" } });
    });
  }
  terminate() { this.closed = true; }
}
require.cache[require.resolve("ws")] = { id: "ws", filename: "ws", loaded: true, exports: FakeWS };
const { handler } = require("../netlify/functions/tts.js");
const { sameness } = require("../netlify/functions/_realtime-tts.js");
const run = async (body, ...steps) => { plan = steps; calls = []; return handler({ httpMethod: "POST", headers: {}, body: JSON.stringify(body) }); };

for (const [lang, text, extra] of [["th", "สวัสดีค่ะ", {}], ["km", "សួស្តី", {}], ["fr", "Bonjour à tous", {}], ["zh", "你好，我们开始吧", { zh: "cn" }], ["ko", "안녕하세요", { voice: "openai" }]]) {
  const r = await run({ text, lang, speed: 0.9, openaiVoice: "cedar", ...extra });
  assert.equal(r.statusCode, 200, lang);
  assert.equal(r.headers["Content-Type"], "audio/mpeg", "MP3로 줄여 보낸다");
  assert.equal(r.headers["X-Voice-Provider"], lang === "zh" ? "openai-cn" : "openai");
  assert.ok(Buffer.from(r.body, "base64").length < 20000, "1초 소리가 WAV(48KB)보다 훨씬 작다");
  const { url, opts, ws } = calls[0];
  assert.equal(url, "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini");
  assert.equal(opts.headers.Authorization, "Bearer sk-test");
  const out = ws.sent[0].session.audio.output;
  assert.equal(out.voice, "cedar"); assert.equal(out.speed, 0.9); assert.ok(ws.closed);
}
await run({ text: "Bonjour", lang: "fr", openaiVoice: "nova" });
assert.equal(calls[0].ws.sent[0].session.audio.output.voice, "marin", "없어진 목소리는 기본 목소리로");

let r = await run({ text: "คุณรู้สึกอย่างไรบ้างในวันนี้", lang: "th" }, { say: "ผมสบายดีครับ ขอบคุณ" }, {});
assert.equal(r.statusCode, 200); assert.equal(calls.length, 2, "대답해 버리면 버리고 한 번 더 읽는다");
r = await run({ text: "คุณรู้สึกอย่างไรบ้างในวันนี้", lang: "th" }, { say: "ผมสบายดีครับ ขอบคุณ" }, { say: "ผมสบายดีครับ ขอบคุณ" });
assert.equal(r.statusCode, 502); assert.equal(JSON.parse(r.body).reason, "openai_not_verbatim");
r = await run({ text: "Bonjour", lang: "fr" }, { drop: true }, {});
assert.equal(r.statusCode, 200);
r = await run({ text: "Bonjour", lang: "fr" }, { http: 401 });
assert.equal(JSON.parse(r.body).reason, "openai_401"); assert.equal(calls.length, 1, "키 오류는 되풀이하지 않는다");
r = await run({ text: "Bonjour", lang: "fr" }, { error: "insufficient_quota" });
assert.equal(JSON.parse(r.body).reason, "openai_insufficient_quota");
assert.ok(sameness("Il y a 3 enfants dans la famille.", "Il y a trois enfants dans la famille") > 0.7);

console.log("✓ 읽어 주기: 새 실시간 모델로 태·크·프·북경어 읽기, MP3, 대답해 버린 소리 버리기, 오류 까닭 알리기");
