// 「先週の動画・配信まとめ」の文の作り方（エミュレーターなしでも動く）
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { weekRange, buildBody, fetchWeek, BODY_MAX } = require("../functions/weekly.js");

const jst = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min) - 9 * 3600 * 1000;

test("期間：土曜に動くと、前の週の土曜〜金曜（日本時間）", () => {
  const r = weekRange(jst(2026, 11, 21, 9, 0));
  assert.equal(r.from, jst(2026, 11, 14));
  assert.equal(r.to, jst(2026, 11, 21));
  // 週の途中（水曜）や金曜の夜に作り直しても、同じ期間になる
  assert.deepEqual(weekRange(jst(2026, 11, 25, 20, 0)), r);
  assert.deepEqual(weekRange(jst(2026, 11, 27, 23, 59)), r);
  assert.equal(weekRange(jst(2026, 11, 28, 0, 0)).from, jst(2026, 11, 21));
});

test("文の形：これまで手で書いていた 11/14〜11/20 の投稿と同じになる", () => {
  const range = weekRange(jst(2026, 11, 21, 9, 0));
  const body = buildBody([
    { kind: "video", at: jst(2026, 11, 14, 18), title: "【歌ってみた】洗脳", url: "https://youtu.be/z6fmbnUZ8Xc" },
    { kind: "live", at: jst(2026, 11, 20, 20), title: "【ゼンゼロ】3ブリンガーを見届けようwithこーちゃん", url: "https://www.youtube.com/live/2B0PbxxQVfQ" },
    { kind: "live", at: jst(2026, 11, 14, 13), title: "【雑談】3周年だよ！(出来れば)全員集合！！", url: "https://www.youtube.com/live/b_IJr9Mnq4k" },
    { kind: "live", at: jst(2026, 11, 15, 13), title: "【原神】まだまだ続くテイワット漫遊記", url: "https://www.youtube.com/live/H_g758ibFZ0" }
  ], range);
  assert.equal(body, [
    "11/14〜11/20 の動画・配信は 4 本でした！",
    "",
    "▼ 配信（3本）",
    "・11/14 [【雑談】3周年だよ！(出来れば)全員集合！！](https://www.youtube.com/live/b_IJr9Mnq4k)",
    "・11/15 [【原神】まだまだ続くテイワット漫遊記](https://www.youtube.com/live/H_g758ibFZ0)",
    "・11/20 [【ゼンゼロ】3ブリンガーを見届けようwithこーちゃん](https://www.youtube.com/live/2B0PbxxQVfQ)",
    "▼ 動画（1本）",
    "・11/14 [【歌ってみた】洗脳](https://youtu.be/z6fmbnUZ8Xc)",
    "",
    "見落としがあれば教えてください！"
  ].join("\n"));
});

test("題名の [ ] は全角にし、長い週でも1000字に収める", () => {
  const range = weekRange(jst(2026, 12, 12, 9, 0));
  assert.match(buildBody([{ kind: "live", at: jst(2026, 12, 6, 13), title: "[雑談] テスト", url: "https://www.youtube.com/live/x" }], range), /\[［雑談］ テスト\]/);
  const many = Array.from({ length: 12 }, (_, i) => ({ kind: "live", at: jst(2026, 12, 6, i), title: "あ".repeat(90), url: "https://www.youtube.com/live/abcdefghijk" }));
  assert.ok(buildBody(many, range).length <= BODY_MAX);
});

test("YouTube から：期間内に始まった配信と公開された動画だけ。予定中・限定公開・ショート動画は除く", async () => {
  const range = weekRange(jst(2026, 11, 21, 9, 0));
  const videos = {
    a: { id: "a", snippet: { title: "配信A", publishedAt: "2026-11-10T00:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "public" }, liveStreamingDetails: { actualStartTime: "2026-11-15T04:00:00Z" } },
    b: { id: "b", snippet: { title: "動画B", publishedAt: "2026-11-14T09:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "public" } },
    c: { id: "c", snippet: { title: "予定C", publishedAt: "2026-11-19T00:00:00Z", liveBroadcastContent: "upcoming" }, status: { privacyStatus: "public" }, liveStreamingDetails: { scheduledStartTime: "2026-11-22T04:00:00Z" } },
    d: { id: "d", snippet: { title: "限定D", publishedAt: "2026-11-16T00:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "unlisted" } },
    s: { id: "s", snippet: { title: "ショートS", publishedAt: "2026-11-17T00:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "public" } },
    e: { id: "e", snippet: { title: "先週E", publishedAt: "2026-11-13T00:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "public" } }
  };
  const fakeFetch = async (url) => {
    const u = new URL(url);
    let body;
    if (u.pathname.endsWith("/channels")) {
      assert.equal(u.searchParams.get("forHandle"), "@RyuU-movie");
      body = { items: [{ contentDetails: { relatedPlaylists: { uploads: "UUabc" } } }] };
    } else if (u.pathname.endsWith("/playlistItems") && u.searchParams.get("playlistId") === "UUSHabc") {
      // ショート動画の再生リスト
      body = { items: [{ contentDetails: { videoId: "s", videoPublishedAt: "2026-11-17T00:00:00Z" } }] };
    } else if (u.pathname.endsWith("/playlistItems")) {
      assert.equal(u.searchParams.get("playlistId"), "UUabc");
      body = { items: ["c", "s", "d", "b", "e", "a"].map((id) => ({ contentDetails: { videoId: id, videoPublishedAt: videos[id].snippet.publishedAt } }))
        .concat([{ contentDetails: { videoId: "old", videoPublishedAt: "2026-10-01T00:00:00Z" } }]) };
    } else {
      body = { items: u.searchParams.get("id").split(",").map((id) => videos[id]) };
    }
    return { ok: true, json: async () => body };
  };
  const items = await fetchWeek({ apiKey: "k", handle: "@RyuU-movie", range, fetchFn: fakeFetch });
  assert.deepEqual(items.map((i) => i.title + ":" + i.kind).sort(), ["動画B:video", "配信A:live"]);
  assert.equal(items.find((i) => i.kind === "live").url, "https://www.youtube.com/live/a");
});

test("ショート動画の一覧が読めないときは、外さずに下書きを作る", async () => {
  const range = weekRange(jst(2026, 11, 21, 9, 0));
  const fakeFetch = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/channels")) return { ok: true, json: async () => ({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UUabc" } } }] }) };
    if (u.searchParams.get("playlistId") === "UUSHabc") return { ok: false, status: 404, json: async () => ({ error: { message: "playlistNotFound" } }) };
    if (u.pathname.endsWith("/playlistItems")) return { ok: true, json: async () => ({ items: [{ contentDetails: { videoId: "b", videoPublishedAt: "2026-11-14T09:00:00Z" } }] }) };
    return { ok: true, json: async () => ({ items: [{ id: "b", snippet: { title: "動画B", publishedAt: "2026-11-14T09:00:00Z", liveBroadcastContent: "none" }, status: { privacyStatus: "public" } }] }) };
  };
  const items = await fetchWeek({ apiKey: "k", handle: "@RyuU-movie", range, fetchFn: fakeFetch });
  assert.deepEqual(items.map((i) => i.title), ["動画B"]);
});
