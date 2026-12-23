// Push delivery only. Member pages and API data are never cached.
const base=new URL(self.registration.scope);
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let data={title:'ONOFF CROSSFIT',body:'새로운 소식이 있어요.',url:base.href+'#home'};
 try{if(event.data)data={...data,...event.data.json()};}catch{}
 event.waitUntil(self.registration.showNotification(data.title,{
  body:data.body,icon:new URL('assets/onoff-app-icon-v4-192.png',base).href,
  badge:new URL('assets/onoff-app-icon-v4-192.png',base).href,
  tag:data.tag||'onoff-notice',data:{url:data.url||base.href+'#home'}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL(event.notification.data?.url||base.href+'#home',base);
 // The same push payload supports both the Cloudflare root and GitHub project.
 if(base.pathname==='/'&&target.pathname.startsWith('/Onoffgym/'))target.pathname=target.pathname.slice('/Onoffgym'.length);
 if(target.origin!==base.origin||!target.pathname.startsWith(base.pathname))return;
 event.waitUntil((async()=>{
  for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
   const url=new URL(client.url);
   if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))continue;
   if(typeof client.postMessage==='function'&&typeof MessageChannel==='function'&&target.pathname===url.pathname&&target.hash==='#community'){
    await client.focus();
    const accepted=await new Promise(resolve=>{
     const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(false);},1200);
     channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data==='accepted');};
     client.postMessage({type:'ONOFF_OPEN_URL',url:target.href},[channel.port2]);
    });
    if(accepted)return;
    // Old app versions have no message listener. A distinct URL forces a reload.
    target.searchParams.set('_onoffPush',String(Date.now()));
   }
   await client.navigate(target.href);return client.focus();
  }
  return self.clients.openWindow(target.href);
 })());
});
