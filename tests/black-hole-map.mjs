import assert from 'node:assert/strict';
import * as map from '../dist/black-hole-map.js';
import * as s from '../dist/schwarzschild.js?v=38';
import {mapCoordinates,compactRadius} from '../dist/map.js';
const close=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const ball=x=>s.times(x,1/(Math.hypot(1,...x)+1));

// Level 2 plots positions on level 1's scale: the same compact radius, the
// same two projections, the same pixels.
for(const x of [[.3,-.2,.7],[0,0,1.8],[-4,9,2],[0,0,1e9]]){
 close(map.compactRadius(s.length(x)),compactRadius(s.length(x)),1e-12);
 for(const [panel,axes] of map.MAP_AXES.entries()){
  const level1=mapCoordinates([0,0,...x],axes).point,point=map.mapPoint(x,axes),pixel=map.mapPixel(x,panel);
  close(point[0],level1[0],1e-12);close(point[1],level1[1],1e-12);close(pixel[0],map.MAP_CENTRES[panel]+level1[0]*map.MAP_RADIUS,1e-9);close(pixel[1],map.MAP_MIDDLE-level1[1]*map.MAP_RADIUS,1e-9);
 }
}
close(Math.hypot(...map.mapPoint([0,0,1e9],[0,2])),1,1e-8);
// q=tan(θ/2) with r=tan θ, so r=2q/(1-q²): the hole's two circles sit at the right radii.
for(const r of [s.HORIZON,s.PHOTON_SPHERE,1,3,10]){const q=map.compactRadius(r);close(2*q/(1-q*q),r,1e-12)}assert.ok(map.compactRadius(s.HORIZON)<map.compactRadius(s.PHOTON_SPHERE)&&map.compactRadius(s.PHOTON_SPHERE)<map.compactRadius(1));
{const gauge=map.mapRadiusGauge([1.2,0,1.6]);close(gauge.radius,2);close(gauge.compact,2/(Math.sqrt(5)+1));assert.deepEqual(gauge.ticks.map(t=>t.radius),[0,1,3,10]);close(gauge.ticks[1].compact,Math.SQRT2-1)}

// Schwarzschild time t=v-r*, by quadrature of dr*/dr=1/f rather than the
// component formula the map uses.
const tortoise=(from,to)=>{const n=400,h=(to-from)/n;let sum=0;for(let i=0;i<n;i++)sum+=(1/s.lapse(from+i*h)+4/s.lapse(from+(i+.5)*h)+1/s.lapse(from+(i+1)*h))*h/6;return sum};
function players(){
 const list=[s.initialPlayer(),s.restingPlayer(1.8)];
 for(const [x,velocity,turn] of [[[.8,.3,1.1],[.4,.15,-.12],[.4,-.2,.3]],[[-.5,.35,.2],[-.1,.6,.55],[1.1,.4,-.7]],[[2.5,-3,1],[.2,.1,.93],[-.6,.9,.2]]]){const m=s.movingFrame(x,velocity),p={x,v:.3,t:.7,tau:0,U:m.U,R:m.E[0],V:m.E[1],F:m.E[2]};s.rotate(p,...turn);list.push(p)}
 return list;
}
for(const p of players()){
 const vectors=s.mapVectors(p),beta=s.telemetry(p).beta;
 // Cyan arrow: the direction the marker actually moves along the coasting
 // path, with a length equal to the Global velocity gauge.
 close(s.length(vectors.velocity),beta,1e-12);
 if(beta>1e-6){
  const h=1e-5,ahead=structuredClone(p);s.advance(ahead,h);const moved=s.plus(ball(ahead.x),ball(p.x),-1),second=structuredClone(ahead);s.advance(second,h);
  // Central difference about the midpoint removes the first-order curvature.
  const direction=s.unit(s.plus(ball(second.x),ball(p.x),-1)),mid=s.mapVectors(ahead).velocity;
  for(let i=0;i<3;i++)close(direction[i],s.unit(mid)[i],2e-7);assert.ok(s.dot3(moved,vectors.velocity)>0);
 }
 // Pink arrow: two points a hair along the hull axis, each slid along the
 // rocket's worldline until it sits on the marker's Schwarzschild-time slice.
 const r=s.length(p.x),epsilon=1e-5,onSlice=sign=>{
  const event=q=>({v:p.v+sign*epsilon*p.F[0]+q*p.U[0],x:s.plus(s.plus(p.x,p.F.slice(1),sign*epsilon),p.U.slice(1),q)}),lag=q=>{const e=event(q);return e.v-p.v-tortoise(r,s.length(e.x))};
  let a=-10*epsilon,b=10*epsilon;assert.ok(lag(a)*lag(b)<0);for(let i=0;i<60;i++){const m=(a+b)/2;if(lag(a)*lag(m)<=0)b=m;else a=m}
  return ball(event((a+b)/2).x);
 },nose=s.unit(s.plus(onSlice(1),onSlice(-1),-1));
 for(let i=0;i<3;i++)close(nose[i],vectors.nose[i],2e-6);close(s.length(vectors.nose),1,1e-12);
}
// At rest the cyan arrow vanishes and the nose arrow still shows attitude.
{const p=s.restingPlayer(1.8),v=s.mapVectors(p);close(s.length(v.velocity),0,1e-12);for(let i=0;i<3;i++)close(v.nose[i],[0,0,-1][i],1e-12)}
console.log('PASS: black-hole map; level 1 projection and scale, radius gauge, velocity arrow along the coasting path at gauge speed, nose arrow on the Schwarzschild-time slice.');
