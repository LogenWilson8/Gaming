import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SolidKind } from '../rider/splat';
import { caves, gaps, forks, FINISH, HALF, lineAt, lines, pitch } from './countryTerrain';
import { mulberry32 } from './noise';

type Point = [number, number, number];
const steel = 0x254052, rust = 0xe54729, blue = 0x00799c, gold = 0xffb729, white = 0xfafcff;
const { smoothstep: smooth, lerp } = THREE.MathUtils;

export function landmarks(frame: THREE.Group, snow: THREE.PlaneGeometry,
  floor: (x: number, z: number) => number, world: RAPIER.World,
  R: typeof RAPIER, solids: Map<number, SolidKind>, materials: THREE.MeshStandardMaterial[]) {
  const random = mulberry32(124), tint = snow.getAttribute('color');
  const kit: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex), n = g.getAttribute('position').count;
    const rgb = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) rgb.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', rgb);
    return g;
  };
  function box(x: number, y: number, z: number, w: number, h: number, d: number,
    color: number, angle = 0, solid = false) {
    const g = new THREE.BoxGeometry(w,h,d).rotateZ(angle).translate(x,y,z);
    kit.push(paint(g, color));
    if (solid) {
      const p = new THREE.Vector3(x,y,z).applyQuaternion(frame.quaternion);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),angle).premultiply(frame.quaternion);
      solids.set(world.createCollider(R.ColliderDesc.cuboid(w/2,h/2,d/2)
        .setTranslation(p.x,p.y,p.z).setRotation(q)).handle, 'wall');
    }
  }
  function beam(a: Point, b: Point, size: number, color: number) {
    const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    const mid = new THREE.Vector3(...a).addScaledVector(dir,.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),dir.normalize());
    const g = new THREE.BoxGeometry(size,size,mid.distanceTo(new THREE.Vector3(...a))*2);
    kit.push(paint(g.applyQuaternion(q).translate(mid.x,mid.y,mid.z),color));
  }
  function wash(x: number, z: number, r: number, g: number, b: number) {
    const k = (z + 20) * (2 * HALF + 1) + x + HALF;
    tint.setXYZ(k, tint.getX(k)*r, tint.getY(k)*g, tint.getZ(k)*b);
  }

  // A ring runs up the inside wall, over the vault, then back across
  // the snowcap. Close both portals around the opening. Collision uses
  // these exact faces, keeping the centre and both shoulders passable.
  const granite = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.94});
  materials.push(granite);
  for (const [cx, start, length] of caves) {
    const pos: number[] = [], idx: number[] = [], colors: number[] = [];
    const count = Math.ceil(length/5), n = 14;
    for (let j = 0; j <= count; j++) {
      const z = start + j * length/count;
      const h = floor(cx,z), cap = 16 + random()*3;
      const ring = [[-12,-9],[-12,4],[-9,9],[-4,11],[4,11],[9,9],[12,4],[12,-9],
        [21,-9],[19,7],[14,cap-4],[3,cap+2],[-12,cap],[-20,6]];
      for (let i = 0; i < n; ++i) {
        const [x,y] = ring[i];
        pos.push(cx + x + random()*1.6-.8, h + y + random(), z + random()*2);
        const c = new THREE.Color(i >= 10 && i <= 12 ? white : i < 8 ? 0x4a677e : 0x625958);
        c.multiplyScalar(.62 + random()*.48);
        colors.push(c.r,c.g,c.b);
        if (j) {
          const a = (j-1)*n+i, b = (j-1)*n + (i+1)%n;
          idx.push(a,b,a+n, b,b+n,a+n);
        }
      }
    }
    for (const k of [0, n * count]) {
      const faces = [[0,1,13],[1,2,13],[2,12,13],[2,3,12],[3,11,12],[3,4,11],
        [4,10,11],[4,5,10],[5,9,10],[5,6,9],[6,7,9],[7,8,9]];
      for (const [a,b,c] of faces) idx.push(k+a,k+(k?c:b),k+(k?b:c));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setIndex(idx);
    const faces = geo.toNonIndexed();
    faces.computeVertexNormals();
    const shell = new THREE.Mesh(faces,granite);
    shell.receiveShadow = shell.castShadow = true;
    frame.add(shell);
    solids.set(world.createCollider(R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx))
      .setRotation(frame.quaternion)).handle,'rock');
    for (let j = -5; j < length+7; ++j) for (let x = -20; x <= 20; ++x) {
      const dark = smooth(Math.min(j,length-j),-5,8)*(1-smooth(Math.abs(x),13,20));
      wash(cx+x,start+j,1-.81*dark,1-.68*dark,1-.48*dark);
    }
    for (let j = 2; j < length; j += 9) for (const side of [-1,1]) {
      const z = start+j, x = cx+side*10;
      box(x, floor(x,z)+1.3,z,.15,2.8,.15,steel);
      box(x, floor(x,z)+2.55,z,.31,.62,.31,gold);
    }
  }

  for (const [cx, lip] of gaps) {
    for (let t = 3; t <= 21; ++t) for (let x = -13; x <= 13; ++x) {
      const ice = smooth(Math.min(t-3,21-t),0,4)*(1-smooth(Math.abs(x),7,14));
      wash(cx+x,lip+t,1-.95*ice,1-.68*ice,1-.43*ice);
    }
    for (const side of [-1,1]) {
      const x = cx + side * 9, y = floor(x,lip);
      box(x,y+1.5,lip,.11,3.1,.11,steel);
      box(x+side*.8,y+2.6,lip,1.6,.9,.05,rust);
      box(x+side*.8,y+2.6,lip-.03,.3,.9,.03,white);
    }
  }
  for (const [x,z] of forks) for (const side of [-1,1]) {
    const y = floor(x+2,z-13)+2.6;
    if (side < 0) box(x+2,y-1.35,z-13,.1,2.8,.1,steel);
    beam([x+2,y,z-13],[x+2+side*1.5,y+.9,z-13],.23,gold);
    box(x+2+side*1.55,y+.57,z-13,.22,.8,.22,gold);
    box(x+2+side*1.18,y+.92,z-13,.92,.21,.22,gold);
  }

  // Trail names face the approaching rider. Reuse the two enamel plates
  // at each big junction instead of allocating a texture per sign.
  for (const side of [-1, 1]) {
    const plate = document.createElement('canvas');
    plate.width = 512; plate.height = 128;
    const brush = plate.getContext('2d')!;
    brush.fillStyle = side < 0 ? '#08779b' : '#f4aa16';
    brush.fillRect(0, 0, 512, 128);
    brush.fillStyle = side < 0 ? 'white' : '#122d41';
    brush.font = 'italic 900 67px sans-serif';
    brush.textAlign = 'center';
    brush.fillText(side < 0 ? 'BLUE ICE' : 'GOLD FIR', 256, 87);
    brush.beginPath();
    brush.moveTo(256 - side*242, 64);
    brush.lineTo(256 - side*194, 24);
    brush.lineTo(256 - side*194, 104);
    brush.fill();
    const texture = new THREE.CanvasTexture(plate);
    texture.colorSpace = THREE.SRGBColorSpace;
    const panels = [];
    for (const z of [23, 541, 1365, 1950, 2670, 3190, 3800, 4205, 4600]) {
      const x = side * (z === 23 ? 6 : 9), y = floor(x,z);
      box(x,y+1.45,z,.25,3.15,.24,0x593b30,0,true);
      box(x,y+2.52,z,4.35,1.22,.19,steel);
      box(x,y+3.16,z,4.56,.14,.32,white);
      panels.push(new THREE.PlaneGeometry(4.2,1.05).rotateY(Math.PI).translate(x,y+2.52,z-.19));
    }
    frame.add(new THREE.Mesh(mergeGeometries(panels),new THREE.MeshBasicMaterial({map:texture})));
  }

  // Slalom pennants and the two different groomed tracks trace each
  // bend. Leave the crossings open so the rider can swap lines.
  for (let i=0; i<lines.length; ++i) {
    const line = lines[i], side = i ? 1 : -1;
    for (let z=28; z<FINISH-92; z+=38) {
      if (caves.some(([x,a,len]) => x*side>0 && z>a-8 && z<a+len+8)) continue;
      const x = lineAt(line,z)+side*9, h = floor(x,z);
      box(x,h+1.27,z,.085,2.8,.085,steel);
      box(x+side*.39,h+2,z,.8,1.28,.06,i ? gold : blue);
      box(x+side*.39,h+2.3,z-.04,.8,.21,.035,white);
    }
    for (let z=22; z<FINISH-36; z++) {
      const x = Math.round(lineAt(line,z));
      for (let j=-8; j<=8; j++) {
        const a = smooth(Math.abs(j),4,8);
        wash(x+j,z,lerp(.84,1,a),lerp(.94,1,a),1);
      }
    }
  }

  // Twin suspended chairs cross overhead. Support towers stay outside
  // the powder lines. The two moving strands turn around end wheels.
  const spans = [[-86, -5, 86, 187], [86, 491, -86, 727], [-86, 1540, 86, 1770],
    [86, 2520, -86, 2740], [-86, 3095, 86, 3260], [86, 3765, -86, 4025],
    [-86, 4655, 86, 4870], [86, 4895, -86, 5095]];
  const lifts = spans.map(([x,z,b,end]) => {
    const dx = b-x, dz = end-z, len = Math.hypot(dx,dz), ax = dz/len, az = -dx/len;
    let h = 0;
    for (let i=0; i<=60; ++i) h = Math.max(h, floor(x+dx*i/60,z+dz*i/60)+16);
    for (const t of [0,1]) {
      const a = x+dx*t, c = z+dz*t, y = floor(a,c)-1;
      box(a,(h+y)/2,c,1.25,h-y,1.25,steel,0,true);
      box(a,y+2,c,1.4,4,1.4,rust,0,true);
      beam([a-ax*3,h-.55,c-az*3],[a+ax*3,h-.55,c+az*3],.8,steel);
      kit.push(paint(new THREE.CylinderGeometry(2,2,.44,16).translate(a,h,c),rust));
      box(a,h+1,c,5,1.6,4,steel);
      box(a,h+1.9,c,5.4,.33,4.4,white);
    }
    for (const side of [-2,2]) {
      const a = x+ax*side, c = z+az*side;
      for (let i=0; i<12; ++i) {
        const l=i/12, r=(i+1)/12;
        beam([a+dx*l,h-14*l*(1-l),c+dz*l],[a+dx*r,h-14*r*(1-r),c+dz*r],.115,steel);
      }
    }
    return {x,z,h,dx,dz,ax,az,len,loop:2*len+4*Math.PI,yaw:Math.atan2(dx,dz)};
  });
  const mat = new THREE.MeshStandardMaterial({vertexColors:true});
  const chair = mergeGeometries([
    paint(new THREE.BoxGeometry(.11,2.8,.11).translate(0,-1.4,0),steel),
    paint(new THREE.BoxGeometry(2.7,.19,.86).translate(0,-2.8,0),rust),
    paint(new THREE.BoxGeometry(2.7,.78,.18).translate(0,-2.4,-.38),steel),
    paint(new THREE.BoxGeometry(2.7,.12,.15).translate(0,-2,.44),gold),
  ]);
  const chairs = new THREE.InstancedMesh(chair,mat,lifts.length*30);
  chairs.frustumCulled = false;
  frame.add(chairs);
  const pose = new THREE.Object3D();
  let time = 0;

  // A high truss spans the final jump and a broad secondary finish.
  const y = floor(0,FINISH);
  for (let x=-42;x<42;++x) for (let row=0;row<4;row++) {
    if ((x+row)%2) wash(x,FINISH+row-2,.07,.18,.24);
  }
  for (const side of [-1,1]) {
    const x = side*43;
    box(x,y+8,FINISH,1.3,20,1.3,steel,0,true);
    box(x,y+2,FINISH,1.6,5,1.6,rust,0,true);
    for (let i=0; i<10; ++i) {
      const z = FINISH - 9*i, a = side*(39+.8*i), h = floor(a,z);
      box(a,h+3,z,.18,6.2,.18,steel);
      box(a,h+4,z,1.5,4,.1,i%2 ? rust : blue);
      box(a,h+5,z-.1,1.55,.35,.1,white);
    }
    for (let i=0;i<4;i++) {
      const a=side*(60+8*(i%2)),z=FINISH+8+i*27,h=floor(a,z);
      const wood = i%2 ? 0x834530 : 0x533127;
      box(a,h+3,z,14,12,15,wood,0,true);
      box(a,h+.6,z,14.3,2,15.2,0x52576a);
      box(a,h+4.4,z,14.4,.34,15.4,0x271b17);
      box(a,h+9.5,z,10,1.3,15,wood);
      box(a+4,h+11,z+3,1.5,5,1.4,0x414758);
      box(a+4,h+13.5,z+3,1.8,.3,1.7,white);
      box(a,h+2.45,z-7.56,2.4,4.5,.16,0x201d24);
      for (const face of [-1,1]) {
        box(a+face*4,h+10,z,9.5,.86,18,white,-face*.38,true);
        for (let j=-1;j<=1;j++) box(a+face*7.02,h+6,z+j*4,.15,2,2,gold);
      }
      for (let j=-1;j<=1;j++) {
        box(a+j*4,h+6,z-7.55,2.5,2,.16,gold);
        box(a+j*4,h+6,z-7.67,.12,2,.14,wood);
        box(a+j*4,h+6,z-7.67,2.5,.12,.14,wood);
        box(a+j*4,h+4.94,z-7.68,2.8,.2,.36,white);
      }
    }
  }
  box(0,y+16,FINISH,88,1,1,steel,0,true);
  for (let j=-42; j<42; j+=3) beam([j,y+16,FINISH],[j+3,y+18,FINISH],.25,steel);
  box(0,y+18,FINISH,88,.4,1,steel);
  const canvas = document.createElement('canvas');
  canvas.width=1024; canvas.height=128;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#d73a20'; ctx.fillRect(0,0,1024,128);
  ctx.fillStyle='white'; ctx.font='italic 900 101px sans-serif'; ctx.textAlign='center';
  ctx.fillText('FINISH',512,101);
  for (let i=0;i<32;i++) if (i<7 || i>=25)
    for(let j=0;j<4;j++) if ((i+j)%2) ctx.fillRect(i*32,j*32,32,32);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(38,4.75),new THREE.MeshBasicMaterial({map}));
  banner.position.set(0,y+15,FINISH-.6);
  banner.rotation.y=Math.PI;
  frame.add(banner);
  // The hanging sign sits below the crossbar.
  const panel = new THREE.Vector3(0,y+15,FINISH-.6).applyQuaternion(frame.quaternion);
  solids.set(world.createCollider(R.ColliderDesc.cuboid(19,2.375,.07)
    .setTranslation(panel.x,panel.y,panel.z).setRotation(frame.quaternion)).handle,'wall');
  const fixtures = new THREE.Mesh(mergeGeometries(kit),mat);
  fixtures.receiveShadow = true;
  frame.add(fixtures);

  return (dt: number, down: number) => {
    time += dt * 4;
    let n = 0;
    for (let k=0; k<lifts.length; ++k) {
      const l = lifts[k];
      if (down < l.z-530 || down > l.z+l.dz+245) continue;
      for (let i=0; i<30; ++i) {
        const d = (time+i*l.loop/30)%l.loop;
        const side = d < l.loop/2 ? 1 : -1;
        const at = d < l.loop/2 ? d : d-l.loop/2;
        const turn = Math.max(0,at-l.len)/2, u = Math.min(at/l.len,1);
        const t = side>0 ? u : 1-u;
        const offset = side*2*Math.cos(turn), along = side*2*Math.sin(turn)/l.len;
        pose.position.set(l.x+l.dx*(t+along)+offset*l.ax,l.h-14*t*(1-t),l.z+l.dz*(t+along)+offset*l.az);
        pose.rotation.set(-pitch,l.yaw-turn+(side<0 ? Math.PI : 0),0);
        pose.updateMatrix();
        chairs.setMatrixAt(n++,pose.matrix);
      }
    }
    chairs.count = n;
    if (n) chairs.instanceMatrix.needsUpdate = true;
  };
}
