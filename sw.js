/*
 * sw.js — офлайн-режим веб-сборки Build-Next (M11.5, DEVLOG #040).
 *
 * Файл собран из web/sw.js.in скриптом cmake/BnWebOffline.cmake: VERSION — хэш списка файлов,
 * FILES — файлы игры и их SHA-256. Новая сборка — новая версия и новый кэш.
 *
 * Установка: файлы списка ложатся в кэш «bn-<версия>». Каждый проверяется по SHA-256 (integrity):
 * сначала берётся копия из HTTP-кэша браузера, при несовпадении файл скачивается заново. Поэтому
 * build_next.js и build_next.wasm в кэше всегда от одной сборки. Новая версия включается сразу:
 * открытая страница доигрывает старую, следующая загрузка берёт новую.
 *
 * Запросы:
 * - файлы списка — из кэша, без сети (страница — с любыми параметрами ?map=… и т. п.);
 * - остальные файлы (моды, журналы редактора) — из сети с копией в кэш «bn-runtime», без сети —
 *   из него. При первом визите страница присылает список того, что успела скачать до установки
 *   (сообщение «cache»), — эти файлы тоже копируются;
 * - чужие адреса и WebSocket (сетевая игра) не трогаются.
 * Работает только на https:// и на localhost: страница с хоста локальной сети (http://адрес:27660)
 * service worker не получает, браузер его там запрещает.
 */
'use strict';
const VERSION = 'f254eafda6589e72';
const START = 'index.html';            /* страница игры: «./» — она же, если это index.html */
const FILES = [
  ['LICENSE.txt', '792d315c50d2c8e567ea34b44b25cef9344f3459e4b04e9adde992138bf3f8fa'],
  ['THIRD-PARTY.txt', '17cc5c3d7658496f9b3045c6552575252ce5dd72c1a2802520943a3d093a00b3'],
  ['build_next.js', '7b9dc0c05546a7663272c8c836b627775e3f2d699540942c71823ebd0feb40e3'],
  ['build_next.wasm', 'dd5631caa5e83f26e27f4e4a0506218e2bc41bbf570c64f6ec48d1c88ee66c0a'],
  ['content/base.bnsounds', 'a0b809735a99d84f3d5e378454f7fb063f4e378ab1df143c774ea880589860d1'],
  ['content/base.bntiles', '9700db9bd28c6f25765de6d32d4424cc2aeea218cf77895c92cdd42acd5f81bc'],
  ['content/content.txt', 'f8d47f87b97c8f5d9e93d375517f280e65f7b48a066a2a73031e7d20f3b6df16'],
  ['content/music0.bnsounds', '0a4ca24e197300847c010501e1f77a2329f055c91def60500227b821f804a531'],
  ['content/music1.bnsounds', '7d36431f02616e4eac56174896deb506f854522100f096542b4b81a5d50fd982'],
  ['content/music2.bnsounds', '704ccfababa80663d9eebc77067b886931eba613d4e1f7f841090c18f95a273c'],
  ['content/music3.bnsounds', '61d7a3e807ddb1ad52ae5468d23972cec7e7e0f45da74eb722403c298b258818'],
  ['content/music4.bnsounds', '212d963987f98f5207db68715d7b1a0b7993c24b6a5d63cfb8a1dec5530f5b6d'],
  ['content/music5.bnsounds', '71299731969fa82977f15408a934e2a93b5d8d4b9d6c99c06318c987e2481949'],
  ['content/roofrun.bnsounds', '451afbb14fb9a6a35a38275b3f1fe1793e03ded51b7cb3c14d4fc9d84fa6976a'],
  ['content/roofrun.bntiles', '8d32a0aef02b65e6a58bc3c2d86638f25fafe9f62c663f53194bb8d5f2e96d71'],
  ['icon-192.png', '78ae978eb88bb0380259b8f2f2a4c73ff39c5c8f3b7a847c7fa7d5701c3ecb02'],
  ['icon-512.png', '8ce7b45f5eae5adc9d5f68f27510784b5087ae9a8a5171163930fd16b05dceb6'],
  ['icon.svg', '424217bf8559b2eccfd335440dc66a85b112326041f7a650ba8c2ce2a862d57a'],
  ['index.html', '73cdab65f3734fc9c651955856d8ede711dfeb19e7af0ccff7588449c5cb518a'],
  ['manifest.webmanifest', 'bc6bd057dc361f4f0e4b6507aa6aadc270be26ee73ab53f4529933221e226550'],
  ['mods/strider/mod.txt', '04348231debef01601916ebe03ea3bea8f509445817a9027737e5eea5de591bb'],
  ['mods/strider/strider.bntiles', 'ca3909c34ccb7c3aca0db183c756c7f0fcc6dcff2a476fb3fe9ef602f653b449'],
  ['mods/strider/strider.lua', '64080793a1e67c463b65e95f4649eb3f27200ee78b154bebe9a562a3bd6fbaba'],
  ['mods/strider/strider_slice.bnmap', 'd226a1da66472c19a27fc44a414c0cf07b60facb7f38a191fcf1160a4d7361c4'],
  ['offline.js', '84432a3783e146847fb87b1c47ae08be904758132941538502d53e81109bcd9c'],
  ['slice.journal', '57f479c2b4b024e201a8bb2bedd84a6b9e7f7dabcf774c7dce264190f8a52992'],
];
const CACHE = 'bn-' + VERSION;
const RUNTIME = 'bn-runtime';

function integrity(hex) {
  let s = '';
  for (let i = 0; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
  return 'sha256-' + btoa(s);
}

async function fetchChecked(path, hash) {
  try {
    return await fetch(new Request(path, { integrity: integrity(hash) }));              /* HTTP-кэш, если копия та же */
  } catch (e) {
    return await fetch(new Request(path, { integrity: integrity(hash), cache: 'reload' }));   /* заново с сервера */
  }
}

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map(async ([path, hash]) => {
    const r = await fetchChecked(path, hash);
    if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
    if (path === START && /(^|\/)index\.html$/.test(START)) await c.put('./', r.clone());
    await c.put(path, r);
  }));
  await self.skipWaiting();
})()));

async function hello(client) {
  client.postMessage({ bn: 'offline', version: VERSION, files: FILES.length });
}

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys())
    if (k.startsWith('bn-') && k !== CACHE && k !== RUNTIME) await caches.delete(k);
  await self.clients.claim();
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) await hello(c);
})()));

/* Файлы, которые страница скачала до установки (первый визит: моды, журналы) — в «bn-runtime». */
async function cacheLoaded(urls) {
  const c = await caches.open(CACHE), rt = await caches.open(RUNTIME);
  let n = 0;
  for (const u of urls) {
    const url = new URL(u, self.location);
    if (url.origin !== self.location.origin || url.search || await c.match(url.href)) continue;
    try {
      const r = await fetch(url.href);
      if (r.ok && r.type === 'basic') { await rt.put(url.href, r); n++; }
    } catch (e) { /* нет сети — файл просто не попадёт в кэш */ }
  }
  return n;
}

self.addEventListener('message', e => {
  const d = e.data || {};
  if (!e.source) return;
  if (d.bn === 'hello') e.waitUntil(hello(e.source));
  if (d.bn === 'cache' && Array.isArray(d.urls))
    e.waitUntil(cacheLoaded(d.urls.slice(0, 256)).then(n => e.source.postMessage({ bn: 'runtime', files: n })));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  const nav = r.mode === 'navigate';
  e.respondWith((async () => {
    const hit = await (await caches.open(CACHE)).match(r, { ignoreSearch: nav });
    if (hit) return hit;
    const rt = await caches.open(RUNTIME);
    try {
      const resp = await fetch(r);
      if (resp.ok && resp.type === 'basic') await rt.put(r, resp.clone());
      return resp;
    } catch (err) {
      const old = await rt.match(r, { ignoreSearch: nav });
      if (old) return old;
      throw err;
    }
  })());
});
