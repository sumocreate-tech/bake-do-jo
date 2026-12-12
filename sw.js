/* 共テ化学 無機・有機道場 ― オフライン用 Service Worker
 * ・オンライン時は常に最新を取りに行き、取れたものを端末に保存する
 * ・オフライン時（または通信が遅いとき）は保存済みのものを使う
 * ・問題パックを追加・修正しても、このファイルは基本そのままでOK
 *   （キャッシュを完全に作り直したいときだけ VERSION の数字を上げる）
 */
var VERSION = "v1";
var CACHE = "kyoute-kagaku-" + VERSION;
var CORE = ["./", "index.html", "manifest.json", "questions/index.js", "questions/hannou.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE && k.indexOf("kyoute-kagaku-") === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
// ページから「この一覧を全部保存して」と頼まれたとき（初回に問題パックを保存する）
self.addEventListener("message", function (e) {
  if (!e.data || e.data.type !== "cacheAll") return;
  var urls = e.data.urls || [];
  // 問題画像も含めて数百ファイルあるので、4本ずつ順番に保存する（一度に通信しすぎて画面が重くならないように）
  e.waitUntil(caches.open(CACHE).then(function (c) {
    var i = 0;
    function worker() {
      if (i >= urls.length) return Promise.resolve();
      var u = urls[i++];
      return c.match(u, { ignoreSearch: true }).then(function (hit) {
        if (!hit) return c.add(u).catch(function () {});
      }).then(worker);
    }
    return Promise.all([worker(), worker(), worker(), worker()]);
  }).then(function () {
    return self.clients.matchAll().then(function (cs) { cs.forEach(function (cl) { cl.postMessage({ type: "cached" }); }); });
  }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.indexOf("/api") === 0) return;          // Googleフォーム等はそのまま通す
  if (url.pathname.indexOf("/questions/img/") >= 0) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req));
});
// 問題画像：保存済みならすぐそれを使う（速い・通信しない）。
// 裏でブラウザのキャッシュ経由の更新確認だけしておくので、画像を差し替えたときも次からは新しくなる
function cacheFirst(req) {
  return caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) c.put(req, res.clone());
        return res;
      });
      if (hit) { net.catch(function () {}); return hit; }
      return net.catch(function () { return Response.error(); });
    });
  });
}
function networkFirst(req) {
  return new Promise(function (resolve) {
    var done = false;
    function fromCache() {
      return caches.open(CACHE).then(function (c) { return c.match(req, { ignoreSearch: true }); }).then(function (hit) {
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("index.html");
        return undefined;
      });
    }
    var timer = setTimeout(function () {                // 通信が遅いときは保存済みを先に使う
      fromCache().then(function (hit) { if (hit && !done) { done = true; resolve(hit); } });
    }, 4000);
    fetch(req, { cache: "no-cache" }).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      if (!done) { done = true; resolve(res); }
    }).catch(function () {
      clearTimeout(timer);
      fromCache().then(function (hit) { if (!done) { done = true; resolve(hit || Response.error()); } });
    });
  });
}
