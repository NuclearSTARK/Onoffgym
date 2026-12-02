import test from 'node:test';
import assert from 'node:assert/strict';
import {membershipAccess,membershipState,changeMembership} from '../web/membership.js';
import {kstDate} from '../web/core.js';
import {participationAccess} from '../web/participation-access.js';
const period={id:'pass',kind:'period',months:1,start_date:'2026-11-02',end_date:'2026-12-01'};
test('expiry date stays unchanged, grace ends exactly at KST midnight two dates after expiry',()=>{
 assert.equal(membershipState(period,'2026-12-02').status,'expired');assert.equal(membershipState(period,'2026-12-02').active,false);
 for(const instant of ['2026-12-01T14:59:59.999Z','2026-12-01T15:00:00.000Z','2026-12-02T14:59:59.999Z'])assert.equal(membershipAccess(period,kstDate(new Date(instant))).active,true,instant);
 assert.equal(membershipAccess(period,'2026-12-02').grace,true);
 assert.equal(membershipAccess(period,kstDate(new Date('2026-12-02T15:00:00.000Z'))).active,false);
 assert.equal(period.end_date,'2026-12-01');assert.throws(()=>changeMembership(period,{action:'pause'},'2026-12-02'));
});
test('grace handles month/year/leap boundaries and never overrides pause, future starts or empty visit passes',()=>{
 for(const [end,allowed,blocked] of [['2026-12-31','2027-01-01','2027-01-02'],['2028-02-29','2028-03-01','2028-03-02'],['2026-11-30','2026-12-01','2026-12-02']]){const p={...period,end_date:end};assert.equal(membershipAccess(p,allowed).active,true);assert.equal(membershipAccess(p,blocked).active,false);}
 assert.equal(membershipAccess({...period,paused_at:'2026-12-01'},'2026-12-02').active,false);
 assert.equal(membershipAccess({...period,start_date:'2026-12-03',end_date:'2027-01-02'},'2026-12-02').active,false);
 const visits={...period,kind:'visits',remaining_visits:0};assert.equal(membershipAccess(visits,'2026-12-02').active,false);assert.equal(membershipAccess(visits,'2026-12-02',true).active,true);assert.equal(membershipAccess(visits,'2026-12-03',true).active,false);
 assert.equal(membershipAccess({...visits,remaining_visits:1},'2026-12-02').active,true);
 assert.equal(membershipAccess({...visits,end_date:null},'2026-12-02').active,false);
});
test('community participation uses the same grace access without changing consent rules',()=>{
 const args={viewer:{id:'viewer',role:'member',status:'approved',disclosure_consent:true},author:{status:'approved',disclosure_consent:true},post:{category:'공동구매'},pass:period,today:'2026-12-02'};
 assert.equal(participationAccess(args).allowed,true);assert.equal(participationAccess({...args,today:'2026-12-03'}).allowed,false);
 assert.equal(participationAccess({...args,viewer:{...args.viewer,disclosure_consent:false}}).allowed,false);
});
