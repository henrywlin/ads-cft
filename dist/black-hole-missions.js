// Level 2 flight program: three objectives that only this spacetime allows.
// Like level 1's missions they are judged on physical events (the pulse's own
// path, the rocket's own radius, speed and proper time), never on images.
export const SKIM_DEPTH=.6,SKIM_EXIT=1.5,HOVER_BAND=[.45,.65],HOVER_SPEED=.05,HOVER_SECONDS=3,L_SECONDS=30;
export const blackHoleMissions=[
 {id:'photon-skim',name:'Photon-Sphere Skim',short:'SKIM',reward:'PHOTON SKIMMER',description:`Dive below ${SKIM_DEPTH.toFixed(2)} L, just outside the photon sphere at 0.48 L, then climb back out past ${SKIM_EXIT.toFixed(2)} L.`,
  advice:'Keep your sideways speed on the way down: it is what carries you back out. Watch RADIAL POSITION and the dashed photon sphere on the map (M). Once you are below 0.60 L, burn along your motion and climb past 1.50 L. Do not brake down there.',
  praise:'A clean pass. You went where light itself can barely turn around, and came back.'},
 {id:'hover',name:'Hover',short:'HOVER',reward:'HOVER COILS',description:`Hold station against gravity: stay between ${HOVER_BAND[0].toFixed(2)} L and ${HOVER_BAND[1].toFixed(2)} L, slower than ${HOVER_SPEED.toFixed(2)} c, for ${HOVER_SECONDS} ship seconds.`,
  advice:'To hover, brake. SPACE or BRAKE burns against your motion past a static observer, so holding it holds you still, as long as your throttle beats local gravity. Raise it with U to 1.5 c²/L or more, settle between 0.45 L and 0.65 L, and watch dτ/dt: your clock runs slow down there.',
  praise:'Steady. You held a static frame where gravity pulls harder than your launch throttle. Your clock lost time on the boundary’s while you did.'},
 {id:'einstein-shot',name:'Einstein Shot',short:'EINSTEIN SHOT',reward:'LENS SIGHT',description:'Destroy a traffic ship with your own laser after the pulse has swung more than half a turn around the black hole, without touching the boundary.',
  advice:'Light bends around the hole. A ship’s LENSED image hugs the edge of the shadow; the gold LENS AIM marker shows where to send a pulse to meet that ship. Click or tap the marker to line up your nose, then fire at once with F or FIRE.',
  praise:'Beautifully bent. Your pulse went the long way around the hole and still found its target. The lens sight is yours to keep.'}
];
const catalog=id=>blackHoleMissions.find(m=>m.id===id);
// Half a turn about the centre is the most a ray can sweep without the hole.
export const isLensedHit=({owner,bounces,phi})=>owner==='player'&&bounces===0&&Math.abs(phi)>Math.PI;

export class BlackHoleMission{
 constructor(id){if(!catalog(id))throw Error('Unknown mission');this.id=id;this.reset()}
 reset(){this.status='active';this.lensedHits=0;this.otherHits=0;this.dipped=false;this.deepest=Infinity;this.settled=0;this.previousTau=null;this.wasSettled=false;this.radius=Infinity;this.speed=Infinity;this.result=null}
 // hit: {owner, bounces, phi, ship, time} for a pulse that destroyed a ship.
 hit(hit){
  if(this.id!=='einstein-shot'||this.status!=='active'||hit.owner!=='player')return false;
  if(!isLensedHit(hit)){this.otherHits++;return false}
  this.lensedHits++;this.status='complete';this.result={ship:hit.ship,time:hit.time,turn:Math.abs(hit.phi)/(2*Math.PI)};return true;
 }
 // sample: the rocket's {r, beta, tau}, once per integration step.
 sample({r,beta,tau}){
  if(this.status!=='active'||this.id==='einstein-shot')return false;
  const dt=this.previousTau===null?0:Math.max(0,tau-this.previousTau)*L_SECONDS;this.previousTau=tau;this.radius=r;this.speed=beta;
  if(this.id==='photon-skim'){
   if(r<this.deepest)this.deepest=r;if(r<SKIM_DEPTH)this.dipped=true;
   if(this.dipped&&r>SKIM_EXIT){this.status='complete';this.result={deepest:this.deepest,properTime:tau};return true}
   return false;
  }
  const eligible=r>=HOVER_BAND[0]&&r<=HOVER_BAND[1]&&beta<HOVER_SPEED;this.settled=eligible?(this.wasSettled?this.settled+dt:0):0;this.wasSettled=eligible;
  if(this.settled>=HOVER_SECONDS){this.status='complete';this.result={radius:r,speed:beta,properTime:tau};return true}
  return false;
 }
 fail(){if(this.status==='active'){this.status='failed';this.result=null}}
 progress(){
  const name=catalog(this.id).short;if(this.status==='complete')return `${name} · COMPLETE`;if(this.status==='failed')return `${name} · FAILED`;
  if(this.id==='einstein-shot')return `${name} · ${this.lensedHits}/1 LENSED HIT`;
  if(this.id==='photon-skim')return `${name} · ${this.dipped?`CLIMB PAST ${SKIM_EXIT.toFixed(2)} L`:`DIVE BELOW ${SKIM_DEPTH.toFixed(2)} L`} · r ${this.radius.toFixed(2)} L`;
  return `${name} · r ${this.radius.toFixed(2)} L · ${this.speed.toFixed(2)} c · ${Math.min(HOVER_SECONDS,this.settled).toFixed(1)}/${HOVER_SECONDS} s`;
 }
 getState(){return {id:this.id,name:catalog(this.id).name,status:this.status,lensedHits:this.lensedHits,otherHits:this.otherHits,dipped:this.dipped,deepest:this.deepest,settled:this.settled,radius:this.radius,speed:this.speed,result:this.result?{...this.result}:null}}
}

// Offer times count foreground play, independently of simulation time warp.
export const OFFER_SECONDS=[20,50,80];
export class BlackHoleProgram{
 constructor(){this.reset()}
 reset(){this.playSeconds=0;this.offered=new Set();this.accepted=new Set();this.missions=blackHoleMissions.map(m=>new BlackHoleMission(m.id))}
 mission(id){return this.missions.find(m=>m.id===id)}
 advance(seconds){this.playSeconds+=seconds;return this.nextOffer()}
 nextOffer(){for(const [i,at] of OFFER_SECONDS.entries()){const id=this.missions[i].id;if(this.playSeconds>=at&&!this.offered.has(id)){this.offered.add(id);return id}}return null}
 accept(id,sample){const m=this.mission(id);if(!m||!this.offered.has(id))throw Error('Mission has not been offered');this.accepted.add(id);if(sample){m.previousTau=sample.tau;m.sample(sample)}return m}
 active(id){return this.accepted.has(id)&&this.mission(id).status==='active'}
 hit(hit){for(const m of this.missions)if(this.accepted.has(m.id))m.hit(hit)}
 sample(sample){for(const m of this.missions)if(this.accepted.has(m.id))m.sample(sample)}
 fail(awarded=new Set()){for(const m of this.missions)if(this.accepted.has(m.id)&&!awarded.has(m.id))m.fail()}
 getState(){return {playSeconds:this.playSeconds,offered:[...this.offered],missions:this.missions.filter(m=>this.accepted.has(m.id)).map(m=>m.getState())}}
}
