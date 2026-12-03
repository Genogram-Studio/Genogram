/* 음성 인식 — POST { audio: base64, lang: "ko"|"zh"|"en"…, mime?, glossary?, translate? } → { text, model, translation? }
   glossary : 사용자 용어집 [[한국어, 영어, 중국어], …] — 그 언어 칸의 낱말을 받아쓰기 힌트로 함께 보낸다.
   translate: { from, to, context?, tier?, gender? } — 받아쓰기에 이어 같은 요청에서 번역까지 한다(서버 왕복 한 번 줄임,
              통번역 앱에서 가져옴). 실패하거나 늦으면 translation 없이 돌려주고, 앱이 예전처럼 따로 번역한다.
   whisper-1과 gpt-4o-transcribe 계열은 2027년 2월 26일에 종료되므로(OpenAI 공지),
   후속 모델 gpt-transcribe를 먼저 쓰고 안 되면 이전 모델로 내려간다.
   환경변수: OPENAI_API_KEY(필수) · OPENAI_STT_MODEL(쉼표로 여러 개 가능)
   USER_ACCOUNTS가 설정되어 있으면 OPENAI_API_KEY 대신 사용자 계정별 키를 쓴다(_util.resolveAccount).  */
const { json, parseBody, resolveAccount } = require("./_util");

const preferred = (process.env.OPENAI_STT_MODEL || "").split(",").map((s) => s.trim()).filter(Boolean);
const MODELS = [...new Set([...preferred, "gpt-transcribe", "gpt-4o-transcribe", "whisper-1"])];

/* 상담 용어를 알려 주면 '가계도', '자아분화' 같은 낱말을 더 정확히 받아 적는다(표준 표기는 자아분화) */
const BASE_HINT = "Family counseling session. Terms: genogram, differentiation of self, triangle, cutoff, family of origin. 가계도, 자아분화, 삼각관계, 원가족, 단절.";
const COL = { ko: 0, en: 1, zh: 2 };   // 사용자 용어집 칸 순서
function hintFor(lang, glossary) {
  const col = COL[lang];
  const mine = col == null || !Array.isArray(glossary) ? [] : glossary.slice(0, 60)
    .map((row) => (Array.isArray(row) && typeof row[col] === "string" ? row[col].trim().slice(0, 60) : "")).filter(Boolean);
  const extra = [...new Set(mine)].join(", ").slice(0, 500);
  return extra ? `${BASE_HINT} Vocabulary: ${extra}` : BASE_HINT;
}
exports.hintFor = hintFor;

/* 받아쓰기에 이어 같은 요청에서 번역까지 — 한 번에 번역할 만한 길이이고 받아쓰기가 늦지 않았을 때만 */
const INLINE_MS = 15000, INLINE_CHARS = 1200;
async function translateNext(event, body, text, started) {
  const t = body.translate;
  if (!t || typeof t !== "object" || !t.to || !text.trim() || text.length > INLINE_CHARS || Date.now() - started > INLINE_MS) return {};
  try {
    const r = await require("./gpt-translate").handler({ ...event, body: JSON.stringify({
      text, from: t.from, to: t.to, context: t.context || "", tier: t.tier, gender: t.gender, glossary: body.glossary, live: true, ai: t.ai }) });
    if (r.statusCode !== 200) return {};
    const d = JSON.parse(r.body);
    return d.result ? { translation: { result: d.result, model: d.model, tier: d.tier, ms: d.ms, fast: !!d.fast, ai: d.ai } } : {};
  } catch (e) { console.error(e); return {}; }
}

const extOf = (mime) => (/mp4|m4a|aac/.test(mime || "") ? "m4a" : /ogg/.test(mime || "") ? "ogg" : /wav/.test(mime || "") ? "wav" : "webm");

async function transcribe(key, model, bytes, mime, lang, hint) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime || "audio/webm" }), `audio.${extOf(mime)}`);
  form.append("model", model);
  if (lang) form.append("language", lang);
  if (hint) form.append("prompt", hint);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 50000);
  try {
    return await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: ctl.signal,
    });
  } finally { clearTimeout(timer); }
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });

  const body = parseBody(event);
  if (body && body.warm === true) return json(200, { warm: true });     // 예열 — OpenAI를 부르지 않는다
  const acc = resolveAccount(event, "openai");
  if (acc.error) return acc.error;
  const key = acc.openaiKey;
  if (!body || !body.audio) return json(400, { error: "audio is required" });

  let bytes;
  try { bytes = Buffer.from(body.audio, "base64"); } catch { return json(400, { error: "bad audio" }); }
  let status = 0;
  const started = Date.now();
  const hint = hintFor(body.lang, body.glossary);
  for (const model of MODELS) {
    for (const withHint of [true, false]) {          // 안내 문구를 받지 않는 모델이면 빼고 다시
      try {
        const resp = await transcribe(key, model, bytes, body.mime, body.lang, withHint ? hint : "");
        if (resp.ok) {
          const data = await resp.json();
          const text = data.text || "";
          return json(200, { text, model, ...(await translateNext(event, body, text, started)) });
        }
        status = resp.status;
        const err = await resp.text().catch(() => "");
        console.error("STT", model, withHint, resp.status, err.slice(0, 200));
        if (resp.status === 401 || resp.status === 403) return json(502, { error: "OpenAI key rejected", status });
        if (resp.status === 404) break;                // 모델 자체가 없으면 다음 모델로
      } catch (e) { console.error(e); }
    }
  }
  return json(502, { error: "transcribe failed", status });
};
