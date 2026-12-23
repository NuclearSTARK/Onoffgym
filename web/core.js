import {canonicalProgram,isSaturday,specialClassSchedule,programsForDate} from './course-programs.js';
import {recordPolicy} from './record-schema.js';
export const MOVEMENTS = ['Front Squat','Back Squat','Deadlift','Clean','Clean & Jerk','Snatch','Power Snatch','Squat Snatch','Strict Press','Push Press','Split Jerk','Row','Box Step Over','Pull-up','Ring Dip','Burpee'];
export const KINDS = ['없음','중량','1RM','시간','횟수','라운드 + 횟수','칼로리','세트별 횟수·칼로리','완료 여부','자유 기록'];
export const HEADERS = ['날짜','수업','구간','제목','운동 내용','기록 종류','관련 동작','오늘 운동 설명 영상','수업 시간(공휴일)'];
export const DEFAULT_BANNER={enabled:true,text:'ONOFF와 함께, 오늘의 나를 켜보세요! · 운동 후 나의 기록을 남겨주세요.',color:'blue'};
export function validBanner(b){return !!b&&typeof b.enabled==='boolean'&&typeof b.text==='string'&&b.text.trim().length>0&&b.text.length<=500&&['blue','mint','amber'].includes(b.color);}
export function kstDate(now=new Date()){return new Date(+now+9*3600000).toISOString().slice(0,10)}
export function addDays(date,days){return new Date(Date.parse(date+'T12:00:00+09:00')+days*86400000).toISOString().slice(0,10)}
export function releaseAt(date,time='22:00'){return Date.parse(addDays(date,-1)+'T'+time+':00+09:00')}
export function isReleased(date,now=new Date(),time='22:00'){return +now>=releaseAt(date,time)}
// TV advances at the gym's release time and keeps that workout across midnight.
export function tvWorkoutDate(now=new Date(),time='22:00'){const date=kstDate(now);return isReleased(addDays(date,1),now,time)?addDays(date,1):date;}
export function workoutDayState(date,holidays={}){const day=new Date(date+'T12:00:00+09:00').getUTCDay();return holidays[date]?'holiday':day===0?'rest':day===6?'open-gym':'class';}
// One shared schedule for home, closed-day registration and server attendance checks.
export function workoutSchedule(date,workouts={},holidays={}){
 const exception=specialClassSchedule(date);if(exception)return exception;
 const day=new Date(date+'T12:00:00+09:00').getUTCDay();
 const end=time=>{const [h,m]=time.split(':').map(Number);return String(h+1).padStart(2,'0')+':'+String(m).padStart(2,'0');};
 const special=Object.values(workouts).filter(w=>w.date===date&&w.sections?.length).flatMap(w=>(w.sessions||[]).map(time=>({time,end:end(time),type:w.program})));
 if(holidays[date]||day===0)return special.sort((a,b)=>a.time.localeCompare(b.time));
 if(day===6)return [...special,{time:'10:00',end:'20:00',type:'OPEN GYM'}].sort((a,b)=>a.time.localeCompare(b.time));
 const alternate=day===2||day===5;
 let slots=[['09:30',alternate?'WOD':'B/T'],['11:00',alternate?'B/T':'WOD'],['12:00','OPEN GYM'],['17:00',alternate?'WOD':'B/T'],['18:00',alternate?'B/T':'WOD'],['19:10',alternate?'WOD':'B/T'],['20:30',alternate?'B/T':'WOD']];
 if(day===3)slots=slots.filter(([time])=>!['12:00','17:00','20:30'].includes(time)).map(([t])=>[t,t==='11:00'?'OPEN GYM':'WOD']);
 return slots.map(([time,type])=>({time,type,end:type==='OPEN GYM'?'16:30':end(time)}));
}
export function normalizeDate(v){const m=String(v??'').trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);if(!m)return null;const s=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;if(!Number.isFinite(Date.parse(s+'T00:00:00Z'))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)return null;return s;}
export function youtubeId(value){if(!value)return '';try{const u=new URL(String(value));if(u.protocol!=='https:')return null;const h=u.hostname.replace(/^www\./,'');let id;if(h==='youtu.be')id=u.pathname.slice(1).split('/')[0];else if(['youtube.com','m.youtube.com','youtube-nocookie.com'].includes(h)){id=u.searchParams.get('v')||u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1]}return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null}catch{return null}}
export function normalizeRows(rows,library=MOVEMENTS,holidays={}){const errors=[],warnings=[],groups=new Map(),seen=new Set();const canonical=new Map(library.map(n=>[n.toLowerCase(),n]));if(!Array.isArray(rows)||rows.length>1000)return{errors:['최대 1,000행까지 등록할 수 있어요.'],workouts:[]};rows.forEach((r,i)=>{if(!Object.values(r).some(v=>String(v).trim()))return;const line=i+2,date=normalizeDate(r['날짜']),program=canonicalProgram(r['수업'],date),sm=String(r['구간']||'').trim().toUpperCase().match(/^S?([1-9]\d?)$/),title=String(r['제목']||'').trim(),text=String(r['운동 내용']||'').trim(),kind=String(r['기록 종류']||'없음').trim(),movementText=String(r['관련 동작']||'').trim(),overview=String(r['오늘 운동 설명 영상']||'').trim();const issues=[];if(!date)issues.push('날짜는 YYYY-MM-DD 형식으로 입력해주세요.');if(!['B/T','WOD'].includes(program))issues.push('수업은 B/T, WOD 또는 토요일 Special Workout을 입력해주세요.');if(date){const day=new Date(date+'T12:00:00+09:00').getUTCDay();if(isSaturday(date)&&program==='B/T')issues.push('토요일에는 Special Workout만 등록할 수 있어요.');if(day===3&&program==='B/T')issues.push('수요일에는 WOD만 등록할 수 있어요.');if(specialClassSchedule(date)&&!programsForDate(date).includes(program))issues.push('해당 날짜에는 WOD만 등록할 수 있어요.');}if(!sm)issues.push('구간은 S1부터 S99까지 입력해주세요.');if(!title||title.length>100)issues.push('제목은 1~100자로 입력해주세요.');if(!text||text.length>5000)issues.push('운동 내용은 1~5,000자로 입력해주세요.');if(!KINDS.includes(kind))issues.push('기록 종류를 양식의 목록에서 선택해주세요.');const ms=movementText?movementText.split(/[;,\n]/).map(x=>x.trim()).filter(Boolean):[];const movements=ms.map(n=>canonical.get(n.toLowerCase())||n),linkedMovements=ms.map(n=>canonical.get(n.toLowerCase())).filter(Boolean);if(ms.some(n=>!canonical.has(n.toLowerCase())))warnings.push(`${line}행: 직접 입력한 동작은 수업에 저장되며 영상·1RM 자동 연결은 보류됩니다.`);if(ms.length>30||ms.some(n=>n.length>80))issues.push('관련 동작은 80자 이내로 최대 30개 입력해주세요.');const overviewId=overview?youtubeId(overview):'';if(overview&&!overviewId)issues.push('유효한 유튜브 영상 주소를 입력해주세요.');const times=String(r['수업 시간(공휴일)']||'').split(/[,;\n]/).map(t=>t.trim()).filter(Boolean);if(date&&(holidays[date]||[0,6].includes(new Date(date+'T12:00:00+09:00').getUTCDay()))&&!times.length)issues.push('휴강일·주말 특별 수업의 시작 시각을 입력해주세요.');if(times.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)||t>'23:00')||new Set(times).size!==times.length)issues.push('수업 시간은 00:00~23:00 사이 HH:mm으로 중복 없이 입력해주세요.');const duplicateKey=`${date}_${program}_${sm?.[1]}`;if(seen.has(duplicateKey))issues.push('같은 날짜·수업·구간이 파일에 중복되어 있어요.');seen.add(duplicateKey);if(issues.length){errors.push(...issues.map(x=>`${line}행: ${x}`));return}const key=`${date}_${program}`;let w=groups.get(key);if(!w){w={date,program,title:program==='WOD'?'Work of the Day':'Body Training',sections:[],overviewId:'',sessions:times};groups.set(key,w)}if(w.sessions.join(',')!==times.join(',')){errors.push(`${line}행: 같은 수업의 시작 시각이 서로 달라요.`);return}if(overviewId){if(w.overviewId&&w.overviewId!==overviewId){errors.push(`${line}행: 같은 수업의 설명 영상 주소가 서로 달라요.`);return}w.overviewId=overviewId}w.sections.push({number:+sm[1],title,text,record:kind!=='없음',kind,movements,linkedMovements,movement:(kind==='1RM'&&movements.length!==1?'':linkedMovements[0])||''});});for(const w of groups.values()){w.sections.sort((a,b)=>a.number-b.number);if(w.sections.some((s,i)=>s.number!==i+1))errors.push(`${w.date} ${w.program}: 구간을 S1부터 빠짐없이 입력해주세요.`)}return{errors,warnings,workouts:[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.program.localeCompare(b.program))};}
export function validateWorkouts(workouts,library=MOVEMENTS,holidays={}){
 const invalid=message=>({errors:[message],workouts:[]});
 if(!Array.isArray(workouts)||!workouts.length||workouts.length>250)return invalid('1~250개 수업을 선택해주세요.');
 const rows=[];
 for(const w of workouts){
  if(!w||typeof w!=='object'||Array.isArray(w)||typeof w.program!=='string'||!Array.isArray(w.sections)||!w.sections.length||w.sections.length>99)return invalid('수업과 구간 형식을 확인해주세요.');
  if(w.sessions!==undefined&&(!Array.isArray(w.sessions)||w.sessions.length>24||w.sessions.some(t=>typeof t!=='string')))return invalid('수업 시간 목록을 확인해주세요.');
  for(const [i,s] of w.sections.entries()){
   if(!s||typeof s!=='object'||Array.isArray(s)||s.movements!==undefined&&(!Array.isArray(s.movements)||s.movements.some(m=>typeof m!=='string'))||s.movement!==undefined&&typeof s.movement!=='string')return invalid('수업 구간과 관련 동작을 확인해주세요.');
   rows.push({'날짜':w.date,'수업':w.program,'구간':'S'+(i+1),'제목':s.title||'S'+(i+1),'운동 내용':s.text,'기록 종류':s.record?s.kind:'없음','관련 동작':(s.movements?.length?s.movements:s.movement?[s.movement]:[]).join('; '),'오늘 운동 설명 영상':w.overviewId?'https://youtu.be/'+w.overviewId:'','수업 시간(공휴일)':(w.sessions||[]).join(', ')});
  }
 }
 const result=normalizeRows(rows,library,holidays);
 if(!result.errors.length)for(const w of result.workouts){
  const source=workouts.find(x=>normalizeDate(x.date)===w.date&&canonicalProgram(x.program,normalizeDate(x.date))===w.program);
  w.sections.forEach((s,i)=>{if(s.record&&source?.sections[i]?.recordPolicy){try{s.recordPolicy=recordPolicy({...s,recordPolicy:source.sections[i].recordPolicy});}catch(e){result.errors.push(e.message);}}});
 }
 return result;
}
