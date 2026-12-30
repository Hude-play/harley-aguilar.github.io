// Nenhuma ficha, imagem de sessão ou chamada da API entra neste cache.
const cacheName="utopia-fichas-__VERSION__", paths=new Set(__PATHS__);
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll([...paths].map(url=>new Request(url,{cache:"reload",credentials:"omit"})));
  await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(k=>k.startsWith("utopia-fichas-") && k!==cacheName).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=="GET"||url.origin!==self.location.origin||!paths.has(url.pathname))return;
  event.respondWith((async()=>{
    try {
      const result=await fetch(req);
      if(result.status<500)return result;
      return (await caches.match(url.pathname,{cacheName}))??result;
    } catch {
      return (await caches.match(url.pathname,{cacheName}))??Response.error();
    }
  })());
});
