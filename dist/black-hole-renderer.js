import {MU,length,unit,plus,times,dot3,staticFrame,inner} from './schwarzschild.js?v=38';
import {RayTable,findImages,describeRay,imageShift,imageWindow,transverseAxes,hullBound} from './black-hole-optics.js?v=38';
import {hullAtlas} from './hull-atlas.js?v=32';
import {hullRootsGLSL,hullPaintGLSL,shiftGLSL,displayGLSL,createStarField} from './flight-visuals.js?v=37';
import {ResolutionController} from './resolution.js?v=32';
const MAX_IMAGES=128;
const vertex=`#version 300 es
in vec2 position;out vec2 uv;void main(){uv=position;gl_Position=vec4(position,0,1);}`;
// Each pixel finds its ray in the shared planar ray table (black-hole-optics.js)
// instead of integrating its own geodesic, and tests only the ship images that
// the CPU located near it. The null equations and hull geometry are unchanged.
const fragment=`#version 300 es
precision highp float;precision highp int;
in vec2 uv;out vec4 color;
uniform vec3 eye,axisA,axisB;uniform vec4 U,R,V,F,rowLayout;uniform float aspect,now;uniform bool grid;
uniform int imageCount,rayRows;uniform sampler2D ships,stars,hullGeometry,rays,images;
const float mu=.32,PI=3.141592653589793;
const int hullCounts[6]=int[6](${hullAtlas.counts.join(',')});
const int hullOffsets[6]=int[6](${hullAtlas.offsets.join(',')});
${hullRootsGLSL}
${hullPaintGLSL}
${shiftGLSL}
${displayGLSL}
vec3 boundaryColor(vec3 n,float energy){
 vec2 p=vec2(atan(n.z,n.x)/(2.*PI)+.5,acos(clamp(n.y,-1.,1.))/PI);
 float gain=1./max(energy,.00001);vec3 c=vec3(.006,.011,.025)+shifted(texture(stars,p).rgb,gain)*clamp(pow(gain,.8),.14,2.5);
 vec2 gridUv=p*vec2(16,8),aa=max(fwidth(gridUv),vec2(.00001)),line=(.5-abs(fract(gridUv)-.5))/aa;
 // Lensing packs many copies of the grid around the shadow; fade lines whose
 // cells have shrunk to a few pixels instead of letting them merge into a band.
 float g=(1.-smoothstep(.35,1.3,min(line.x,line.y)))*(1.-smoothstep(.16,.42,max(aa.x,aa.y)));if(grid)c+=vec3(.028,.070,.115)*g;
 return c;
}
// Fractional row of the ray table for a ray at angle psi from the inward
// radial direction. Mirrors RayTable.rowCoordinate; rows never mix across the
// critical ray or its mirror.
void rowOf(float psi,out float x,out int low,out int high){
 float critical=rowLayout.x,mirror=rowLayout.y;int inner=int(rowLayout.z),middle=int(rowLayout.w),outer=rayRows-inner-middle;
 if(psi<critical){float m=float(inner);x=m-1.-clamp(sqrt(max(0.,(critical-psi)/critical))*(m-.5)-.5,0.,m-1.);low=0;high=inner-1;}
 else if(middle>0&&psi<mirror){float m=float(middle);x=float(inner)+clamp(acos(clamp(1.-2.*(psi-critical)/(mirror-critical),-1.,1.))/PI*m-.5,0.,m-1.);low=inner;high=inner+middle-1;}
 else{float m=float(outer);x=float(inner+middle)+clamp(sqrt(max(0.,(psi-mirror)/(PI-mirror)))*(m-.5)-.5,0.,m-1.);low=inner+middle;high=rayRows-1;}
}
// (u, phi, delay, bounces) at sample k of this pixel's ray; u<0 past its end,
// bounces<0 where the two rows have not both reflected yet.
vec4 raySample(int k,int i0,int i1,float w){
 vec4 a=texelFetch(rays,ivec2(k+1,i0),0),b=texelFetch(rays,ivec2(k+1,i1),0);if(a.x<0.||b.x<0.)return vec4(-1);
 vec4 m=mix(a,b,w);if(a.w!=b.w)m.w=-1.;return m;
}
struct HullHit{vec3 q;vec3 local;vec3 radii;vec3 direction;float size;float hue;float gain;int kind;int part;};
void main(){
 vec2 screen=uv*vec2(aspect,1.)*.5;vec3 d=normalize(vec3(screen*1.4,1));vec4 K=-U+d.x*R+d.y*V+d.z*F;float r=length(eye),f=1.+r*r-mu/r;vec3 n=eye/r;float kr=dot(K.yzw,n),energy=-(f*K.x-kr);vec3 angular=K.yzw-kr*n;float tangential=length(angular),b=r*tangential/energy;vec3 e=tangential>1e-8?angular/tangential:axisA;
 float psi=atan(sqrt(f)*tangential,-kr),x;int low,high;rowOf(psi,x,low,high);int i0=clamp(int(floor(x)),low,high),i1=min(i0+1,high);float w=clamp(x-float(i0),0.,1.),chi=atan(dot(e,axisB),dot(e,axisA));
 // Short ray segments against the same ellipsoid hulls as level 1, for the
 // ship images whose rows, plane azimuth and samples bracket this pixel.
 float best=1e9;bool hullSeen=false;HullHit hit;
 const float bounds[4]=float[4](.065,.115,.13,.145);
 for(int c=0;c<${MAX_IMAGES};c++){if(c>=imageCount)break;
  vec4 window=texelFetch(images,ivec2(0,c),0);if(x<window.x||x>window.y||abs(mod(chi-window.z+PI,2.*PI)-PI)>window.w)continue;
  vec4 span=texelFetch(images,ivec2(1,c),0);int slot=int(span.x),last=int(span.z);
  vec4 data=texelFetch(ships,ivec2(0,slot),0),aa=texelFetch(ships,ivec2(1,slot),0),bb=texelFetch(ships,ivec2(2,slot),0);float sr=data.x;if(sr<=0.)continue;
  float omega=sqrt(1.+mu/(2.*sr*sr*sr)),stretch=sqrt(1.+sr*sr-mu/sr),bound=bounds[int(data.w)]*data.z;int kind=int(data.w);
  vec4 a=raySample(int(span.y),i0,i1,w);
  for(int k=int(span.y);k<last;k++){if(a.x<0.)break;vec4 z=raySample(k+1,i0,i1,w);if(z.x<0.)break;
   if(a.x>.0001&&z.x>.0001&&a.w>=0.&&a.w==z.w){
    vec3 from=(n*cos(a.y)+e*sin(a.y))/a.x,to=(n*cos(z.y)+e*sin(z.y))/z.x;
    float pa=data.y+omega*(now-a.z),pz=data.y+omega*(now-z.z);vec3 sa=sr*(aa.xyz*cos(pa)+bb.xyz*sin(pa)),sz=sr*(aa.xyz*cos(pz)+bb.xyz*sin(pz));
    vec3 q=from-sa,dq=to-sz-q;float ff=clamp(-dot(q,dq)/max(1e-14,dot(dq,dq)),0.,1.);
    vec3 radial=normalize(mix(sa,sz,ff)),tangent=normalize(-aa.xyz*sin(mix(pa,pz,ff))+bb.xyz*cos(mix(pa,pz,ff))),right=normalize(cross(tangent,radial));
    vec3 origin=vec3(dot(q,right),dot(q,radial)/stretch,dot(q,tangent)),direction=vec3(dot(dq,right),dot(dq,radial)/stretch,dot(dq,tangent));float dd=dot(direction,direction);
    if(dd>1e-20){float nearest=clamp(-dot(origin,direction)/dd,0.,1.);vec3 close=origin+nearest*direction;
     if(dot(close,close)<=bound*bound)for(int piece=0;piece<6;piece++){if(piece>=hullCounts[kind])break;int row=hullOffsets[kind]+piece;vec3 rr=texelFetch(hullGeometry,ivec2(0,row),0).xyz*data.z,cc=texelFetch(hullGeometry,ivec2(1,row),0).xyz*data.z;
      vec2 roots=hullRoots(origin,direction,cc,rr);
      for(int root=0;root<2;root++){float at=roots[root];if(at<0.||at>1.||float(k)+at>=best)continue;best=float(k)+at;hullSeen=true;vec3 point=origin+at*direction;
       hit.q=point;hit.local=point-cc;hit.radii=rr;hit.direction=direction;hit.size=data.z;hit.hue=aa.w;hit.kind=kind;hit.part=piece;
       vec3 normal=cross(from,to),wave=length(normal)>1e-10?normalize(cross(normal,radial)):vec3(0);hit.gain=1./max(.0001,energy/sqrt(1.-1.5*mu/sr)*(1.+b*omega*dot(wave,tangent)));
      }
     }
    }
   }
   a=z;
  }
 }
 // The sky point, photon-ring dwell and capture flag come from the table's
 // per-ray summary. Derivatives for the grid and mipmaps need every pixel.
 vec4 s0=texelFetch(rays,ivec2(0,i0),0),s1=texelFetch(rays,ivec2(0,i1),0);
 float phiB=s0.z>.5&&s1.z>.5?mix(s0.x,s1.x,w):s0.z>.5?s0.x:s1.x;
 vec3 sky=boundaryColor(n*cos(phiB)+e*sin(phiB),energy),scene=psi>=rowLayout.x&&(s0.z>.5||s1.z>.5)?sky:vec3(.003,.006,.012);
 // Light that lingers near the photon sphere: a thin ring on the shadow's edge.
 float ring=smoothstep(.55,3.2,mix(s0.y,s1.y,w));scene+=vec3(.20,.52,.60)*ring*ring;
 if(hullSeen){vec3 hull=hullPaint(hit.kind,hit.part,hit.q,hit.local,hit.radii,hit.direction,hit.size,hit.hue,false,vec3(0),0.);scene=shifted(hull,hit.gain)*clamp(pow(hit.gain,.8),.25,2.);}
 color=vec4(arcadeDisplay(scene,screen,gl_FragCoord.xy),1);
}`;
export class BlackHoleRenderer{
 constructor(canvas,radii){this.canvas=canvas;this.radii=radii;this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});if(!this.gl)throw Error('WebGL 2 is required');const debug=this.gl.getExtension('WEBGL_debug_renderer_info');this.software=!!debug&&/SwiftShader|llvmpipe|Software|softpipe/i.test(this.gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  // The same adaptive pixel budget as level 1.
  this.resolution=new ResolutionController({software:this.software,coarse:matchMedia('(pointer: coarse)').matches});this.tables={};this.images=[];this.frames=0;this.initialize()}
 initialize(){this.fence=null;this.uploaded=null;const gl=this.gl;const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s};this.program=gl.createProgram();gl.attachShader(this.program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(this.program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));gl.useProgram(this.program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);const loc=gl.getAttribLocation(this.program,'position');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);this.locations={};for(const key of ['eye','axisA','axisB','U','R','V','F','rowLayout','aspect','now','grid','imageCount','rayRows','ships','stars','hullGeometry','rays','images'])this.locations[key]=gl.getUniformLocation(this.program,key);
 const data=(unit,name,width,height)=>{const texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(width)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,width,height,0,gl.RGBA,gl.FLOAT,null);gl.uniform1i(this.locations[name],unit);return texture};
 this.shipTexture=data(0,'ships',3,64);
 const stars=createStarField(Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE)));this.starTexture=gl.createTexture();gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.starTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,stars);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.uniform1i(this.locations.stars,1);
 this.hullTexture=data(2,'hullGeometry',0,0);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,2,hullAtlas.rows,0,gl.RGBA,gl.FLOAT,hullAtlas.data);
 this.rayTexture=data(3,'rays',0,0);this.imageTexture=data(4,'images',2,MAX_IMAGES);this.ready=true;
 }
 // High quality traces more rays, each further, as well as more pixels.
 table(quality){const key=quality==='high'?'high':'standard';return this.tables[key]??=new RayTable(key==='high'?{rows:384,steps:446,radii:this.radii}:{rows:256,steps:286,radii:this.radii})}
 isComplete(){if(!this.fence)return true;const s=this.gl.clientWaitSync(this.fence,0,0);return s===this.gl.ALREADY_SIGNALED||s===this.gl.CONDITION_SATISFIED}
 // Call once per animation frame: retires a finished frame and feeds its GPU
 // time to the resolution controller.
 poll(active=true){if(!this.fence||!this.isComplete())return;this.gl.deleteSync(this.fence);this.fence=null;this.resolution.observe(performance.now()-this.submittedAt,{active,continuous:this.continuous&&active});this.continuous=active}
 resize(quality){const box=this.canvas.getBoundingClientRect();if(this.resolution.mode!==quality)this.resolution.setMode(quality);const {width,height}=this.resolution.configure(Math.max(1,box.width),Math.max(1,box.height),window.devicePixelRatio||1,matchMedia('(pointer: coarse)').matches);
  // Assigning even the same size would discard the drawing buffer.
  if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height}return box}
 // Locate every ship image for this observer, then describe the visible ones
 // for labels and give the shader the rays that can touch each hull.
 locate(p,fleet,table,aspect,height=this.canvas.height){
  const n=unit(p.x),axes=transverseAxes(n),found=findImages(table,p,fleet,{limit:12}),data=new Float32Array(2*MAX_IMAGES*4),images=[],windows=[];
  for(const image of found){
   const ray=describeRay(p,image.psi,image.e,aspect);image.screen=ray.visible?[.5+ray.sx,.5-ray.sy]:null;image.shift=imageShift(p,image,ray);
   const size=hullBound(image.ship),distance=length(plus(image.x,p.x,-1));image.distance=distance;images.push(image);
   // Skip hulls well outside the view; a nearby or strongly lensed hull can
   // still reach into it, so those are kept.
   const reach=Math.min(.5,.04+3*size/Math.max(.05,image.direct?distance:Math.max(distance,image.delay)));
   if(distance>3*size&&image.e&&(!ray.visible||Math.abs(ray.sx)>.5+reach||Math.abs(ray.sy)>.5+reach))continue;
   const w=imageWindow(table,image,n,axes);
   // Apparent size of the hull in pixels: its angular size in the static
   // frame, times how far a step in ray angle lands on screen. Aberration can
   // squeeze a whole fleet's later images into a few pixels; those are dropped.
   const high=table.psi[w.rowHigh],low=table.psi[w.rowLow],edge=Math.abs(high-image.psi)>Math.abs(low-image.psi)?high:low,other=image.e&&ray.visible?describeRay(p,edge,image.e,aspect):null;
   const scale=other?.visible&&Math.abs(edge-image.psi)>1e-9?Math.hypot((other.sx-ray.sx)*aspect,other.sy-ray.sy)/Math.abs(edge-image.psi):Infinity;
   w.pixels=w.angle*scale*height;w.slot=image.ship.slot;windows.push(w);
  }
  // Largest first, so a full list drops only the smallest images.
  const kept=windows.filter(w=>!(w.pixels<.75)).sort((a,b)=>b.pixels-a.pixels).slice(0,MAX_IMAGES);let count=0;
  for(const w of kept)data.set([w.rowLow,w.rowHigh,w.chi,w.spread,w.slot,w.first,w.last,0],8*count++);
  // A hull the observer is inside or beside can fill the view from any angle.
  for(const ship of fleet){if(count>=MAX_IMAGES)break;const now=plus(times(plus(times(ship.A,Math.cos(ship.phase+ship.omega*p.t)),ship.B,Math.sin(ship.phase+ship.omega*p.t)),ship.r),p.x,-1);if(length(now)<2.5*hullBound(ship))data.set([0,table.rows-1,0,Math.PI,ship.slot,0,48,0],8*count++)}
  return {axes,images,data,count,sizes:kept.map(w=>w.pixels)};
 }
 draw(p,fleet,{grid=true,quality='auto',active=true}={}){const gl=this.gl;this.poll(active);if(this.fence)return false;gl.useProgram(this.program);const box=this.resize(quality),aspect=box.width/Math.max(1,box.height);gl.viewport(0,0,this.canvas.width,this.canvas.height);
  const visible=fleet.filter(s=>!s.vanished),ships=new Float32Array(3*64*4);visible.forEach(s=>{const i=s.slot;ships.set([s.r,s.phase,s.size,s.kind],i*12);ships.set([...s.A,(s.slot*.61803398875)%1],i*12+4);ships.set([...s.B,0],i*12+8)});gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.shipTexture);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,3,64,gl.RGBA,gl.FLOAT,ships);
  // A table built for a radius within 0.02% shifts images by well under a pixel.
  const table=this.table(quality);table.build(length(p.x),2e-4);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,this.rayTexture);
  if(this.uploaded?.table!==table){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,table.width,table.rows,0,gl.RGBA,gl.FLOAT,table.data);this.uploaded={table,version:table.version}}else if(this.uploaded.version!==table.version){gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,table.width,table.rows,gl.RGBA,gl.FLOAT,table.data);this.uploaded.version=table.version}
  const located=this.locate(p,visible,table,aspect);this.images=located.images;this.frame={t:p.t,width:box.width,height:box.height};
  gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,this.imageTexture);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,2,MAX_IMAGES,gl.RGBA,gl.FLOAT,located.data);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.starTexture);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.hullTexture);
  for(const k of ['U','R','V','F'])gl.uniform4fv(this.locations[k],p[k]);gl.uniform3fv(this.locations.eye,p.x);gl.uniform3fv(this.locations.axisA,located.axes[0]);gl.uniform3fv(this.locations.axisB,located.axes[1]);gl.uniform4f(this.locations.rowLayout,table.critical,table.mirror,table.inner,table.middle);gl.uniform1i(this.locations.rayRows,table.rows);gl.uniform1i(this.locations.imageCount,located.count);gl.uniform1f(this.locations.aspect,aspect);gl.uniform1f(this.locations.now,p.t);gl.uniform1i(this.locations.grid,grid);
  gl.drawArrays(gl.TRIANGLES,0,3);this.submittedAt=performance.now();this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();this.frames++;return true}
 project(p,point){const x=p.x,delta=plus(point,x,-1),r=length(x),n=unit(x),f=1+r*r-MU/r,spatial=plus(delta,n,(1/Math.sqrt(f)-1)*dot3(delta,n)),distance=length(spatial),local=unit(spatial),{T,E}=staticFrame(x),K=E.reduce((v,e,i)=>plus(v,e,local[i]),times(T,-1)),den=inner(x,K,p.F),box=this.canvas.getBoundingClientRect();if(den<=.001)return null;return {x:box.width*(.5+inner(x,K,p.R)/den/(1.4*box.width/box.height)),y:box.height*(.5-inner(x,K,p.V)/den/1.4),distance}}
}
