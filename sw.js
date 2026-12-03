// Service worker de Ponos : l'appli s'ouvre et fonctionne hors ligne.
// Les données (Firestore) ont leur propre cache local ; ici on ne garde que les fichiers de l'appli.

const SHELL = "ponos-shell-v2";
const SHELL_FILES = [
  "./", "./index.html", "./css/style.css", "./manifest.webmanifest", "./favicon.svg",
  "./js/app.js", "./js/firebase-config.js", "./js/catalog.js", "./js/images.js",
  "./js/report-pdf.js", "./js/vendor/jspdf.umd.min.js",
  "./icons/icon-192.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Réseau d'abord pour nos propres fichiers, cache en secours (hors ligne)
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) {
        const copy = res.clone();
        caches.open(SHELL).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    } catch {
      return (await caches.match(e.request)) || (await caches.match("./index.html")) || Response.error();
    }
  })());
});
