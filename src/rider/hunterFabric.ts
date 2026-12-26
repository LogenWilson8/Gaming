import { alpineCloth } from './illustrated'
import * as THREE from 'three'
import { OUTFITS, type Outfit } from './gear'

// Bake once at load for both the preview and the game. Atlas regions match the lofts in hunter.py.
// The green channel stores roughness, the blue channel is zero (nonmetal).
// Given a finished color canvas, only repaints that one: weave, seams and folds are the same in every outfit.
export function hunterFabric(look: Outfit = OUTFITS['sage-day'], repaint?: HTMLCanvasElement, printVariant = false) {
  function canvas(fill: string, el = document.createElement('canvas'), w = 2048, h = 1024) {
    if (el !== repaint || printVariant) {
      el.width = w
      el.height = h
    }
    // Keep the print rasterizer stable when a browser moves a frequently
    // sampled atlas from a GPU surface to a CPU surface during gear changes.
    const ctx = el.getContext('2d', printVariant && fill === '#fff' ? { willReadFrequently: true } : undefined)!
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, el.width, el.height)
    ctx.lineJoin = ctx.lineCap = 'round'
    return ctx
  }
  const spare = repaint ? 1 : undefined
  const c = canvas('#fff', repaint), height = canvas('#808080', undefined, spare, spare), orm = canvas('#ffcf00', undefined, spare, spare)
  const ink = '#242628', cream = look.mark, oat = look.yoke, coal = look.trim
  function line(points: number[][], color: string, size = 2, dash: number[] = [], ctx = c) {
    ctx.beginPath()
    for (const [x,y] of points) ctx.lineTo(x,y)
    ctx.setLineDash(dash)
    ctx.strokeStyle = color
    ctx.lineWidth = size
    ctx.stroke()
    ctx.setLineDash([])
  }
  function shade(x:number,y:number,w:number,h:number,opacity:number) {
    c.save()
    c.translate(x,y)
    c.scale(w,h)
    const g = c.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,'rgba(8,15,18,'+opacity+')')
    g.addColorStop(1,'rgba(8,15,18,0)')
    c.fillStyle=g
    c.fillRect(-1,-1,2,2)
    c.restore()
  }
  function stitch(p: number[][]) {
    line(p,'#15232454',2.6)
    line(p,'#ffffff73',1.4,[3,3])
    line(p,'#505050',2,[],height)
  }
  // Cloth relief in millimetres at half the atlas size, the resolution of the normal map.
  const W = 1024, H = 512
  const relief = new Float32Array(W*(H+1)), near = new Float32Array(W*H), along = new Float32Array(W*H)
  // A soft valley with a raised lip on each side, fading out at both ends.
  function fold(ax:number,ay:number,bx:number,by:number,cx:number,cy:number,depth:number,width:number) {
    const pts:number[]=[]
    for(let i=0;i<=8;i++){
      const t=i/8, u=1-t
      pts.push((u*u*ax+2*u*t*bx+t*t*cx)/2,(u*u*ay+2*u*t*by+t*t*cy)/2)
    }
    const w=width/2, pad=w*2.8
    const x0=Math.max(1,Math.floor(Math.min(ax,bx,cx)/2-pad)), x1=Math.min(W-2,Math.ceil(Math.max(ax,bx,cx)/2+pad))
    const y0=Math.max(1,Math.floor(Math.min(ay,by,cy)/2-pad)), y1=Math.min(H-2,Math.ceil(Math.max(ay,by,cy)/2+pad))
    // Nearest point on the curve, one short piece at a time.
    const cols=x1-x0+1
    near.fill(1e9,0,cols*(y1-y0+1))
    for(let i=0;i<8;i++){
      const px=pts[i*2], py=pts[i*2+1], dx=pts[i*2+2]-px, dy=pts[i*2+3]-py, len=1/(dx*dx+dy*dy||1)
      const xa=Math.max(x0,Math.floor(Math.min(px,px+dx)-pad)), xb=Math.min(x1,Math.ceil(Math.max(px,px+dx)+pad))
      const ya=Math.max(y0,Math.floor(Math.min(py,py+dy)-pad)), yb=Math.min(y1,Math.ceil(Math.max(py,py+dy)+pad))
      for(let y=ya;y<=yb;y++) for(let x=xa;x<=xb;x++){
        let t=((x-px)*dx+(y-py)*dy)*len
        t=t<0?0:t>1?1:t
        const ex=x-px-t*dx, ey=y-py-t*dy, d=ex*ex+ey*ey, k=(y-y0)*cols+x-x0
        if(d<near[k]){near[k]=d;along[k]=(i+t)/8}
      }
    }
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){
      const k=(y-y0)*cols+x-x0, d=Math.sqrt(near[k])/w
      if(d<2.8) relief[y*W+x]-=depth*Math.sin(Math.PI*along[k])*(Math.exp(-d*d)-.62*Math.exp(-(d-1.5)*(d-1.5)*2.2))
    }
  }
  // A seam between two panels: a dark line, a stitch each side and a shallow groove.
  function seam(p: number[][]) {
    line(p,'#0f18197a',2.4)
    line(p,'#2c2c2c',3,[],height)
    line(p.map(([x,y])=>[x+4,y+1]),'#ffffff38',1.3,[4,3])
  }
  // The outfit's own print on one piece of cloth. `belt` is where its band runs.
  let dice = 11
  const roll = () => (dice = Math.imul(dice,48271)&0x7fffffff)/0x7fffffff
  function print(x:number,y:number,w:number,h:number,belt:number) {
    if(look.print==='flurry'){
      // Wind-blown snow under the lights, thinning out towards the hem.
      for(let i=w*h/1500;i>0;i--){
        const fx=x+w*roll(), fy=y+h*roll()**1.5, l=2+9*roll()**2
        line([[fx,fy],[fx-l,fy+l*.6]],oat+(roll()<.5?'70':'c0'),1.6+2*roll())
      }
    } else if(look.print==='belt'){
      c.fillStyle=oat
      c.fillRect(x,belt,w,30)
      c.fillStyle=coal
      c.fillRect(x,belt+38,w,10)
    }
  }
  function panel(p: number[][], color: string) {
    c.fillStyle=color
    c.beginPath()
    for(const [x,y] of p) c.lineTo(x,y)
    c.fill()
  }
  // Jacket front is centered. Run a single band all the way around the back.
  const { main: sage, deep, dark } = look
  c.fillStyle=sage
  c.fillRect(4,4,1236,624)
  c.save()
  c.beginPath()
  c.rect(4,4,1236,624)
  c.clip()
  const X = 622
  print(4,262,1236,326,470)
  // Cream yoke. It drops lower over the right chest and shoulder blade than on the left.
  const yokeEdge=[[4,262],[170,300],[317,204],[430,262],[X,338],[X,196],[927,204],[1090,206],[1240,262]]
  panel([[4,4],...yokeEdge,[1240,4]],oat)
  for(const s of [-1,1]){
    const at = (x:number,y:number): [number, number] => [X+s*x,y]
    // Gusset from the armpit to the hem, just behind the side seam.
    const front=[at(292,204),at(300,330),at(284,470),at(268,590)], rear=[at(366,204),at(352,330),at(372,470),at(402,590)]
    panel([...front,...rear.slice().reverse()],deep)
    shade(...at(304,220),133,165,.33)
    shade(...at(610,148),228,128,.40)
    shade(...at(49,285),20,108,.20)
    shade(...at(127,463),44,93,.16)
    seam(front)
    seam(rear)
    // Two back panels meet at a curved seam under the yoke.
    seam([at(610,452),at(520,440),at(440,404),at(362,372)])
    if(s>0) line([at(27,204),at(27,388),at(192,408)],cream,7)
    stitch([at(48,238),at(48,357)])
    line([at(48,238),at(48,357)],cream,5)
    line([at(48,233),at(48,258)],ink,6)
    line([at(48,234),at(48,242)],'#a4a69d',3)
    // Hand pocket: a welt, the zip and its pull.
    const zip=[at(116,437),at(150,545)]
    line(zip,dark,17)
    line(zip,'#161f1e',5)
    line(zip,'#383838',12,[],height)
    stitch([at(104,437),at(138,545)])
    line([at(116,438),at(114,469)],ink,7)
    line([at(116,438),at(115,447)],'#adb3aa',3)
    // Shoulder seam
    seam([at(210,14),at(250,90),at(296,150)])
    // Pulls from the armpit, the waist breaking over the hips and the cloth bunching on the hem.
    for(const [ax,ay,bx,by,cx,cy,d,w] of [
      [286,196,214,232,120,226,5,15],[290,226,232,292,150,318,6,18],[286,286,226,344,190,352,4,14],
      [282,420,214,398,96,424,6,17],[286,470,206,462,150,500,5,16],[262,560,180,536,60,566,5,15],[96,470,52,484,24,532,4,14],
      [330,214,388,268,476,276,6,18],[336,262,410,330,508,322,5,18],[346,398,430,404,556,446,7,20],
      [372,452,452,486,596,484,6,19],[384,520,470,560,602,540,6,18],[640,500,590,566,500,582,4,15]] as const)
      // Vary the left side a little, so the cloth does not look mirrored.
      s<0 ? fold(...at(ax,ay),...at(bx,by),...at(cx,cy),d,w) : fold(...at(ax,ay+13),...at(bx-14,by+4),...at(cx+18,cy-9),d*.85,w*.88)
  }
  line(yokeEdge.slice(0,5),coal,13)
  line(yokeEdge.slice(5),coal,13)
  // Storm flap over the zip
  line([[X,12],[X,620]],coal,26)
  line([[X-3,12],[X-3,620]],'#1b2824',4)
  line([[X,12],[X,620]],'#a8a8a8',17,[],height)
  stitch([[X+7,18],[X+7,613]])
  // Hem band and drawcord
  c.fillStyle=coal
  c.fillRect(4,588,1236,40)
  line([[8,588],[1236,588]],'#141f1c8a',3)
  line([[8,588],[1236,588]],'#303030',4,[],height)
  stitch([[8,595],[1236,595]])
  line([[8,617],[1236,617]],dark,8)
  c.fillStyle=cream
  c.font='italic 900 25px Arial, sans-serif'
  c.fillText('SEND IT',688,255,99)
  // Tonal print under the hood. The seam runs up the centre of the back, so draw each half.
  c.font='italic 900 86px Arial, sans-serif'
  c.textAlign='center'
  c.fillStyle=cream
  for(const x of [12,1232]) c.fillText('SEND IT',x,420,330)
  c.textAlign='start'
  c.restore()

  // Leg front at 1642. Mirror the UVs so the cargo shadow stays outside.
  c.fillStyle=look.pants
  c.fillRect(1248,6,790,622)
  const M=1642
  // Seat and calf in a tougher cloth, an articulated knee and a scuff guard inside the cuff.
  panel([[1248,6],[1356,6],[1372,160],[1340,300],[1330,440],[1340,628],[1248,628]],look.seat)
  panel([[2038,6],[1944,6],[1934,160],[1958,300],[1966,440],[1950,628],[2038,628]],look.seat)
  const knee=[[M-104,236],[M+96,226],[M+122,300],[M+92,398],[M-88,402],[M-120,318],[M-104,236]]
  panel(knee,look.knee)
  panel([[1340,540],[1500,512],[1520,628],[1340,628]],look.cuff)
  shade(1464,111,154,207,.46)
  shade(1837,165,94,86,.32)
  shade(1837,226,78,20,.29)
  seam(knee)
  seam([[1356,14],[1372,160],[1340,300],[1330,440],[1340,610]])
  seam([[1944,14],[1934,160],[1958,300],[1966,440],[1950,610]])
  seam([[1340,540],[1500,512],[1520,606]])
  seam([[M-46,14],[M-40,92],[M-104,236]])
  // Broad stripe down the outside of the leg
  const front=[[1786,6],[1780,280],[1766,430],[1752,598]], rear=[[1878,6],[1884,280],[1908,430],[1926,598]]
  panel([...front,...rear.slice().reverse()],oat)
  line(front,coal,8)
  line(rear,coal,8)
  // Vent zip along the front of the stripe
  line([[1800,268],[1784,560]],look.vent,4)
  line([[1800,268],[1799,292]],coal,7)
  for(const [ax,ay,bx,by,cx,cy,d,w] of [
    // Hip pulls, then the knee breaking front and back
    [1470,150,1560,120,1700,150,5,17],[1480,196,1590,206,1740,176,6,18],[1500,232,1600,238,1690,214,4,14],
    [1500,292,1420,268,1300,300,7,18],[1510,336,1410,324,1290,344,8,18],[1490,382,1400,372,1310,392,6,17],
    [1960,286,1870,300,1780,262,6,17],[1980,334,1890,346,1786,318,7,18],[2000,386,1900,384,1800,356,5,17],
    [1560,416,1640,436,1760,414,5,16],[1540,462,1660,446,1800,474,6,17],
    // Stacks over the boot
    [1290,470,1440,500,1590,476,7,18],[1760,506,1880,482,2010,512,7,18],[1380,540,1560,556,1740,524,8,18],
    [1700,566,1860,548,2010,574,7,17],[1290,574,1420,594,1580,572,6,16]] as const) fold(ax,ay,bx,by,cx,cy,d,w)
  c.fillStyle=look.cuff
  c.fillRect(1248,598,790,30)
  stitch([[1255,597],[2029,597]])
  // Match the sleeve yoke to the shell in the relaxed A-pose.
  c.fillStyle=sage
  c.fillRect(1618,639,422,370)
  print(1618,681,422,300,752)
  const yoke: number[][]=[]
  for(let i=-110;i<=110;i++){
    const t=Math.PI*i/110
    yoke.push([1829+205*i/110,646+354*(1.43-.744+.09*Math.sin(t))/1.21])
  }
  panel([[1618,1009],...yoke,[2040,1009]],oat)
  // Dark cuff with a hook-and-loop tab on the outside of the wrist.
  c.fillStyle=coal
  c.fillRect(1618,641,422,40)
  panel([[1690,652],[1776,654],[1782,663],[1776,672],[1690,670]],'#1f2624')
  line(yoke,coal,13)
  line([[1829,847],[1829,676]],cream,5)
  // The underarm panel carries on from the gusset.
  panel([[1900,676],[1972,676],[1962,846],[1914,846]],deep)
  seam([[1900,676],[1914,846]])
  seam([[1972,676],[1962,846]])
  stitch([[1625,680],[2034,680]])
  // Pass pocket on the outer forearm
  line([[1722,690],[1730,742]],dark,11)
  line([[1722,690],[1730,742]],'#161f1e',4)
  line([[1722,690],[1723,703]],cream,4)
  shade(1930,864,89,112,.24)
  for(const [ax,ay,bx,by,cx,cy,d,w] of [
    [1790,962,1740,900,1690,890,5,16],[1900,960,1960,900,1990,880,5,16],[1770,866,1830,846,1900,872,4,14],
    // Elbow: tight on the inside, open on the outside
    [1770,812,1840,796,1920,814,6,15],[1756,782,1836,768,1930,786,8,16],[1766,752,1840,744,1916,754,6,15],
    [1650,800,1700,770,1760,776,5,15],[1660,752,1700,744,1750,752,4,13],[1920,820,1970,790,2020,800,5,15],
    // Bunching above the cuff
    [1660,726,1760,712,1850,728,6,15],[1840,712,1930,722,2010,706,6,15],[1700,694,1800,702,1900,690,5,13]] as const) fold(ax,ay,bx,by,cx,cy,d,w)

  // Hood front is centered at 1081, so the deep centre back panel sits at both edges.
  c.fillStyle=sage
  c.fillRect(908,640,346,366)
  if(look.print==='flurry') print(908,640,346,366,0)
  for(const s of [-1,1]){
    const at=(x:number,y:number): [number,number]=>[1081+s*x,y]
    panel([at(172,646),at(128,646),at(120,800),at(134,1000),at(172,1000)],deep)
    seam([at(128,690),at(120,800),at(134,985)])
    fold(...at(150,820),...at(100,850),...at(64,820),7,16)
    fold(...at(160,900),...at(104,920),...at(70,880),7,17)
    fold(...at(110,960),...at(70,940),...at(40,900),5,15)
  }
  line([[912,676],[1250,676]],dark,5)
  stitch([[912,684],[1250,684]])

  // Ribbed knit with shorter, finer ribs on the dome.
  c.fillStyle=look.knit
  c.fillRect(1258,640,352,366)
  c.fillStyle=oat
  c.fillRect(1258,866,352,140)
  for(let i=0;i<=48;i++){
    const x=1264+i*340/48
    line([[x+3,640],[x+3,866]],look.rib,2.5)
    line([[x,640],[x,1002]],'#ffffff8a',2,[],height)
    line([[x,868],[x,1002]],'#ffffff',2.7,[],height)
    line([[x,640],[x,866]],look.groove,2.6)
    line([[x,866],[x,1002]],look.yokeDeep,2.4)
  }

  // Woven label on the folded cuff, behind the left ear. The dome under the cuff hides its copy.
  c.fillStyle=coal
  c.fillRect(1530,902,52,40)
  c.fillStyle=cream
  c.fillRect(1540,916,32,11)

  // Toe rand and raised heel counter. Boot front is at 357.
  c.fillStyle='#55585a'
  c.beginPath()
  c.moveTo(10,808)
  c.lineTo(94,819)
  c.quadraticCurveTo(130,932,222,921)
  c.quadraticCurveTo(357,878,492,921)
  c.quadraticCurveTo(584,932,620,819)
  c.lineTo(704,808)
  c.lineTo(704,943)
  c.lineTo(10,943)
  c.fill()
  for (const sign of [-1,1]){
    const a = (x:number,y:number)=>[357+sign*x,y]
    // Pull panel up the back of the boot
    panel([a(347,646),a(300,646),a(292,800),a(312,880),a(347,880)],sage)
    stitch([a(243,782),a(221,838),a(151,906)])
    stitch([a(109,804),a(117,861),a(164,909)])
    line([a(286,786),a(286,860),a(245,920)],'#27292b',13)
  }
  for(const [r,col] of [[36,'#504e48'],[32,'#17191d'],[25,'#797870'],[21,'#28282a'],[8,'#656561']] as const){
    c.fillStyle=col
    c.beginPath()
    c.ellipse(535,837,r*.47,r,0,0,2*Math.PI)
    c.fill()
  }
  line([[510,839],[560,839]],'#ffac00',46,[],orm)
  // Tongue and cross-lacing
  for (const s of [-1,1]){
    line([[812+s*24,676],[812+s*23,970]],ink,4)
    for(let i=0;i<4;i++){
      const y=702+62*i
      const path=[[812+s*20,y],[812-s*20,y+59]]
      line(path,'#574e40',11)
      line(path,ink,8)
      line(path,'#c6c6c644',2)
      line(path,'#c7c7c7',10,[],height)
    }
  }

  if (printVariant && look === OUTFITS['sage-day']) alpineCloth(c)

  // Shade the valleys and lift the ridges, so the folds still read from the chase camera.
  const tone = document.createElement('canvas')
  tone.width=W
  tone.height=H
  const wash = tone.getContext('2d', printVariant ? {willReadFrequently: true} : undefined)!
  const tint = wash.createImageData(W,H), px = tint.data
  for(let i=0;i<W*H;i++){
    const mm=relief[i]
    if(mm>-.05&&mm<.05) continue
    px[i*4]=mm<0?8:225
    px[i*4+1]=mm<0?15:240
    px[i*4+2]=mm<0?18:232
    px[i*4+3]=Math.min(150,mm<0?-mm*15:mm*7)
  }
  wash.putImageData(tint,0,0)
  c.drawImage(tone,0,0,2048,1024)
  if(repaint) return [repaint]

  // Deterministic fine weave, plus a tangent-space normal from the height field.
  const bump = height.getImageData(0,0,2048,1024).data
  const rough = orm.getImageData(0,0,2048,1024)
  const normal = height.createImageData(2048,1024)
  const slope=21, tilt=normal.data, matte=rough.data
  let seed=7
  for(let i=0;i<bump.length;i+=4){
    const p=i>>2, k=(p>>12)*W+((p&2047)>>1), up=k<W?k:k-W, left=k?k-1:0
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const grain=(seed>>>24)/255-.5
    matte[i+1]+=grain*13
    tilt[i]=128+((bump[i-4]??128)-(bump[i+4]??128))*.42+grain*6+(relief[left]-relief[k+1])*slope
    tilt[i+1]=128+((bump[i+8192]??128)-(bump[i-8192]??128))*.42-grain*6+(relief[k+W]-relief[up])*slope
    tilt[i+2]=tilt[i+3]=255
  }
  height.putImageData(normal,0,0)
  orm.putImageData(rough,0,0)
  return [c.canvas,orm.canvas,height.canvas]
}

// Share the three maps across meshes. Keep color sharp for lettering, but
// downsample scalar detail before GPU upload to save 12 MiB with mipmaps.
// Returns the way to repaint them in another outfit: same textures, same materials.
export function dressHunter(scene: THREE.Object3D, printVariant = false) {
  const maps = hunterFabric(undefined, undefined, printVariant).map((source, index) => {
    let image = source
    if (index !== 0) {
      image = document.createElement('canvas')
      image.width = source.width / 2
      image.height = source.height / 2
      image.getContext('2d')!.drawImage(source, 0, 0, image.width, image.height)
    }
    const texture = new THREE.CanvasTexture(image)
    texture.flipY = false
    if (!index) texture.colorSpace = THREE.SRGBColorSpace
    return texture
  })
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    const m = object.material
    if (m.name !== 'Outerwear' && m.name !== 'Beanie') return
    m.map = maps[0]
    m.roughnessMap = maps[1]
    m.normalMap = maps[2]
    m.roughness = 1
  })
  return (look: Outfit) => {
    hunterFabric(look, maps[0].image, printVariant)
    maps[0].needsUpdate = true
  }
}

// Colors painted on the model itself (collar, cargo pocket, glove tabs, goggle strap, helmet stripes) follow the outfit too.
// They are sage or cream times a baked shadow, so scale each family from the starter's color and keep the shadow.
export function dyeParts(geometry: THREE.BufferGeometry, look: Outfit) {
  const color = geometry.getAttribute('color') as THREE.BufferAttribute, now = color.array
  const start: Float32Array = geometry.userData.starterColors ??= Float32Array.from(now)
  now.set(start)
  color.needsUpdate = true
  const from = OUTFITS['sage-day']
  if (look === from) return
  const gain = (['main', 'yoke', 'gaiter'] as const).map((k) => {
    const a = new THREE.Color(from[k]), b = new THREE.Color(look[k])
    return [b.r / a.r, b.g / a.g, b.b / a.b]
  })
  for (let i = 0; i < start.length; i += 3) {
    const r = start[i], g = start[i + 1], b = start[i + 2]
    if (b > g * .93) continue // black, grey and white stay
    const k = gain[g > r * 1.25 ? 0 : r > b * 1.3 ? 1 : 2]
    for (let j = 0; j < 3; j++) now[i + j] = Math.min(1, start[i + j] * k[j])
  }
}
