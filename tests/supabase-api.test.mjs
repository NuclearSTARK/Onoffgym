import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../supabase/functions/onoff-api/server.js';

const ADMIN='10000000-0000-4000-8000-000000000001',MEMBER='10000000-0000-4000-8000-000000000002';
const fixture=({role='member',status='approved',anonymous=false,valid=true,coach_permissions=[],approved_at=null,rejected_at=null,delete_requested_at=null}={})=>{
 const writes=[],tables={gym_members:[{id:MEMBER,name:'테스트 회원',gender:'male',privacy_version:'privacy-2026-11-05',role,status,coach_permissions,approved_at,rejected_at,delete_requested_at},{id:ADMIN,name:'운영자',role:'admin',status:'approved'}],gym_settings:[{key:'releaseTime',value:'22:00'},{key:'revision',value:0},{key:'tvPassword',value:{salt:'private',hash:'private'}}],gym_member_notes:[{user_id:MEMBER,note:'운영자 비공개 메모'}],gym_records:[],gym_holiday_cache:[{key:'KR',updated_at:'2026-11-02T00:00:00Z',body:{dates:{},source:'fixture'}}],gym_workouts:[{key:'2026-11-02_WOD',date:'2026-11-02',program:'WOD',release_at:'2026-11-01T13:00:00Z',body:{date:'2026-11-02',program:'WOD',sections:[{title:'Front Squat',text:'5 reps',record:true,kind:'중량',movements:['Front Squat']}]}},{key:'2026-11-03_WOD',date:'2026-11-03',program:'WOD',release_at:'2026-11-02T13:00:00Z',body:{date:'2026-11-03',program:'WOD',sections:[{title:'비공개 미래 운동',text:'secret'}]}}]};
 const db={from(name){let data=structuredClone(tables[name]||[]),single=false;const q={select(){return q},contains(){return q},eq(k,v){data=data.filter(x=>x[k]===v);return q},gt(k,v){data=data.filter(x=>x[k]>v);return q},lte(k,v){data=data.filter(x=>x[k]<=v);return q},or(){return q},order(){return q},limit(n){data=data.slice(0,n);return q},maybeSingle(){single=true;return q},then(resolve,reject){return Promise.resolve({data:single?data[0]||null:data,error:null}).then(resolve,reject)}};return q;},rpc(name,p){if(name==='onoff_community_view_counts'){const targets=[...(p.post_ids||[]).map(id=>({kind:'post',id,table:'gym_posts'})),...(p.notice_ids||[]).map(id=>({kind:'notice',id,table:'gym_notices'}))];return Promise.resolve({data:Object.fromEntries(targets.map(t=>{const author=(tables[t.table]||[]).find(x=>x.id===t.id)?.author_id,key=t.kind+':'+t.id;return [key,(tables.gym_preferences||[]).filter(x=>x.user_id!==author&&Object.hasOwn(x.body?.communityReads||{},key)).length]})),error:null});}writes.push(p);return Promise.resolve({data:{ok:true},error:null})}};
 const handle=createHandler(db,{verifyUser:async()=>valid?{id:MEMBER,is_anonymous:anonymous,user_metadata:{role:'admin'}}:null,now:()=>new Date('2026-11-02T01:00:00Z')});
 async function request(path,{body,token='valid',method=body?'POST':'GET',origin='https://nuclearstark.github.io'}={}){const headers={Origin:origin};if(token)headers.Authorization='Bearer '+token;if(body)headers['Content-Type']='application/json';const res=await handle(new Request('https://project.supabase.co/functions/v1/onoff-api'+path,{method,headers,body:body?JSON.stringify(body):undefined}));return {status:res.status,value:await res.json(),headers:res.headers};}
 return {tables,writes,request,db};
};

test('Supabase API exposes no member data without a verified non-anonymous Auth session',async()=>{
 for(const options of [{},{valid:false},{anonymous:true}]){
  const f=fixture(options);const r=await f.request('/api/bootstrap',{token:options.valid===undefined&&!options.anonymous?null:'bad'});assert.equal(r.status,401);assert.equal(r.value.viewer,undefined);assert.equal(f.writes.length,0);
 }
});
test('account deletion never accepts an unauthenticated caller-selected identity',async()=>{const f=fixture();const r=await f.request('/api/account/delete',{body:{id:ADMIN,password:'guess',confirmed:true},token:null});assert.equal(r.status,401);assert.equal(f.writes.length,0);});

test('API rejects disallowed origins, unexpected methods and JSON role escalation',async()=>{
 const f=fixture();assert.equal((await f.request('/api/bootstrap',{origin:'https://evil.example'})).status,403);
 assert.equal((await f.request('/api/attendance')).status,405);
 assert.equal((await f.request('/api/members',{body:{id:ADMIN,role:'admin',status:'approved'}})).status,403);assert.equal(f.writes.length,0);
});
test('Cloudflare production origin can connect while authentication and exact origin restrictions remain enforced',async()=>{
 const f=fixture(),origin='https://onoffgym.pages.dev';
 const member=await f.request('/api/bootstrap',{origin});
 assert.equal(member.status,200);assert.equal(member.headers.get('Access-Control-Allow-Origin'),origin);
 const writesAfterMember=f.writes.length;
 const unauthenticated=await f.request('/api/bootstrap',{origin,token:null});
 assert.equal(unauthenticated.status,401);assert.equal(unauthenticated.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(unauthenticated.value.viewer,undefined);
 const handle=createHandler(f.db,{verifyUser:async()=>null});
 const preflight=await handle(new Request('https://project.supabase.co/functions/v1/onoff-api/api/bootstrap',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,apikey'}}));
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
 for(const other of ['https://another-app.pages.dev','https://onoffgym.pages.dev.evil.example','https://preview.onoffgym.pages.dev','http://onoffgym.pages.dev'])assert.equal((await f.request('/api/bootstrap',{origin:other})).status,403);
 assert.equal(f.writes.length,writesAfterMember);
 assert.equal((await f.request('/api/bootstrap',{origin:'https://nuclearstark.github.io'})).status,200);
});
test('pending and suspended members get only their approval state, without workouts or shared records',async()=>{
 for(const status of ['pending','suspended']){const f=fixture({status}),r=await f.request('/api/bootstrap');assert.equal(r.status,200);assert.deepEqual(r.value.workouts,{});assert.deepEqual(r.value.members,[]);assert.equal(r.value.records,undefined);assert.equal((await f.request('/api/attendance',{body:{}})).status,403);}
});
test('operators can reject a never-approved signup with an optional bounded reason',async()=>{
 const f=fixture({role:'admin'});f.tables.gym_members[1].status='pending';
 const rejected=await f.request('/api/members',{body:{id:ADMIN,role:'member',status:'rejected',reason:'실명을 확인해주세요.'}});
 assert.equal(rejected.status,200);assert.equal(f.writes[0].actor,MEMBER);assert.equal(f.writes[0].p.reason,'실명을 확인해주세요.');assert.equal(f.writes[0].p.status,'suspended');
 const fallback=fixture({role:'admin'});fallback.tables.gym_members[1].status='pending';
 assert.equal((await fallback.request('/api/members',{body:{id:ADMIN,role:'member',status:'suspended',reason:'  '}})).status,200);
 assert.match(fallback.writes[0].p.reason,/카운터/);
 for(const reason of ['x'.repeat(501),{private:'object'}])assert.equal((await f.request('/api/members',{body:{id:ADMIN,role:'member',status:'rejected',reason}})).status,400);
 const approved=fixture({role:'admin'});approved.tables.gym_members[1].approved_at='2026-10-01T00:00:00Z';
 assert.equal((await approved.request('/api/members',{body:{id:ADMIN,role:'member',status:'rejected'}})).status,409);assert.equal(approved.writes.length,0);
 assert.equal((await fixture({role:'coach'}).request('/api/members',{body:{id:ADMIN,role:'member',status:'rejected'}})).status,403);
});
test('reapplication uses the signed-in identity and cannot reactivate an approved suspension or deleting account',async()=>{
 const f=fixture({status:'suspended',rejected_at:'2026-11-01T00:00:00Z'});
 const response=await f.request('/api/signup/reapply',{body:{name:'정정한 이름',id:ADMIN,role:'admin',status:'approved'}});
 assert.equal(response.status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,member_name:'정정한 이름'});
 for(const options of [{status:'approved'},{status:'suspended',approved_at:'2026-10-01T00:00:00Z'},{status:'suspended',delete_requested_at:'2026-11-01T00:00:00Z'}]){
  const denied=fixture(options);assert.equal((await denied.request('/api/signup/reapply',{body:{name:'테스트 회원'}})).status,403);assert.equal(denied.writes.length,0);
 }
 assert.equal((await f.request('/api/signup/reapply',{body:{name:'한'}})).status,400);
 assert.equal((await f.request('/api/signup/reapply',{body:{name:'테스트 회원'},token:null})).status,401);
});
test('member bootstrap filters future releases and omits operator notes and TV secrets',async()=>{
 const f=fixture(),r=await f.request('/api/bootstrap');assert.equal(r.status,200);assert.ok(r.value.workouts['2026-11-02_WOD']);assert.equal(r.value.workouts['2026-11-03_WOD'],undefined);assert.deepEqual(r.value.members,[]);assert.equal(r.value.tv,undefined);assert.ok(!JSON.stringify(r.value).includes('운영자 비공개 메모'));assert.ok(!JSON.stringify(r.value).includes('private'));
});
test('record mutations use verified member IDs and canonical workout metadata; batches validate fully before commit',async()=>{
 const f=fixture(),r={id:crypto.randomUUID(),memberId:MEMBER,date:'2026-11-02',program:'WOD',section:'S1',lbs:135,name:'다른 이름',kind:'1RM',writer:'admin',movement:'Back Squat'};
 assert.equal((await f.request('/api/records',{body:{records:[{...r,memberId:ADMIN}]}})).status,403);assert.equal(f.writes.length,0);
 assert.equal((await f.request('/api/records',{body:{records:[r]}})).status,200);const saved=f.writes[0].p.records[0];assert.equal(saved.kind,'중량');assert.equal(saved.writer,'member');assert.equal(saved.movement,'Front Squat');assert.equal(saved.name,undefined);
 const a=fixture({role:'admin'});assert.equal((await a.request('/api/records',{body:{records:[r,{...r,id:crypto.randomUUID(),lbs:-1}]}})).status,400);assert.equal(a.writes.length,0);
});
test('member cannot impersonate another 1RM owner or override a catalogue movement',async()=>{
 const f=fixture();assert.equal((await f.request('/api/rms',{body:{movementId:'front-squat',memberId:ADMIN,lbs:185,date:'2026-11-02'}})).status,200);assert.equal(f.writes[0].p.memberId,MEMBER);
 assert.equal((await f.request('/api/rms',{body:{movementId:'invented',lbs:185,date:'2026-11-02'}})).status,400);
});
test('revision heartbeat is small and TV PIN has no default on the shared backend',async()=>{
 const f=fixture(),r=await f.request('/api/revision');assert.equal(r.status,200);assert.ok(JSON.stringify(r.value).length<150);assert.equal(r.value.workouts,undefined);
 f.tables.gym_settings=f.tables.gym_settings.filter(x=>x.key!=='tvPassword');assert.equal((await f.request('/api/tv/login',{body:{password:'0000'},token:null})).status,503);
});

test('an approved operator can save a four-digit TV PIN then authenticate a TV with the same PIN',async()=>{
 const f=fixture({role:'admin'});f.tables.gym_tv_sessions=[];
 f.db.rpc=async(name,args)=>{f.writes.push({name,...args});if(name==='onoff_tv_attempt')return {data:{allowed:true},error:null};if(args.op==='tv-admin'){for(const [key,value]of [['tvDisplay',args.p.preferences],...(args.p.password?[['tvPassword',args.p.password]]:[])]){f.tables.gym_settings=f.tables.gym_settings.filter(x=>x.key!==key);f.tables.gym_settings.push({key,value});}}if(args.op==='tv-login')f.tables.gym_tv_sessions.push({hash:args.p.hash,expires:'2026-12-01T00:00:00Z'});return {data:{ok:true},error:null};};
 const saved=await f.request('/api/tv/admin',{body:{password:'0123',orientation:'landscape',btColor:'mint',wodColor:'orange',unit:'lbs',pageSeconds:'20',revoke:false}});assert.equal(saved.status,200);assert.equal(saved.value.configured,true);assert.equal(saved.value.preferences.btColor,'mint');assert.ok(!JSON.stringify(saved.value).includes('hash'));assert.ok(!JSON.stringify(saved.value).includes('0123'));
 const login=await f.request('/api/tv/login',{body:{password:'0123'},token:null});assert.equal(login.status,200);assert.match(login.value.token,/^[a-f0-9]{64}$/);const wrong=await f.request('/api/tv/login',{body:{password:'9999'},token:null});assert.equal(wrong.status,401);
 const invalid=await f.request('/api/tv/admin',{body:{password:'12345'}});assert.equal(invalid.status,400);
});

test('only approved admins may delete workouts and deletion never targets member results',async()=>{
 const body={date:'2026-11-02',program:'WOD'};
 const member=fixture();assert.equal((await member.request('/api/workouts/delete',{body})).status,403);assert.equal(member.writes.length,0);
 const admin=fixture({role:'admin'});let called;admin.db.rpc=async(name,args)=>{called={name,args};return {data:{ok:true,recordsPreserved:true},error:null};};
 assert.equal((await admin.request('/api/workouts/delete',{body:{...body,date:'garbage'}})).status,400);assert.equal(called,undefined);
 const deleted=await admin.request('/api/workouts/delete',{body});assert.equal(deleted.status,200);assert.equal(called.name,'onoff_delete_workout');assert.deepEqual(called.args,{actor:MEMBER,target_date:body.date,target_program:'WOD'});assert.equal(deleted.value.recordsPreserved,true);
});
test('profile emoji accepts only the shared catalogue and ignores caller-selected user identity',async()=>{
 const f=fixture();assert.equal((await f.request('/api/preferences',{body:{avatarEmoji:'<img src=x>'}})).status,400);assert.equal(f.writes.length,0);
 assert.equal((await f.request('/api/preferences',{body:{avatarEmoji:'🐯',user_id:ADMIN,role:'admin'}})).status,200);assert.equal(f.writes[0].actor,MEMBER);assert.deepEqual(f.writes[0].p,{avatarEmoji:'🐯',avatarPhoto:null});
});
test('closed-day attendance rejects an API bypass until a scheduled class exists',async()=>{
 const f=fixture();f.tables.gym_holiday_cache[0].body.dates['2026-11-02']={name:'휴강일'};
 assert.equal((await f.request('/api/attendance',{body:{}})).status,403);assert.equal(f.writes.length,0);
 f.tables.gym_workouts[0].body.sessions=['10:00'];assert.equal((await f.request('/api/attendance',{body:{}})).status,200);assert.equal(f.writes[0].op,'attendance');
});

test('operators can publish free-text movements while automatic 1RM linkage stays unset',async()=>{
 const f=fixture({role:'admin'}),w={date:'2026-11-02',program:'B/T',sections:[{title:'Custom movement',text:'5 reps',record:true,kind:'1RM',movements:['Front Sqart']}],sessions:[]};
 const r=await f.request('/api/workouts',{body:{workouts:[w],overwrite:true}});assert.equal(r.status,200);const sec=f.writes[0].p.workouts[0].sections[0];assert.equal(sec.movement,'');assert.deepEqual(sec.movements,['Front Sqart']);
});
test('unmatched 1RM class results remain weight records without inventing a personal movement ID',async()=>{
 const f=fixture();f.tables.gym_workouts[0].body.sections=[{title:'Custom lift',text:'5 reps',record:true,kind:'1RM',movement:'',movements:['Front Sqart']}];const r=await f.request('/api/records',{body:{records:[{date:'2026-11-02',program:'WOD',section:'S1',lbs:185}]}});assert.equal(r.status,200);const saved=f.writes[0].p.records[0];assert.equal(saved.kind,'1RM');assert.equal(saved.lbs,185);assert.equal(saved.movementId,undefined);
});

test('1RM edits preserve IDs, restrict ownership and keep linked class movement and date immutable',async()=>{
 const f=fixture(),id=crypto.randomUUID(),source=crypto.randomUUID();f.tables.gym_rms=[{id,user_id:MEMBER,source,body:{id,date:'2026-11-01',movementId:'front-squat',movement:'Front Squat',lbs:185}}];
 const body={id,date:'2026-11-01',movementId:'front-squat',lbs:195,memberId:ADMIN,source:ADMIN};
 assert.equal((await f.request('/api/rms',{body})).status,200);assert.equal(f.writes[0].op,'rm-update');assert.equal(f.writes[0].actor,MEMBER);assert.deepEqual(f.writes[0].p,{id,memberId:MEMBER,movementId:'front-squat',movement:'Front Squat',lbs:195,date:'2026-11-01',source});
 for(const patch of [{date:'2026-11-02'},{movementId:'back-squat'},{id:crypto.randomUUID()},{id:'invalid'},{lbs:0}])assert.notEqual((await f.request('/api/rms',{body:{...body,...patch}})).status,200);
 f.tables.gym_rms[0].user_id=ADMIN;assert.equal((await f.request('/api/rms',{body})).status,403);assert.equal(f.writes.length,1);
});
test('community reads are scoped to the verified member and reject invalid targets and unapproved callers',async()=>{
 const f=fixture(),id=crypto.randomUUID();f.tables.gym_posts=[{id}];f.tables.gym_notices=[{id}];
 for(const kind of ['post','notice']){assert.equal((await f.request('/api/community/read',{body:{id,kind,actor:ADMIN}})).status,200);assert.equal(f.writes.at(-1).actor,MEMBER);assert.deepEqual(f.writes.at(-1).p,{id,kind});}
 assert.equal((await f.request('/api/community/read',{body:{id:crypto.randomUUID(),kind:'post'}})).status,404);
 assert.equal((await f.request('/api/community/read',{body:{id,kind:'anything'}})).status,400);
 assert.equal((await fixture({status:'pending'}).request('/api/community/read',{body:{id,kind:'post'}})).status,403);
 assert.equal(f.writes.length,2);
});

test('membership removal is operator-only and targets the exact current pass and revision',async()=>{
 const passId=crypto.randomUUID(),body={id:ADMIN,passId,revision:7};const member=fixture();assert.equal((await member.request('/api/membership/delete',{body})).status,403);assert.equal(member.writes.length,0);
 const f=fixture({role:'admin'});f.tables.gym_memberships=[{user_id:ADMIN,id:passId,revision:7}];assert.equal((await f.request('/api/membership/delete',{body:{...body,passId:crypto.randomUUID()}})).status,409);assert.equal((await f.request('/api/membership/delete',{body})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,op:'membership-delete',p:{id:ADMIN,passId,revision:7}});
});
test('1RM removal rejects another owner even for operators and never targets class records',async()=>{
 const f=fixture({role:'admin'}),id=crypto.randomUUID();f.tables.gym_rms=[{id,user_id:ADMIN,source:crypto.randomUUID()}];assert.equal((await f.request('/api/rms/delete',{body:{id}})).status,403);f.tables.gym_rms[0].user_id=MEMBER;assert.equal((await f.request('/api/rms/delete',{body:{id}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,op:'rm-delete',p:{id}});
});
test('community mutation contracts carry an explicit participation intent and a stable comment retry ID',async()=>{
 const f=fixture(),id=crypto.randomUUID(),requestId=crypto.randomUUID();f.tables.gym_posts=[{id,author_id:ADMIN,category:'운동 번개'}];assert.equal((await f.request('/api/posts/join',{body:{id,joined:true,actor:ADMIN}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,target_post:id,joined:true});assert.equal((await f.request('/api/posts/comment',{body:{id,text:'hello',requestId,authorId:ADMIN}})).status,200);assert.deepEqual(f.writes[1],{actor:MEMBER,op:'comment',p:{id,text:'hello',commentId:requestId}});assert.equal((await f.request('/api/posts/comment',{body:{id,text:'hello',requestId:'bad'}})).status,400);assert.equal((await f.request('/api/posts/join',{body:{id,joined:'yes'}})).status,400);
});
test('storage usage rejects non-operators and pending operators before invoking the privileged RPC',async()=>{for(const options of [{role:'member'},{role:'coach'},{role:'admin',status:'pending'}]){const f=fixture(options);assert.equal((await f.request('/api/storage-usage')).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'admin'});assert.equal((await f.request('/api/storage-usage')).status,200);assert.equal(f.writes[0].actor,MEMBER);});

test('coach permissions start empty, never grant member administration, and reveal only a minimal record roster',async()=>{for(const key of [[],['records.create'],['banner'],['tv']]){const f=fixture({role:'coach',coach_permissions:key});for(const path of ['/api/members','/api/member-note','/api/member-name','/api/membership','/api/membership/delete','/api/storage-usage'])assert.equal((await f.request(path,{body:path==='/api/storage-usage'?undefined:{id:ADMIN}})).status,403,path);const b=(await f.request('/api/bootstrap')).value;assert.deepEqual(b.members,[]);assert.deepEqual(b.memberships,[]);assert.deepEqual(b.membershipEvents,[]);assert.deepEqual(b.memberAttendance,[]);assert.ok(!JSON.stringify(b).includes('운영자 비공개 메모'));if(key.includes('records.create')){assert.ok(b.recordMembers.length);assert.deepEqual(Object.keys(b.recordMembers[0]).sort(),['id','name','status']);}else assert.deepEqual(b.recordMembers,[]);}});
test('coach gets only explicitly delegated feature access and cannot change TV authentication',async()=>{const none=fixture({role:'coach'});for(const path of ['/api/banner','/api/movements','/api/settings','/api/notices','/api/workouts/delete','/api/tv/admin'])assert.equal((await none.request(path,{body:{}})).status,403,path);const f=fixture({role:'coach',coach_permissions:['banner','tv']});assert.equal((await f.request('/api/banner',{body:{text:'테스트 배너',color:'blue',enabled:true}})).status,200);assert.equal((await f.request('/api/settings',{body:{releaseTime:'21:00'}})).status,403);assert.equal((await f.request('/api/tv/admin',{body:{password:'1234'}})).status,403);assert.equal((await f.request('/api/tv/admin',{body:{revoke:true}})).status,403);});
test('ACC permissions are independent, opt-in, rechecked for create/update/delete and never derived from metadata',async()=>{const body={date:'2026-11-02',text:'Optional workout',movements:['Free text']};for(const options of [{},{role:'coach'},{role:'coach',coach_permissions:['workouts.create','videos']},{role:'coach',status:'pending',coach_permissions:['acc.create']}]){const f=fixture(options);assert.equal((await f.request('/api/acc',{body})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'coach',coach_permissions:['acc.create']});assert.equal((await f.request('/api/acc',{body})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,target_date:body.date,p:{text:body.text,movements:body.movements,overviewId:''}});f.tables.gym_acc_workouts=[{date:body.date,body}];assert.equal((await f.request('/api/acc',{body})).status,403);assert.equal((await f.request('/api/acc',{body:{...body,action:'delete'}})).status,403);for(const key of ['acc.update','acc.delete']){f.tables.gym_members[0].coach_permissions=[key];assert.equal((await f.request('/api/acc',{body:key.endsWith('delete')?{date:body.date,action:'delete'}:body})).status,200);}assert.equal((await fixture({role:'admin'}).request('/api/acc',{body:{...body,overview:'https://evil.example/video'}})).status,400);});
test('ACC bootstrap obeys release times; its unpublished read grant does not expose class content or TV credentials',async()=>{for(const granted of [false,true]){const f=fixture({role:'coach',coach_permissions:granted?['acc.read']:[]});f.tables.gym_acc_workouts=[{date:'2026-11-10',release_at:'2026-11-09T13:00:00Z',body:{text:'unpublished ACC'}},{date:'2026-11-01',release_at:'2026-10-31T13:00:00Z',body:{text:'released ACC'}}];const b=(await f.request('/api/bootstrap')).value;assert.equal(!!b.accWorkouts['2026-11-10'],granted);assert.ok(b.accWorkouts['2026-11-01']);assert.equal(b.workouts['2026-11-03_WOD'],undefined);assert.equal(b.tv,undefined);const preview=(await f.request('/api/bootstrap?view=member')).value;assert.equal(preview.accWorkouts['2026-11-10'],undefined);}});
test('video catalogue resolves deleted categories, omits tombstoned default movements and keeps 1RM records',async()=>{const f=fixture();f.tables.gym_movements=[{name:'Front Squat',body:{name:'Front Squat'},deleted:true},{name:'Isolated Movement',body:{name:'Isolated Movement',notes:'custom'},category_id:'custom',deleted:false}];f.tables.gym_video_categories=[{id:'custom',label:'새 분류',position:0}];const b=(await f.request('/api/bootstrap')).value;assert.equal(b.library.some(x=>x.name==='Front Squat'),false);assert.ok(b.library.every(x=>x.categoryId==='custom'));assert.deepEqual(b.videoCategories,[['custom','새 분류']]);assert.ok(b.rmCatalogue.some(x=>x.name==='Front Squat'));});
test('category mutations and movement deletion require videos permission and bind actor from verified identity',async()=>{for(const options of [{},{role:'coach'},{role:'coach',coach_permissions:['rm']},{role:'coach',status:'suspended',coach_permissions:['videos']}]){const f=fixture(options);for(const [path,body]of [['/api/video-categories',{action:'add',label:'New'}],['/api/movements/delete',{name:'Front Squat'}]])assert.equal((await f.request(path,{body})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'coach',coach_permissions:['videos']});assert.equal((await f.request('/api/video-categories',{body:{action:'add',label:'Custom',actor:ADMIN}})).status,200);assert.equal(f.writes[0].actor,MEMBER);assert.equal(f.writes[0].p.action,'category-add');assert.equal((await f.request('/api/movements/delete',{body:{name:'Front Squat',actor:ADMIN}})).status,200);assert.deepEqual(f.writes[1],{actor:MEMBER,p:{action:'movement-delete',name:'Front Squat'}});});

test('points and coupons expose only the verified account and no PIN hash, attempts or other balances',async()=>{const f=fixture();f.tables.gym_point_config=[{singleton:true,enabled:false,attendance_points:10,record_points:20,pin_hash:'private-pin-hash'}];f.tables.gym_point_accounts=[{user_id:MEMBER,balance:31},{user_id:ADMIN,balance:999}];f.tables.gym_point_coupons=[{id:'own',user_id:MEMBER,name:'Own',remaining:1},{id:'other',user_id:ADMIN,name:'Other',remaining:2}];f.tables.gym_point_ledger=[{user_id:MEMBER,amount:10},{user_id:ADMIN,amount:999}];const b=(await f.request('/api/points')).value;assert.equal(b.balance,31);assert.deepEqual(b.coupons.map(c=>c.id),['own']);assert.equal(b.ledger.length,1);assert.ok(!JSON.stringify(b).includes('private-pin-hash'));assert.equal(b.pinConfigured,undefined);const boot=(await f.request('/api/bootstrap')).value;assert.equal(boot.points.balance,31);assert.equal((await f.request('/api/points/admin')).status,403);assert.equal((await fixture({status:'pending'}).request('/api/points')).status,403);});
test('point settings/products are admin-only; record/RM coach permission never grants point management',async()=>{for(const opt of [{},{role:'coach',coach_permissions:['records.create','rm','videos']},{role:'admin',status:'suspended'}]){const f=fixture(opt);for(const path of ['/api/points/settings','/api/points/product','/api/points/product/delete'])assert.equal((await f.request(path,{body:{}})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'admin'});assert.equal((await f.request('/api/points/settings',{body:{enabled:false,attendancePoints:10,recordPoints:20,actor:ADMIN,pin:''}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'settings',enabled:false,attendancePoints:10,recordPoints:20,pin:''}});for(const change of [{attendancePoints:-1},{recordPoints:1.5},{pin:'12345'},{enabled:'true'}])assert.equal((await f.request('/api/points/settings',{body:{enabled:true,attendancePoints:10,recordPoints:20,...change}})).status,400);});
test('exchange/use only forward IDs and a stable retry ID; amounts and caller-selected identity are ignored',async()=>{const f=fixture(),productId=crypto.randomUUID(),couponId=crypto.randomUUID(),requestId=crypto.randomUUID();assert.equal((await f.request('/api/points/exchange',{body:{productId,requestId,expectedPrice:30,expectedUses:3,price:0,balance:999999,actor:ADMIN}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'exchange',productId,requestId,expectedPrice:30,expectedUses:3}});assert.equal((await f.request('/api/points/use',{body:{couponId,requestId,pin:'0000',remaining:999,actor:ADMIN}})).status,200);assert.deepEqual(f.writes[1],{actor:MEMBER,p:{action:'use',couponId,requestId,pin:'0000'}});assert.equal((await f.request('/api/points/exchange',{body:{productId,requestId:'bad'}})).status,400);f.db.rpc=async()=>({data:{ok:false,status:429,error:'비밀번호 입력 횟수를 초과했어요.'},error:null});assert.equal((await f.request('/api/points/use',{body:{couponId,requestId,pin:'0000'}})).status,429);});
test('point rules and manual grants require approved admin, bind actor and ignore caller-selected credited amounts',async()=>{const memberId=ADMIN,requestId=crypto.randomUUID();for(const options of [{},{role:'coach',coach_permissions:['push','rm']},{role:'admin',status:'pending'}]){const f=fixture(options);for(const path of ['/api/points/rule','/api/points/rule/delete','/api/points/grant'])assert.equal((await f.request(path,{body:{}})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'admin'});assert.equal((await f.request('/api/points/grant',{body:{memberId,requestId,amount:25,reason:'행사 참여',actor:ADMIN,granted:999}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'grant',memberId,requestId,amount:25,reason:'행사 참여',ruleId:null}});assert.equal((await f.request('/api/points/grant',{body:{memberId,requestId,ruleId:'isolated',reason:'이벤트',amount:999}})).status,200);assert.equal(f.writes[1].p.amount,undefined);assert.equal((await f.request('/api/points/rule',{body:{kind:'manual',name:'이벤트',amount:10}})).status,200);assert.equal(f.writes[2].p.action,'rule-save');for(const body of [{memberId,requestId,amount:-1,reason:'x'},{memberId,requestId,amount:1,reason:''},{memberId:'bad',requestId,amount:1,reason:'x'}])assert.equal((await f.request('/api/points/grant',{body})).status,400);});
test('balance cap settings preserve unspecified legacy rates and reject negative or fractional caps',async()=>{const f=fixture({role:'admin'});assert.equal((await f.request('/api/points/settings',{body:{enabled:true,maxBalance:100,pin:''}})).status,200);assert.deepEqual(f.writes[0].p,{action:'settings',enabled:true,maxBalance:100,pin:''});assert.equal((await f.request('/api/points/settings',{body:{enabled:true,maxBalance:null}})).status,200);for(const maxBalance of [0,-1,1.5,9000000000001])assert.equal((await f.request('/api/points/settings',{body:{enabled:true,maxBalance}})).status,400);});
test('coupon expiry is exposed for the owner and member point balances are operator-only',async()=>{const f=fixture({role:'admin'});f.tables.gym_point_accounts=[{user_id:MEMBER,balance:20},{user_id:ADMIN,balance:70}];f.tables.gym_point_coupons=[{id:'own',user_id:MEMBER,remaining:1,expires_at:'2026-11-01T00:00:00Z'}];let b=(await f.request('/api/bootstrap')).value;assert.equal(b.points.coupons[0].expired,true);assert.equal(b.members.find(m=>m.id===ADMIN).pointBalance,70);f.tables.gym_members[0].role='coach';f.tables.gym_members[0].coach_permissions=['records.create'];b=(await f.request('/api/bootstrap')).value;assert.deepEqual(b.members,[]);assert.equal(b.points.balance,20);assert.equal(JSON.stringify(b).includes('pointBalance'),false);});
test('archiving an RM item requires delegated RM permission and never targets a member record ID',async()=>{const f=fixture();assert.equal((await f.request('/api/rm-catalogue/delete',{body:{id:'front-squat'}})).status,403);f.tables.gym_members[0].role='coach';f.tables.gym_members[0].coach_permissions=['rm'];assert.equal((await f.request('/api/rm-catalogue/delete',{body:{id:'front-squat',actor:ADMIN}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,item_id:'front-squat'});});

test('deductions and editable reward methods require approved admin and bind the verified actor',async()=>{const id=crypto.randomUUID(),requestId=crypto.randomUUID();for(const options of [{},{role:'coach',coach_permissions:['rm']},{role:'admin',status:'pending'}]){const f=fixture(options);for(const path of ['/api/points/deduct','/api/points/method','/api/points/method/delete'])assert.equal((await f.request(path,{body:{memberId:ADMIN,requestId,amount:3,reason:'test'}})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'admin'});assert.equal((await f.request('/api/points/deduct',{body:{memberId:ADMIN,requestId,amount:3,reason:' 정정 ',actor:ADMIN,balance:999}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'deduct',memberId:ADMIN,requestId,amount:3,reason:'정정'}});assert.equal((await f.request('/api/points/method',{body:{id,name:'행사 참여',kind:'manual',actor:ADMIN}})).status,200);assert.deepEqual(f.writes[1],{actor:MEMBER,p:{action:'method-save',id,name:'행사 참여',kind:'manual'}});assert.equal((await f.request('/api/points/method/delete',{body:{id}})).status,200);assert.equal(f.writes[2].p.action,'method-delete');for(const patch of [{amount:-1},{amount:1.5},{reason:''},{memberId:'bad'}])assert.equal((await f.request('/api/points/deduct',{body:{memberId:ADMIN,requestId,amount:3,reason:'정정',...patch}})).status,400);});
test('rule edits forward the selected method ID without accepting client event/amount overrides',async()=>{const f=fixture({role:'admin'});assert.equal((await f.request('/api/points/rule',{body:{id:'custom',methodId:'selected-method',kind:'invented',name:'이벤트',amount:5,auto_key:'attendance'}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'rule-save',id:'custom',methodId:'selected-method',name:'이벤트',amount:5}});assert.equal((await f.request('/api/points/rule',{body:{methodId:{id:'bad'},name:'이벤트',amount:5}})).status,400);});
test('RM category management requires its own permission and keeps movement/history mutation server-side',async()=>{for(const options of [{},{role:'coach',coach_permissions:['videos']},{role:'admin',status:'suspended'}]){const f=fixture(options);assert.equal((await f.request('/api/rm-categories',{body:{action:'delete',id:'squat',targetId:'press'}})).status,403);assert.equal(f.writes.length,0);}const f=fixture({role:'coach',coach_permissions:['rm']});assert.equal((await f.request('/api/rm-categories',{body:{action:'delete',id:'squat',targetId:'press',actor:ADMIN}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,p:{action:'delete',id:'squat',label:undefined,targetId:'press'}});assert.equal((await f.request('/api/rm-categories',{body:{action:'arbitrary',id:'squat'}})).status,400);});

test('approved members create and pin meetups using their verified identity and whitelisted fields',async()=>{const f=fixture(),id=crypto.randomUUID(),body={id,title:'함께 운동',body:'본문',startsAt:'2026-11-04T10:30:00Z',bannerPinned:true,sendPush:true,photoIds:[],actor:ADMIN,customMessage:'injected'};let called;f.db.rpc=async(name,args)=>{called={name,args};return {data:{ok:true},error:null};};assert.equal((await f.request('/api/meetups',{body})).status,200);assert.equal(called.name,'onoff_meetup_create');assert.equal(called.args.actor,MEMBER);assert.equal(called.args.p.customMessage,undefined);assert.equal(called.args.p.sendPush,true);assert.equal((await f.request('/api/meetups/pin',{body:{id,pinned:false,actor:ADMIN}})).status,200);assert.equal(called.args.actor,MEMBER);for(const patch of [{id:'bad'},{startsAt:'bad'},{bannerPinned:'true'},{sendPush:'true'},{photoIds:['bad']}])assert.equal((await f.request('/api/meetups',{body:{...body,...patch}})).status,400);assert.equal((await fixture({status:'pending'}).request('/api/meetups',{body})).status,403);});
test('global point reset requires approved admin, explicit confirmation and a retry key',async()=>{const body={requestId:crypto.randomUUID(),confirmed:true};for(const role of ['member','coach'])assert.equal((await fixture({role}).request('/api/points/reset',{body})).status,403);const f=fixture({role:'admin'});let called;f.db.rpc=async(name,args)=>{called={name,args};return {data:{ok:true},error:null};};for(const patch of [{confirmed:false},{requestId:'bad'}])assert.equal((await f.request('/api/points/reset',{body:{...body,...patch}})).status,400);assert.equal((await f.request('/api/points/reset',{body:{...body,actor:ADMIN,deleteCoupons:true}})).status,200);assert.equal(called.name,'onoff_point_reset');assert.deepEqual(called.args,{actor:MEMBER,request_id:body.requestId});});

test('privacy acceptance uses verified identity, current version and explicit age while sharing remains optional',async()=>{const f=fixture({status:'pending'});for(const body of [{version:'old',ageOver14:true,disclosure:true},{version:'privacy-2026-11-05',gender:'female',ageOver14:false,disclosure:true}])assert.equal((await f.request('/api/privacy/accept',{body})).status,400);assert.equal((await f.request('/api/privacy/accept',{body:{version:'privacy-2026-11-05',gender:'female',ageOver14:true,disclosure:false,id:ADMIN}})).status,200);assert.equal(f.writes[0].actor,MEMBER);assert.equal(f.writes[0].p.disclosure,false);});
test('RM comparison forwards only an aggregate movement request and no caller-selected viewer',async()=>{const f=fixture();let call;f.db.rpc=async(name,args)=>{call={name,args};return {data:{total:4,lower:2,equal:1},error:null}};assert.equal((await f.request('/api/rm/comparison',{body:{movementId:'front-squat',actor:ADMIN}})).status,200);assert.deepEqual(call,{name:'onoff_rm_comparison',args:{actor:MEMBER,movement_id:'front-squat'}});assert.equal((await fixture({status:'pending'}).request('/api/rm/comparison',{body:{movementId:'front-squat'}})).status,403);});
test('members cannot delete another account and operators must explicitly confirm a valid target',async()=>{const body={id:ADMIN,requestId:crypto.randomUUID(),confirmed:true,confirmedName:'운영자'};assert.equal((await fixture().request('/api/members/delete',{body})).status,403);const f=fixture({role:'admin'});assert.equal((await f.request('/api/members/delete',{body:{...body,confirmed:false}})).status,400);assert.equal((await f.request('/api/members/delete',{body:{...body,id:MEMBER}})).status,400);});

test('join cancellation survives optional sharing withdrawal and cannot choose another actor',async()=>{const f=fixture();f.tables.gym_members[0].disclosure_consent=false;const id=crypto.randomUUID();assert.equal((await f.request('/api/posts/join',{body:{id,joined:true}})).status,403);assert.equal((await f.request('/api/posts/join',{body:{id,joined:false,actor:ADMIN}})).status,200);assert.deepEqual(f.writes.at(-1),{actor:MEMBER,target_post:id,joined:false});assert.equal((await f.request('/api/posts/join',{body:{id}})).status,400);});
test('Named comparison is aggregate RPC with verified actor, available to approved members only',async()=>{const f=fixture();assert.equal((await f.request('/api/named-wods/comparison',{body:{wodId:'nw-fran',actor:ADMIN}})).status,200);assert.deepEqual(f.writes.at(-1),{actor:MEMBER,wod_id:'nw-fran'});assert.equal((await f.request('/api/named-wods/comparison',{body:{wodId:'bad/id'}})).status,400);assert.equal((await fixture({status:'pending'}).request('/api/named-wods/comparison',{body:{wodId:'nw-fran'}})).status,403);});
test('membership history deletion requires admin, target/event IDs and explicit confirmation',async()=>{const id=crypto.randomUUID(),eventId=crypto.randomUUID(),f=fixture({role:'admin'});assert.equal((await fixture().request('/api/membership/history/delete',{body:{id,eventId,confirmed:true}})).status,403);assert.equal((await f.request('/api/membership/history/delete',{body:{id,eventId}})).status,400);assert.equal((await f.request('/api/membership/history/delete',{body:{id,eventId,confirmed:true}})).status,200);assert.deepEqual(f.writes.at(-1),{actor:MEMBER,target_member:id,event_id:eventId});});

test('join access explains legacy-author review, preserves consent and cannot leak hidden post bodies',async()=>{const f=fixture({role:'admin'}),id=crypto.randomUUID();f.tables.gym_posts=[{id,author_id:ADMIN,category:'운동 번개',body:'private post body'}];f.tables.gym_members[1].disclosure_consent=false;f.tables.gym_members[1].privacy_version='email-signup-v1';let r=await f.request('/api/posts/access',{body:{id,actor:ADMIN}});assert.equal(r.status,200);assert.equal(r.value.code,'author_review');assert.ok(!JSON.stringify(r.value).includes('private post body'));r=await f.request('/api/posts/join',{body:{id,joined:true}});assert.equal(r.status,403);assert.equal(r.value.joinAccess.code,'author_review');assert.ok(r.value.error.includes('작성자'));assert.equal(f.writes.length,0);assert.equal(f.tables.gym_members[1].disclosure_consent,false);r=await f.request('/api/posts/join',{body:{id,joined:false}});assert.equal(r.status,200);f.tables.gym_members[1].disclosure_consent=true;r=await f.request('/api/posts/join',{body:{id,joined:true}});assert.equal(r.status,200);assert.deepEqual(f.writes.at(-1),{actor:MEMBER,target_post:id,joined:true});});

test('bootstrap preserves a private viewer own participation flag without exposing another private participant',async()=>{const f=fixture(),id=crypto.randomUUID(),privateId=crypto.randomUUID();f.tables.gym_members[0].disclosure_consent=false;f.tables.gym_members.push({id:privateId,name:'private participant',status:'approved',disclosure_consent:false});f.tables.gym_posts=[{id,author_id:ADMIN,category:'운동 번개',title:'fixture',body:'fixture',created_at:'2026-11-02T00:00:00Z'}];f.tables.gym_post_joins=[{post_id:id,user_id:MEMBER},{post_id:id,user_id:privateId}];const r=await f.request('/api/bootstrap');assert.equal(r.status,200);assert.equal(r.value.posts[0].viewerJoined,true);assert.deepEqual(r.value.posts[0].joinedIds,[]);assert.equal(r.value.posts[0].joinAccess.code,'sharing_required');assert.ok(!JSON.stringify(r.value.posts).includes('private participant'));});
test('daily ranking eligibility uses current approval, sharing consent and preference even in an operator view',async()=>{const f=fixture({role:'admin'}),PUBLIC=crypto.randomUUID(),SUSPENDED=crypto.randomUUID();f.tables.gym_members[0].disclosure_consent=false;f.tables.gym_members[1].disclosure_consent=true;f.tables.gym_members.push({id:PUBLIC,name:'공개 회원',role:'member',status:'approved',disclosure_consent:true},{id:SUSPENDED,name:'중지 회원',role:'member',status:'suspended',disclosure_consent:true});f.tables.gym_preferences=[{user_id:MEMBER,body:{rank:true}},{user_id:ADMIN,body:{rank:false}}];f.tables.gym_records=[MEMBER,ADMIN,PUBLIC,SUSPENDED].map(user_id=>({id:crypto.randomUUID(),user_id,date:'2026-11-02',body:{date:'2026-11-02',program:'WOD',section:'S1',kind:'횟수',value:'10',rank:true}}));const r=await f.request('/api/bootstrap');assert.equal(r.status,200);const rank=new Map(r.value.records.map(x=>[x.memberId,x.rank]));assert.equal(rank.get(MEMBER),false);assert.equal(rank.get(ADMIN),false);assert.equal(rank.get(PUBLIC),true);assert.equal(rank.get(SUSPENDED),false);assert.equal(f.tables.gym_preferences[0].body.rank,true);assert.equal(f.tables.gym_members[0].disclosure_consent,false);assert.ok(!f.writes.some(x=>['members','preferences'].includes(x.op)));});

test('structured record API validates using operator policy and ignores caller-authored value, score and policy',async()=>{
 const f=fixture(),sec=f.tables.gym_workouts[0].body.sections[0];Object.assign(sec,{kind:'시간',recordPolicy:{ranking:'auto',capUnit:'칼로리'}});
 const r={id:crypto.randomUUID(),date:'2026-11-02',program:'WOD',section:'S1',value:'00:01',kind:'횟수',result:{version:1,condition:'rx',status:'capped',progress:25,capUnit:'횟수',policyKey:'forged',rankingValue:9999}};
 assert.equal((await f.request('/api/records',{body:{records:[r]}})).status,200);const saved=f.writes[0].p.records[0];assert.equal(saved.kind,'시간');assert.equal(saved.value,'타임캡 · 25 cal');assert.equal(saved.result.capUnit,'칼로리');assert.equal(saved.result.rankingValue,undefined);assert.notEqual(saved.result.policyKey,'forged');
 const bad=fixture({role:'admin'});Object.assign(bad.tables.gym_workouts[0].body.sections[0],sec);assert.equal((await bad.request('/api/records',{body:{records:[r,{...r,id:crypto.randomUUID(),result:{...r.result,progress:-1}}]}})).status,400);assert.equal(bad.writes.length,0);
});
test('the API preserves old unparseable results without changing owners and rejects unclassified new typed results',async()=>{
 const f=fixture(),id=crypto.randomUUID(),sec=f.tables.gym_workouts[0].body.sections[0];sec.kind='라운드 + 횟수';const body={id,memberId:MEMBER,date:'2026-11-02',program:'WOD',section:'S1',kind:sec.kind,value:'2R+20/2R+30/-20'};f.tables.gym_records.push({id,user_id:MEMBER,date:body.date,program:body.program,section:body.section,body});
 assert.equal((await f.request('/api/records',{body:{records:[{...body,note:'메모만 수정'}]}})).status,200);assert.equal(f.writes[0].p.records[0].value,body.value);assert.equal(f.writes[0].p.records[0].result,undefined);
 assert.equal((await f.request('/api/records',{body:{records:[{...body,id:crypto.randomUUID(),result:{condition:'unspecified',rounds:2,extra:20}}]}})).status,400);
});

test('wallet visibility is a strict staff-only preference scoped to the verified account',async()=>{
 for(const role of ['admin','coach']){const f=fixture({role});for(const visible of [false,true]){assert.equal((await f.request('/api/preferences',{body:{showMembershipWallet:visible,userId:ADMIN}})).status,200);const saved=f.writes.at(-1);assert.equal(saved.actor,MEMBER);assert.deepEqual(saved.p,{showMembershipWallet:visible});}for(const invalid of ['true',1,null])assert.equal((await f.request('/api/preferences',{body:{showMembershipWallet:invalid}})).status,400);assert.equal(f.writes.length,2);}
 const member=fixture();assert.equal((await member.request('/api/preferences',{body:{showMembershipWallet:false}})).status,403);assert.equal(member.writes.length,0);
});

test('all existing roles complete gender once, including missing gender on a current consent version',async()=>{
 for(const role of ['member','coach','admin']){
  const f=fixture({role});assert.equal((await f.request('/api/bootstrap')).value.privacyReviewRequired,false);
  f.tables.gym_members[0].gender=null;assert.equal((await f.request('/api/bootstrap')).value.privacyReviewRequired,true);
  assert.equal((await f.request('/api/rm/comparison',{body:{movementId:'back-squat'}})).status,409);
  assert.equal((await f.request('/api/named-wods/comparison',{body:{wodId:'nw-fran'}})).status,409);
  f.tables.gym_members[0].gender='female';f.tables.gym_members[0].privacy_version='privacy-2026-11-04';assert.equal((await f.request('/api/bootstrap')).value.privacyReviewRequired,true);
 }
});
test('gender completion rejects omissions and invented options; identity always comes from verified Auth',async()=>{
 const f=fixture({status:'pending'}),base={version:'privacy-2026-11-05',ageOver14:true,disclosure:false};
 for(const gender of [undefined,null,'','other','Male',true,{}])assert.equal((await f.request('/api/privacy/accept',{body:{...base,gender}})).status,400);
 assert.equal(f.writes.length,0);
 for(const gender of ['male','female'])assert.equal((await f.request('/api/privacy/accept',{body:{...base,gender,id:ADMIN,actor:ADMIN}})).status,200);
 assert.deepEqual(f.writes.map(x=>[x.actor,x.p.gender]),[[MEMBER,'male'],[MEMBER,'female']]);
});

test('meetup deadlines use server time: closed joins reject, cancellation remains, expired posts disappear',async()=>{
 const f=fixture(),closed=crypto.randomUUID(),expired=crypto.randomUUID(),ordinary=crypto.randomUUID();
 f.tables.gym_posts=[{id:closed,author_id:ADMIN,category:'운동 번개',starts_at:'2026-11-02T00:30:00Z',created_at:'2026-11-01T00:00:00Z'},{id:expired,author_id:ADMIN,category:'운동 번개',starts_at:'2026-11-01T01:00:00Z',created_at:'2026-11-01T00:00:00Z'},{id:ordinary,author_id:ADMIN,category:'자유글',starts_at:'2026-11-01T01:00:00Z',created_at:'2026-11-01T00:00:00Z'}];
 const access=await f.request('/api/posts/access',{body:{id:closed}});assert.equal(access.value.code,'meetup_closed');
 assert.equal((await f.request('/api/posts/join',{body:{id:closed,joined:true,now:'2020-01-01'}})).status,403);assert.equal(f.writes.length,0);
 assert.equal((await f.request('/api/posts/join',{body:{id:closed,joined:false}})).status,200);
 assert.equal((await f.request('/api/posts/comment',{body:{id:expired,text:'too late'}})).status,404);
 assert.equal((await f.request('/api/community/read',{body:{id:expired,kind:'post'}})).status,404);
 const bootstrap=await f.request('/api/bootstrap');assert.equal(bootstrap.status,200);assert.deepEqual(bootstrap.value.posts.map(p=>p.id).sort(),[closed,ordinary].sort());assert.equal(bootstrap.value.posts.find(p=>p.id===closed).joinAccess.code,'meetup_closed');
});

test('GPS attendance is enforced by the authenticated server before any deduction',async()=>{
 const f=fixture();f.tables.gym_settings.push({key:'recordTools',value:{attendance:{enabled:true,latitude:35.3,longitude:129.2,radius:200}}});
 for(const position of [undefined,{latitude:36,longitude:129.2,accuracy:10,timestamp:Date.parse('2026-11-02T01:00:00Z')},{latitude:35.3,longitude:129.2,accuracy:10,timestamp:0}])assert.equal((await f.request('/api/attendance',{body:{position}})).status,403);
 assert.equal(f.writes.length,0);
 const r=await f.request('/api/attendance',{body:{position:{latitude:35.3,longitude:129.2,accuracy:15,timestamp:Date.parse('2026-11-02T01:00:00Z')}}});assert.equal(r.status,200);assert.equal(f.writes.at(-1).op,'attendance');
});
test('members cannot disable GPS or override attendance',async()=>{
 const f=fixture();for(const path of ['/api/record-tools','/api/attendance/override'])assert.equal((await f.request(path,{body:{}})).status,403);assert.equal(f.writes.length,0);
});

test('member overview never exposes other members records to ordinary members, delegated coaches or pending admins',async()=>{
 for(const options of [{},{role:'coach',coach_permissions:['records.create','records.update','rm']},{role:'admin',status:'pending'}]){const f=fixture(options);assert.equal((await f.request('/api/member-overview?kind=rm')).status,403);assert.equal(f.writes.length,0);}
 const f=fixture({role:'admin'});assert.equal((await f.request('/api/member-overview?kind=attendance',{token:null})).status,401);
});
test('admin overview binds its actor to verified identity and accepts historical dates and paged member histories',async()=>{
 const f=fixture({role:'admin'});
 const r=await f.request('/api/member-overview?kind=rm&action=history&memberId='+ADMIN+'&page=21&filter=deadlift&date=2020-01-01&actor='+ADMIN);assert.equal(r.status,200);assert.equal(f.writes.at(-1).actor,MEMBER);assert.equal(f.writes.at(-1).p.memberId,ADMIN);assert.equal(f.writes.at(-1).p.page,21);assert.equal(f.writes.at(-1).p.date,'2020-01-01');
 for(const query of ['kind=bad','kind=attendance&date=2026-02-30','kind=rm&action=history&memberId=wrong','kind=rm&action=history&memberId='+ADMIN+'&page=-1'])assert.equal((await f.request('/api/member-overview?'+query)).status,400);
});
test('retired photo AI endpoints cannot analyze or modify records for any approved role',async()=>{for(const role of ['member','admin']){const f=fixture({role});assert.equal((await f.request('/api/board/analyze',{body:{photoId:ADMIN}})).status,410);assert.equal(f.writes.length,0);}});
test('workout comment routes authenticate callers before RPC and never accept a client-selected author',async()=>{const f=fixture();const body={id:crypto.randomUUID(),date:'2026-11-13',program:'B/T',text:'댓글',authorId:ADMIN,role:'admin'};assert.equal((await f.request('/api/workout-comments?date=2026-11-13&program=WOD',{token:null})).status,401);assert.equal((await f.request('/api/workout-comments/create',{body,token:null})).status,401);f.tables.gym_members[0].disclosure_consent=true;const calls=[];f.db.rpc=async(name,args)=>{calls.push({name,args});return {data:{ok:true,total:0},error:null};};assert.equal((await f.request('/api/workout-comments/create',{body})).status,200);assert.equal(calls[0].name,'onoff_workout_comments');assert.equal(calls[0].args.actor,MEMBER);assert.equal('authorId' in calls[0].args.p,false);assert.equal((await f.request('/api/workout-comments?date=2026-11-13&program=WOD')).status,200);assert.equal((await f.request('/api/workout-comments',{body})).status,405);});

test('milestones read binds only the verified owner; pending/deleted and anonymous readers cannot access it',async()=>{
 const f=fixture();assert.equal((await f.request('/api/member-milestones?actor='+ADMIN+'&user_id='+ADMIN)).status,200);assert.deepEqual(f.writes,[{actor:MEMBER}]);
 assert.equal((await f.request('/api/member-milestones',{body:{actor:ADMIN}})).status,405);assert.equal(f.writes.length,1);
 for(const options of [{status:'pending'},{status:'suspended'},{delete_requested_at:'2026-11-13T00:00Z'},{valid:false},{anonymous:true}]){const denied=fixture(options);assert.ok([401,403].includes((await denied.request('/api/member-milestones')).status));assert.equal(denied.writes.length,0);}
});
test('New Year and celebration preferences validate values, are own-only and cannot clear the seen marker',async()=>{
 const f=fixture();assert.equal((await f.request('/api/preferences',{body:{newYear2027Seen:true,celebrations:false,user_id:ADMIN}})).status,200);assert.deepEqual(f.writes[0],{actor:MEMBER,op:'preferences',p:{newYear2027Seen:true,celebrations:false}});
 assert.equal((await f.request('/api/preferences',{body:{newYear2027Seen:false}})).status,400);assert.equal((await f.request('/api/preferences',{body:{celebrations:'true'}})).status,400);assert.equal(f.writes.length,1);
});

test('workout authorization uses canonical date/program keys and malformed batches return 400',async()=>{
 const workout={date:'2026-11-02',program:'wod',sections:[{title:'S1',text:'Updated class',record:false,kind:'없음'}]};
 const creator=fixture({role:'coach',coach_permissions:['workouts.create']});
 assert.equal((await creator.request('/api/workouts',{body:{workouts:[workout],overwrite:true}})).status,403);assert.equal(creator.writes.length,0);
 const editor=fixture({role:'coach',coach_permissions:['workouts.update']});assert.equal((await editor.request('/api/workouts',{body:{workouts:[workout],overwrite:true}})).status,200);assert.equal(editor.writes[0].p.workouts[0].program,'WOD');
 for(const invalid of [null,7,{}, {sections:[null]}, {...workout,sessions:{}}, {...workout,sections:[{text:'x',movements:{length:1}}]}]){const f=fixture({role:'admin'});assert.equal((await f.request('/api/workouts',{body:{workouts:[invalid]}})).status,400);assert.equal(f.writes.length,0);}
});

test('bootstrap includes only aggregate community views, preserves notice/post namespaces and excludes authors',async()=>{
 const f=fixture(),id=crypto.randomUUID(),reader=crypto.randomUUID();
 f.tables.gym_posts=[{id,author_id:ADMIN,category:'자유글',title:'Post',body:'Body',created_at:'2026-11-01T00:00:00Z'}];
 f.tables.gym_notices=[{id,author_id:ADMIN,title:'Notice',body:'Body',created_at:'2026-11-01T00:00:00Z'}];
 f.tables.gym_preferences=[{user_id:ADMIN,body:{communityReads:{['post:'+id]:'legacy',['notice:'+id]:'legacy'}}},{user_id:MEMBER,body:{communityReads:{['post:'+id]:'legacy'}}},{user_id:reader,body:{communityReads:{['notice:'+id]:'legacy',['post:'+id]:'legacy'}}}];
 const response=await f.request('/api/bootstrap');assert.equal(response.status,200);assert.equal(response.value.posts[0].viewCount,2);assert.equal(response.value.notices[0].viewCount,1);
 assert.ok(!JSON.stringify(response.value).includes(reader));assert.ok(!('communityViews' in response.value));
});

test('Supabase bootstrap grants date-expiry grace without extending the pass and blocks the second day',async()=>{
 const f=fixture();f.tables.gym_memberships=[{user_id:MEMBER,id:crypto.randomUUID(),kind:'period',months:1,start_date:'2026-10-01',end_date:'2026-11-01'}];
 let boot=await f.request('/api/bootstrap');assert.equal(boot.status,200);assert.equal(boot.value.membershipState.active,true);assert.equal(boot.value.membershipState.grace,true);assert.equal(boot.value.membership.end_date,'2026-11-01');assert.ok(Object.keys(boot.value.workouts).length>0);
 f.tables.gym_memberships[0].end_date='2026-10-31';boot=await f.request('/api/bootstrap');assert.equal(boot.value.membershipState.active,false);assert.deepEqual(boot.value.workouts,{});assert.deepEqual(boot.value.posts,[]);
});

test('notice saves include one idempotent push reservation in the same RPC and report its outcome',async()=>{
 const f=fixture({role:'admin'}),calls=[],id=crypto.randomUUID(),requestId=crypto.randomUUID();
 f.db.rpc=async(name,args)=>{calls.push({name,args});return {data:{ok:true,id:args.p.id,pushQueued:args.p.sendPush},error:null};};
 const saved=await f.request('/api/notices',{body:{id,requestId,title:'재발송 공지',body:'수정한 내용',pinned:true,sendPush:true,photoIds:[]}});
 assert.equal(saved.status,200);assert.equal(saved.value.pushQueued,true);assert.equal(calls.length,1);assert.equal(calls[0].name,'onoff_save_notice_photos');assert.equal(calls[0].args.p.requestId,requestId);assert.equal(calls[0].args.p.sendPush,true);assert.equal(calls[0].args.actor,MEMBER);
 assert.equal((await fixture().request('/api/notices',{body:{id,title:'공지',body:'내용',pinned:true,sendPush:true}})).status,403);
 for(const changes of [{sendPush:'true'},{requestId:'bad'},{photoIds:[id,id]},{photoIds:['bad']}])assert.equal((await f.request('/api/notices',{body:{id,title:'공지',body:'내용',pinned:true,...changes}})).status,400);
});
test('notice comments validate their target and retry ID and use only the verified author',async()=>{
 const f=fixture(),calls=[],id=crypto.randomUUID(),requestId=crypto.randomUUID();
 f.db.rpc=async(name,args)=>{calls.push({name,args});return {data:{ok:true,comments:[{id:requestId,authorId:MEMBER,text:args.p.text}]},error:null};};
 const added=await f.request('/api/notices/comment',{body:{id,requestId,text:'  확인했습니다!  ',authorId:ADMIN}});
 assert.equal(added.status,200);assert.equal(calls[0].name,'onoff_notice_comment');assert.equal(calls[0].args.actor,MEMBER);assert.equal(calls[0].args.p.text,'확인했습니다!');assert.equal(calls[0].args.p.authorId,undefined);
 for(const body of [{id,requestId,text:' '},{id,requestId,text:'a'.repeat(301)},{id,requestId:'bad',text:'확인'},{id:'bad',requestId,text:'확인'}])assert.equal((await f.request('/api/notices/comment',{body})).status,400);
 assert.equal((await fixture({status:'pending'}).request('/api/notices/comment',{body:{id,requestId,text:'확인'}})).status,403);
});
test('linked notices outside the first page load with comments, without exposing non-consenting authors',async()=>{
 const f=fixture(),notice=crypto.randomUUID(),old=crypto.randomUUID();f.tables.gym_notices=Array.from({length:200},()=>({id:crypto.randomUUID(),title:'목록',body:'본문',created_at:'2026-11-01T00:00:00Z'}));f.tables.gym_notices.push({id:notice,title:'이전 공지',body:'본문',created_at:'2026-10-01T00:00:00Z'});
 f.tables.gym_members[0].disclosure_consent=true;f.tables.gym_notice_comments=[{id:old,notice_id:notice,author_id:MEMBER,text:'과거 댓글'},{id:crypto.randomUUID(),notice_id:notice,author_id:ADMIN,text:'비공개 댓글'}];f.tables.gym_members[1].disclosure_consent=false;
 const boot=await f.request('/api/bootstrap?notice='+notice);assert.equal(boot.status,200);const row=boot.value.notices.find(n=>n.id===notice);assert.ok(row);assert.deepEqual(row.comments.map(c=>c.id),[old]);assert.ok(!JSON.stringify(row).includes('비공개 댓글'));
});
