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
const VERSION = '70fb71df76bfdf85';
const START = 'index.html';            /* страница игры: «./» — она же, если это index.html */
const FILES = [
  ['LICENSE.txt', '792d315c50d2c8e567ea34b44b25cef9344f3459e4b04e9adde992138bf3f8fa'],
  ['THIRD-PARTY.txt', '034ebe8585ebe996cd72c5dfef6db1f5060815bd7a2c7ae05a1282cbdaa43843'],
  ['build_next.js', '16ac631fcfaef24293baa5ee966b7826b24d1e0f641e9e5b16553a8057694c29'],
  ['build_next.wasm', 'e2845d3d9ee13aeeaef3769cfeda6d36a55b31d14a35c7070e1025f11a6b80dc'],
  ['content/base.bnsounds', '0921510d50363daf5fae32a1ad7175d3c147b7d0ff0d1921bd8eb46984615c55'],
  ['content/base.bntiles', '2a63c78649c96d7e02cc8f751071865ac999db2ff7197d87cfbbb1679d282a1c'],
  ['content/content.txt', '956e14be27a7835d744e5d322c7e37fb674b1e389b979750d5a577b251def3c6'],
  ['content/music0.bnsounds', '0a4ca24e197300847c010501e1f77a2329f055c91def60500227b821f804a531'],
  ['content/music1.bnsounds', '7d36431f02616e4eac56174896deb506f854522100f096542b4b81a5d50fd982'],
  ['content/music2.bnsounds', '704ccfababa80663d9eebc77067b886931eba613d4e1f7f841090c18f95a273c'],
  ['content/music3.bnsounds', '61d7a3e807ddb1ad52ae5468d23972cec7e7e0f45da74eb722403c298b258818'],
  ['content/music4.bnsounds', '212d963987f98f5207db68715d7b1a0b7993c24b6a5d63cfb8a1dec5530f5b6d'],
  ['content/music5.bnsounds', '71299731969fa82977f15408a934e2a93b5d8d4b9d6c99c06318c987e2481949'],
  ['icon-192.png', '78ae978eb88bb0380259b8f2f2a4c73ff39c5c8f3b7a847c7fa7d5701c3ecb02'],
  ['icon-512.png', '8ce7b45f5eae5adc9d5f68f27510784b5087ae9a8a5171163930fd16b05dceb6'],
  ['icon.svg', '424217bf8559b2eccfd335440dc66a85b112326041f7a650ba8c2ce2a862d57a'],
  ['index.html', '3c4de72363b1ff760af9a097cfc3d6a188c8e4f56c207d159371f0928674e0e1'],
  ['manifest.webmanifest', 'bc6bd057dc361f4f0e4b6507aa6aadc270be26ee73ab53f4529933221e226550'],
  ['mods/strider/mod.txt', '04348231debef01601916ebe03ea3bea8f509445817a9027737e5eea5de591bb'],
  ['mods/strider/strider.bntiles', 'ca3909c34ccb7c3aca0db183c756c7f0fcc6dcff2a476fb3fe9ef602f653b449'],
  ['mods/strider/strider.lua', '69bf10438aaf1cb30d53c7b4c3c320abeba88bf83b522da279247295e2620c10'],
  ['mods/strider/strider_slice.bnmap', '4208bf2e28989af845aec9ef3f00304c385134e51b4a8b54550514105407af49'],
  ['offline.js', '84432a3783e146847fb87b1c47ae08be904758132941538502d53e81109bcd9c'],
  ['slice.journal', 'cfba47a82484eb0b5b823d5dab882070ca08de2eebb16db00d633ccc62860d84'],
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
