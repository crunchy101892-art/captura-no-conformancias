/* Service worker de Captura de No Conformancias: solo para que la
   página sea instalable como app (PWA). No guarda la página en caché
   (siempre carga la versión nueva) ni toca las llamadas a Apps Script;
   solo guarda en caché el icono y el manifest, que casi no cambian. */
var CACHE = "nc-iconos-v1";
var ESTATICOS = ["icon-192.png", "icon-512.png", "manifest.json"];
self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(ESTATICOS); }).catch(function () {})
  );
  self.skipWaiting();
});
self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (nombres) {
      return Promise.all(nombres.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    })
  );
  self.clients.claim();
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  var esEstatico = ESTATICOS.some(function (f) { return url.pathname.endsWith("/" + f); });
  if (esEstatico) {
    e.respondWith(
      caches.match(e.request).then(function (r) {
        return r || fetch(e.request).then(function (resp) {
          var copia = resp.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copia); });
          return resp;
        });
      })
    );
  }
  /* Todo lo demás (la página y los datos) va directo a la red. */
});
