/* 끝내지 않고 떠난 가계도 공유 방을 한 시간마다 지운다(예약 함수 — 배포된 사이트에서만 돈다). */
import { openStore, sweep } from "./genogram-live.mjs";

export default async () => { console.log(`genogram-live-clean: ${await sweep(openStore())} removed`); };
export const config = { schedule: "@hourly" };
