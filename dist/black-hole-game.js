import {MU,HORIZON,PHOTON_SPHERE,lapse,lapsePrime,length,unit,dot3,plus,times,inner,staticFrame,movingFrame,initialPlayer,restingPlayer,advance,rotate,telemetry,mapVectors,makeFleet,shipAt,createPhoton,advancePhoton,photonPosition,segmentHit} from './schwarzschild.js?v=38';
import {BlackHoleRenderer} from './black-hole-renderer.js?v=38';
import {lensAim,hullBound} from './black-hole-optics.js?v=38';
import {blackHoleMissions,BlackHoleProgram,isLensedHit} from './black-hole-missions.js?v=38';
import {drawBlackHoleMap,fitMap} from './black-hole-map.js?v=38';
import {RocketModel,projectRocket} from './rocket-model.js?v=37';
import {ChaseCamera} from './chase.js?v=15';
import {paintEnginePlume,paintExplosion,paintLaserTrail,paintMuzzleFlash} from './flight-visuals.js?v=37';
import {ArcadeScore} from './music.js?v=21';
const $=id=>document.getElementById(id),canvas=$('space'),overlay=$('overlay'),ctx=overlay.getContext('2d'),score=new ArcadeScore();
const names=['Juan Maldacena','Steven Gubser','Igor Klebanov','Alexander Polyakov','Edward Witten'],colors=['#55dce8','#ff984f','#9f87ff','#f06caa','#8ad86a'];
const chaseCamera=new ChaseCamera();let rocketModel,engineVisualLevel=0,flashAt=-Infinity;
const allShips=makeFleet(),keys=new Set(),touch=new Map(),L_SECONDS=30,EXPLOSION_SECONDS=1.6;
// Start at rest with the hole off to the left, so its ring, the lensed sky and
// traffic share the first view instead of a screen of shadow.
const startingPlayer=()=>{const p=restingPlayer();rotate(p,.66,0,0);return p};
let fleet=[...allShips.slice(0,22),...allShips.slice(-2)],player=startingPlayer(),pilot=0,launched=false,paused=false,gameOver=false,chase=true,velocityArrow=false,grid=true,sound=true,accel=1.5,warp=1,beams=[],bursts=[],shots=0,kills=0,lastShot=-1,last=performance.now(),lastUi=0,ready=false,lost=false,renderer,drag=null,plume=0,braking=false,time=0,fps=60,dirty=true,deathDelay=0,deathAt=0,fatalTime=null,recoveryTimer,noticeTimer,controlsPreference=null;
// Flight program, targeting and the labels drawn with the last submitted frame.
const program=new BlackHoleProgram(),announced=new Set(),rewards=new Set();
let pendingMission=null,selectedShip=null,aim=null,aimTarget=null,aimChecked=-Infinity,aimSkip=0,aimMarker=null,labels=[];
const introTexts=['LEVEL 2 · SCHWARZSCHILD–AdS₄','The AI has added a black hole. You begin at rest, 1.8 L from its centre, and nothing holds you up: you are already falling.','Burn to build an orbit, or brake to hover. Crossing the horizon ends your flight. Slow ships fall inward; sideways speed is what keeps you out.','The outer boundary still reflects light and lasers. The black hole absorbs them. Watch for bent starlight, lensed ship images, the ring of light on the shadow’s edge, and returning shots.'];
const introPages=[...document.querySelectorAll('[data-intro-paragraph]')].slice(0,introTexts.length);introPages.forEach((p,i)=>{p.textContent=introTexts[i]});
document.querySelectorAll('[data-intro-paragraph]').forEach(p=>{if(!introPages.includes(p))p.hidden=true});
document.querySelector('.map-section .section-heading .muted').textContent='SCHWARZSCHILD t SLICE';
document.querySelectorAll('.clock-row')[1].querySelector('span').innerHTML='<i class="clock-color global"></i> Schwarzschild <small>t</small>';
document.querySelector('.view-mode .muted:last-child').textContent='S–AdS₄';
document.querySelectorAll('.map-key').forEach(key=>{key.lastElementChild.textContent='Orange: horizon'});
$('map').setAttribute('aria-label','Two coordinate projections of current orbits around the black hole, with the horizon, photon sphere, a full 3D radius gauge, nose direction and speed-proportional velocity vectors');
$('physicsDialog').innerHTML=`<div class="dialog-heading"><span class="eyebrow">LEVEL 2 · SIMULATION NOTES</span><button data-close aria-label="Close physics notes">×</button></div><h1>Schwarzschild–AdS₄</h1><div class="equation">ds² = −f(r)c²dt² + dr²/f(r) + r²dΩ₂²<br>f(r) = 1 + r²/L² − μL/r<br>μ = 0.32</div><p>The event horizon is at r = ${HORIZON.toFixed(4)}L. The unstable circular photon orbit is at r = ${PHOTON_SPHERE.toFixed(3)}L. This is a fixed, nonrotating black-hole background; ships and lasers do not change its mass.</p><h2>Flight and clocks</h2><p>Flight uses fourth-order Runge–Kutta integration in ingoing Eddington–Finkelstein coordinates, with a maximum 0.002 L/c proper-time step and smaller steps near the horizon. The onboard frame is Fermi–Walker transported under thrust. Coasting follows timelike geodesics. You start at rest at r = 1.8L, with the hole to the left of your nose: a static observer there needs 0.92 c²/L of thrust just to stay put, so a coasting rocket falls to the horizon in about 41 ship seconds. Traffic follows exact circular geodesics with angular frequency Ω² = 1 + μ/(2r³), in c = L = 1 units; every circular orbit here is faster than 0.8c.</p><p>Global velocity is speed relative to the local static orthonormal frame, not dr/dt. Both clocks follow the metric: dτ/dt = √f/γ. Static Schwarzschild time stretches near the horizon; ingoing coordinates keep the flight integrator regular. Braking burns against your motion past the static frame, so holding it with enough throttle hovers. Flight ends just outside the horizon (within 0.4% in radius) to avoid the singular static-observer HUD.</p><h2>Light and lasers</h2><p>Every past null ray from your position lies in a plane through the centre and is fixed by one angle: its direction relative to the inward radial line in the static frame. With u = L/r and a rescaled affine parameter η, u″ = −b²u + 3μb²u²/2, φ′ = b and t′ = 1/(1 + u² − μu³). A table of these planar rays is integrated to fourth order whenever your radius changes; each pixel rotates its ray out of that table, including your aberration. Rays reflect at u = 0 and are absorbed at the horizon. Ships are intersected at their retarded orbital positions, along the rays that the same table shows can reach them. Frequency ratios use the conserved photon energy and the emitter/observer four-velocities, including gravity and Doppler shift.</p><p>The table follows each ray through up to three boundary encounters, so extremely late and fine photon-ring images are omitted. The thin ring on the shadow’s edge marks rays that linger near the photon sphere; its brightness is stylized. Ship hull intersections use finite segments and small geometric proxies; brightness and spectral colors remain stylized. Increasing Graphics improves resolution and the tracing budget. Ship labels give each image’s frequency ratio and light delay: LENSED images arrive the long way around the hole, REFLECTED ones off the boundary. A destroyed ship stays visible until light from the hit reaches you. The chase view uses the same shaded 3D rocket, hull materials, stars and effects as level 1. Its current-frame rocket proxy and camera travel are visual conventions; the curved-space sky is traced from the player optical origin. Exhaust, explosions and current laser tracers are immediate arcade effects.</p><p>Lasers use the same null equations, with fourth-order integration in global time and steps no larger than 0.002 L/c. Moving hull collisions use local static spatial distances and finite-segment interpolation. Traffic pulses are green; yours are pink. A returning pulse can hit its source. Reset restores ships and clocks.</p><h2>Missions</h2><p>Photon-Sphere Skim, Hover and Einstein Shot are judged on your own radius, speed and proper time, and on the pulse’s own path: an Einstein Shot must sweep more than half a turn about the centre before the hit, which no ray can do without the hole. The gold LENS AIM marker is a firing solution from the same ray table, checked for other ships in the way.</p><h2>The map</h2><p>The map shows current positions on a constant Schwarzschild-time slice. Orange is the horizon; the dashed circle is the photon sphere. The compact radius is r/(√(1+r²)+1), with 1L, 3L and 10L rings. The two flat projections omit one coordinate; the full 3D radius gauge does not. Cyan arrow length is proportional to local static-observer speed, with direction projected through the map coordinates. Pink shows the nose on that time slice. Every laser pulse still in flight is drawn with a dot where its light is now and its recent path behind it.</p>`;
$('helpDialog').querySelector('p').textContent='Level 2 starts at rest outside a Schwarzschild–AdS black hole, already falling. Forward thrust follows the nose; exhaust points oppositely. Brake burns against your motion past a static observer: held with enough throttle it hovers, but it also removes the sideways speed that keeps an orbit up.';
$('gameOverScreen').querySelector('p').id='deathReason';
function notify(text){$('notice').textContent=text;$('notice').classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').classList.remove('show'),3500)}
function clear(){engineVisualLevel=0;keys.clear();touch.clear();drag=null;plume=0;braking=false;score.setThrust(0);document.querySelectorAll('[data-key]').forEach(b=>b.classList.remove('pressed'))}
function held(code){return keys.has(code)||[...touch.values()].some(b=>b.dataset.key===code)}
function blocked(){return !launched||paused||gameOver||lost||!ready||document.hidden||!!document.querySelector('dialog[open]')}
function setPause(value){dirty=true;paused=!!value;clear();$('pauseOverlay').hidden=!paused;$('pauseButton').innerHTML=paused?'▷ <span>Resume</span>':'Ⅱ <span>Pause</span>';$('touchPause').textContent=paused?'RESUME':'PAUSE';last=performance.now()}
function setCamera(view){dirty=true;chase=view==='chase';$('viewLabel').textContent=chase?'CHASE VIEW':'COCKPIT VIEW';$('cameraButton').textContent=chase?'Cockpit':'Chase';$('touchCamera').textContent=chase?'COCKPIT':'CHASE'}
function selectPilot(index){dirty=true;pilot=index;$('pilotName').textContent=names[index].split(' ').at(-1);$('currentPortrait').style.setProperty('--pilot-position',`${index*25}%`);$('currentPortrait').dataset.avatar=String(index);$('pilotButton').setAttribute('aria-label',`Choose pilot, currently ${names[index]}`);for(const b of document.querySelectorAll('[data-pilot],[data-launch-pilot]')){const selected=Number(b.dataset.pilot??b.dataset.launchPilot)===index;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));if(b.hasAttribute('data-launch-pilot'))b.tabIndex=selected?0:-1;const text=b.querySelector('.pilot-select-label');if(text)text.textContent=selected?'Selected':'Select pilot'}}
function setShipCount(count){dirty=true;if(![2,12,24,48].includes(count))throw Error('Invalid ship count');fleet=[...allShips.slice(0,count-2),...allShips.slice(-2)];if(selectedShip&&!fleet.includes(selectedShip))selectedShip=null;if(aimTarget&&!fleet.includes(aimTarget)){aimTarget=null;aim=null}$('shipCount').value=String(count);updateUi()}
function endFlight(reason){if(gameOver)return;dirty=true;gameOver=true;deathDelay=0;deathAt=performance.now();dismissRadio();program.fail(announced);clear();score.explosion();bursts.push({x:player.x.slice(),age:0,started:performance.now(),player:true});$('deathReason').textContent=reason;$('gameOverScreen').hidden=true;$('gameOverStats').textContent=`${kills} DESTROYED · ${shots} SHOTS`;$('laserStatus').textContent='FLIGHT TERMINATED'}
function reset(){dirty=true;clear();chaseCamera.reset();flashAt=-Infinity;player=startingPlayer();beams=[];bursts=[];shots=0;kills=0;lastShot=-1;gameOver=false;fatalTime=null;selectedShip=null;aim=null;aimTarget=null;aimChecked=-Infinity;dismissRadio();if($('missionOfferDialog').open)$('missionOfferDialog').close();program.reset();announced.clear();rewards.clear();pendingMission=null;for(const ship of allShips){delete ship.deathTime;delete ship.deathPoint;delete ship.lightDelay;delete ship.vanished;ship.nextFire=3+(ship.band+1)*.7}$('gameOverScreen').hidden=true;setPause(false);updateUi();notify('Flight reset · you are falling from rest again')}
async function setSound(value){sound=value;$('launchSound').textContent=sound?'SOUND ON':'SOUND OFF';$('musicButton').innerHTML=`<span>Sound ${sound?'on':'off'}</span>`;$('launchSound').setAttribute('aria-pressed',String(sound));$('musicButton').setAttribute('aria-pressed',String(sound));try{if(sound)await score.start();else score.stop()}catch{notify('Toggle Sound to retry audio')}}
// The briefing types out with level 1's cursor and radio chime.
const introMotion=matchMedia('(prefers-reduced-motion: reduce)');let intro=0,introFrame=0,introTyping=false,introLetters=[],introRevealed=0;
function introControls(){$('introContinue').textContent=introTyping?'SHOW TEXT':intro===introPages.length-1?'BEGIN FLIGHT →':'NEXT →';$('introClose').setAttribute('aria-label',introTyping?'Show the full paragraph':'Close this paragraph and continue');$('introHint').textContent=introTyping?'ENTER OR × TO SHOW TEXT':'ENTER OR × TO CONTINUE'}
function finishIntroTyping(){cancelAnimationFrame(introFrame);introLetters[introRevealed-1]?.classList.remove('intro-caret');while(introRevealed<introLetters.length)introLetters[introRevealed++].style.visibility='visible';introTyping=false;introControls()}
function typeIntro(paragraph){
 cancelAnimationFrame(introFrame);introLetters=[];introRevealed=0;
 // Keep the complete text accessible and reserve its layout while the visual
 // copy types. Screen readers receive one paragraph, not letter-by-letter updates.
 const readable=document.createElement('span'),visual=document.createElement('span'),text=paragraph.querySelector('.intro-readable')?.textContent??paragraph.textContent;
 readable.className='intro-readable';readable.id=`${paragraph.id}Text`;readable.textContent=text;visual.setAttribute('aria-hidden','true');
 for(const character of text){const letter=document.createElement('span');letter.className='intro-letter';letter.textContent=character;introLetters.push(letter);visual.append(letter)}
 paragraph.replaceChildren(readable,visual);$('introScreen').setAttribute('aria-describedby',readable.id);introTyping=true;introControls();
 if(introMotion.matches){finishIntroTyping();return}
 const started=performance.now();
 function type(now){introLetters[introRevealed-1]?.classList.remove('intro-caret');const count=Math.min(introLetters.length,1+Math.floor((now-started)/25));while(introRevealed<count)introLetters[introRevealed++].style.visibility='visible';if(introRevealed===introLetters.length){finishIntroTyping();return}introLetters[introRevealed-1]?.classList.add('intro-caret');introFrame=requestAnimationFrame(type)}
 introFrame=requestAnimationFrame(type);
}
introMotion.addEventListener('change',()=>{if(introMotion.matches&&introTyping)finishIntroTyping()});
function showIntro(playSound=true){introPages.forEach((p,i)=>{p.hidden=i!==intro});$('introProgress').textContent=`${intro+1} / ${introPages.length}`;typeIntro(introPages[intro]);document.querySelector('.intro-body').scrollTop=0;if(playSound&&sound)score.incoming()}
function nextIntro(){if($('introScreen').hidden)return;if(introTyping){finishIntroTyping();return}if(++intro>=introPages.length)beginFlight();else showIntro()}
function beginFlight(){$('introScreen').close();$('introScreen').hidden=true;$('app').inert=false;document.body.classList.remove('story-open');canvas.focus({preventScroll:true});last=performance.now();showRadio('Free fall','You start at rest, so you are already falling toward the hole on your left. Hold S to back away, or turn until it is beside you and burn with W to build an orbit. Holding SPACE keeps you still for as long as your throttle beats gravity.')}
function launch(){if(!ready||launched)return;launched=true;$('launchScreen').hidden=true;intro=0;showIntro(false);$('introScreen').hidden=false;$('introScreen').showModal();clear();document.body.classList.add('story-open');$('introClose').focus({preventScroll:true});last=performance.now();dirty=true;if(sound)void setSound(true).then(()=>{if(!$('introScreen').hidden)score.incoming()})}
function openDialog(id){dirty=true;clear();$(id).showModal();if(id==='mapDialog')drawMaps()}
// Paul Dirac's radio card: advice and commendations that never pause flight.
function dismissRadio(){$('diracRadio').hidden=true}
function showRadio(title,text){$('diracRadioTitle').textContent=title;$('diracRadioText').textContent=text;$('diracRadio').hidden=false;if(sound)score.incoming()}
const mission=id=>blackHoleMissions.find(m=>m.id===id);
function offerMission(id){pendingMission=id;dismissRadio();const m=mission(id);$('missionOfferTitle').textContent=m.name;$('missionOfferText').textContent=m.description;openDialog('missionOfferDialog');document.querySelector('.mission-message').scrollTop=0;$('missionAccept').focus({preventScroll:true});if(sound)score.incoming()}
function acceptMission(){if(!pendingMission)return;const id=pendingMission,s=telemetry(player);program.accept(id,{r:s.r,beta:s.beta,tau:player.tau});$('missionOfferDialog').close();showRadio(mission(id).name,mission(id).advice);dirty=true;updateUi()}
function announceMissions(){for(const m of program.missions)if(m.status==='complete'&&!announced.has(m.id)){announced.add(m.id);rewards.add(m.id);dirty=true;const {name,reward,praise}=mission(m.id);notify(`${name.toUpperCase()} COMPLETE · ${reward} AWARDED`);showRadio('Commendation',praise);updateUi()}}
function toggleMap(show=$('flightMap').hidden){dirty=true;$('flightMap').hidden=!show;canvas.parentElement.classList.toggle('map-visible',show);$('mapOverlayButton').setAttribute('aria-pressed',String(show));$('mapOverlayButton').setAttribute('aria-label',`${show?'Hide':'Show'} orbital map overlay`);$('mapOverlayButton').textContent=show?'HIDE · M':'MAP · M';drawMaps()}
function setAcceleration(value){accel=Math.max(.3,Math.min(3,Math.round(value*10)/10));$('thrust').value=String(accel);$('thrustValue').textContent=accel.toFixed(1)}
function toggleVelocity(){dirty=true;velocityArrow=!velocityArrow;$('velocityToggle').classList.toggle('on',velocityArrow);$('velocityToggle').setAttribute('aria-checked',String(velocityArrow))}
function fire(){if(blocked()||player.tau-lastShot<.02)return false;lastShot=player.tau;const ray=createPhoton(player);Object.assign(ray,{owner:'player',source:null,immune:true,created:player.t});beams.push(ray);shots++;flashAt=performance.now();score.laser();return true}
function npcFire(ship){const state=shipAt(ship,player.t),toward=unit(plus(player.x,state.x,-1)),velocity=times(state.tangent,ship.r*ship.omega/Math.sqrt(lapse(ship.r))),m=movingFrame(state.x,velocity),direction=unit(plus(toward,state.tangent,.35)),F=m.E.reduce((p,e,i)=>plus(p,e,direction[i]),[0,0,0,0]),ray=createPhoton({...state,t:player.t},F);Object.assign(ray,{owner:'traffic',source:ship,immune:true,created:player.t});beams.push(ray);score.laser?.(.2)}
function advanceBeams(before,after){for(const ray of beams){if(gameOver)break;if(ray.captured||ray.absorbed)continue;let remaining=after.t-ray.t;while(remaining>1e-10&&!ray.captured&&!ray.absorbed){const h=Math.min(.002,remaining),old=photonPosition(ray),t0=ray.t,oldBounces=ray.bounces;advancePhoton(ray,h);const end=photonPosition(ray);remaining-=h;if(!ray.trail)ray.trail=[];ray.trail.push({x:end,t:ray.t,bounces:ray.bounces});while(ray.trail.length>1&&ray.trail[0].t<ray.t-.11)ray.trail.shift();
  // A sparser, longer record of the same path for the map's pulse tails.
  if(!ray.path)ray.path=[];if(!ray.path.length||ray.t-ray.path.at(-1).t>=.02||ray.bounces!==ray.path.at(-1).bounces)ray.path.push({x:end,t:ray.t});while(ray.path.length>1&&ray.path[0].t<ray.t-Math.PI)ray.path.shift();
  // Skip the coordinate segment through infinity, which is a reflection rather
  // than a physical straight crossing through the interior.
  if(oldBounces!==ray.bounces||length(old)>200||length(end)>200)continue;
  let first=1,hit=null;for(const ship of fleet){if(Number.isFinite(ship.deathTime))continue;const a=shipAt(ship,t0).x,b=shipAt(ship,ray.t).x;if(ray.source===ship&&ray.immune){if(length(plus(old,a,-1))>.25)ray.immune=false;else continue}const f=segmentHit(old,end,a,b,[.09,.14,.17,.15][ship.kind]*ship.size);if(f!==null&&f<first){first=f;hit=ship}}
  const interval=after.t-before.t,interpolate=t=>plus(before.x,times(plus(after.x,before.x,-1),interval>0?(t-before.t)/interval:0));
  if(ray.owner==='player'&&ray.immune){if(length(plus(old,interpolate(t0),-1))>.2)ray.immune=false}
  if(!gameOver&&!(ray.owner==='player'&&ray.immune)){const f=segmentHit(old,end,interpolate(t0),interpolate(ray.t),.055);if(f!==null&&f<first){first=f;hit='player'}}
  if(hit){ray.absorbed=true;const x=plus(old,times(plus(end,old,-1),first));if(hit==='player'){fatalTime=t0+h*first;endFlight('Your rocket was struck by a laser.');}else{
   // The ship is gone now, but stays in view until light from the hit arrives.
   hit.deathTime=t0+h*first;hit.deathPoint=x;dirty=true;
   if(ray.owner==='player'){kills++;const event={owner:'player',bounces:ray.bounces,phi:ray.phi,ship:hit.id,time:hit.deathTime};program.hit(event);notify(program.active('einstein-shot')&&!isLensedHit(event)?'Hit · Einstein Shot needs more than half a turn around the hole':`${hit.id} hit · the blast reaches you in ${Math.max(0,(hit.lightDelay??length(plus(x,player.x,-1)))*L_SECONDS).toFixed(0)} s`)}
  }}
 }}beams=beams.filter(ray=>!ray.absorbed&&!ray.captured);}
// A hit becomes visible when the earliest image of the ship reaches that moment.
function revealDestroyed(){
 for(const ship of fleet){
  let first=null;for(const image of renderer.images)if(image.ship===ship&&(!first||image.delay<first.delay))first=image;
  if(first)ship.lightDelay=first.delay;
  if(!Number.isFinite(ship.deathTime)||ship.vanished||player.t-(ship.lightDelay??0)<ship.deathTime)continue;
  ship.vanished=true;dirty=true;if(sound)score.explosion();if(selectedShip===ship)selectedShip=null;
  const n=unit(player.x),local=first?.e?plus(times(n,-Math.cos(first.psi)),first.e,Math.sin(first.psi)):null;
  bursts.push({x:ship.deathPoint??shipAt(ship,ship.deathTime).x,local,distance:first?.distance??1,age:0,started:performance.now(),ship,seed:2301+allShips.indexOf(ship)});
 }
}
// Screen position of a direction fixed in the local static frame.
function projectLocal(local,w,h){const x=player.x,{T,E}=staticFrame(x),K=E.reduce((sum,v,i)=>plus(sum,v,local[i]),times(T,-1)),depth=inner(x,K,player.F);return depth>.001?{x:w*(.5+inner(x,K,player.R)/depth/(1.4*w/h)),y:h*(.5-inner(x,K,player.V)/depth/1.4)}:null}
// Rotate only the spatial tetrad toward a direction given in the ship's frame.
function faceDirection([x,y,z]){if(![x,y,z].every(Number.isFinite))return false;rotate(player,Math.atan2(x,z),Math.atan2(y,Math.hypot(x,z)),0);dirty=true;return true}
const directImage=ship=>renderer.images.find(image=>image.ship===ship&&image.direct&&image.e);
function frameOf(image){const x=player.x,n=unit(x),local=plus(times(n,-Math.cos(image.psi)),image.e,Math.sin(image.psi)),{T,E}=staticFrame(x),K=E.reduce((sum,v,i)=>plus(sum,v,local[i]),times(T,-1)),frequency=inner(x,K,player.U);return [player.R,player.V,player.F].map(axis=>inner(x,K,axis)/frequency)}
function selectImage(ship){selectedShip=null;const image=!ship.vanished&&directImage(ship);if(!image){notify('That vessel’s direct image is hidden by the black hole');return}if(!faceDirection(frameOf(image)))return;selectedShip=ship;notify(`${ship.id} · DIRECT IMAGE`)}
// Einstein Shot guidance: a firing solution that bends more than half a turn
// around the hole, re-solved every frame and checked for ships in the way.
function clearPath(solution){
 const F=[player.R,player.V,player.F].reduce((sum,axis,i)=>plus(sum,axis,solution.direction[i]),[0,0,0,0]),ray=createPhoton(player,F);
 for(let step=0;step<4000&&!ray.captured&&!ray.bounces&&ray.t<solution.arrival+.1;step++){
  const old=photonPosition(ray),t0=ray.t;advancePhoton(ray,.004);const end=photonPosition(ray);if(ray.bounces)break;
  if(length(plus(end,player.x,-1))<.25)continue;
  for(const ship of fleet){if(Number.isFinite(ship.deathTime))continue;if(segmentHit(old,end,shipAt(ship,t0).x,shipAt(ship,ray.t).x,[.09,.14,.17,.15][ship.kind]*ship.size)!==null)return ship===solution.ship&&Math.abs(ray.phi)>Math.PI}
 }
 return false;
}
function updateAim(){
 if(gameOver||!(program.active('einstein-shot')||rewards.has('einstein-shot'))){aim=null;aimTarget=null;return}
 const table=renderer.table($('graphicsQuality').value);table.build(length(player.x),1e-7);
 if(aimTarget&&Number.isFinite(aimTarget.deathTime))aimTarget=null;
 if(time-aimChecked>.35){
  aimChecked=time;const live=fleet.filter(s=>!Number.isFinite(s.deathTime));
  if(aimTarget){const current=lensAim(table,player,[aimTarget]);if(!current||!clearPath(current))aimTarget=null}
  if(!aimTarget){const options=live.map(s=>lensAim(table,player,[s])).filter(Boolean).sort((a,b)=>(a.margin<.05)-(b.margin<.05)||a.delay-b.delay);if(options.length){const pick=options[aimSkip++%Math.min(4,options.length)];if(clearPath(pick)){aimTarget=pick.ship;aimSkip=0}}}
 }
 aim=aimTarget?lensAim(table,player,[aimTarget]):null;
}
function lockAim(){if(!aim||blocked())return false;if(faceDirection(aim.direction))notify(`LENS AIM LOCKED · ${aim.ship.id} · FIRE`);return true}
function updateControls(){const show=controlsPreference??(innerWidth<=900||matchMedia('(pointer:coarse)').matches);$('app').classList.toggle('controls-visible',show);$('controlsButton').setAttribute('aria-pressed',String(show))}
function updateUi(){const s=telemetry(player),clock=t=>{const value=Math.max(0,t*L_SECONDS);return `${String(Math.floor(value/60)).padStart(2,'0')}:${(value%60).toFixed(2).padStart(5,'0')}`},clickable=$('app').classList.contains('controls-visible');$('speed').textContent=s.beta.toFixed(3);$('speedMeter').style.width=`${s.beta*100}%`;$('radius').innerHTML=`${s.r.toFixed(3)} <small>L</small>`;$('gamma').innerHTML=`${s.gamma.toFixed(3)} <small>γ</small>`;$('clockRate').textContent=s.clock.toFixed(3);$('properClock').textContent=clock(player.tau);$('globalClock').textContent=clock(player.t);$('rho').textContent=Math.atan(s.r).toFixed(3);$('fps').textContent=String(Math.round(fps));$('fleetLabel').textContent=`${fleet.filter(s=>!Number.isFinite(s.deathTime)).length} VESSELS · ${kills} DESTROYED`;$('laserStats').textContent=shots?`${shots} SHOTS · ${kills} HITS · ${clickable?'HOLD FIRE':'F TO FIRE'}`:clickable?'Hold FIRE to shoot':'F / click to fire';const K=plus(times(player.U,-1),player.F),energy=-(lapse(s.r)*K[0]-dot3(unit(player.x),K.slice(1))),shift=1/energy;$('lightShift').textContent=`${shift>1.025?'BLUESHIFT':shift<.975?'REDSHIFT':'SPECTRUM'} ×${shift.toFixed(2)}`;$('lightShift').dataset.shift=shift>1.025?'blue':shift<.975?'red':'neutral';if(!gameOver)$('laserStatus').textContent=s.r<HORIZON*1.5?'HORIZON PROXIMITY':'LASER READY';
 const missions=program.missions.filter(m=>program.accepted.has(m.id));$('missionReadout').hidden=!missions.length;$('missionProgress').textContent=missions.map(m=>m.progress()).join(' | ');
 $('shipOutfit').hidden=!rewards.size;$('shipOutfit').textContent=blackHoleMissions.filter(m=>rewards.has(m.id)).map(m=>m.reward).join(' · ')}
function drawMaps(){const state={player,fleet,beams,target:aim?aimTarget:null},side=$('map').getContext('2d');side.setTransform(1,0,0,1,0,0);drawBlackHoleMap(side,state);if($('mapDialog').open)drawBlackHoleMap(fitMap($('expandedMap')),state);if(!$('flightMap').hidden)drawBlackHoleMap(fitMap($('flightMapCanvas')),state,true)}
function drawArrow(c,x,y,dx,dy,color){const m=Math.hypot(dx,dy);if(m<.05)return;c.strokeStyle=color;c.lineWidth=2;c.beginPath();c.moveTo(x,y);c.lineTo(x+dx,y+dy);c.stroke();const a=Math.atan2(dy,dx);c.fillStyle=color;c.beginPath();c.moveTo(x+dx,y+dy);c.lineTo(x+dx-5*Math.cos(a-.5),y+dy-5*Math.sin(a-.5));c.lineTo(x+dx-5*Math.cos(a+.5),y+dy-5*Math.sin(a+.5));c.fill()}
// Level 1's image labels: name, frequency ratio and light delay beside corner
// brackets. Images that are not the direct one can be clicked to face the ship.
function drawLabels(w,h){
 labels=[];if(gameOver||!renderer.images.length)return;
 ctx.save();ctx.font='7px "Arcade",monospace';ctx.textAlign='left';let labeled=0,echoes=0;const placed=[];
 // Direct images first, then the earliest lensed and reflected ones; a label
 // that would cover another is left out, since lensed images crowd the ring.
 for(const image of renderer.images.filter(i=>i.screen&&!i.ship.vanished).sort((a,b)=>(a.direct?0:1)-(b.direct?0:1)||a.delay-b.delay)){
  const x=image.screen[0]*w,y=image.screen[1]*h,ship=image.ship;
  if((image.direct&&ship===selectedShip)||!(x>50&&x<w-105&&y>85&&y<h-120)||labeled>=10||(!image.direct&&echoes>=5))continue;
  const size=Math.max(7,Math.min(24,.6*hullBound(ship)/Math.max(.07,image.direct?image.distance:image.delay)*h));
  const name=`${ship.id}${image.bounces?' · REFLECTED':image.lensed?' · LENSED':''}`,shift=Number.isFinite(image.shift)?image.shift:1,spectrum=`×${shift.toFixed(2)} ${shift<.975?'RED':shift>1.025?'BLUE':'NEUTRAL'} · ${(image.delay*L_SECONDS).toFixed(1)} s ago`;
  const labelWidth=Math.max(ctx.measureText(name).width,ctx.measureText(spectrum).width),labelX=Math.max(12,Math.min(x+size+8,w-labelWidth-12)),area={left:Math.min(x-size,labelX)-4,right:labelX+labelWidth+4,top:y-Math.max(14,size),bottom:y+Math.max(16,size)};
  if(placed.some(r=>area.left<r.right&&area.right>r.left&&area.top<r.bottom&&area.bottom>r.top))continue;
  placed.push(area);labeled++;if(!image.direct)echoes++;
  ctx.strokeStyle='rgba(119,172,207,.38)';ctx.lineWidth=.7;
  for(const [a,b,c,e] of [[-1,-1,1,1],[1,-1,-1,1],[-1,1,1,-1],[1,1,-1,-1]]){ctx.beginPath();ctx.moveTo(x+a*size+c*5,y+b*size);ctx.lineTo(x+a*size,y+b*size);ctx.lineTo(x+a*size,y+b*size+e*5);ctx.stroke()}
  ctx.fillStyle='rgba(168,199,224,.68)';ctx.fillText(name,labelX,y-3);ctx.fillStyle='rgba(117,151,184,.62)';ctx.fillText(spectrum,labelX,y+11);
  if(!image.direct)labels.push({ship,...area});
 }
 const chosen=selectedShip&&!selectedShip.vanished&&directImage(selectedShip);
 if(selectedShip?.vanished)selectedShip=null;
 if(chosen?.screen){const x=chosen.screen[0]*w,y=chosen.screen[1]*h,half=Math.max(12,hullBound(selectedShip)/Math.max(.07,chosen.distance)*h/1.4+6),left=Math.max(3,x-half),top=Math.max(3,y-half),right=Math.min(w-3,x+half),bottom=Math.min(h-3,y+half);
  if(right>left&&bottom>top){ctx.strokeStyle='#7ffff1';ctx.fillStyle='#bafff8';ctx.lineWidth=2;ctx.strokeRect(left,top,right-left,bottom-top);const text=`${selectedShip.id} · DIRECT IMAGE`;ctx.fillText(text,Math.max(8,Math.min(left,w-ctx.measureText(text).width-8)),top>=22?top-8:Math.min(h-8,bottom+16))}}
 ctx.restore();
}
// Level 1's guidance cue: a ring on screen, or an arrow at the edge.
function drawGuidanceCue(d,label,detail,color,w,h){
 const front=d[2]>.02;let x=front?w/2+d[0]/d[2]/1.4*h:w/2+Math.atan2(d[0],d[2])*h,y=front?h/2-d[1]/d[2]/1.4*h:h/2-Math.asin(Math.max(-1,Math.min(1,d[1])))*h;
 const minY=Math.min(124,h*.45),maxY=Math.max(minY+24,h-Math.min(145,h*.35)),onScreen=front&&x>=32&&x<=w-32&&y>=minY&&y<=maxY;
 x=Math.max(32,Math.min(w-32,x));y=Math.max(minY,Math.min(maxY,y));
 ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1.5;ctx.beginPath();
 if(onScreen){ctx.arc(x,y,12,0,2*Math.PI);ctx.moveTo(x-18,y);ctx.lineTo(x-7,y);ctx.moveTo(x+7,y);ctx.lineTo(x+18,y)}else{const a=Math.atan2(y-h/2,x-w/2);ctx.moveTo(x+Math.cos(a)*10,y+Math.sin(a)*10);ctx.lineTo(x+Math.cos(a+2.4)*9,y+Math.sin(a+2.4)*9);ctx.lineTo(x+Math.cos(a-2.4)*9,y+Math.sin(a-2.4)*9);ctx.closePath()}
 ctx.stroke();ctx.font='7px "Arcade",monospace';ctx.textAlign=x>w*.6?'right':'left';const labelX=x>w*.6?x-19:x+19;ctx.fillText(label,labelX,y-5);ctx.font='6px "Arcade",monospace';ctx.fillText(detail,labelX,y+10);ctx.restore();
 return {x,y};
}
function drawOverlay(dt){
 const box=canvas.getBoundingClientRect(),w=box.width,h=box.height;
 if(overlay.width!==Math.round(w)||overlay.height!==Math.round(h)){overlay.width=Math.round(w);overlay.height=Math.round(h)}ctx.clearRect(0,0,w,h);
 if(launched&&renderer)drawLabels(w,h);
 const project=local=>projectRocket(local,w,h,chaseCamera.lag);
 if(chase&&!gameOver){
  rocketModel.paint(ctx,w,h,{lag:chaseCamera.lag,color:colors[pilot],burn:plume>0&&!braking?engineVisualLevel:0});
  let exhaust=[0,0,plume<0?1:-1],mode=plume<0?'reverse':'forward';
  if(braking){const {T}=staticFrame(player.x),a=[player.R,player.V,player.F].map(e=>inner(player.x,T,e)),m=Math.hypot(...a)||1;exhaust=a.map(v=>-v/m);mode='brake'}
  paintEnginePlume(ctx,{project,level:engineVisualLevel,mode,exhaust,time,ship:{}});
  if(velocityArrow){const v=telemetry(player).velocity,{E}=staticFrame(player.x),direction=E.reduce((p,e,i)=>plus(p,e,v[i]),[0,0,0,0]),dx=inner(player.x,direction,player.R),dy=inner(player.x,direction,player.V),anchor=project([.065,0,0]);if(anchor){drawArrow(ctx,...anchor,50*dx,-50*dy,'#ffc95e');ctx.fillStyle='#ffc95e';ctx.font='7px Arcade';ctx.fillText('VELOCITY',anchor[0]-25,anchor[1]+20)}}
 }
 aimMarker=aim&&!gameOver&&launched?drawGuidanceCue(aim.direction,'LENS AIM',`${aim.ship.id} · ${Math.round(aim.delay*L_SECONDS)} s · CLICK OR T`,'#ffd287',w,h):null;
 const visible=[];
 for(const ray of beams){if(ray.u<.0001)continue;const q=renderer.project(player,photonPosition(ray));if(q&&q.x>-100&&q.x<w+100&&q.y>-100&&q.y<h+100)visible.push({ray,q})}
 visible.sort((a,b)=>a.q.distance-b.q.distance);
 for(const {ray,q} of visible.slice(0,48).reverse()){
  const points=[];let previousBounce=null;for(const sample of ray.trail||[]){if(sample.t<ray.t-.09)continue;if(previousBounce!==null&&sample.bounces!==previousBounce)points.push(null);previousBounce=sample.bounces;const p=renderer.project(player,sample.x);points.push(p?[p.x,p.y]:null)}points.push([q.x,q.y]);
  paintLaserTrail(ctx,{points,x:q.x,y:q.y,traffic:ray.owner==='traffic',height:h});
 }
 const muzzle=chase?project([0,0,.04]):[w/2,h/2];if(muzzle&&!gameOver)paintMuzzleFlash(ctx,{x:muzzle[0],y:muzzle[1],age:(performance.now()-flashAt)/1000});
 for(const b of bursts){
  b.age=(performance.now()-b.started)/1000;if(b.age>=EXPLOSION_SECONDS)continue;
  // A ship's blast appears where its image was; ours stays on the rocket.
  const own=project([0,0,0]),seen=b.local&&projectLocal(b.local,w,h),q=b.player?{x:own?.[0]??w/2,y:own?.[1]??h*.73,distance:.18}:seen?{...seen,distance:b.distance}:b.local?null:renderer.project(player,b.x);if(!q)continue;
  const radius=b.ship?[.065,.115,.13,.145][b.ship.kind]*b.ship.size:.065,extent=b.player?130:Math.max(65,Math.min(170,radius/Math.max(.08,q.distance)*h*3));
  paintExplosion(ctx,{x:q.x,y:q.y,age:b.age/EXPLOSION_SECONDS,extent,width:w,height:h,seed:b.seed??2301});
 }bursts=bursts.filter(b=>b.age<EXPLOSION_SECONDS);
}
function render(now,dt){if(!ready||lost)return false;const submitted=renderer.draw(player,fleet,{grid,quality:$('graphicsQuality').value,active:!blocked()});if(submitted)revealDestroyed();drawOverlay(dt);if(now-lastUi>100){updateUi();drawMaps();lastUi=now}return submitted}
function tick(now){const raw=Math.max(0,(now-last)/1000),dt=Math.min(.06,raw);last=now;time+=dt;fps=fps*.96+.04/Math.max(.001,raw);if(!blocked()){const proper=dt*1.5*warp/L_SECONDS;rotate(player,((held('ArrowRight')?1:0)-(held('ArrowLeft')?1:0))*proper*2,((held('ArrowUp')?1:0)-(held('ArrowDown')?1:0))*proper*2,((held('KeyQ')?1:0)-(held('KeyE')?1:0))*proper*2);if(held('KeyF'))fire();const thrust=held('Space')?0:((held('KeyW')?1:0)-(held('KeyS')?1:0))*accel,brake=held('Space')?Math.min(accel,Math.acosh(telemetry(player).gamma)/Math.max(proper,.00001)):0;braking=!!brake;plume=brake?-.8:thrust;let force=[0,0,thrust];if(brake){const {T}=staticFrame(player.x),g=telemetry(player).gamma,mag=Math.sqrt(Math.max(0,g*g-1)),a=mag>1e-8?times(plus(T,player.U,-g),brake/mag):[0,0,0,0];force=[player.R,player.V,player.F].map(e=>inner(player.x,a,e))}chaseCamera.advance(proper,force);const demand=Math.min(1,Math.abs(plume)/3);engineVisualLevel+=(demand-engineVisualLevel)*(1-Math.exp(-dt/(demand?.055:.09)));score.setThrust(Math.abs(plume)/3,brake?'brake':thrust<0?'reverse':'forward');
  let remaining=proper;while(remaining>1e-10&&!gameOver){const h=Math.min(.002,remaining),before=structuredClone(player);advance(player,h,brake?0:thrust,brake);if(length(player.x)<=HORIZON*1.0041){endFlight('Your rocket reached the black hole’s event horizon.');break}advanceBeams(before,player);if(fatalTime!==null){let lo=0,hi=h;for(let i=0;i<25;i++){const mid=(lo+hi)/2,test=structuredClone(before);advance(test,mid,brake?0:thrust,brake);if(test.t<fatalTime)lo=mid;else hi=mid}player=structuredClone(before);advance(player,(lo+hi)/2,brake?0:thrust,brake);fatalTime=null;}if(!gameOver){const s=telemetry(player);program.sample({r:s.r,beta:s.beta,tau:player.tau})}remaining-=h;}
  for(const ship of fleet.slice(0,10)){if(!gameOver&&!Number.isFinite(ship.deathTime)&&player.t>=ship.nextFire){npcFire(ship);ship.nextFire=player.t+4+Math.random()*6}}
  if(!gameOver){updateAim();announceMissions();const offer=program.advance(raw);if(offer)offerMission(offer)}
 }else{plume=0;engineVisualLevel=0;score.setThrust(0)}if(gameOver){deathDelay=(now-deathAt)/1000;if(deathDelay>=EXPLOSION_SECONDS)$('gameOverScreen').hidden=false}
 if(ready&&!lost)renderer.poll(!blocked());
 if(ready&&(!blocked()||dirty||bursts.length))dirty=!render(now,dt);requestAnimationFrame(tick)}
$('launchButton').onclick=launch;$('introClose').onclick=nextIntro;$('introContinue').onclick=nextIntro;$('introScreen').addEventListener('cancel',e=>{e.preventDefault();nextIntro()});$('launchSound').onclick=()=>void setSound(!sound);$('musicButton').onclick=()=>void setSound(!sound);
for(const [id,dialog] of [['physicsButton','physicsDialog'],['helpButton','helpDialog'],['pilotButton','pilotDialog'],['expandMapButton','mapDialog']])$(id).onclick=()=>openDialog(dialog);
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());document.querySelectorAll('dialog').forEach(d=>d.addEventListener('close',()=>{clear();last=performance.now()}));$('startButton').onclick=()=>$('helpDialog').close();
$('missionAccept').onclick=acceptMission;$('missionDecline').onclick=()=>$('missionOfferDialog').close();$('missionOfferDialog').addEventListener('close',()=>{pendingMission=null;canvas.focus({preventScroll:true})});$('diracRadioClose').onclick=()=>{dismissRadio();if(!document.querySelector('dialog[open]'))canvas.focus({preventScroll:true})};
document.querySelectorAll('[data-pilot]').forEach(b=>b.onclick=()=>{selectPilot(Number(b.dataset.pilot));$('pilotDialog').close()});document.querySelectorAll('[data-launch-pilot]').forEach(b=>b.onclick=()=>selectPilot(Number(b.dataset.launchPilot)));
$('fireButton').onclick=fire;$('pauseButton').onclick=() =>setPause(!paused);$('touchPause').onclick=()=>setPause(!paused);$('resumeButton').onclick=()=>setPause(false);$('resetButton').onclick=reset;$('retryButton').onclick=reset;$('cameraButton').onclick=()=>setCamera(chase?'cockpit':'chase');$('touchCamera').onclick=$('cameraButton').onclick;$('mapOverlayButton').onclick=()=>{toggleMap();canvas.focus()};$('velocityToggle').onclick=toggleVelocity;$('gridToggle').onclick=()=>{dirty=true;grid=!grid;$('gridToggle').classList.toggle('on',grid);$('gridToggle').setAttribute('aria-checked',String(grid))};$('graphicsQuality').onchange=()=>{dirty=true};$('shipCount').onchange=e=>setShipCount(Number(e.target.value));$('warp').onchange=e=>{warp=Number(e.target.value);notify(`Time warp ${warp}× · ${(warp*1.5).toFixed(1)}× base playback`)};$('thrust').oninput=e=>setAcceleration(Number(e.target.value));$('controlsButton').onclick=()=>{controlsPreference=!$('app').classList.contains('controls-visible');updateControls()};$('fullscreenButton').onclick=()=>{if(document.fullscreenElement)void document.exitFullscreen();else void document.documentElement.requestFullscreen?.()};
document.querySelectorAll('[data-key]').forEach(b=>{b.addEventListener('pointerdown',e=>{if(blocked())return;e.preventDefault();b.setPointerCapture(e.pointerId);touch.set(e.pointerId,b);b.classList.add('pressed');if(b.dataset.key==='KeyF')fire()});for(const event of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(event,e=>{touch.delete(e.pointerId);if(![...touch.values()].includes(b))b.classList.remove('pressed')})});
window.addEventListener('keydown',e=>{if(e.metaKey||e.ctrlKey||e.altKey)return;const form=/INPUT|SELECT|TEXTAREA/.test(e.target.tagName);if(form)return;if(!launched){if(e.code.startsWith('Arrow')){e.preventDefault();selectPilot((pilot+(['ArrowLeft','ArrowUp'].includes(e.code)?4:1))%5)}if(e.code==='Enter'&&!e.repeat){e.preventDefault();launch()}return}if(!$('introScreen').hidden){if(e.code==='Enter'&&!e.repeat){e.preventDefault();nextIntro()}return}if(document.querySelector('dialog[open]')){if(e.code==='KeyM'&&$('mapDialog').open)$('mapDialog').close();return}if(gameOver){if(['Enter','KeyR'].includes(e.code)&&!e.repeat)reset();return}if(!$('diracRadio').hidden&&['Enter','Escape'].includes(e.code)){if(!e.repeat)dismissRadio();e.preventDefault();return}if(['KeyU','KeyD'].includes(e.code)){e.preventDefault();setAcceleration(accel+(e.code==='KeyU'?.1:-.1));return}if(!e.repeat){if(e.code==='KeyP')setPause(!paused);if(e.code==='KeyR')reset();if(e.code==='KeyM')toggleMap();if(e.code==='KeyV')toggleVelocity();if(e.code==='KeyT')lockAim();if(e.code==='Escape'&&!$('flightMap').hidden)toggleMap(false)}if(['KeyW','KeyS','KeyQ','KeyE','KeyF','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();keys.add(e.code);if(e.code==='KeyF')fire()}});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',clear);document.addEventListener('visibilitychange',clear);document.addEventListener('focusin',e=>{if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))clear()});window.addEventListener('resize',()=>{dirty=true;updateControls()});
// A click on the lens-aim marker lines up the nose, a click on a lensed or
// reflected image turns toward that ship's direct image, and any other fires.
function clickTarget(clientX,clientY){const box=canvas.getBoundingClientRect(),x=clientX-box.left,y=clientY-box.top;if(aimMarker&&Math.hypot(x-aimMarker.x,y-aimMarker.y)<26)return {aim:true};const label=labels.find(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom);return label?{ship:label.ship}:null}
canvas.addEventListener('pointerdown',e=>{if(blocked())return;canvas.focus();drag={id:e.pointerId,x:e.clientX,y:e.clientY,distance:0,target:clickTarget(e.clientX,e.clientY)};canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.distance+=Math.hypot(dx,dy);drag.x=e.clientX;drag.y=e.clientY;rotate(player,dx*.003,-dy*.003,0)});canvas.addEventListener('pointerup',()=>{if(drag&&drag.distance<5){if(drag.target?.aim)lockAim();else if(drag.target?.ship)selectImage(drag.target.ship);else fire()}drag=null});canvas.addEventListener('pointercancel',()=>drag=null);
function awaitFirstFrame(){clearTimeout(recoveryTimer);recoveryTimer=setTimeout(()=>{if(!ready){for(const id of ['launchGraphicsStatus','graphicsStatus']){$(id).hidden=false;$(id).querySelector('p').textContent='Graphics did not finish starting. Reload to retry.';const b=$(id).querySelector('button');b.hidden=false;b.onclick=()=>location.reload()}}},15000);const poll=()=>{if(lost)return;if(renderer.isComplete()){clearTimeout(recoveryTimer);ready=true;$('launchButton').disabled=false;$('launchGraphicsStatus').hidden=true;$('graphicsStatus').hidden=true;dirty=true;last=performance.now()}else requestAnimationFrame(poll)};requestAnimationFrame(poll)}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;ready=false;clear();$('graphicsStatus').hidden=false;$('graphicsStatus').querySelector('p').textContent='Restoring flight graphics…';$('launchButton').disabled=true;recoveryTimer=setTimeout(()=>{if(lost){const b=$('graphicsStatus').querySelector('button');b.hidden=false;b.onclick=()=>location.reload()}},12000)});
canvas.addEventListener('webglcontextrestored',()=>{try{renderer.initialize();lost=false;renderer.draw(player,fleet);awaitFirstFrame()}catch{location.reload()}});
// State read-back is useful for scientific inspection and automated validation.
window.adsFlight={getState:()=>({level:2,metric:'Schwarzschild–AdS4',mu:MU,horizon:HORIZON,photonSphere:PHOTON_SPHERE,launched,paused,gameOver,storyVisible:!$('introScreen').hidden,storyParagraph:$('introScreen').hidden?null:intro+1,storyParagraphs:introPages.length,pilot,ships:fleet.length,shots,kills,beams:beams.length,velocityArrow,flightProgram:program.getState(),rewards:[...rewards],radioVisible:!$('diracRadio').hidden,selectedImageShip:selectedShip?.id??null,lensAim:aim?{ship:aim.ship.id,turn:Math.abs(aim.phi)/(2*Math.PI),seconds:aim.delay*L_SECONDS}:null,removedShips:fleet.filter(s=>s.vanished).length,fps,telemetry:telemetry(player),globalTime:player.t,properTime:player.tau,renderer:{ready,lost,style:'shared-level-1',playerModel:'3d-stock-hull',width:canvas.width,height:canvas.height,frames:renderer?.frames??0,images:renderer?.images.length??0,quality:$('graphicsQuality').value,pixelBudget:renderer?.resolution.budget,minimumPixels:renderer?.resolution.floor,maximumPixels:renderer?.resolution.ceiling}}),launch,fire,setPause,reset,selectPilot,setCamera,setShipCount,lockAim,acceptMission};
selectPilot(0);updateControls();updateUi();try{rocketModel=new RocketModel();renderer=new BlackHoleRenderer(canvas,[...new Set(allShips.map(s=>s.r))]);renderer.draw(player,fleet);awaitFirstFrame();drawMaps();requestAnimationFrame(tick)}catch(error){console.error(error);for(const id of ['launchGraphicsStatus','graphicsStatus']){$(id).hidden=false;$(id).querySelector('p').textContent='WebGL 2 graphics could not start. Reload to retry.';const b=$(id).querySelector('button');b.hidden=false;b.onclick=()=>location.reload()}}
