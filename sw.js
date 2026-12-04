'use strict';

importScripts('./offline-list.js');
const root = self.registration.scope;
const prefix = 'fileflow:' + root + ':';
const cacheName = prefix + 'v2';
const url = path => new URL(path,root).href;
const start = url('./index.html');
const core = ['./index.html','./style.css','./fileflow.png','./hero.jpg','./icon-192.png','./icon-512.png','./manifest.webmanifest','./app.js','./catalog.js','./image-tools.js','./privacy.js','./pdf.js','./archives-data.js','./media.js','./platform.js'].map(url);
const extras = self.FileFlowOfflineFiles.map(url);
const known = new Set([...core,...extras]);

self.addEventListener('install',event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(core)));
});
self.addEventListener('activate',event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message',event => {
  const port = event.ports[0];
  if (event.data?.type !== 'fileflow-offline' || !port) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(cacheName);
      let ready = 0;
      for (const asset of [...core,...extras]) {
        if (!(await cache.match(asset))) await cache.add(asset);
        port.postMessage({progress:++ready + '/' + known.size + ' ressources disponibles.'});
      }
      port.postMessage({ok:true});
    } catch {
      port.postMessage({ok:false,error:'Le stockage ou le chargement des outils a échoué.'});
    }
  })());
});
self.addEventListener('fetch',event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const entry = request.mode === 'navigate' && (request.url === root || request.url === start);
  if (!entry && !known.has(request.url)) return;
  const key = entry ? start : request.url;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName).catch(() => undefined);
    try {
      const response = await fetch(request);
      if (cache && response.ok && response.type === 'basic' && !response.redirected) {
        try { await cache.put(key,response.clone()); } catch { /* Continue online. */ }
      }
      if (!response.ok && cache) return (await cache.match(key)) || response;
      return response;
    } catch {
      return (await cache?.match(key)) || Response.error();
    }
  })());
});
