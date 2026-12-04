var CACHE = "mychanic-v5";
var PRECACHE = [
  "/vendor/bootstrap.min.css?v=4",
  "/css/styles.css?v=4",
  "/js/site.js?v=4",
  "/config.js?v=4",
  "/assets/img/device-frame.webp",
  "/assets/icon-96.png",
  "/assets/app-store.svg",
  "/assets/google-play.svg",
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) { return key !== CACHE; }).map(function (key) {
          return caches.delete(key);
        })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return;
  if (url.pathname.indexOf("/api/") === 0) return;

  var isDocument =
    request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname.endsWith(".html") ||
    !/\.[a-z0-9]+$/i.test(url.pathname);

  if (isDocument) {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          return response;
        })
        .catch(function () { return caches.match(request); })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request)
        .then(function (response) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          return response;
        })
        .catch(function () { return cached; });
      return cached || network;
    })
  );
});
