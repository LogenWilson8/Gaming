// Synthetic box edge 1.35 m behind the rider, visible for the middle second.
import * as THREE from 'three';
import { ChaseCamera } from '../src/camera/chaseCamera';
for (const dynamic of [0,1]) for (const fps of [30,60,120]) {
 const cam=new THREE.PerspectiveCamera(60,2.17,0.05,500);
 const chase=new ChaseCamera(cam,()=>0);
 chase.dynamic=dynamic;
 const centre=new THREE.Vector3(0,0.9,0);
 const low=centre.clone();low.y-=0.55;
 const r={state:'ride',speed:0,position:centre,renderPosition:centre,velocity:new THREE.Vector3(),heading:new THREE.Vector3(0,0,1),headPos:centre,carveAccel:0,compress:0,edge:0,airTime:0,airTimeLeft:0,jumpHold:0,yaw:0,rails:[]};
 let wall=false;
 const blocked=(a: THREE.Vector3,b: THREE.Vector3)=>wall && b.z < -1.35 && a.y+(b.y-a.y)*(-1.35/b.z)<1.28;
 chase.clearance=(a,b)=>a.distanceTo(b)*(blocked(a,b)?-1.35/b.z:1);
 let bad=0;
 for(let i=0;i<fps*3;i++){
 wall=i>=fps && i<fps*2;
 chase.update(1/fps,r as never);
 if(!Number.isFinite(cam.position.y))throw Error('NaN');
 if(blocked(low,cam.position)||blocked(centre,cam.position))bad++;
 }
 console.log(dynamic?'Cinematic':'Steady',fps,'blocked frames',bad);
 if (bad) throw Error("Rider obscured by box");
}

// A steep descent used to reset the aim spring at 3 m of vertical lag,
// producing a one-frame tilt just before touchdown despite smooth travel.
for (const fps of [30, 60, 120]) {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 500);
  const chase = new ChaseCamera(cam, () => null);
  const centre = new THREE.Vector3(0, 30, 0);
  const velocity = new THREE.Vector3(0, 0, 17);
  const rider = { state: 'air', speed: 17, position: centre, renderPosition: centre,
    velocity, heading: new THREE.Vector3(0, 0, 1), airTime: 0, airTimeLeft: 0,
    yaw: 0, stance: 1, jumpHold: 0, rails: [] };
  const previous = cam.quaternion.clone();
  let peak = 0;
  for (let i = 0; i <= fps * 2; i++) {
    const t = i / fps;
    velocity.y = -9.81 * t;
    centre.addScaledVector(velocity, 1 / fps);
    rider.airTime = t;
    rider.airTimeLeft = 2 - t;
    chase.update(1 / fps, rider as never);
    if (i > fps) peak = Math.max(peak, previous.angleTo(cam.quaternion) * fps);
    previous.copy(cam.quaternion);
  }
  console.log('Descent', fps, 'peak rad/s', peak);
  if (!(peak < 1.8)) throw Error('Camera snapped on continuous descent');
}
