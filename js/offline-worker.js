"use strict";
// A static emergency shell only. Never store requests, dashboards or API responses.
const version="sh-till-1";
const assets=["/js/offline-pos.js","/css/offline-pos.css"];
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(assets.map(path=>new Request(path,{cache:"reload",credentials:"omit"})));
  await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith("sh-till-") && key!==version) await caches.delete(key);
  await self.clients.claim();
})()));
const shell=()=>new Response(`<!doctype html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline POS · ServeHotels</title>
<link rel="stylesheet" href="/css/offline-pos.css"></head><body data-offline-shell>
<main id="till-cover"><h1>Offline POS</h1><p id="till-banner" role="status">Checking this device…</p>
<button type="button" id="till-open" hidden>Open offline POS</button> <a href="">Reconnect</a></main>
<script src="/js/offline-pos.js"></script></body></html>`,{headers:{"Content-Type":"text/html; charset=utf-8",
  "Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'"}});
self.addEventListener("fetch",event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=="GET" || url.origin!==self.location.origin)return;
  if(req.mode==="navigate" && ["/staff-orders","/staff-orders.html","/staff-orders/"].includes(url.pathname)){
    event.respondWith(fetch(req).then(res=>res.status>=500?shell():res,()=>shell()));
  } else if(assets.includes(url.pathname)) {
    event.respondWith(fetch(req).catch(async()=> (await caches.open(version)).match(url.pathname)));
  }
});
