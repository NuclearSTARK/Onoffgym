import {test} from 'node:test';
import assert from 'node:assert/strict';
import {programsForDate,programLabel,specialClassSchedule} from '../web/course-programs.js';
import {workoutSchedule,validateWorkouts} from '../web/core.js';
import {fixture} from './db.mjs';
const day='2026-12-24',expected=[{time:'09:30',end:'10:30',type:'WOD'},{time:'19:10',end:'20:10',type:'WOD'}];
test('Christmas Eve 2026 shows only WOD at the two announced times, even with stale stored BT sessions',()=>{
 assert.deepEqual(programsForDate(day),['WOD']);assert.equal(programLabel('WOD',day),'WOD');
 assert.deepEqual(workoutSchedule(day),expected);
 const stale={...fixture(day,'B/T'),sessions:['11:00','18:00']};
 assert.deepEqual(workoutSchedule(day,[stale]),expected);
 assert.deepEqual(workoutSchedule(day,[stale],{[day]:{name:'calendar fixture'}}),expected);
 const copy=specialClassSchedule(day);copy[0].time='00:00';copy.push({time:'20:30',type:'B/T'});
 const programs=programsForDate(day);programs.push('B/T');
 assert.deepEqual(workoutSchedule(day),expected);assert.deepEqual(programsForDate(day),['WOD']);
});
test('the exception leaves ordinary weekdays, Wednesdays, weekends, Christmas and next year untouched',()=>{
 for(const ordinary of ['2026-12-17','2026-12-31','2027-12-24']){
  assert.equal(specialClassSchedule(ordinary),null);assert.deepEqual(programsForDate(ordinary),['B/T','WOD']);assert.equal(workoutSchedule(ordinary).length,7);
 }
 assert.deepEqual(workoutSchedule('2026-12-17'),workoutSchedule('2026-12-31'));
 assert.deepEqual(programsForDate('2026-12-23'),['WOD']);assert.equal(workoutSchedule('2026-12-23').length,4);
 assert.deepEqual(workoutSchedule('2026-12-25',{}, {'2026-12-25':{name:'성탄절'}}),[]);
 assert.deepEqual(programsForDate('2026-12-26'),['WOD']);assert.equal(programLabel('WOD','2026-12-26'),'Special Workout');
 assert.deepEqual(workoutSchedule('2026-12-26'),[{time:'10:00',end:'20:00',type:'OPEN GYM'}]);
 assert.deepEqual(workoutSchedule('2026-12-27'),[]);
});
test('class entry and spreadsheet import reject BT only on the exceptional day and keep the registered WOD unchanged',()=>{
 const wod=fixture(day,'WOD');const before=structuredClone(wod);
 assert.deepEqual(validateWorkouts([wod]).errors,[]);assert.deepEqual(wod,before);
 assert.match(validateWorkouts([fixture(day,'B/T')]).errors.join(),/해당 날짜에는 WOD만/);
 for(const date of ['2026-12-17','2026-12-31','2027-12-24'])assert.deepEqual(validateWorkouts([fixture(date,'B/T')]).errors,[]);
});
