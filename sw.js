// Makes the app work offline and brings new versions to the phone.
// Every time the app is opened it starts from the stored copy, then compares the stored
// files with the website. If anything differs, all files are replaced together.
// Hours are kept in a different place (local storage) and are never touched here.

const CACHE = 'work-hours-tracker-files';
const FILES = [
  'index.html', 'style.css', 'app.js', 'lib.js', 'excel.js', 'excel-theme.js',
  'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
const url = (file) => new URL(file, self.registration.scope).href;

// 'no-cache' asks the server whether the file changed instead of trusting an old copy.
async function download() {
  return Promise.all(FILES.map(async (file) => {
    const response = await fetch(url(file), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return [file, response];
  }));
}

async function store(files) {
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(([file, response]) => cache.put(url(file), response)));
}

const same = (a, b) => {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.every((byte, i) => byte === y[i]);
};

let checking = null;
function check() {
  checking ??= (async () => {
    const files = await download();
    const cache = await caches.open(CACHE);
    const changed = await Promise.all(files.map(async ([file, response]) => {
      const old = await cache.match(url(file));
      return !old || !same(await old.arrayBuffer(), await response.clone().arrayBuffer());
    }));
    if (!changed.includes(true)) return 'current';
    await store(files);
    return 'updated';
  })().catch(() => 'offline').finally(() => { checking = null; });
  return checking;
}

async function checkAndTell() {
  const result = await check();
  if (result !== 'updated') return result;
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const page of pages) if (page.url.startsWith(self.registration.scope)) page.postMessage('updated');
  return result;
}

self.addEventListener('install', (event) => {
  event.waitUntil(download().then(store).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  if (event.data !== 'check') return;
  event.waitUntil(checkAndTell().then((result) => event.ports[0]?.postMessage(result)));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const page = request.mode === 'navigate';
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const stored = await cache.match(page ? url('index.html') : request, { ignoreSearch: true });
    return stored || fetch(request);
  })());
  if (page) event.waitUntil(checkAndTell());
});
