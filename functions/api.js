/**
 * Cloudflare Pages Functions + D1 クラウド保存 ＆ お知らせ管理 ＆ フィードバック API
 * （地理道場・化学道場で同じファイル。どちらのサイトかは送られてくる site で見分ける）
 *
 * バインディング名:
 *   DB            (D1 Database)
 *   ADMIN_PASS    (Environment variable / お知らせ・フィードバック管理用の管理者パスワード)
 *   ADMIN_ORIGINS (任意 / 管理画面から読みに来てよい別サイトのURL。カンマ区切り。
 *                  ふだんは下の ALLOWED_ORIGIN の2つの道場が許可されているので設定不要)
 *
 * フィードバック（間違いの報告・ご意見）は D1 の feedback テーブルに保存する。
 * テーブルは最初に使ったときに自動で作られる（schema.sql を流し直さなくてよい）。
 */
const MAX_ACCOUNTS = 5000;
const MAX_DATA_LEN = 450000;

// 管理画面から別の道場の API を読むときに許可するサイト（本番とプレビューのURL）
const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?sumono-(bake|chiri)-do-jo\.pages\.dev$/;
// フィードバックのサイト名・種類
const FB_SITES = ["kagaku", "chiri"];
const FB_KINDS = ["mistake", "bug", "feedback"];   // 問題・解答の間違い ／ 不具合 ／ ご意見・要望

function corsHeaders(origin, env) {
  if (!origin) return {};
  const extra = String((env && env.ADMIN_ORIGINS) || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ALLOWED_ORIGIN.test(origin) && extra.indexOf(origin) < 0) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function jsonRes(obj, status = 200, cors = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }, cors)
  });
}

function weekKey() {
  const t = new Date(Date.now() + 9 * 3600 * 1000);
  const u = (t.getUTCDay() + 6) % 7;
  const mon = new Date(t.getTime() - u * 86400 * 1000);
  const y = mon.getUTCFullYear();
  const m = String(mon.getUTCMonth() + 1).padStart(2, "0");
  const d = String(mon.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isAdmin(m, env) {
  if (!env.ADMIN_PASS) return { ok: false, err: "nopass" };
  if (String(m.pass || "") !== String(env.ADMIN_PASS)) return { ok: false, err: "auth" };
  return null;
}

async function listNotices(db) {
  try {
    const { results } = await db.prepare(
      "SELECT id, date, title, body, important, link FROM notices ORDER BY (important != '') DESC, date DESC, id DESC"
    ).all();
    return (results || []).map((r) => ({
      id: "n-" + r.id,
      rawId: r.id,
      date: String(r.date || ""),
      title: String(r.title || ""),
      body: String(r.body || ""),
      important: String(r.important || ""),
      link: String(r.link || "")
    }));
  } catch (e) {
    return [];
  }
}

/* ---------- フィードバック ---------- */
let FB_READY = false;
async function ensureFeedback(db) {
  if (FB_READY) return;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS feedback (" +
      " id INTEGER PRIMARY KEY AUTOINCREMENT," +
      " site TEXT NOT NULL," +
      " kind TEXT NOT NULL," +
      " ref TEXT NOT NULL DEFAULT ''," +
      " title TEXT NOT NULL DEFAULT ''," +
      " checks TEXT NOT NULL DEFAULT ''," +
      " memo TEXT NOT NULL DEFAULT ''," +
      " body TEXT NOT NULL DEFAULT ''," +
      " page TEXT NOT NULL DEFAULT ''," +
      " ua TEXT NOT NULL DEFAULT ''," +
      " status TEXT NOT NULL DEFAULT 'new'," +
      " created_at TEXT NOT NULL)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS feedback_site_kind ON feedback (site, kind, created_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS feedback_created ON feedback (created_at)")
  ]);
  FB_READY = true;
}
function cut(v, n) { return String(v == null ? "" : v).slice(0, n); }

async function feedbackSend(m, db) {
  await ensureFeedback(db);
  const site = FB_SITES.indexOf(m.site) >= 0 ? m.site : "other";
  const kind = FB_KINDS.indexOf(m.kind) >= 0 ? m.kind : "feedback";
  const body = cut(m.body, 4000).trim();
  const memo = cut(m.memo, 2000).trim();
  if (!body && !memo) return { ok: false, err: "bad" };
  // 送りすぎ防止：1分間に全体で60件まで
  const since = new Date(Date.now() - 60 * 1000).toISOString();
  const cnt = await db.prepare("SELECT COUNT(*) AS c FROM feedback WHERE created_at > ?").bind(since).first();
  if ((cnt && cnt.c) >= 60) return { ok: false, err: "busy" };
  await db.prepare(
    "INSERT INTO feedback (site, kind, ref, title, checks, memo, body, page, ua, status, created_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)"
  ).bind(
    site, kind, cut(m.ref, 80), cut(m.title, 200),
    cut(Array.isArray(m.checks) ? m.checks.join("、") : m.checks, 500),
    memo, body, cut(m.page, 300), cut(m.ua, 200), new Date().toISOString()
  ).run();
  return { ok: true };
}

async function feedbackList(m, db) {
  await ensureFeedback(db);
  const lim = Math.max(1, Math.min(Number(m.limit) || 500, 2000));
  const { results } = await db.prepare(
    "SELECT id, site, kind, ref, title, checks, memo, body, page, ua, status, created_at FROM feedback " +
    "ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(lim).all();
  const tot = await db.prepare("SELECT COUNT(*) AS c FROM feedback").first();
  return { ok: true, list: results || [], total: (tot && tot.c) || 0 };
}

/* Google フォームなど、前の仕組みで集めた報告をまとめて取り込む（管理者のみ）
   rows: [{site, kind, ref, title, checks, memo, body, page, ua, created_at, status}]
   同じ日時・同じ本文のものがすでにあれば飛ばす（2回取り込んでも増えない） */
async function feedbackImport(m, db) {
  await ensureFeedback(db);
  const rows = Array.isArray(m.rows) ? m.rows.slice(0, 300) : [];
  let added = 0, skipped = 0, bad = 0;
  const ins = [];
  const seen = {};
  for (const x of rows) {
    const body = cut(x && x.body, 4000).trim();
    const memo = cut(x && x.memo, 2000).trim();
    const d = new Date(x && x.created_at);
    if ((!body && !memo) || isNaN(d)) { bad++; continue; }
    const at = d.toISOString();
    const key = at + "\n" + body;
    if (seen[key]) { skipped++; continue; }
    seen[key] = 1;
    const dup = await db.prepare("SELECT id FROM feedback WHERE created_at = ? AND body = ? LIMIT 1").bind(at, body).first();
    if (dup) { skipped++; continue; }
    ins.push(db.prepare(
      "INSERT INTO feedback (site, kind, ref, title, checks, memo, body, page, ua, status, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      FB_SITES.indexOf(x.site) >= 0 ? x.site : "other",
      FB_KINDS.indexOf(x.kind) >= 0 ? x.kind : "feedback",
      cut(x.ref, 80), cut(x.title, 200), cut(x.checks, 500),
      memo, body, cut(x.page, 300), cut(x.ua, 200),
      x.status === "done" ? "done" : "new", at
    ));
    added++;
  }
  for (let i = 0; i < ins.length; i += 50) await db.batch(ins.slice(i, i + 50));
  return { ok: true, added, skipped, bad };
}

async function handle(m, env) {
  const db = env.DB;

  // --- フィードバック送信（だれでも） ---
  if (m.a === "feedback_send") return feedbackSend(m, db);

  // --- フィードバック管理（管理者パスワード必須） ---
  if (m.a === "feedback_list" || m.a === "feedback_update" || m.a === "feedback_delete" || m.a === "feedback_import") {
    const bad = isAdmin(m, env); if (bad) return bad;
    if (m.a === "feedback_list") return feedbackList(m, db);
    if (m.a === "feedback_import") return feedbackImport(m, db);
    await ensureFeedback(db);
    const fid = Number(m.fid || 0);
    if (!(fid > 0)) return { ok: false, err: "bad" };
    if (m.a === "feedback_update") {
      const st = m.status === "done" ? "done" : "new";
      await db.prepare("UPDATE feedback SET status = ? WHERE id = ?").bind(st, fid).run();
    } else {
      await db.prepare("DELETE FROM feedback WHERE id = ?").bind(fid).run();
    }
    return { ok: true };
  }

  // --- お知らせ管理（管理者パスワード必須） ---
  if (m.a === "notice_auth") {
    const bad = isAdmin(m, env); if (bad) return bad;
    return { ok: true, list: await listNotices(db) };
  }
  if (m.a === "notice_save") {
    const bad = isAdmin(m, env); if (bad) return bad;
    const date = String(m.date || "").trim();
    const title = String(m.title || "").trim();
    const body = String(m.body || "");
    const important = m.important ? "1" : "";
    const link = String(m.link || "").trim();
    if (!title && !body) return { ok: false, err: "bad" };
    const rid = Number(m.rawId || 0);
    if (rid > 0) {
      await db.prepare(
        "UPDATE notices SET date = ?, title = ?, body = ?, important = ?, link = ? WHERE id = ?"
      ).bind(date, title, body, important, link, rid).run();
    } else {
      await db.prepare(
        "INSERT INTO notices (date, title, body, important, link, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(date, title, body, important, link, new Date().toISOString()).run();
    }
    return { ok: true, list: await listNotices(db) };
  }
  if (m.a === "notice_delete") {
    const bad = isAdmin(m, env); if (bad) return bad;
    const rid = Number(m.rawId || 0);
    if (rid > 0) {
      await db.prepare("DELETE FROM notices WHERE id = ?").bind(rid).run();
    }
    return { ok: true, list: await listNotices(db) };
  }

  // --- 通常のアカウント・ランキングAPI ---
  const id = String(m.id || "");
  const h = String(m.h || "");
  if (!id || id.length > 32 || !/^[0-9a-f]{64}$/.test(h)) {
    return { ok: false, err: "bad" };
  }

  if (m.a === "register") {
    const existing = await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(id).first();
    if (existing) return { ok: false, err: "exists" };
    const cntRow = await db.prepare("SELECT COUNT(*) AS cnt FROM accounts").first();
    if ((cntRow?.cnt || 0) >= MAX_ACCOUNTS) return { ok: false, err: "full" };
    const now = new Date().toISOString();
    await db.prepare("INSERT INTO accounts (id, h, updated, d) VALUES (?, ?, ?, '')")
      .bind(id, h, now).run();
    return { ok: true };
  }

  const row = await db.prepare("SELECT id, h, updated, d FROM accounts WHERE id = ?").bind(id).first();
  if (!row) return { ok: false, err: "nouser" };
  if (String(row.h) !== h) return { ok: false, err: "auth" };

  if (m.a === "delete") {
    await db.batch([
      db.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
      db.prepare("DELETE FROM ranking WHERE id = ?").bind(id)
    ]);
    return { ok: true };
  }

  if (m.a === "rename") {
    const nid = String(m.nid || "");
    const nh = String(m.nh || "");
    if (!nid || nid.length > 32 || !/^[0-9a-f]{64}$/.test(nh)) {
      return { ok: false, err: "bad" };
    }
    const dup = await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(nid).first();
    if (dup) return { ok: false, err: "exists" };
    await db.batch([
      db.prepare("UPDATE accounts SET id = ?, h = ? WHERE id = ?").bind(nid, nh, id),
      db.prepare("UPDATE ranking SET id = ? WHERE id = ?").bind(nid, id)
    ]);
    return { ok: true };
  }

  if (m.a === "login") {
    return { ok: true, updated: String(row.updated || ""), has: !!row.d };
  }

  if (m.a === "load") {
    return { ok: true, d: String(row.d || ""), updated: String(row.updated || "") };
  }

  if (m.a === "save") {
    const data = String(m.d || "");
    if (data.length > MAX_DATA_LEN) return { ok: false, err: "big" };
    const upd = new Date().toISOString();
    const stmts = [
      db.prepare("UPDATE accounts SET d = ?, updated = ? WHERE id = ?").bind(data, upd, id)
    ];
    if (m.rp === 1) {
      const xp = Math.max(0, Math.min(Math.floor(Number(m.rx)) || 0, 100000000));
      const w = Math.max(0, Math.min(Math.floor(Number(m.rw)) || 0, xp));
      const wk = /^\d{4}-\d{2}-\d{2}$/.test(String(m.rk)) ? String(m.rk) : "";
      stmts.push(
        db.prepare(
          "INSERT INTO ranking (id, updated, xp, w, wk) VALUES (?, ?, ?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET updated = excluded.updated, xp = excluded.xp, w = excluded.w, wk = excluded.wk"
        ).bind(id, upd, xp, w, wk)
      );
    } else if (m.rp === 0) {
      stmts.push(db.prepare("DELETE FROM ranking WHERE id = ?").bind(id));
    }
    await db.batch(stmts);
    return { ok: true, updated: upd };
  }

  if (m.a === "rank") {
    const wk = weekKey();
    const { results } = await db.prepare("SELECT id, xp, w, wk FROM ranking").all();
    const list = (results || []).map((r) => ({
      id: String(r.id),
      xp: Number(r.xp) || 0,
      w: String(r.wk) === wk ? (Number(r.w) || 0) : 0
    }));
    return { ok: true, wk, list };
  }

  return { ok: false, err: "bad" };
}

export async function onRequestOptions(context) {
  const cors = corsHeaders(context.request.headers.get("Origin"), context.env);
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestGet(context) {
  const cors = corsHeaders(context.request.headers.get("Origin"), context.env);
  try {
    if (!context.env || !context.env.DB) return jsonRes([], 200, cors);
    const list = await listNotices(context.env.DB);
    return jsonRes(list, 200, cors);
  } catch (e) {
    return jsonRes([], 200, cors);
  }
}

export async function onRequestPost(context) {
  const cors = corsHeaders(context.request.headers.get("Origin"), context.env);
  try {
    if (!context.env || !context.env.DB) {
      return jsonRes({ ok: false, err: "server" }, 200, cors);
    }
    const text = await context.request.text();
    const body = JSON.parse(text || "{}");
    const res = await handle(body, context.env);
    return jsonRes(res, 200, cors);
  } catch (e) {
    return jsonRes({ ok: false, err: "server" }, 200, cors);
  }
}
