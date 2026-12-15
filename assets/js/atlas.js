import * as T from "../vendor/three-0.160.0.min.js";

import {corticalSurface, surfaceNodes} from "./surface.js";

const $ = id => document.getElementById(id);
const canvas = $("cortex");
const trace = $("trace");
const context = trace.getContext("2d");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const state = {mode:"SEEG", running:!reduced, time:0, depth:16, contact:0, sensor:0, region:0, placing:false};
const modes = {
  SEEG:{title:"Contact potential", unit:"µV", window:2, range:65},
  MEG:{title:"Sensor field", unit:"fT", window:2, range:110},
  fMRI:{title:"BOLD response", unit:"%", window:24, range:3}
};
const vec = (x,y,z) => new T.Vector3(x,y,z);
const clamp = T.MathUtils.clamp;
const scene = new T.Scene();
const brain = new T.Group();
scene.add(brain);
const camera = new T.PerspectiveCamera(30,1,0.05,30);
const homeRotation = [-0.18,-0.46,-0.15];
brain.rotation.set(...homeRotation);
const hero = $("hero");
let spinning=false, dirty=true;
let renderer, mesh, lattice, positions, baseColors, colors, neighbors;
let zoom=1, activeWave=null, stimulus=null, insertionStart=null;
const pin = document.querySelector(".pin");
const entry=vec(0,0,0), inward=vec(0,0,0);
const sources=[vec(-.63,.26,.56),vec(.34,.56,.51),vec(.75,-.18,.53)];
const regionNames=["Frontal","Parietal","Occipital"];
const sensorPositions=Array.from({length:24},(_,i)=>{
  const y=1-2*(i+.5)/24, r=Math.sqrt(1-y*y), a=i*2.4;
  return vec(1.34*r*Math.cos(a),1.02*y,1.05*r*Math.sin(a));
});
const sensorGroup=new T.Group(), probe=new T.Group();
brain.add(sensorGroup,probe);
const sensorGeo=new T.SphereGeometry(.026,12,8);
sensorPositions.forEach((pos,i)=>{
  const s=new T.Mesh(sensorGeo,new T.MeshBasicMaterial({color:0x89bacc}));
  s.position.copy(pos);s.userData.index=i;sensorGroup.add(s);
});
const lead=new T.Mesh(new T.CylinderGeometry(.006,.006,1,10),new T.MeshBasicMaterial({color:0xffc6a9,depthTest:false,transparent:true,opacity:.9}));
lead.renderOrder=5; probe.add(lead);
const contactGeo=new T.SphereGeometry(.019,14,10);
const contacts=Array.from({length:4},()=>{
  const dot=new T.Mesh(contactGeo,new T.MeshBasicMaterial({color:0xb5c3ae,depthTest:false}));
  dot.renderOrder=6;probe.add(dot);return dot;
});
const tip=new T.Mesh(new T.SphereGeometry(.026,16,12),new T.MeshBasicMaterial({color:0xd0bdf8}));
brain.add(tip);

function positionProbe(fraction=1){
  const length=fraction*state.depth/78;
  const end=entry.clone().addScaledVector(inward,length);
  const outside=entry.clone().addScaledVector(inward,-.18);
  lead.position.lerpVectors(outside,end,.5);
  lead.scale.y=outside.distanceTo(end);
  lead.quaternion.setFromUnitVectors(vec(0,1,0),inward);
  contacts.forEach((c,i)=>{
    c.position.copy(entry).addScaledVector(inward,(i+1)*length/4);
    c.material.color.set(i===state.contact?0xffefe0:0xff764c);
    c.scale.setScalar(i===state.contact?1.4:.8);
  });
}
function selectVertex(i,animate=false){
  entry.fromBufferAttribute(positions,i);
  inward.copy(entry).multiplyScalar(-1).normalize();
  insertionStart=animate&&!reduced?performance.now():null;
  positionProbe(insertionStart===null?1:0);
}
const point=vec(0,0,0);
function nearest(target){
  let best=Infinity,index=0;
  for(let i=0;i<positions.count;i++){
    const d=point.fromBufferAttribute(positions,i).distanceToSquared(target);
    if(d<best){best=d;index=i;}
  }
  return index;
}

// Synthetic sources share a phase across contacts. Each modality uses its own spatial weighting.
const tau=Math.PI*2;
function neural(t,k){
  return .52*Math.sin(t*tau*(6.4+k)+.7*k)+.27*Math.sin(t*tau*(13.3+k*.7)+Math.sin(t*2))+.14*Math.sin(t*tau*(23+k))+.07*Math.sin(t*tau*39.2+.8*k);
}
function bold(t,k){
  const x=((t+36+k*2.2)%12)/1.1;
  return 2.25*(x**4*Math.exp(4-x)/256)-.28*Math.exp(-((x-9)**2)/2);
}
function signal(t){
  const elapsed=stimulus?t-stimulus.time:-1;
  if(state.mode==="fMRI"){
    const evoked=elapsed>=0&&elapsed<12 ? 1.4*(elapsed/4)**3*Math.exp(3-.75*elapsed)*Math.exp(-sources[state.region].distanceToSquared(stimulus.point)/.18) : 0;
    return bold(t,state.region)+evoked;
  }
  const isMEG=state.mode==="MEG";
  const p=isMEG?sensorPositions[state.sensor]:contacts[state.contact].position;
  let v=0;
  sources.forEach((s,k)=>{
    const dx=p.x-s.x,dy=p.y-s.y,dz=p.z-s.z,d2=dx*dx+dy*dy+dz*dz;
    const weight=isMEG?(dy*.7+dz*.5-dx*.3)/(.5+d2)**1.5:1/(.23+d2);
    v+=neural(t,k)*weight*(isMEG?85:16);
  });
  if(elapsed>=0&&elapsed<1.2){
    const distance=p.distanceTo(stimulus.point);
    const local=elapsed-distance*.12;
    if(local>=0)v+=Math.exp(-distance*1.6-local*6)*Math.sin(tau*local*16)*(isMEG?80:50);
  }
  return v;
}

// Propagate through adjacent mesh vertices. Earlier vertices recover behind the wavefront.
function excite(origin){
  stimulus={point:vec(0,0,0).fromBufferAttribute(positions,origin),time:state.time};
  const times=new Map([[origin,0]]), queue=[origin];
  for(let k=0;k<queue.length;k++){
    const i=queue[k], hop=times.get(i);
    if(hop>=12)continue;
    for(const j of neighbors[i])if(!times.has(j)){times.set(j,hop+1);queue.push(j);}
  }
  activeWave={times,start:performance.now()/1000};
}
const tint=new T.Color(), warm=new T.Color(0xff642b), cool=new T.Color(0xff7338);
function paint(now){
  colors.array.set(baseColors);
  if(state.mode==="fMRI"){
    const source=sources[state.region], amplitude=clamp(signal(state.time)/2.25,0,1);
    for(let i=0;i<positions.count;i++){
      const d=point.fromBufferAttribute(positions,i).distanceToSquared(source);
      const intensity=Math.exp(-d/.07)*amplitude;
      if(intensity<.012)continue;
      tint.fromArray(baseColors,3*i).lerp(warm,intensity);
      colors.setXYZ(i,tint.r,tint.g,tint.b);
    }
  }
  if(activeWave){
    const age=now-activeWave.start;
    for(const [i,hop] of activeWave.times){
      const dt=age-hop*.085;
      if(dt<0||dt>.29)continue;
      tint.fromBufferAttribute(colors,i).lerp(cool,Math.sin(Math.PI*dt/.29)*(1-hop*.035));
      colors.setXYZ(i,tint.r,tint.g,tint.b);
    }
    if(age>1.35)activeWave=null;
  }
  colors.needsUpdate=true;
}
function drawTrace(){
  const {width:w,height:h}=trace.getBoundingClientRect();
  if(!w||!h)return;
  const dpr=Math.min(devicePixelRatio,2);
  if(trace.width!==Math.round(w*dpr)||trace.height!==Math.round(h*dpr)){
    trace.width=Math.round(w*dpr);trace.height=Math.round(h*dpr);
  }
  context.setTransform(dpr,0,0,dpr,0,0);
  context.clearRect(0,0,w,h);
  const m=modes[state.mode];
  context.lineWidth=1.5;
  context.strokeStyle=state.mode==="fMRI"?"#c9b2fa":state.mode==="MEG"?"#85dfd9":"#ff896e";
  context.beginPath();
  let endpoint;
  for(let i=0;i<=Math.ceil(w);i++){
    const value=signal(state.time-m.window+i/w*m.window);
    const y=h*(state.mode==="fMRI"?.82:.5)-clamp(value/m.range,-1,1)*h*(state.mode==="fMRI"?.78:.47);
    if(i===0)context.moveTo(i,y);else context.lineTo(i,y);
    endpoint=y;
  }
  context.stroke();
  context.beginPath();context.arc(w-3,endpoint,3,0,tau);
  context.fillStyle=context.strokeStyle;context.fill();
  $("reading").textContent=signal(state.time).toFixed(state.mode==="fMRI"?2:1)+" "+m.unit;
}
function markSelection(){
  probe.visible=state.mode==="SEEG";sensorGroup.visible=state.mode==="MEG";tip.visible=state.mode==="fMRI";
  tip.position.copy(sources[state.region]);
  sensorGroup.children.forEach((s,i)=>{s.scale.setScalar(i===state.sensor?1.7:1);s.material.color.set(i===state.sensor?0xffad87:0x84e1db);});
  positionProbe();
  $("pin-label").textContent=$("channel").selectedOptions[0]?.textContent||"";
}
function placeMode(on){
  state.placing=on;
  $("place").setAttribute("aria-pressed",String(on));
  $("place").querySelector("span").textContent=on?"Cancel":"Place probe";
  canvas.classList.toggle("placing",on);
  if(on)setSpin(false);
}
function changeMode(mode){
  state.mode=mode;hero.dataset.signal=mode;activeWave=null;placeMode(false);
  document.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
  $("settings").hidden=mode!=="SEEG";
  $("signal-name").textContent=modes[mode].title;
  $("window").textContent=modes[mode].window+" s window";
  const options=mode==="SEEG"?contacts.map((_,i)=>"Contact A"+(i+1)):mode==="MEG"?sensorPositions.map((_,i)=>"M"+String(i+1).padStart(2,"0")):regionNames;
  $("channel").replaceChildren(...options.map((s,i)=>new Option(s,String(i))));
  $("channel").selectedIndex=mode==="SEEG"?state.contact:mode==="MEG"?state.sensor:state.region;
  markSelection();if(mesh)paint(performance.now()/1000);drawTrace();
}
function playback(){
  const name=state.running?"Pause signal":"Play signal";
  $("pause").setAttribute("aria-label",name);$("pause").title=name;
  $("pause").querySelector("use").setAttribute("href","/assets/vendor/icons.svg#"+(state.running?"Pause":"Play"));
  $("live").classList.toggle("paused",!state.running);
  $("live").textContent=state.running?"Running":"Paused";
}
function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  renderer.setSize(w,h,false);camera.aspect=w/h;
  const widthFit=hero.classList.contains("expanded")?4.66:5.23;
  camera.position.z=Math.max(3.59,widthFit/camera.aspect)/zoom;
  camera.updateProjectionMatrix();
  dirty=true;
  drawTrace();
}
function updatePin(){
  const p=state.mode==="SEEG"?entry:state.mode==="MEG"?sensorPositions[state.sensor]:sources[state.region];
  const projected=p.clone().applyMatrix4(brain.matrixWorld);
  const rear=projected.z<-.04;
  projected.project(camera);
  pin.hidden=rear||Math.abs(projected.x)>.95||Math.abs(projected.y)>.95;
  // Aim the label inward near a viewport edge, keeping it clear of the wordmark.
  pin.classList.toggle("right",(1+projected.x)*canvas.clientWidth/2<175);
  pin.classList.toggle("below",(1-projected.y)*canvas.clientHeight/2<72);
  pin.style.left=(50+projected.x*50)+"%";pin.style.top=(50-projected.y*50)+"%";
}
const ray=new T.Raycaster();
function pick(x,y){
  dirty=true;
  const r=canvas.getBoundingClientRect();
  ray.setFromCamera({x:(x-r.left)/r.width*2-1,y:1-(y-r.top)/r.height*2},camera);
  if(state.mode==="MEG"){
    const [sensor]=ray.intersectObjects(sensorGroup.children,false);
    if(sensor){state.sensor=sensor.object.userData.index;$("channel").selectedIndex=state.sensor;markSelection();drawTrace();return;}
  }
  const [hit]=ray.intersectObject(mesh,false);
  if(!hit)return;
  const vertex=nearest(brain.worldToLocal(hit.point));
  if(state.mode==="SEEG"&&state.placing){selectVertex(vertex,true);placeMode(false);}
  if(state.mode==="fMRI"){
    const distances=sources.map(s=>s.distanceToSquared(hit.point));
    state.region=distances.indexOf(Math.min(...distances));$("channel").selectedIndex=state.region;markSelection();
  }
  excite(vertex);
}
function setSpin(enabled){
  spinning=enabled;
  $("spin").setAttribute("aria-pressed",String(enabled));
  $("spin").title=enabled?"Stop rotation":"Auto-rotate";
}

function expand(enabled){
  hero.classList.toggle("expanded",enabled);
  document.body.classList.toggle("expanded-view",enabled);
  const button=$("expand");
  button.title=enabled?"Exit expanded view":"Expand atlas";
  button.setAttribute("aria-label",button.title);
  button.querySelector("use").setAttribute("href","/assets/vendor/icons.svg#"+(enabled?"Minimize":"Maximize"));
  document.querySelectorAll(".mast,.research,.foot").forEach(el=>el.inert=enabled);
  button.focus({preventScroll:true});
  resize();
}

function bind(){
  $("spin").onclick=()=>{placeMode(false);setSpin(!spinning);};
  $("expand").onclick=()=>expand(!hero.classList.contains("expanded"));
  document.addEventListener("keydown",e=>{
    if(e.key!=="Escape")return;
    if(state.placing)placeMode(false);
    else if(hero.classList.contains("expanded"))expand(false);
  });
  const meshButton=$("mesh-view");
  meshButton.onclick=()=>{
    lattice.visible=!lattice.visible;
    meshButton.setAttribute("aria-pressed", String(lattice.visible));
    meshButton.title=lattice.visible?"Hide cortical mesh":"Show cortical mesh";
  };
  document.querySelectorAll("[data-mode]").forEach(b=>b.onclick=()=>changeMode(b.dataset.mode));
  $("channel").onchange=e=>{
    const key={SEEG:"contact",MEG:"sensor",fMRI:"region"}[state.mode];
    state[key]=e.target.selectedIndex;markSelection();paint(performance.now()/1000);drawTrace();
  };
  $("depth").oninput=e=>{state.depth=Number(e.target.value);$("depth-value").value=state.depth+" mm";positionProbe();drawTrace();};
  $("place").onclick=()=>{placeMode(!state.placing);if(state.placing){canvas.focus({preventScroll:true});canvas.scrollIntoView({block:"nearest"});}};
  $("pause").onclick=()=>{state.running=!state.running;playback();};
  $("reset-view").onclick=()=>{setSpin(false);zoom=1;brain.rotation.set(...homeRotation);resize();placeMode(false);};
  for(const [id,delta] of [["zoom-in",.1],["zoom-out",-.1]])$(id).onclick=()=>{zoom=clamp(zoom+delta,.75,1.22);resize();};
  let drag=null;
  canvas.onpointerdown=e=>{if(e.button!==0||!e.isPrimary)return;setSpin(false);drag={id:e.pointerId,x:e.clientX,y:e.clientY,baseX:brain.rotation.x,baseY:brain.rotation.y,moved:false};canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    drag.moved ||= Math.hypot(dx,dy)>4;
    if(drag.moved){brain.rotation.y=drag.baseY+dx*.007;brain.rotation.x=clamp(drag.baseX+dy*.007,-1.35,1.35);}
  };
  canvas.onpointerup=e=>{if(drag?.id===e.pointerId&&!drag.moved)pick(e.clientX,e.clientY);drag=null;};
  canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null;};
  canvas.onkeydown=e=>{
    if(e.key.startsWith("Arrow")){
      e.preventDefault();setSpin(false);
      if(e.key==="ArrowLeft"||e.key==="ArrowRight")brain.rotation.y+=e.key==="ArrowLeft"?-.13:.13;
      else brain.rotation.x=clamp(brain.rotation.x+(e.key==="ArrowUp"?-.13:.13),-1.35,1.35);
    }else if(e.key==="Enter"){const r=canvas.getBoundingClientRect();pick(r.left+r.width/2,r.top+r.height/2);}

  };
}
async function init(){
  const response=await fetch("/assets/atlas/fsaverage5.bin");
  if(!response.ok)throw Error("Surface unavailable");
  const data=await response.arrayBuffer(),head=new Uint32Array(data,0,2),count=head[0];
  const xyz=new Float32Array(data,8,count*3),sulc=new Float32Array(data,8+count*12,count);
  const faces=new Uint16Array(data,8+count*16,head[1]);
  const geom=new T.BufferGeometry();
  positions=new T.Float32BufferAttribute(new Float32Array(count*3),3);
  baseColors=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const [x,y,z]=xyz.subarray(3*i,3*i+3);
    positions.setXYZ(i,-(y+18)/78,(z-15)/78,-x/78);
    const v=clamp(.39-sulc[i]*.29,.035,.83);
    tint.setRGB(v*.72,v*.88,v).toArray(baseColors,i*3);
  }
  colors=new T.BufferAttribute(baseColors.slice(),3);
  geom.setAttribute("position",positions);geom.setAttribute("color",colors);geom.setIndex(new T.BufferAttribute(faces,1));geom.computeVertexNormals();
  mesh=corticalSurface(geom);
  brain.add(mesh,surfaceNodes(geom,Math.min(devicePixelRatio,2)));
  // Use the same indexed surface for the overlay so the lattice follows every sulcus.
  lattice=new T.Mesh(geom,new T.MeshBasicMaterial({wireframe:true,color:0xb1dfed,transparent:true,opacity:.34,depthWrite:false}));
  lattice.visible=false;brain.add(lattice);
  neighbors=Array.from({length:count},()=>new Set());
  for(let i=0;i<faces.length;i+=3){
    for(let j=0;j<3;j++){const a=faces[i+j],b=faces[i+(j+1)%3];neighbors[a].add(b);neighbors[b].add(a);}
  }
  sources.forEach(s=>s.fromBufferAttribute(positions,nearest(s)));
  selectVertex(nearest(vec(-.47,.29,.78)));
  renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"low-power"});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0,0);
  bind();resize();changeMode(state.mode);playback();new ResizeObserver(resize).observe(canvas.parentElement);
  let previous=performance.now(),lastPaint=0,wasWave=false;
  let lastX, lastY;
  // Only the waveform needs continuous updates while the surface is still.
  hero.addEventListener("input",()=>{dirty=true;});
  hero.addEventListener("click",()=>{dirty=true;});
  hero.addEventListener("change",()=>{dirty=true;});
  const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;});
  let visible=true;observer.observe(hero);
  function frame(now){
    requestAnimationFrame(frame);
    const dt=Math.min((now-previous)/1000,.15);previous=now;
    if(document.hidden||!visible)return;
    if(spinning)brain.rotation.y+=dt*.23;
    if(insertionStart!==null){
      dirty=true;
      const progress=clamp((now-insertionStart)/420,0,1);
      positionProbe(progress*(2-progress));
      if(progress===1)insertionStart=null;
    }
    if(state.running)state.time+=dt;
    if(now-lastPaint>40){
      if(activeWave||wasWave||(state.running&&state.mode==="fMRI")){paint(now/1000);dirty=true;}
      wasWave=!!activeWave;if(state.running||dirty)drawTrace();lastPaint=now;
    }
    if(dirty||brain.rotation.x!==lastX||brain.rotation.y!==lastY){
      renderer.render(scene,camera);
      updatePin();
      dirty=false;lastX=brain.rotation.x;lastY=brain.rotation.y;
    }
  }
  renderer.render(scene,camera);$("poster").hidden=true;
  requestAnimationFrame(frame);
}
init().catch(()=>{
  hero.classList.add("static-view");
  $("atlas-status").hidden=false;$("atlas-status").textContent="Static cortical view. Interactive signals are unavailable.";
  document.querySelectorAll(".console button,.console input,.console select,.view-tools button").forEach(b=>b.disabled=true);
  $("live").textContent="Offline";canvas.hidden=true;pin.hidden=true;
});
