/**
 * Cloudflare Pages Functions + D1 クラウド保存 ＆ お知らせ管理 API
 * バインディング名:
 *   DB         (D1 Database)
 *   ADMIN_PASS (Environment variable / お知らせ投稿・削除用の管理者パスワード)
 */
const MAX_ACCOUNTS = 5000;
const MAX_DATA_LEN = 450000;

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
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

async function handle(m, env) {
  const db = env.DB;

  // --- お知らせ管理（管理者パスワード必須） ---
  if (m.a === "notice_auth") {
    if (!env.ADMIN_PASS) return { ok: false, err: "nopass" };
    if (String(m.pass || "") !== String(env.ADMIN_PASS)) return { ok: false, err: "auth" };
    return { ok: true, list: await listNotices(db) };
  }
  if (m.a === "notice_save") {
    if (!env.ADMIN_PASS) return { ok: false, err: "nopass" };
    if (String(m.pass || "") !== String(env.ADMIN_PASS)) return { ok: false, err: "auth" };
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
    if (!env.ADMIN_PASS) return { ok: false, err: "nopass" };
    if (String(m.pass || "") !== String(env.ADMIN_PASS)) return { ok: false, err: "auth" };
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

export async function onRequestGet(context) {
  try {
    if (!context.env || !context.env.DB) return jsonRes([]);
    const list = await listNotices(context.env.DB);
    return jsonRes(list);
  } catch (e) {
    return jsonRes([]);
  }
}

export async function onRequestPost(context) {
  try {
    if (!context.env || !context.env.DB) {
      return jsonRes({ ok: false, err: "server" });
    }
    const text = await context.request.text();
    const body = JSON.parse(text || "{}");
    const res = await handle(body, context.env);
    return jsonRes(res);
  } catch (e) {
    return jsonRes({ ok: false, err: "server" });
  }
}
