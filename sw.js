const SHELL='shell-5',FILES=['./','index.html','style.css','app.js','sprites.js','games.js','manifest.webmanifest','icon-r2-192.png','icon-r2-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==SHELL&&x!=='sprites').map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;
  if(u.host==='raw.githubusercontent.com'){ // sprites: saved copy first
    e.respondWith(caches.open('sprites').then(async c=>{const m=await c.match(r.url);if(m)return m;const n=await fetch(r.url);if(n.ok)c.put(r.url,n.clone());return n}));
  }else if(u.origin===location.origin){ // app files: newest version when online
    e.respondWith(fetch(r).then(n=>{if(n.ok){const k=n.clone();caches.open(SHELL).then(c=>c.put(r,k))}return n}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('index.html'))));
  }
});
