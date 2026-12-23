import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function worker(){const handlers={},shown=[],navigated=[],opened=[];const self={registration:{scope:'https://nuclearstark.github.io/Onoffgym/',showNotification:async(title,options)=>shown.push({title,options})},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{url:'https://nuclearstark.github.io/other-app/',navigate:async()=>{throw Error('must not navigate another app')}},{url:'https://nuclearstark.github.io/Onoffgym/#login',navigate:async url=>navigated.push(url),focus:async()=>{}}],openWindow:async url=>opened.push(url)}};vm.runInNewContext(readFileSync(new URL('../web/sw.js',import.meta.url),'utf8'),{self,URL});return {handlers,shown,navigated,opened};}
test('push worker uses the gym project icon and never caches member pages',async()=>{const w=worker();let done;w.handlers.push({data:{json:()=>({title:'Gym notice',body:'Hello'})},waitUntil:p=>done=p});await done;assert.equal(w.shown[0].options.icon,'https://nuclearstark.github.io/Onoffgym/assets/onoff-app-icon-v4-192.png');assert.equal(w.shown[0].options.data.url,'https://nuclearstark.github.io/Onoffgym/#home');assert.equal(w.handlers.fetch,undefined);});
test('notification clicks target this project and cannot navigate a neighboring GitHub app',async()=>{const w=worker();let done;w.handlers.notificationclick({notification:{close(){},data:{url:'/Onoffgym/#community'}},waitUntil:p=>done=p});await done;assert.equal(w.navigated[0],'https://nuclearstark.github.io/Onoffgym/#community');w.handlers.notificationclick({notification:{close(){},data:{url:'/other-app/'}},waitUntil:()=>{throw Error('must reject foreign project')}});assert.equal(w.navigated.length,1);});
test('Cloudflare notices normalize the legacy project path and refresh an existing app through a message',async()=>{
 const handlers={},messages=[],opened=[];let focused=0;
 const self={registration:{scope:'https://onoffgym.pages.dev/'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{url:'https://onoffgym.pages.dev/#home',postMessage:(m,ports)=>{messages.push(m);ports[0].postMessage('accepted');},focus:async()=>focused++}],openWindow:async u=>opened.push(u)}};
 vm.runInNewContext(readFileSync(new URL('../web/sw.js',import.meta.url),'utf8'),{self,URL,MessageChannel,setTimeout,clearTimeout});
 const target='/Onoffgym/?notice=40000000-0000-4000-8000-000000000001#community';let done;
 handlers.notificationclick({notification:{close(){},data:{url:target}},waitUntil:p=>done=p});await done;
 assert.equal(messages[0].type,'ONOFF_OPEN_URL');assert.equal(messages[0].url,'https://onoffgym.pages.dev/?notice=40000000-0000-4000-8000-000000000001#community');assert.equal(focused,1);assert.equal(opened.length,0);
 self.clients.matchAll=async()=>[];
 handlers.notificationclick({notification:{close(){},data:{url:target}},waitUntil:p=>done=p});await done;assert.equal(opened[0],messages[0].url);
 handlers.notificationclick({notification:{close(){},data:{url:'https://example.invalid/?notice=bad'}},waitUntil:()=>assert.fail('foreign URL accepted')});
});
test('an old app without a push message listener falls back to a full navigation',async()=>{
 const handlers={},navigated=[];let port;
 class SilentChannel{constructor(){this.port1={close(){},onmessage:null};this.port2={};port=this.port1;}}
 const self={registration:{scope:'https://onoffgym.pages.dev/'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{url:'https://onoffgym.pages.dev/#community',postMessage(){},focus:async()=>{},navigate:async u=>navigated.push(u)}],openWindow:async()=>assert.fail('should reuse existing app')}};
 vm.runInNewContext(readFileSync(new URL('../web/sw.js',import.meta.url),'utf8'),{self,URL,MessageChannel:SilentChannel,setTimeout:fn=>globalThis.setTimeout(fn,0),clearTimeout});let done;
 handlers.notificationclick({notification:{close(){},data:{url:'/Onoffgym/?notice=40000000-0000-4000-8000-000000000001#community'}},waitUntil:p=>done=p});await done;
 const url=new URL(navigated[0]);assert.equal(url.pathname,'/');assert.equal(url.searchParams.get('notice'),'40000000-0000-4000-8000-000000000001');assert.ok(url.searchParams.get('_onoffPush'));assert.equal(url.hash,'#community');
});
test('approval and workout notifications retain navigation rather than being consumed as community messages',async()=>{
 const handlers={},navigated=[];const self={registration:{scope:'https://onoffgym.pages.dev/'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{url:'https://onoffgym.pages.dev/#community',postMessage:()=>assert.fail('non-community push consumed'),focus:async()=>{},navigate:async url=>navigated.push(url)}]}};
 vm.runInNewContext(readFileSync(new URL('../web/sw.js',import.meta.url),'utf8'),{self,URL,MessageChannel,setTimeout,clearTimeout});
 for(const url of ['/Onoffgym/?approval=member#admin/members','/Onoffgym/#home']){let done;handlers.notificationclick({notification:{close(){},data:{url}},waitUntil:p=>done=p});await done;}
 assert.equal(navigated[0],'https://onoffgym.pages.dev/?approval=member#admin/members');assert.equal(navigated[1],'https://onoffgym.pages.dev/#home');
});
