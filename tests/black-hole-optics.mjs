import assert from 'node:assert/strict';
import * as o from '../dist/black-hole-optics.js';
import * as s from '../dist/schwarzschild.js?v=38';
const fleet=s.makeFleet(),radii=[...new Set(fleet.map(x=>x.r))],table=new o.RayTable({radii});
const close=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const hull=ship=>[.09,.14,.17,.15][ship.kind]*ship.size;
// A static observer's ray leaving at angle psi from the inward radial, toward e.
const launch=(x,psi,e,time=0)=>{const n=s.unit(x),{T,E}=s.staticFrame(x),local=e?s.plus(s.times(n,-Math.cos(psi)),e,Math.sin(psi)):s.times(n,-Math.cos(psi));return s.createPhoton({x,U:T,t:time},E.reduce((sum,v,i)=>s.plus(sum,v,local[i]),[0,0,0,0]))};

// The critical angle separates capture from escape, and the table is built
// around it and its mirror image.
for(const r of [.6,1.8,6]){
 const critical=o.criticalAngle(r);assert.ok(critical>0&&critical<Math.PI/2);
 for(const [offset,captured] of [[-.01,true],[.01,false]]){const ray=launch([0,0,r],critical+offset,[1,0,0]);for(let i=0;i<40000&&!ray.captured&&!ray.bounces;i++)s.advancePhoton(ray,.002);assert.equal(ray.captured,captured,`r=${r}: capture just ${captured?'inside':'outside'} the critical angle`)}
 table.build(r);close(table.critical,critical,1e-12);close(table.mirror,Math.PI-critical,1e-12);
 for(const psi of [.01,critical-.002,critical+.002,1.2,table.mirror-.002,table.mirror+.002,3.1])close(table.psiAtRow(table.rowCoordinate(psi)),psi,1e-9);
}

// Every table row is the path the game's own global-time photon integrator
// follows from the same event in the same direction, reflections included.
let worstRow=0,rowSamples=0;
for(const r of [.45,1.8,3.2]){
 table.build(r);const x=[0,0,r],n=[0,0,1],e=[1,0,0];
 for(let i=0;i<table.rows;i+=4){
  const ray=launch(x,table.psi[i],e);let time=0;
  for(let k=10;k<table.count[i];k+=25){
   const at=i*table.samples+k;s.advancePhoton(ray,table.delay[at]-time);time=table.delay[at];if(ray.captured)break;
   const point=[0,0,0];table.point(i,k,n,e,point);const actual=s.photonPosition(ray);
   worstRow=Math.max(worstRow,s.length(s.plus(point,actual,-1))/Math.max(1,s.length(actual)));assert.equal(table.bounce[at],ray.bounces);rowSamples++;
  }
 }
}
assert.ok(rowSamples>1500&&worstRow<5e-5,`table rows off by ${worstRow}`);

// Images. Send a pulse back along each image's ray for the image's delay: it
// must arrive where that ship was at the retarded time. Tangent (grazing)
// images are defined by a near miss instead and are bounded by the hull.
let images=0,direct=0,lensed=0,reflected=0,grazing=0,worstImage=0;
for(const [r,time] of [[1.8,0],[1.8,2.3],[.7,1.1],[3.2,.4],[.45,5],[6,9.1]]){
 table.build(r);const x=s.times(s.unit([.3,-.5,.8]),r),found=o.findImages(table,{x,t:time},fleet,{limit:6});
 for(const ship of fleet.filter(ship=>ship.r>r+.5))assert.ok(found.some(image=>image.ship===ship&&image.direct),`direct image of ${ship.id} from r=${r}`);
 for(const image of found){
  if(!image.e)continue;const ray=launch(x,image.psi,image.e);s.advancePhoton(ray,image.delay);
  const error=s.length(s.plus(s.photonPosition(ray),s.shipAt(image.ship,time-image.delay).x,-1));
  if(image.grazing){grazing++;assert.ok(error<2*o.hullBound(image.ship)+.05,`grazing image misses by ${error}`);continue}
  images++;direct+=image.direct?1:0;lensed+=image.lensed?1:0;reflected+=image.bounces?1:0;worstImage=Math.max(worstImage,error);
  assert.ok(error<.05,`image of ${image.ship.id} from r=${r} is ${error.toFixed(3)} L from its ship`);
  assert.equal(image.bounces,ray.bounces);assert.equal(image.lensed,Math.abs(image.phi)>Math.PI);
 }
}
assert.ok(images>1000&&direct>100&&lensed>100&&reflected>300,`${images} images`);

// Frequency shift without the Doppler formula: successive wavefronts leave
// the ship dτ_e apart and reach a static observer dτ_o apart.
{
 const r=1.8,n=s.unit([.3,-.5,.8]),x=s.times(n,r),frame=s.staticFrame(x),axes=o.transverseAxes(n),along=d=>frame.E.reduce((sum,v,i)=>s.plus(sum,v,d[i]),[0,0,0,0]);
 // At rest, nose pointing at the hole.
 const rest={x,t:1,U:frame.T,R:along(axes[0]),V:along(axes[1]),F:along(s.times(n,-1))};
 table.build(r);const h=2e-3,at=time=>o.findImages(table,{x,t:time},fleet,{limit:6});let compared=0,worst=0;
 const now=at(1),before=at(1-h),after=at(1+h),same=(list,image)=>list.filter(q=>q.ship===image.ship&&q.key===image.key&&!q.grazing).sort((a,b)=>Math.abs(a.psi-image.psi)-Math.abs(b.psi-image.psi))[0];
 for(const image of now){
  if(!image.e||image.grazing||Math.abs(image.psi-table.critical)<.02||Math.abs(image.psi-table.mirror)<.02)continue;const a=same(before,image),b=same(after,image);if(!a||!b||Math.abs(a.psi-image.psi)>.01||Math.abs(b.psi-image.psi)>.01)continue;
  const emitted=1-(b.delay-a.delay)/(2*h),measured=emitted/(image.ship.ut*Math.sqrt(s.lapse(r))),formula=o.imageShift(rest,image,o.describeRay(rest,image.psi,image.e,1.6));
  worst=Math.max(worst,Math.abs(formula/measured-1));compared++;
 }
 assert.ok(compared>60&&worst<.02,`frequency shift differs by ${worst} over ${compared} images`);
 // Looking straight down the nose is the centre of the screen.
 const centre=o.describeRay(rest,0,null,1.6);assert.ok(centre.visible);close(centre.sx,0,1e-12);close(centre.sy,0,1e-12);close(centre.energy,Math.sqrt(s.lapse(r)),1e-9);
}

// Lens aim. Each firing solution swings more than half a turn round the hole
// without touching the boundary, and a pulse fired along it with the game's
// own photon code crosses the target's hull.
let solutions=0;
for(const [make,label] of [[()=>s.restingPlayer(1.8),'at rest, 1.8 L'],[()=>s.initialPlayer(),'in orbit, 1.8 L'],[()=>s.restingPlayer(3),'at rest, 3 L'],[()=>s.restingPlayer(.9),'at rest, 0.9 L']])for(let trial=0;trial<8;trial++){
 const p=make();p.t=trial*.37;table.build(s.length(p.x),1e-7);const aim=o.lensAim(table,p,fleet.slice(0,24));if(!aim)continue;solutions++;
 assert.ok(aim.bounces===0&&Math.abs(aim.phi)>Math.PI&&Math.abs(aim.phi)<2*Math.PI&&aim.margin>0,`${label}: a lensed, unreflected path`);close(Math.hypot(...aim.direction),1,1e-9);
 const ray=s.createPhoton(p,[p.R,p.V,p.F].reduce((sum,axis,i)=>s.plus(sum,axis,aim.direction[i]),[0,0,0,0]));let struck=false;
 while(!struck&&!ray.captured&&!ray.bounces&&ray.t<aim.arrival+.5){const old=s.photonPosition(ray),t0=ray.t;s.advancePhoton(ray,.002);if(ray.bounces)break;struck=s.segmentHit(old,s.photonPosition(ray),s.shipAt(aim.ship,t0).x,s.shipAt(aim.ship,ray.t).x,hull(aim.ship))!==null}
 assert.ok(struck,`${label}, trial ${trial}: pulse reaches ${aim.ship.id}`);assert.ok(Math.abs(ray.phi)>Math.PI);close(ray.t,aim.arrival,.2);
}
assert.ok(solutions>=20,`${solutions} firing solutions`);

// Screen windows contain the image they were made for.
{
 table.build(1.8);const x=[0,0,1.8],n=[0,0,1],axes=o.transverseAxes(n);close(s.dot3(axes[0],axes[1]),0);close(s.dot3(axes[0],n),0);close(s.length(axes[1]),1);
 let windows=0;for(const image of o.findImages(table,{x,t:0},fleet,{limit:6})){if(!image.e)continue;const w=o.imageWindow(table,image,n,axes);if(!w)continue;windows++;assert.ok(w.rowLow<=image.row&&image.row<=w.rowHigh&&w.first<=image.k&&image.k<=w.last&&w.spread>0,'window covers its image')}
 assert.ok(windows>100);
}
console.log(`PASS: black-hole optics; ${rowSamples} table samples within ${worstRow.toExponential(1)} of the photon integrator; ${images} images (${direct} direct, ${lensed} lensed, ${reflected} reflected) within ${worstImage.toFixed(3)} L of their ships, ${grazing} grazing; frequency shifts from wavefront timing; ${solutions} lens-aim solutions hit their targets.`);
