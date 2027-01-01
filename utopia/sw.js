// Build injects only public resources from the UI. API, authentication,
 // room sheets, maps, session data and invitations never use the cache.
const cacheName="utopia-app-0c754efaf61dcd0f", paths=new Set(["/harley-aguilar.github.io/utopia/","/harley-aguilar.github.io/utopia/atlas.css","/harley-aguilar.github.io/utopia/brand.css","/harley-aguilar.github.io/utopia/character.mjs","/harley-aguilar.github.io/utopia/dark.css","/harley-aguilar.github.io/utopia/dossie.css","/harley-aguilar.github.io/utopia/embedded-sheet.mjs","/harley-aguilar.github.io/utopia/enemy-editor.mjs","/harley-aguilar.github.io/utopia/ficha.css","/harley-aguilar.github.io/utopia/fonts.css","/harley-aguilar.github.io/utopia/gateway.mjs","/harley-aguilar.github.io/utopia/index.html","/harley-aguilar.github.io/utopia/livro.css","/harley-aguilar.github.io/utopia/livro.html","/harley-aguilar.github.io/utopia/livro.mjs","/harley-aguilar.github.io/utopia/motion.mjs","/harley-aguilar.github.io/utopia/notebook.mjs","/harley-aguilar.github.io/utopia/offline.mjs","/harley-aguilar.github.io/utopia/rework.css","/harley-aguilar.github.io/utopia/role-picker.mjs","/harley-aguilar.github.io/utopia/room-editor.mjs","/harley-aguilar.github.io/utopia/settings.mjs","/harley-aguilar.github.io/utopia/site.webmanifest","/harley-aguilar.github.io/utopia/store.mjs","/harley-aguilar.github.io/utopia/assets/capa-ficha.jpg","/harley-aguilar.github.io/utopia/assets/circuits.svg","/harley-aguilar.github.io/utopia/assets/exo-2-latin.woff2","/harley-aguilar.github.io/utopia/assets/human-silhouette.svg","/harley-aguilar.github.io/utopia/assets/simbolo.svg","/harley-aguilar.github.io/utopia/assets/type-0.ttf","/harley-aguilar.github.io/utopia/assets/type-1.ttf","/harley-aguilar.github.io/utopia/assets/type-2.ttf","/harley-aguilar.github.io/utopia/assets/type-3.ttf","/harley-aguilar.github.io/utopia/assets/type-4.ttf","/harley-aguilar.github.io/utopia/assets/type-5.ttf","/harley-aguilar.github.io/utopia/assets/type-6.ttf","/harley-aguilar.github.io/utopia/assets/type-7.ttf","/harley-aguilar.github.io/utopia/assets/utopia-192.png","/harley-aguilar.github.io/utopia/assets/utopia-512.png","/harley-aguilar.github.io/utopia/vendor/anime-5.0.0.min.js","/harley-aguilar.github.io/utopia/menus.css","/harley-aguilar.github.io/utopia/order.mjs"]);
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll([...paths].map(url=>new Request(url,{cache:"reload",credentials:"omit"})));
  await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(k=>k.startsWith("utopia-app-") && k!==cacheName).map(k=>caches.delete(k)));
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
