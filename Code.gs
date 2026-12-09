/**
 * 共テ地理 過去問道場 ― クラウド保存（Googleスプレッドシート ＋ Apps Script）
 *
 * 使い方は tools/sync/README.md を見てください。
 * このスクリプトは「スプレッドシートに紐づけて」作ります（拡張機能 → Apps Script）。
 *
 * シート「accounts」の列:  A=ID  B=合言葉のハッシュ  C=最終保存  D〜=データ（分割して保存）
 * 合言葉そのものは送られも保存もされません（端末側でハッシュにしたものだけ）。
 *
 * ランキング（参加した人だけ）:  シート「ranking」の列  A=ID  B=更新  C=累計XP  D=今週のXP  E=週(月曜の日付)
 */
var SHEET = 'accounts';
var CHUNK = 45000;          // セル1つの上限(50,000文字)より小さく
var MAXCH = 10;             // 最大 45万文字まで
var MAX_ACCOUNTS = 500;

var RSHEET = 'ranking';

function rsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = ss.getSheetByName(RSHEET);
  if (!s) {
    s = ss.insertSheet(RSHEET);
    s.getRange(1, 1, 1, 5).setValues([['id', 'updated', 'xp', 'weekly xp', 'week']]);
  }
  return s;
}

// 週のはじまり（月曜・日本時間）の日付 yyyy-MM-dd
function weekKey() {
  var n = new Date();
  var u = Number(Utilities.formatDate(n, 'Asia/Tokyo', 'u'));   // 月=1 … 日=7
  return Utilities.formatDate(new Date(n.getTime() - (u - 1) * 86400000), 'Asia/Tokyo', 'yyyy-MM-dd');
}

function putRank(id, xp, w, wk) {
  var s = rsheet(), row = find(s, id);
  xp = Math.max(0, Math.min(Math.floor(Number(xp)) || 0, 100000000));
  w = Math.max(0, Math.min(Math.floor(Number(w)) || 0, xp));
  wk = /^\d{4}-\d{2}-\d{2}$/.test(String(wk)) ? String(wk) : '';
  if (!row) row = s.getLastRow() + 1;
  s.getRange(row, 1, 1, 5).setNumberFormat('@').setValues([[id, new Date().toISOString(), xp, w, wk]]);
}

function dropRank(id) {
  var s = rsheet(), row = find(s, id);
  if (row) s.deleteRow(row);
}

function doGet() { return out({ ok: true, msg: 'kyoute-chiri-dojo sync' }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var m = JSON.parse(e.postData.contents);
    return out(handle(m));
  } catch (err) {
    return out({ ok: false, err: 'server' });
  } finally {
    lock.releaseLock();
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function sheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.getRange(1, 1, 1, 4).setValues([['id', 'hash', 'updated', 'data (chunks →)']]);
  }
  return s;
}

function find(s, id) {
  var last = s.getLastRow();
  if (last < 2) return 0;
  var ids = s.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function handle(m) {
  var id = String(m.id || ''), h = String(m.h || '');
  if (!id || id.length > 32 || !/^[0-9a-f]{64}$/.test(h)) return { ok: false, err: 'bad' };
  var s = sheet(), row = find(s, id);

  if (m.a === 'register') {
    if (row) return { ok: false, err: 'exists' };
    if (s.getLastRow() - 1 >= MAX_ACCOUNTS) return { ok: false, err: 'full' };
    s.getRange(s.getLastRow() + 1, 1, 1, 3).setNumberFormat('@')
      .setValues([[id, h, new Date().toISOString()]]);
    return { ok: true };
  }

  if (!row) return { ok: false, err: 'nouser' };
  var vals = s.getRange(row, 1, 1, 3 + MAXCH).getValues()[0];
  if (String(vals[1]) !== h) return { ok: false, err: 'auth' };

  if (m.a === 'delete') {          // 本人（ID＋合言葉が一致）だけが行ごと削除できる
    s.deleteRow(row);
    dropRank(id);
    return { ok: true };
  }

  if (m.a === 'rename') {          // ユーザー名（ID）の変更：新しいIDと、新しいIDで作り直したハッシュを受け取る
    var nid = String(m.nid || ''), nh = String(m.nh || '');
    if (!nid || nid.length > 32 || !/^[0-9a-f]{64}$/.test(nh)) return { ok: false, err: 'bad' };
    if (find(s, nid)) return { ok: false, err: 'exists' };
    s.getRange(row, 1, 1, 2).setNumberFormat('@').setValues([[nid, nh]]);
    var rs0 = rsheet(), rrow = find(rs0, id);
    if (rrow) rs0.getRange(rrow, 1).setNumberFormat('@').setValue(nid);
    return { ok: true };
  }

  if (m.a === 'login') {
    return { ok: true, updated: String(vals[2]), has: !!vals[3] };
  }
  if (m.a === 'load') {
    var d = '';
    for (var i = 3; i < vals.length; i++) d += String(vals[i] || '');
    return { ok: true, d: d, updated: String(vals[2]) };
  }
  if (m.a === 'save') {
    var data = String(m.d || '');
    if (data.length > CHUNK * MAXCH) return { ok: false, err: 'big' };
    var upd = new Date().toISOString();
    var rowVals = [id, h, upd];
    for (var k = 0; k < MAXCH; k++) rowVals.push(data.substr(k * CHUNK, CHUNK));
    s.getRange(row, 1, 1, rowVals.length).setNumberFormat('@').setValues([rowVals]);
    // ランキング：参加(rp=1)なら記録、やめる(rp=0)なら消す。rp がなければ何もしない
    if (m.rp === 1) putRank(id, m.rx, m.rw, m.rk);
    else if (m.rp === 0) dropRank(id);
    return { ok: true, updated: upd };
  }
  if (m.a === 'rank') {            // ログインできた人だけが、参加者の一覧を見られる
    var rs = rsheet(), last = rs.getLastRow(), list = [], wk = weekKey();
    if (last >= 2) {
      var v = rs.getRange(2, 1, last - 1, 5).getValues();
      for (var j = 0; j < v.length; j++) {
        list.push({ id: String(v[j][0]), xp: Number(v[j][2]) || 0, w: String(v[j][4]) === wk ? (Number(v[j][3]) || 0) : 0 });
      }
    }
    return { ok: true, wk: wk, list: list };
  }
  return { ok: false, err: 'bad' };
}
