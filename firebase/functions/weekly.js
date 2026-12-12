/*!
 * 星軍基地：毎週土曜の「先週の動画・配信まとめ」を作る部品。
 * YouTube Data API v3 で RyuU さんのチャンネルの投稿を読み、運営者がこれまで手で書いていた形の文にする。
 * 投稿そのもの（Firestore への書き込み）は index.js の weeklyRoundup が行う。
 */
"use strict";

const DAY = 24 * 3600 * 1000;
const JST_OFFSET = 9 * 3600 * 1000;
const TITLE_MAX = 100;    // hiroba.js のリンクの書き方 [文字](https://…) で、文字に使えるのは100字まで
const BODY_MAX = 1000;    // 投稿の上限（RULES.postMax）。超えると運営者があとで編集できなくなる

/* ---- 日付（日本時間） */
function jstParts(ms) {
  const d = new Date(ms + JST_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
}
function md(ms) { const p = jstParts(ms); return p.m + "/" + p.d; }
// 日本時間のその日の 0:00 を UTC のミリ秒で
function jstMidnight(ms) { const p = jstParts(ms); return Date.UTC(p.y, p.m - 1, p.d) - JST_OFFSET; }

// まとめる期間：いちばん近い過去の土曜（今日が土曜なら今日）の前の週の、土曜 0:00 〜 金曜 23:59（日本時間）。
// 週の途中で「作り直す」を押しても、先週の土〜金になる
function weekRange(runMs) {
  const back = (jstParts(runMs).wd + 1) % 7;          // 土曜(6)なら0日、日曜(0)なら1日 … 金曜(5)なら6日戻る
  const end = jstMidnight(runMs) - back * DAY;         // その土曜の 0:00。ここは含まない
  return { from: end - 7 * DAY, to: end };
}

/* ---- 文を作る */
function cleanTitle(title) {
  // [ と ] はリンクの書き方を壊すので全角に、改行は空白に。長すぎる題名は切る
  let s = String(title || "").replace(/\[/g, "［").replace(/\]/g, "］").replace(/\s+/g, " ").trim();
  if (s.length > TITLE_MAX) s = s.slice(0, TITLE_MAX - 1) + "…";
  return s || "（題名なし）";
}
function lineOf(item, titleMax) {
  let t = cleanTitle(item.title);
  if (titleMax && t.length > titleMax) t = t.slice(0, titleMax - 1) + "…";
  return "・" + md(item.at) + " [" + t + "](" + item.url + ")";
}

// items: { kind: "live" | "video", at: ミリ秒, title, url }
function buildBody(items, range, opts) {
  const o = opts || {};
  const lives = items.filter((i) => i.kind === "live").sort((a, b) => a.at - b.at);
  const videos = items.filter((i) => i.kind === "video").sort((a, b) => a.at - b.at);
  const total = lives.length + videos.length;
  const make = (titleMax) => {
    const out = [md(range.from) + "〜" + md(range.to - 1) + " の動画・配信は " + total + " 本でした！", ""];
    if (lives.length) {
      out.push("▼ 配信（" + lives.length + "本）");
      lives.forEach((i) => out.push(lineOf(i, titleMax)));
    }
    if (videos.length) {
      out.push("▼ 動画（" + videos.length + "本）");
      videos.forEach((i) => out.push(lineOf(i, titleMax)));
    }
    out.push("");
    if (o.note) out.push(String(o.note).trim());
    out.push("見落としがあれば教えてください！");
    return out.join("\n");
  };
  // 1000字を超えるときは、題名を短くして収める
  for (const max of [0, 60, 40, 25]) {
    const body = make(max);
    if (body.length <= BODY_MAX) return body;
  }
  return make(15).slice(0, BODY_MAX);
}

/* ---- YouTube から読む */
async function yt(fetchFn, path, params, apiKey) {
  const q = new URLSearchParams(Object.assign({}, params, { key: apiKey }));
  const res = await fetchFn("https://www.googleapis.com/youtube/v3/" + path + "?" + q);
  const json = await res.json();
  if (!res.ok) throw new Error("YouTube API " + path + " " + res.status + " " + JSON.stringify(json.error || json).slice(0, 300));
  return json;
}

// 再生リストから、since より後に公開されたものの動画IDを集める（新しい順に並んでいる）
async function recentIds(f, playlistId, since, apiKey) {
  const ids = [];
  let pageToken;
  for (let page = 0; page < 6; page++) {
    const p = { part: "contentDetails", playlistId, maxResults: "50" };
    if (pageToken) p.pageToken = pageToken;
    const json = await yt(f, "playlistItems", p, apiKey);
    let older = false;
    for (const it of json.items || []) {
      const pub = Date.parse(it.contentDetails.videoPublishedAt || "") || 0;
      if (pub && pub < since) { older = true; continue; }
      ids.push(it.contentDetails.videoId);
    }
    pageToken = json.nextPageToken;
    if (older || !pageToken) break;
  }
  return ids;
}

// 期間内に公開された動画と、期間内に始まった配信を集める
// handle は「@RyuU-movie」のようなチャンネルのハンドル
async function fetchWeek({ apiKey, handle, range, fetchFn }) {
  const f = fetchFn || fetch;
  // チャンネルの「アップロード」の再生リスト（公開した動画・配信がすべて入る）
  const ch = await yt(f, "channels", { part: "contentDetails", forHandle: handle }, apiKey);
  const uploads = ch.items && ch.items[0] && ch.items[0].contentDetails.relatedPlaylists.uploads;
  if (!uploads) throw new Error("YouTube のチャンネルが見つかりません：" + handle);
  // 配信は予定を立てた日に公開日が付くことがあるので、少し前から拾って、始まった時刻で絞り込む
  const since = range.from - 14 * DAY;
  const ids = await recentIds(f, uploads, since, apiKey);
  // ショート動画はまとめに入れない。チャンネルのショート動画の再生リスト（UU… の代わりに UUSH…）に
  // 入っているものを外す。YouTube が公式に説明している仕組みではないので、読めないときは外さずに進める
  let shorts = new Set();
  try {
    shorts = new Set(await recentIds(f, "UUSH" + uploads.slice(2), since, apiKey));
  } catch (e) {
    console.warn("ショート動画の一覧を読めませんでした（ショートも含めて下書きを作ります）", e && e.message);
  }
  const targets = ids.filter((id) => !shorts.has(id));

  const items = [];
  for (let i = 0; i < targets.length; i += 50) {
    const json = await yt(f, "videos", { part: "snippet,liveStreamingDetails,status", id: targets.slice(i, i + 50).join(","), maxResults: "50" }, apiKey);
    for (const v of json.items || []) {
      if (v.status && v.status.privacyStatus !== "public") continue;   // 限定公開・非公開は載せない
      const sn = v.snippet || {};
      if (sn.liveBroadcastContent && sn.liveBroadcastContent !== "none") continue;   // 予定中・配信中は来週に
      const live = v.liveStreamingDetails;
      const at = live ? Date.parse(live.actualStartTime || live.scheduledStartTime || sn.publishedAt) : Date.parse(sn.publishedAt);
      if (!(at >= range.from && at < range.to)) continue;
      items.push({
        kind: live ? "live" : "video",
        at,
        title: sn.title,
        url: live ? "https://www.youtube.com/live/" + v.id : "https://youtu.be/" + v.id
      });
    }
  }
  return items;
}

module.exports = { weekRange, buildBody, fetchWeek, cleanTitle, md, BODY_MAX };
