import assert from 'node:assert/strict';
import {BlackHoleMission,BlackHoleProgram,blackHoleMissions,isLensedHit,OFFER_SECONDS,SKIM_DEPTH,SKIM_EXIT,HOVER_BAND,HOVER_SPEED,HOVER_SECONDS,L_SECONDS} from '../dist/black-hole-missions.js';
import * as s from '../dist/schwarzschild.js';
const sample=p=>{const t=s.telemetry(p);return {r:t.r,beta:t.beta,tau:p.tau}};
assert.deepEqual(blackHoleMissions.map(m=>m.id),['photon-skim','hover','einstein-shot']);assert.equal(new Set(blackHoleMissions.map(m=>m.reward)).size,3);
for(const m of blackHoleMissions)for(const key of ['name','short','reward','description','advice','praise'])assert.ok(m[key].length>3,`${m.id} ${key}`);
assert.throws(()=>new BlackHoleMission('docking'));

// Einstein Shot: the pulse itself must swing more than half a turn about the
// hole, without the boundary's help. Only the player's pulse counts.
assert.ok(isLensedHit({owner:'player',bounces:0,phi:-3.4}));
for(const hit of [{owner:'player',bounces:0,phi:3.1},{owner:'player',bounces:1,phi:4},{owner:'traffic',bounces:0,phi:4}])assert.ok(!isLensedHit(hit));
{
 const m=new BlackHoleMission('einstein-shot');assert.equal(m.progress(),'EINSTEIN SHOT · 0/1 LENSED HIT');
 assert.equal(m.hit({owner:'traffic',bounces:0,phi:4,ship:'A',time:1}),false);assert.equal(m.otherHits,0);
 assert.equal(m.hit({owner:'player',bounces:0,phi:2,ship:'A',time:1}),false);assert.equal(m.hit({owner:'player',bounces:2,phi:5,ship:'B',time:2}),false);assert.equal(m.otherHits,2);assert.equal(m.status,'active');
 assert.equal(m.sample({r:.5,beta:0,tau:9}),false,'flying does not complete a shooting mission');
 assert.equal(m.hit({owner:'player',bounces:0,phi:-1.5*Math.PI,ship:'C',time:3}),true);assert.equal(m.status,'complete');assert.deepEqual(m.result,{ship:'C',time:3,turn:.75});assert.equal(m.progress(),'EINSTEIN SHOT · COMPLETE');
 assert.equal(m.hit({owner:'player',bounces:0,phi:4,ship:'D',time:4}),false);assert.equal(m.lensedHits,1);
}

// Photon-Sphere Skim on a real coasting orbit: periapsis at 0.55 L, between
// the photon sphere and the skim depth, moving fast enough to climb back out.
{
 const leg=[],x=[0,0,.55],frame=s.movingFrame(x,[.95,0,0]),p={x,v:0,t:0,tau:0,U:frame.U,R:frame.E[0],V:frame.E[1],F:frame.E[2]};
 while(s.length(p.x)<1.6&&p.tau<3){leg.push(sample(p));s.advance(p,.002)}
 assert.ok(s.length(p.x)>=1.6,'the orbit climbs past the exit radius');assert.ok(.55>s.PHOTON_SPHERE&&.55<SKIM_DEPTH);
 // The inbound half is the mirror image of the outbound half.
 const end=leg.at(-1).tau,flight=[...leg.slice(1).reverse().map(q=>({...q,tau:end-q.tau})),...leg.map(q=>({...q,tau:end+q.tau}))];
 const m=new BlackHoleMission('photon-skim');let finished=null;assert.ok(m.progress().includes('DIVE BELOW 0.60 L'));
 for(const q of flight){const done=m.sample(q);if(q.r<SKIM_DEPTH&&m.status==='active')assert.ok(m.progress().includes('CLIMB PAST 1.50 L'));if(done){finished=q;break}}
 assert.ok(finished&&finished.r>SKIM_EXIT&&finished.r<SKIM_EXIT+.01);assert.equal(m.status,'complete');assert.ok(Math.abs(m.result.deepest-.55)<1e-9);
 // Climbing without the dive, or diving without the climb, is not a skim.
 const shallow=new BlackHoleMission('photon-skim');for(const r of [1.8,1.2,.61,1.2,1.8])shallow.sample({r,beta:.5,tau:0});assert.equal(shallow.status,'active');
 const sunk=new BlackHoleMission('photon-skim');for(const r of [1.8,.59,.4,.31])sunk.sample({r,beta:.9,tau:0});assert.equal(sunk.status,'active');sunk.fail();assert.equal(sunk.status,'failed');assert.equal(sunk.progress(),'SKIM · FAILED');
}

// Hover with the game's brake: it cancels the velocity gravity builds each
// step, as long as the throttle beats local gravity (1.27 c²/L at 0.55 L).
function hover(throttle,radius=.55){
 const p=s.restingPlayer(radius),m=new BlackHoleMission('hover'),h=.002;m.previousTau=0;
 for(let i=0;i<400&&m.status==='active'&&s.length(p.x)>s.HORIZON*1.01;i++){const brake=Math.min(throttle,Math.acosh(s.telemetry(p).gamma)/h);s.advance(p,h,0,brake);m.sample(sample(p))}
 return {m,p};
}
{
 const gravity=r=>s.lapsePrime(r)/(2*Math.sqrt(s.lapse(r)));assert.ok(Math.abs(gravity(.55)-1.271)<.001&&gravity(HOVER_BAND[0])<1.78&&gravity(HOVER_BAND[1])>1.06);
 const held=hover(1.5);assert.equal(held.m.status,'complete');assert.ok(Math.abs(held.m.result.radius-.55)<.002&&held.m.result.speed<HOVER_SPEED);
 // Three ship seconds, and the clock ran slow while it did.
 assert.ok(Math.abs(held.m.result.properTime*L_SECONDS-HOVER_SECONDS)<.07);assert.ok(Math.abs(held.p.tau/held.p.t-Math.sqrt(s.lapse(.55)))<.002);
 const weak=hover(.5);assert.equal(weak.m.status,'active','a throttle well below local gravity sinks');assert.ok(s.length(weak.p.x)<HOVER_BAND[0]);
 // Settling restarts whenever the rocket leaves the band or speeds up.
 const m=new BlackHoleMission('hover');let tau=0;const step=(r,beta,seconds)=>{tau+=seconds/L_SECONDS;return m.sample({r,beta,tau})};
 step(.5,.01,0);step(.5,.01,2);assert.ok(Math.abs(m.settled-2)<1e-9);step(.5,.2,.5);assert.equal(m.settled,0);step(.7,.01,.5);assert.equal(m.settled,0);step(.6,.01,.5);assert.equal(m.settled,0);
 assert.equal(step(.6,.01,2.9),false);assert.equal(m.progress(),'HOVER · r 0.60 L · 0.01 c · 2.9/3 s');assert.equal(step(.6,.01,.2),true);assert.equal(m.status,'complete');
}

// The program offers one mission at a time, on foreground play time.
{
 const program=new BlackHoleProgram();assert.deepEqual(OFFER_SECONDS,[20,50,80]);assert.equal(program.advance(19.9),null);assert.throws(()=>program.accept('photon-skim'));
 assert.equal(program.advance(.2),'photon-skim');assert.equal(program.advance(1),null,'each mission is offered once');assert.equal(program.advance(60),'hover');assert.equal(program.nextOffer(),'einstein-shot');assert.equal(program.nextOffer(),null);
 assert.ok(!program.active('hover'));program.accept('hover',{r:1.8,beta:0,tau:2});assert.ok(program.active('hover'));assert.equal(program.mission('hover').previousTau,2);
 // Unaccepted missions ignore events; accepted ones receive them.
 program.hit({owner:'player',bounces:0,phi:4,ship:'A',time:1});assert.equal(program.mission('einstein-shot').status,'active');assert.equal(program.mission('einstein-shot').lensedHits,0);
 program.accept('einstein-shot');program.hit({owner:'player',bounces:0,phi:4,ship:'A',time:1});assert.equal(program.mission('einstein-shot').status,'complete');
 program.sample({r:.5,beta:.01,tau:2.05});assert.deepEqual(program.getState().missions.map(m=>m.id),['hover','einstein-shot']);assert.deepEqual(program.getState().offered,['photon-skim','hover','einstein-shot']);
 // Losing the rocket fails what is still open, not what was already earned.
 program.fail(new Set(['einstein-shot']));assert.equal(program.mission('hover').status,'failed');assert.equal(program.mission('einstein-shot').status,'complete');assert.equal(program.mission('photon-skim').status,'active');
 program.reset();assert.equal(program.playSeconds,0);assert.deepEqual(program.getState(),{playSeconds:0,offered:[],missions:[]});
}
console.log('PASS: black-hole missions; lensed-hit rule, a coasting skim through 0.55 L, brake hover against 1.27 c²/L, offers, acceptance, failure and reset.');
