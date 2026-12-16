import {MU,HORIZON,PHOTON_SPHERE,lapse,length,unit,dot3,plus,times,cross,inner,staticFrame} from './schwarzschild.js?v=38';
// Level 2 optics shared by the GPU renderer, ship labels, targeting and missions.
//
// Schwarzschild–AdS is static and spherically symmetric, so every past null ray
// leaving an observer at radius r is fixed by one number: the angle psi between
// the ray and the inward radial direction in the local static frame. With
// u = 1/r and the rescaled affine parameter eta of schwarzschild.js,
//   u'' = -b²u + 3 mu b²u²/2,  phi' = b,  t' = 1/G(u),  G(u) = 1 + u² - mu u³,
// and b = sin(psi)/sqrt(G(1/r)), u'(0) = cos(psi). One table of these planar
// rays, rebuilt only when the observer's radius changes, serves every pixel:
// a pixel rotates its row of the table into its own orbital plane.
export const G=u=>1+u*u-MU*u*u*u;
export const CRITICAL_IMPACT=1/Math.sqrt(G(1/PHOTON_SPHERE));
export const CAPTURE_U=1/(HORIZON*1.006);
// Rays with psi below this angle end on the horizon: the edge of the shadow.
export function criticalAngle(r){const a=Math.asin(Math.min(1,CRITICAL_IMPACT*Math.sqrt(G(1/r))));return r>=PHOTON_SPHERE?a:Math.PI-a}
export const MAX_BOUNCES=3,KEYS=2*MAX_BOUNCES,RING_WIDTH=.05;

export class RayTable{
 constructor({rows=256,steps=286,radii=[]}={}){
  this.rows=rows;this.steps=steps;this.samples=steps+1;this.width=steps+2;this.radii=radii.slice();
  // GPU copy: column 0 is a per-ray summary (first boundary angle, photon-ring
  // dwell, boundary flag, sample count); columns 1.. hold (u, phi, delay, bounces).
  this.data=new Float32Array(rows*this.width*4);
  const n=rows*this.samples;this.u=new Float64Array(n);this.phi=new Float64Array(n);this.delay=new Float64Array(n);this.bounce=new Uint8Array(n);
  this.count=new Int32Array(rows);this.psi=new Float64Array(rows);this.boundary=new Float64Array(rows);this.hasBoundary=new Uint8Array(rows);this.glow=new Float64Array(rows);this.segment=new Uint8Array(rows);
  const m=radii.length*KEYS*rows;this.crossPhi=new Float64Array(m);this.crossDelay=new Float64Array(m);this.crossK=new Float64Array(m);
  this.radius=NaN;this.version=0;
 }
 // The deflection diverges logarithmically at the critical ray psi_c and, for
 // rays that first travel outward and return from the boundary with the same
 // impact parameter, at its mirror pi - psi_c. Rows are clustered quadratically
 // toward both; no interpolation crosses either angle. The shader inverts this.
 layout(r){
  const rows=this.rows,critical=criticalAngle(r),mirror=Math.PI-critical,split=mirror-critical>.08;
  const inner=Math.max(24,Math.min(rows-(split?56:32),Math.round(rows*critical/Math.PI))),outer=split?Math.min(inner,rows-inner-24):0,middle=split?rows-inner-outer:rows-inner;
  this.critical=critical;this.mirror=split?mirror:critical;this.inner=inner;this.middle=split?middle:0;
  // mode 0 clusters toward the upper end, 1 toward both ends, 2 toward the lower end.
  this.segments=split?[{start:0,rows:inner,low:0,high:critical,mode:0},{start:inner,rows:middle,low:critical,high:mirror,mode:1},{start:inner+middle,rows:outer,low:mirror,high:Math.PI,mode:2}]
   :[{start:0,rows:inner,low:0,high:critical,mode:0},{start:inner,rows:middle,low:critical,high:Math.PI,mode:2}];
  this.segments.forEach((segment,index)=>{segment.end=segment.start+segment.rows-1;for(let j=0;j<segment.rows;j++){
   const fraction=segment.mode===0?1-((segment.rows-1-j+.5)/(segment.rows-.5))**2:segment.mode===1?(1-Math.cos(Math.PI*(j+.5)/segment.rows))/2:((j+.5)/(segment.rows-.5))**2;
   this.psi[segment.start+j]=segment.low+(segment.high-segment.low)*fraction;this.segment[segment.start+j]=index;
  }});
 }
 // Ray angle at a fractional row index, within the segment of its lower row.
 psiAtRow(x){
  const segment=this.segments[this.segment[Math.max(0,Math.min(this.rows-1,Math.floor(x)))]],j=Math.max(0,Math.min(segment.rows-1,x-segment.start));
  const fraction=segment.mode===0?1-((segment.rows-1-j+.5)/(segment.rows-.5))**2:segment.mode===1?(1-Math.cos(Math.PI*(j+.5)/segment.rows))/2:((j+.5)/(segment.rows-.5))**2;
  return segment.low+(segment.high-segment.low)*fraction;
 }
 // Fractional row index of an arbitrary ray angle, clamped inside its segment.
 rowCoordinate(psi){
  const segment=this.segments.find(s=>psi<s.high)??this.segments.at(-1),fraction=Math.max(0,Math.min(1,(psi-segment.low)/(segment.high-segment.low))),last=segment.rows-1;
  const local=segment.mode===0?last-Math.sqrt(1-fraction)*(segment.rows-.5)+.5:segment.mode===1?Math.acos(1-2*fraction)/Math.PI*segment.rows-.5:Math.sqrt(fraction)*(segment.rows-.5)-.5;
  return segment.start+Math.max(0,Math.min(last,local));
 }
 build(r,tolerance=1e-5){
  if(Math.abs(r-this.radius)<=tolerance*r)return false;
  const {rows,steps,samples,width,data,u:U,phi:PHI,delay:DELAY,bounce:BOUNCE}=this,uo=1/r,root=Math.sqrt(G(uo));
  this.radius=r;this.version++;this.layout(r);
  this.crossPhi.fill(NaN);this.crossDelay.fill(NaN);this.crossK.fill(NaN);
  const bands=this.radii.map(x=>1/x),B=bands.length,width2=RING_WIDTH*RING_WIDTH;
  for(let i=0;i<rows;i++){
   const psi=this.psi[i],b=Math.sin(psi)/root,b2=b*b,o=i*samples;
   let u=uo,p=Math.cos(psi),phi=0,delay=0,bounces=0,count=1,seen=false,first=0,glow=0,storing=true;
   U[o]=u;PHI[o]=0;DELAY[o]=0;BOUNCE[o]=0;
   // Near-critical rays wind past the stored budget; still find their sky point.
   for(let k=1;k<=5*steps;k++){
    if(u>CAPTURE_U)break;
    const cap=.05/(1+.25*MU*u*u+.4*b),near=u>.0171428?.35*u:.006,h=near<cap?near:cap;
    const a1=b2*(-u+1.5*MU*u*u),u2=u+.5*h*p,p2=p+.5*h*a1,a2=b2*(-u2+1.5*MU*u2*u2),u3=u+.5*h*p2,p3=p+.5*h*a2,a3=b2*(-u3+1.5*MU*u3*u3),u4=u+h*p3,p4=p+h*a3,a4=b2*(-u4+1.5*MU*u4*u4);
    let nu=u+h*(p+2*p2+2*p3+p4)/6,np=p+h*(a1+2*a2+2*a3+a4)/6;const nphi=phi+h*b;
    const g1=G(u),g2=G(u2),g3=G(u3),g4=G(u4);
    delay+=h*(1/(g1>5e-5?g1:5e-5)+2/(g2>5e-5?g2:5e-5)+2/(g3>5e-5?g3:5e-5)+1/(g4>5e-5?g4:5e-5))/6;
    // Dwell near the photon sphere, in radians of orbital angle; fainter for
    // light that has already reflected off the boundary.
    if(u2>1.2){const middle=1/u2-PHOTON_SPHERE;glow+=(bounces?bounces>1?.25:.5:1)*h*b*Math.exp(-middle*middle/width2)}
    if(nu<0){if(!seen){seen=true;first=phi+(nphi-phi)*u/(u-nu)}nu=-nu;np=-np;bounces++}
    u=nu;p=np;phi=nphi;
    if(storing){U[o+k]=u;PHI[o+k]=phi;DELAY[o+k]=delay;BOUNCE[o+k]=bounces;count=k+1;if(k===steps||bounces>=MAX_BOUNCES)storing=false}
    if(!storing&&seen)break;
   }
   this.count[i]=count;this.boundary[i]=first;this.hasBoundary[i]=seen?1:0;this.glow[i]=glow;
   const row=i*width*4;data[row]=first;data[row+1]=glow;data[row+2]=seen?1:0;data[row+3]=count;
   for(let k=0;k<samples;k++){const at=row+4*(k+1);if(k<count){data[at]=U[o+k];data[at+1]=PHI[o+k];data[at+2]=DELAY[o+k];data[at+3]=BOUNCE[o+k]}else{data[at]=-1;data[at+1]=0;data[at+2]=0;data[at+3]=0}}
   // Where this ray crosses each traffic orbit radius, keyed by boundary
   // encounters so far and by direction (0 inward, 1 outward).
   for(let k=0;k+1<count;k++){
    const ua=U[o+k],ub=U[o+k+1];if(ua===ub||BOUNCE[o+k]!==BOUNCE[o+k+1])continue;
    const lo=ua<ub?ua:ub,hi=ua<ub?ub:ua;
    for(let j=0;j<B;j++){const target=bands[j];if(target<lo||target>hi)continue;
     const at=(j*KEYS+BOUNCE[o+k]*2+(ub>ua?0:1))*rows+i;if(this.crossK[at]===this.crossK[at])continue;
     const f=(target-ua)/(ub-ua);this.crossK[at]=k+f;this.crossPhi[at]=PHI[o+k]+(PHI[o+k+1]-PHI[o+k])*f;this.crossDelay[at]=DELAY[o+k]+(DELAY[o+k+1]-DELAY[o+k])*f;
    }
   }
  }
  return true;
 }
 // Position of sample k of row i, rotated into the plane spanned by n and e.
 point(i,k,n,e,out){const at=i*this.samples+k,u=this.u[at],c=Math.cos(this.phi[at])/u,s=Math.sin(this.phi[at])/u;out[0]=n[0]*c+e[0]*s;out[1]=n[1]*c+e[1]*s;out[2]=n[2]*c+e[2]*s;return out}
}

const HULL_BOUNDS=[.065,.115,.13,.145];
export const hullBound=ship=>HULL_BOUNDS[ship.kind]*ship.size;
// Fixed transverse axes for the azimuth chi of a ray's orbital plane about n.
export function transverseAxes(n){const a=unit(cross(n,Math.abs(n[1])<.9?[0,1,0]:[1,0,0]));return [a,cross(n,a)]}

// Every image of every circular-orbit ship: roots, over the ray family, of
// "this ray meets the ship's orbit radius where the ship was at that moment".
// Crossing data is interpolated cubically between rows and each root bisected.
const cubic=(a,b,c,d,f)=>.5*(2*b+(c-a)*f+(2*a-5*b+4*c-d)*f*f+(3*b-a-3*c+d)*f*f*f);
// With future=true the same roots are firing solutions: a pulse leaving now
// along that ray meets the ship where it will be, since the metric is static.
export function findImages(table,observer,ships,{limit=4,future=false}={}){
 const {rows,segment}=table,n=unit(observer.x),images=[],gIn=new Float64Array(rows),gOut=new Float64Array(rows);
 for(const ship of ships){
  const band=table.radii.indexOf(ship.r);if(band<0)continue;
  const nA=dot3(n,ship.A),nB=dot3(n,ship.B),base=ship.phase+ship.omega*observer.t,rate=future?-ship.omega:ship.omega,found=[];
  const mismatch=(angle,delay)=>{const theta=base-rate*delay;return Math.cos(angle)-nA*Math.cos(theta)-nB*Math.sin(theta)};
  const evaluate=(key,target)=>{const o=(band*KEYS+key)*rows;let any=false;for(let i=0;i<rows;i++){const angle=table.crossPhi[o+i];if(angle!==angle){target[i]=NaN;continue}target[i]=mismatch(angle,table.crossDelay[o+i]);any=true}return any};
  // Root between rows i and i+1 of one crossing branch.
  const between=(key,i,gLow)=>{
   const o=(band*KEYS+key)*rows,value=(v,f)=>{const b=v[o+i],c=v[o+i+1],before=i>0&&segment[i-1]===segment[i]?v[o+i-1]:NaN,after=i+2<rows&&segment[i+2]===segment[i]?v[o+i+2]:NaN;return cubic(before===before?before:2*b-c,b,c,after===after?after:2*c-b,f)};
   let low=0,high=1;for(let j=0;j<26;j++){const f=(low+high)/2,g=mismatch(value(table.crossPhi,f),value(table.crossDelay,f));if((g<0)===(gLow<0))low=f;else high=f}
   const f=(low+high)/2;found.push({ship,key,bounces:key>>1,row:i+f,psi:table.psiAtRow(i+f),phi:value(table.crossPhi,f),delay:value(table.crossDelay,f),k:value(table.crossK,f)});
  };
  // Where the inward and outward crossings merge (a ray tangent to the orbit
  // radius) both vary as the square root of the distance to that last ray.
  const fold=(level,i,direction)=>{
   const oIn=(band*KEYS+2*level)*rows+i,oOut=oIn+rows,j=i-direction,paired=j>=0&&j<rows&&segment[j]===segment[i]&&table.crossK[oIn-direction]===table.crossK[oIn-direction]&&table.crossK[oOut-direction]===table.crossK[oOut-direction];
   const half=v=>(v[oOut]-v[oIn])/2,mean=v=>(v[oOut]+v[oIn])/2,spread=half(table.crossK),earlier=paired?(table.crossK[oOut-direction]-table.crossK[oIn-direction])/2:NaN;
   // Rows beyond row i until the branches meet, from the squared half-separation.
   const reach=paired&&earlier*earlier>spread*spread*1.0001?Math.min(1,spread*spread/(earlier*earlier-spread*spread)):1;
   const slope=v=>paired?mean(v)-(v[oOut-direction]+v[oIn-direction])/2:0;
   const at=(v,f,sign)=>mean(v)+slope(v)*f*reach+sign*half(v)*Math.sqrt(Math.max(0,1-f));
   const start=mismatch(table.crossPhi[oIn],table.crossDelay[oIn]),tip=mismatch(at(table.crossPhi,1,0),at(table.crossDelay,1,0)),sign=(tip<0)!==(start<0)?-1:1,gLow=sign<0?start:mismatch(table.crossPhi[oOut],table.crossDelay[oOut]);
   if((tip<0)===(gLow<0))return;
   let low=0,high=1;for(let m=0;m<26;m++){const f=(low+high)/2,g=mismatch(at(table.crossPhi,f,sign),at(table.crossDelay,f,sign));if((g<0)===(gLow<0))low=f;else high=f}
   const f=(low+high)/2,row=Math.max(0,Math.min(rows-1,i+direction*f*reach)),key=2*level+(sign<0?0:1);
   found.push({ship,key,bounces:level,row,psi:table.psi[i]+(table.psiAtRow(Math.max(0,Math.min(rows-1,i+direction)))-table.psi[i])*f*reach,phi:at(table.crossPhi,f,sign),delay:at(table.crossDelay,f,sign),k:at(table.crossK,f,sign)});
  };
  for(let level=0;level<MAX_BOUNCES;level++){
   const hasIn=evaluate(2*level,gIn),hasOut=evaluate(2*level+1,gOut);if(!hasIn&&!hasOut)continue;
   for(const [key,g] of [[2*level,gIn],[2*level+1,gOut]])for(let i=0;i+1<rows;i++){
    if(segment[i]!==segment[i+1])continue;const a=g[i],z=g[i+1];
    if(a===a&&z===z&&(a<0)!==(z<0))between(key,i,a);
   }
   if(hasIn&&hasOut)for(let i=0;i<rows;i++){
    const a=gIn[i],z=gOut[i];if(a!==a||z!==z||(a<0)===(z<0))continue;
    const missingBefore=i>0&&segment[i-1]===segment[i]&&gIn[i-1]!==gIn[i-1],missingAfter=i+1<rows&&segment[i+1]===segment[i]&&gIn[i+1]!==gIn[i+1];
    if(missingAfter)fold(level,i,1);else if(missingBefore)fold(level,i,-1);
   }
   // Near a caustic the ray family only grazes the ship's centre: the mismatch
   // dips toward zero without crossing it, yet the hull is in view, magnified.
   // Keep those closest rays as images wherever they pass within the hull.
   for(const [key,g] of [[2*level,gIn],[2*level+1,gOut]]){const o=(band*KEYS+key)*rows;for(let i=0;i<rows;i++){
    const v=g[i];if(v!==v)continue;
    const a=i>0&&segment[i-1]===segment[i]?g[i-1]:NaN,z=i+1<rows&&segment[i+1]===segment[i]?g[i+1]:NaN,size=Math.abs(v);
    if((a===a&&((a<0)!==(v<0)||Math.abs(a)<size))||(z===z&&((z<0)!==(v<0)||Math.abs(z)<=size)))continue;
    if(ship.r*size/Math.max(Math.abs(Math.sin(table.crossPhi[o+i])),Math.sqrt(size))<1.6*hullBound(ship))found.push({ship,key,bounces:level,row:i,psi:table.psi[i],phi:table.crossPhi[o+i],delay:table.crossDelay[o+i],k:table.crossK[o+i],grazing:true});
   }}
  }
  found.sort((a,b)=>a.delay-b.delay);
  for(const image of found.slice(0,limit)){
   const theta=base-rate*image.delay,c=Math.cos(theta),s=Math.sin(theta),direction=plus(times(ship.A,c),ship.B,s),sine=Math.sin(image.phi);
   image.x=times(direction,ship.r);image.tangent=plus(times(ship.B,c),ship.A,-s);image.emitted=observer.t-(future?-image.delay:image.delay);
   // The plane of the ray: through n and the ship, on the side the ray swept.
   const across=plus(direction,n,-dot3(direction,n));image.e=Math.abs(sine)>1e-4&&length(across)>1e-6?times(unit(across),sine<0?-1:1):null;
   image.lensed=Math.abs(image.phi)>Math.PI;image.direct=image.bounces===0&&!image.lensed;
   images.push(image);
  }
 }
 return images;
}

// Screen position and frequency ratio of a ray leaving the observer at angle
// psi from the inward radial direction, in the plane containing e.
export function describeRay(observer,psi,e,aspect){
 const x=observer.x,n=unit(x),p=Math.cos(psi),s=Math.sin(psi),local=e?plus(times(n,-p),e,s):times(n,-p),{T,E}=staticFrame(x);
 const K=E.reduce((sum,v,i)=>plus(sum,v,local[i]),times(T,-1)),depth=inner(x,K,observer.F),frequency=inner(x,K,observer.U);
 return {K,depth,frequency,energy:Math.sqrt(lapse(length(x)))/frequency,visible:depth>1e-6*frequency,
  sx:depth>0?inner(x,K,observer.R)/depth/(1.4*aspect):NaN,sy:depth>0?inner(x,K,observer.V)/depth/1.4:NaN};
}
// Observed/emitted frequency for a circular-orbit emitter met by that ray.
export function imageShift(observer,image,ray){
 if(!image.e)return NaN;
 const n=unit(observer.x),ship=image.ship,wave=plus(times(image.e,Math.cos(image.phi)),n,-Math.sin(image.phi)),impact=Math.sin(image.psi)/Math.sqrt(G(1/length(observer.x)));
 return 1/Math.max(1e-4,ray.energy*ship.ut*(1+impact*ship.omega*dot3(wave,image.tangent)));
}

// The range of table rows, plane azimuths and ray samples whose rays can touch
// a ship's bounding sphere near one image. Each ray segment is measured against
// the ship's own retarded positions, exactly as the shader's sphere test does,
// so the stretched image of an approaching hull is covered.
const relA=[0,0,0],relB=[0,0,0];
export function imageWindow(table,image,n,axes,{margin=1.3,reach=96}={}){
 const {ship}=image,bound=margin*hullBound(ship)+.004,squash=1-1/Math.sqrt(lapse(ship.r)),now=image.emitted+image.delay,samples=table.samples;
 if(!image.e)return {rowLow:0,rowHigh:table.rows-1,chi:0,spread:Math.PI,first:0,last:Math.min(table.steps,reach),angle:Infinity};
 const e=image.e,part=table.segments[table.segment[Math.max(0,Math.min(table.rows-1,Math.floor(image.row)))]],low=part.start,high=part.end;
 let first=Infinity,last=-Infinity,lever=Infinity;
 // Sample k of row i relative to the ship then, radial part in proper length.
 const relative=(i,k,out)=>{
  const at=i*samples+k,u=table.u[at],theta=ship.phase+ship.omega*(now-table.delay[at]),c=Math.cos(theta),s=Math.sin(theta),pc=Math.cos(table.phi[at])/u,ps=Math.sin(table.phi[at])/u;
  const rx=ship.A[0]*c+ship.B[0]*s,ry=ship.A[1]*c+ship.B[1]*s,rz=ship.A[2]*c+ship.B[2]*s;
  const dx=n[0]*pc+e[0]*ps-ship.r*rx,dy=n[1]*pc+e[1]*ps-ship.r*ry,dz=n[2]*pc+e[2]*ps-ship.r*rz,radial=squash*(dx*rx+dy*ry+dz*rz);
  out[0]=dx-radial*rx;out[1]=dy-radial*ry;out[2]=dz-radial*rz;return out;
 };
 // Closest approach of segment k..k+1 to the ship, given both ends' offsets.
 const approach=(i,k,near,far)=>{
  const o=i*samples;if(table.u[o+k]<1e-9||table.u[o+k+1]<1e-9||table.bounce[o+k]!==table.bounce[o+k+1])return NaN;
  const dx=far[0]-near[0],dy=far[1]-near[1],dz=far[2]-near[2],dd=dx*dx+dy*dy+dz*dz,f=dd>1e-24?Math.max(0,Math.min(1,-(near[0]*dx+near[1]*dy+near[2]*dz)/dd)):0,d=Math.hypot(near[0]+f*dx,near[1]+f*dy,near[2]+f*dz);
  if(d<bound){if(k<first)first=k;if(k+1>last)last=k+1;for(const m of [k,k+1]){const arm=Math.abs(Math.sin(table.phi[o+m]))/table.u[o+m];if(arm<lever)lever=arm}}
  return d;
 };
 // Walk row i outward from one sample until the ray is clearly leaving the
 // hull. Returns the span of segments that touch it, or null.
 const walk=(i,centre)=>{
  const segments=table.count[i]-1;let low=Infinity,high=-Infinity;
  for(const direction of [1,-1]){
   let previous=Infinity,near=relA,far=relB,k=direction>0?centre:centre-1;if(k<0||k>=segments)continue;
   relative(i,direction>0?k:k+1,near);
   for(let j=0;j<reach&&k>=0&&k<segments;j++,k+=direction){
    relative(i,direction>0?k+1:k,far);const d=approach(i,k,near,far);
    if(d<bound){if(k<low)low=k;if(k>high)high=k}else if(d>previous&&d>3*bound)break;
    if(d===d)previous=d;const swap=near;near=far;far=swap;
   }
  }
  return low<=high?[low,high]:null;
 };
 // A neighbouring row touches the hull over nearly the same segments: test
 // those, and extend only while the ends still touch.
 const sweep=(i,from,to)=>{
  const segments=table.count[i]-1;let low=Infinity,high=-Infinity,near=relA,far=relB,k=Math.max(0,from-2);const end=Math.min(segments-1,to+2);if(k>end)return null;
  relative(i,k,near);
  for(;k<segments&&(k<=end||high===k-1)&&k<from+2*reach;k++){relative(i,k+1,far);if(approach(i,k,near,far)<bound){if(k<low)low=k;high=k}const swap=near;near=far;far=swap}
  if(low===Math.max(0,from-2)&&low>0){k=low-1;relative(i,k+1,far);for(;k>=0&&k>from-2*reach;k--){relative(i,k,near);if(!(approach(i,k,near,far)<bound))break;low=k;const swap=near;near=far;far=swap}}
  return low<=high?[low,high]:null;
 };
 // A row that passes beside the hull still bounds the rays between it and a
 // row that touches: those meet the hull somewhere between the two rows'
 // closest approaches, so the passing row's closest segment joins the span.
 const beside=(i,from,to)=>{
  const segments=table.count[i]-1,start=Math.max(0,Math.min(segments-1,from-2)),end=Math.min(segments-1,to+2);let best=Infinity,at=-1;
  const distance=k=>approach(i,k,relative(i,k,relA),relative(i,k+1,relB));
  for(let k=start;k<=end;k++){const d=distance(k);if(d<best){best=d;at=k}}
  if(at<0)return;
  for(const direction of [-1,1]){if(at!==(direction<0?start:end))continue;for(let k=at+direction,j=0;k>=0&&k<segments&&j<reach;k+=direction,j++){const d=distance(k);if(!(d<best))break;best=d;at=k}}
  if(at<first)first=at;if(at+1>last)last=at+1;
 };
 const below=Math.max(low,Math.min(high,Math.floor(image.row))),above=Math.min(high,below+1),clampK=(i,k)=>Math.max(0,Math.min(table.count[i]-2,k));
 let rowLow=below,rowHigh=above;const origin=walk(below,clampK(below,Math.floor(image.k)))??[Math.floor(image.k),Math.floor(image.k)];
 // Keep going past one row that misses: a grazing image touches the hull
 // beside, not on, its nominal ray.
 let span=origin,misses=0;for(let i=below-1;i>=low;i--){rowLow=i;const next=sweep(i,span[0],span[1]);if(next){span=next;misses=0}else{beside(i,span[0],span[1]);if(++misses>(image.grazing?3:1))break}}
 span=origin;misses=0;for(let i=above;i<=high;i++){rowHigh=i;const next=sweep(i,span[0],span[1]);if(next){span=next;misses=0}else{beside(i,span[0],span[1]);if(++misses>(image.grazing?3:1))break}}
 // The image's own ray crosses the hull at sample image.k, between two rows.
 first=Math.min(first,Math.max(0,Math.floor(image.k)));last=Math.max(last,Math.floor(image.k)+1);
 if(lever===Infinity)lever=Math.abs(Math.sin(image.phi))*ship.r;
 // How far the ray's point near the ship moves per radian of ray angle: the
 // inverse of the image's magnification along psi.
 const here=clampK(below,Math.round(image.k)),there=clampK(above,Math.round(image.k)),pa=table.point(below,here,n,e,relA),pb=table.point(above,there,n,e,relB),swing=above>below?Math.hypot(pb[0]-pa[0],pb[1]-pa[1],pb[2]-pa[2])/Math.max(1e-12,table.psi[above]-table.psi[below]):Infinity;
 const chi=Math.atan2(dot3(e,axes[1]),dot3(e,axes[0])),ratio=bound/(2*Math.max(1e-9,lever));
 // angle: the hull's largest apparent extent on the observer's sky, in radians.
 return {rowLow,rowHigh,chi,spread:ratio>=1?Math.PI:Math.min(Math.PI,2.3*Math.asin(ratio)+.01),first:Math.max(0,first),last:Math.min(table.steps,last,first+2*reach),angle:2*hullBound(ship)*Math.max(1/Math.max(1e-9,swing),Math.sin(image.psi)/Math.max(1e-9,lever))};
}

// Unit direction, in the observer's own frame (R, V, F), along which a ray at
// angle psi in the plane of e leaves (future) or arrives from (past).
export function frameDirection(observer,psi,e,future=false){
 const x=observer.x,n=unit(x),local=e?plus(times(n,-Math.cos(psi)),e,Math.sin(psi)):times(n,-Math.cos(psi)),{T,E}=staticFrame(x);
 const K=E.reduce((sum,v,i)=>plus(sum,v,local[i]),times(T,future?1:-1)),frequency=Math.abs(inner(x,K,observer.U));
 return [observer.R,observer.V,observer.F].map(axis=>inner(x,K,axis)/frequency);
}
// The least sensitive way to bend a pulse more than half a turn around the
// hole onto one of these ships, without a boundary reflection.
export function lensAim(table,observer,ships){
 let best=null;
 for(const image of findImages(table,observer,ships,{limit:8,future:true})){
  if(image.bounces||!image.e||!image.lensed||Math.abs(image.phi)>=2*Math.PI)continue;
  const margin=Math.abs(image.psi-table.critical);if(!best||margin>best.margin)best={...image,margin};
 }
 return best&&{...best,direction:frameDirection(observer,best.psi,best.e,true),arrival:observer.t+best.delay};
}
