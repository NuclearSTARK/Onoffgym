// Keep existing class and record keys stable while presenting Saturday as one course.
// A full calendar date prevents this one-off Christmas Eve schedule from recurring.
const SPECIAL_CLASS_DAYS={
 '2026-12-24':[
  {time:'09:30',end:'10:30',type:'WOD'},
  {time:'19:10',end:'20:10',type:'WOD'}
 ]
};
export const specialClassSchedule=date=>Object.hasOwn(SPECIAL_CLASS_DAYS,date)?SPECIAL_CLASS_DAYS[date].map(slot=>({...slot})):null;
export const isSaturday=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')&&new Date(date+'T12:00:00+09:00').getUTCDay()===6;
export const programsForDate=date=>{const special=specialClassSchedule(date);return special?[...new Set(special.map(slot=>slot.type))]:[3,6].includes(new Date(date+'T12:00:00+09:00').getUTCDay())?['WOD']:['B/T','WOD'];};
export const programLabel=(program,date)=>program==='WOD'&&isSaturday(date)?'Special Workout':program;
export const canonicalProgram=(program,date)=>isSaturday(date)&&String(program).trim().toUpperCase()==='SPECIAL WORKOUT'?'WOD':String(program||'').trim().toUpperCase();
