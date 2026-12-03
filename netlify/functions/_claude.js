/* Claude(Anthropic)로 글 번역을 먼저 한다 — 통번역 앱(이음)에서 가져옴(26-12-03).
   받아쓰기·목소리는 그대로 OpenAI·ElevenLabs.
   Netlify 환경변수 ANTHROPIC_API_KEY가 있으면 Claude를 먼저 쓰고, 실패하면 곧바로 OpenAI 모델 사슬로 넘어간다.
   키가 없으면 예전과 똑같이 OpenAI만 쓴다.
   - TRANSLATE_AI=openai  → Claude를 끈다(키는 남겨 둬도 됨)
   - CLAUDE_MODEL         → 정밀 번역 모델(기본 claude-sonnet-5-5)
   - CLAUDE_MODEL_FAST    → 일반 번역 모델(기본 claude-haiku-5-5) */
const MODEL=()=>(process.env.CLAUDE_MODEL||'').trim()||'claude-sonnet-5-5';
const FAST=()=>(process.env.CLAUDE_MODEL_FAST||'').trim()||'claude-haiku-5-5';

/* 이 요청을 Claude로 할지 — 키가 있고, 앱이 OpenAI를 고르지 않았고, 서버가 끄지 않았을 때 */
function useClaude(ai){
 if(!(process.env.ANTHROPIC_API_KEY||'').trim())return false;
 if(ai==='openai')return false;
 if(ai==='claude')return true;
 return (process.env.TRANSLATE_AI||'').trim().toLowerCase()!=='openai';
}
const modelFor=fast=>fast?FAST():MODEL();

/* OpenAI 모양의 messages([{role:'system'|'user'|'assistant',content}])를 그대로 받아 Claude에 보낸다.
   성공하면 {text,model,usage}, 아니면 {error,status}. 예외는 던지지 않는다. */
async function claudeChat(messages,{model=MODEL(),maxTokens=4000,signal,timeout=20000}={}){
 const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n\n');
 const turns=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'assistant':'user',content:String(m.content)}));
 const limit=AbortSignal.timeout(timeout),stop=signal&&AbortSignal.any?AbortSignal.any([signal,limit]):limit;
 try{
  const resp=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:stop,
   headers:{'x-api-key':process.env.ANTHROPIC_API_KEY.trim(),'anthropic-version':'2023-06-01','content-type':'application/json'},
   body:JSON.stringify({model,max_tokens:maxTokens,...(system?{system}:{}),messages:turns})});
  if(!resp.ok){const e=await resp.json().catch(()=>({}));console.error('Claude',model,resp.status,String(e.error?.message||'').slice(0,200));return {error:true,status:resp.status};}
  const data=await resp.json();
  if(data.stop_reason==='max_tokens')return {error:true,tooLong:true};
  const text=(data.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('').trim();
  if(!text)return {error:true};
  return {text,model:data.model||model,usage:data.usage};
 }catch(e){console.error('Claude request failed:',e.name||'Error');return {error:true,timeout:e.name==='TimeoutError'||e.name==='AbortError'};}
}
module.exports={useClaude,modelFor,claudeChat};
