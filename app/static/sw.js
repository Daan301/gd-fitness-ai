const CACHE="gd-shell-1.0.0";
const ASSETS=["/","/manifest.webmanifest","/static/style.css","/static/icons.svg","/static/icon-192.png","/static/icon-512.png","/static/gym.webp","/static/vendor/inter.woff2","/static/vendor/katex.js","/static/vendor/marked.js",...["app","ui","training","nutrition","dashboard","settings","coach"].map(k=>"/static/"+k+".js")];
self.addEventListener("install",event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("gd-shell-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",event=>{const req=event.request,url=new URL(req.url);if(req.method!=="GET"||url.origin!==self.location.origin||url.pathname.startsWith("/api/"))return;
 if(req.mode==="navigate"){event.respondWith(fetch(req).catch(()=>caches.match("/")));return}
 if(ASSETS.includes(url.pathname))event.respondWith(caches.open(CACHE).then(async c=>(await c.match(req))||fetch(req)));
});
