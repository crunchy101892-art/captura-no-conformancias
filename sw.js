// sw.js — desinstala el service worker de la página anterior.
//
// La página anterior (index.html viejo) registraba este mismo sw.js.
// Al publicar la app nueva de Stitch (que no usa service worker), este
// archivo reemplaza al anterior: cuando el navegador compruebe si hay
// una actualización del service worker, instalará esta versión, que se
// desregistra a sí misma para que la página nueva cargue siempre fresca
// y no se quede la versión vieja en caché.
self.addEventListener('install', function (e) {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    self.registration.unregister().then(function () {
      return self.clients.matchAll();
    }).then(function (clients) {
      clients.forEach(function (client) {
        client.navigate(client.url);
      });
    })
  );
});
