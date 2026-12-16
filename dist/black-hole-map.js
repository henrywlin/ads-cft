import {HORIZON,PHOTON_SPHERE,length,mapVectors,shipAt,photonPosition} from './schwarzschild.js?v=38';
// Level 2's orbital map, drawn with level 1's layout, strokes and legends.
// Positions are simultaneous on a constant Schwarzschild-time slice; the radial
// compactification q = r/(sqrt(1+r²)+1) is the same display scale as level 1.
export const MAP_WIDTH=560,MAP_HEIGHT=360,MAP_RADIUS=118,MAP_CENTRES=[140,420],MAP_MIDDLE=173,MAP_AXES=[[0,2],[1,2]];
export const MAP_VELOCITY_SCALE=48,MAP_NOSE_LENGTH=26,MAP_PULSE_TAIL=.5,TAU=2*Math.PI;
export const compactRadius=r=>r/(Math.hypot(1,r)+1);
// Compactified position of x in one projection, in units of the boundary radius.
export function mapPoint(x,axes){const factor=1/(Math.hypot(1,...x)+1);return [x[axes[0]]*factor,x[axes[1]]*factor]}
export const mapPixel=(x,panel)=>{const q=mapPoint(x,MAP_AXES[panel]);return [MAP_CENTRES[panel]+q[0]*MAP_RADIUS,MAP_MIDDLE-q[1]*MAP_RADIUS]};
export function mapRadiusGauge(x){const radius=length(x);return {radius,compact:compactRadius(radius),ticks:[0,1,3,10].map(r=>({radius:r,compact:compactRadius(r)}))}}
// Fit the 560×360 drawing into a canvas of any shape with one uniform scale, so
// circles stay circles. Returns the context, already transformed.
export function fitMap(canvas,dpr=Math.min(window.devicePixelRatio||1,2)){
 const box=canvas.getBoundingClientRect(),width=Math.max(1,Math.round(box.width*dpr)),height=Math.max(1,Math.round(box.height*dpr));
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 const c=canvas.getContext('2d'),scale=Math.min(width/MAP_WIDTH,height/MAP_HEIGHT);
 c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,width,height);c.setTransform(scale,0,0,scale,(width-MAP_WIDTH*scale)/2,(height-MAP_HEIGHT*scale)/2);return c;
}
// Circular orbits are fixed curves; cache one path per ship and projection.
const orbitPaths=new WeakMap();
function orbitPath(ship,panel){
 let paths=orbitPaths.get(ship);if(!paths){paths=[];orbitPaths.set(ship,paths)}
 if(!paths[panel]){const path=new Path2D();for(let j=0;j<=90;j++){const [x,y]=mapPixel(shipAt(ship,j/90*TAU/ship.omega).x,panel);if(j)path.lineTo(x,y);else path.moveTo(x,y)}paths[panel]=path}
 return paths[panel];
}
function drawMapArrow(c,x,y,dx,dy,color){
 const size=Math.hypot(dx,dy);if(size<=1e-5)return;
 const ux=dx/size,uy=dy/size,head=Math.min(5,size/3),gap=Math.min(5,size*.2);
 c.save();c.lineJoin='round';c.lineCap='round';
 const stroke=()=>{c.strokeStyle='#061323';c.lineWidth=4;c.stroke();c.strokeStyle=color;c.lineWidth=2;c.stroke()};
 c.setLineDash(color==='#f08bff'?[4,6]:[]);c.beginPath();c.moveTo(x+ux*gap,y+uy*gap);c.lineTo(x+dx,y+dy);stroke();
 c.setLineDash([]);c.beginPath();c.moveTo(x+dx-head*(ux+uy*.65),y+dy-head*(uy-ux*.65));c.lineTo(x+dx,y+dy);c.lineTo(x+dx-head*(ux-uy*.65),y+dy-head*(uy+ux*.65));stroke();c.restore();
}
export function drawBlackHoleMap(c,{player,fleet,beams=[],target=null},translucent=false){
 c.clearRect(0,0,MAP_WIDTH,MAP_HEIGHT);
 if(translucent){c.fillStyle='#06132399';c.fillRect(0,0,MAP_WIDTH,MAP_HEIGHT)}
 const {velocity,nose}=mapVectors(player),speed=Math.hypot(...velocity),horizon=compactRadius(HORIZON)*MAP_RADIUS,sphere=compactRadius(PHOTON_SPHERE)*MAP_RADIUS;
 for(const panel of [0,1]){
  const cx=MAP_CENTRES[panel],cy=MAP_MIDDLE,radius=MAP_RADIUS,axes=MAP_AXES[panel];
  c.lineWidth=1;c.setLineDash([]);c.font=`${translucent?13:9}px "Arcade",monospace`;c.textAlign='center';c.fillStyle='#a7c9df';c.fillText(panel?'Y/Z PROJECTED':'X/Z PROJECTED',cx,25);
  for(const r of [1,3,10,Infinity]){const a=r===Infinity?1:compactRadius(r);c.beginPath();c.arc(cx,cy,a*radius,0,TAU);c.strokeStyle=r===Infinity?'#58778c':translucent?'#4c6d87':'#2c4156';c.stroke();c.fillStyle='#829ab0';c.fillText(r===Infinity?'∞':`${r}L`,cx+13,cy-a*radius+11)}
  c.strokeStyle='#273749';c.setLineDash([3,6]);c.beginPath();c.moveTo(cx-radius,cy);c.lineTo(cx+radius,cy);c.moveTo(cx,cy-radius);c.lineTo(cx,cy+radius);c.stroke();c.setLineDash([]);c.textAlign='left';
  c.save();c.font='7px "Arcade",monospace';c.fillStyle='#a7c9df';c.textAlign='center';c.fillText('+Z',cx-18,cy-radius-9);c.fillText(panel?'+Y':'+X',cx+radius-12,cy+14);c.restore();
  // The hole: an opaque horizon inside the dashed photon sphere.
  c.fillStyle='#01030a';c.beginPath();c.arc(cx,cy,horizon,0,TAU);c.fill();c.strokeStyle='#f59448';c.lineWidth=1.5;c.stroke();c.lineWidth=1;
  c.strokeStyle='#d99a6c';c.setLineDash([3,3]);c.beginPath();c.arc(cx,cy,sphere,0,TAU);c.stroke();c.setLineDash([]);
  fleet.forEach((ship,i)=>{
   if(Number.isFinite(ship.deathTime))return;const outer=ship.r>=10;
   if(i%7===0||outer){c.strokeStyle=outer?'#e9bc7965':translucent?'#6d90be80':'#45659450';c.stroke(orbitPath(ship,panel))}
   const [x,y]=mapPixel(shipAt(ship,player.t).x,panel);c.fillStyle=outer?'#e9bc79':translucent?'#9dbff5':'#80a6e090';c.fillRect(x-2,y-2,4,4);
  });
  if(target&&!Number.isFinite(target.deathTime)){const [x,y]=mapPixel(shipAt(target,player.t).x,panel);c.strokeStyle='#ffd287';c.lineWidth=2;c.beginPath();c.arc(x,y,7,0,TAU);c.stroke();c.lineWidth=1}
  // Every pulse still in flight, as in level 1: a dot where its light is now
  // and the path behind it. Your own pulses and the newest eight keep the
  // longer tail; older traffic pulses keep a short one.
  beams.forEach((ray,index)=>{
   const traffic=ray.owner==='traffic',color=traffic?'#50ffa5':'#ff6674',since=ray.t-(!traffic||index>=beams.length-8?Math.PI:MAP_PULSE_TAIL),head=mapPixel(photonPosition(ray),panel);let pen=false;c.beginPath();
   for(const sample of ray.path??[]){if(sample.t<since)continue;const [x,y]=mapPixel(sample.x,panel);if(pen)c.lineTo(x,y);else c.moveTo(x,y);pen=true}
   if(pen){c.lineTo(head[0],head[1]);c.strokeStyle=color+'99';c.lineWidth=1.5;c.stroke();c.lineWidth=1}
   c.fillStyle=color;c.fillRect(head[0]-1.5,head[1]-1.5,3,3);
  });
  c.save();c.fillStyle='#f0b27a';c.font='7px "Arcade",monospace';c.textAlign='center';c.fillText('HORIZON',cx,cy+sphere+13);c.restore();
  const [x,y]=mapPixel(player.x,panel);
  // Both panels project the same 3D vectors. Velocity length is linear in
  // beta; the fixed-length nose arrow describes attitude, even at rest.
  if(speed>1e-8)drawMapArrow(c,x,y,MAP_VELOCITY_SCALE*velocity[axes[0]],-MAP_VELOCITY_SCALE*velocity[axes[1]],'#bdffff');
  drawMapArrow(c,x,y,MAP_NOSE_LENGTH*nose[axes[0]],-MAP_NOSE_LENGTH*nose[axes[1]],'#f08bff');
  c.beginPath();c.arc(x,y,9,0,TAU);c.strokeStyle='#63e5e660';c.stroke();c.beginPath();c.arc(x,y,4,0,TAU);c.fillStyle='#63e5e6';c.fill();
 }
 drawMapRadiusGauge(c,player,translucent);
 c.font=`${translucent?10:8}px "Arcade",monospace`;c.textAlign='center';
 c.fillStyle='#bdffff';c.fillText('CYAN: VELOCITY',95,354);c.fillStyle='#f08bff';c.fillText('PINK: NOSE',250,354);c.fillStyle='#f0b27a';c.fillText('DASHED: PHOTON SPHERE',432,354);c.textAlign='left';
}
function drawMapRadiusGauge(c,player,translucent){
 const {radius,compact,ticks}=mapRadiusGauge(player.x),left=44,right=516,y=308,at=q=>left+(right-left)*q,x=at(compact);
 c.save();c.setLineDash([]);c.lineWidth=1;c.textAlign='center';c.font='7px "Arcade",monospace';
 c.strokeStyle='#58778c';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();
 for(const tick of [...ticks,{radius:Infinity,compact:1}]){
  const tx=at(tick.compact);c.beginPath();c.moveTo(tx,y-3);c.lineTo(tx,y+3);c.stroke();
  c.fillStyle='#a7c9df';c.fillText(tick.radius===Infinity?'∞':`${tick.radius}L`,tx,y-7);
 }
 c.strokeStyle='#63e5e6';c.lineWidth=2;c.beginPath();c.moveTo(left,y);c.lineTo(x,y);c.stroke();
 // Nothing returns from inside the horizon: mark that stretch of the scale.
 c.strokeStyle='#f59448';c.lineWidth=3;c.beginPath();c.moveTo(left,y);c.lineTo(at(compactRadius(HORIZON)),y);c.stroke();
 c.fillStyle='#bdffff';c.beginPath();c.moveTo(x,y+2);c.lineTo(x-4,y+8);c.lineTo(x+4,y+8);c.closePath();c.fill();
 c.font=`${translucent?12:9}px "Arcade",monospace`;c.fillText(`3D RADIUS: ${radius.toFixed(3)} L`,280,333);c.restore();
}
