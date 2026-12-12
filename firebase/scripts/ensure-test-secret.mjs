// エミュレーター用の秘密の値を作る（本番の値は Secret Manager に置き、このファイルは使わない）
import { existsSync, writeFileSync, readFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const file = new URL("../functions/.secret.local", import.meta.url);
if (!existsSync(file)) writeFileSync(file, "HIROBA_SECRET=" + randomBytes(32).toString("base64url") + "\n");
// 土曜のまとめの下書き（weeklyDraft）用。エミュレーターでは YouTube に届かないので、形だけの値でよい
if (!/^YOUTUBE_API_KEY=/m.test(readFileSync(file, "utf8"))) appendFileSync(file, "YOUTUBE_API_KEY=test-only\n");
