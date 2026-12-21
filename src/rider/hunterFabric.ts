import * as THREE from 'three'

// Bake once at load for both the preview and the game. Atlas regions match the lofts in hunter.py.
// The green channel stores roughness, the blue channel is zero (nonmetal).
export function hunterFabric() {
  function canvas(fill: string) {
    const el = document.createElement('canvas')
    el.width = 2048
    el.height = 1024
    const ctx = el.getContext('2d')!
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, el.width, el.height)
    ctx.lineJoin = ctx.lineCap = 'round'
    return ctx
  }
  const c = canvas('#fff'), height = canvas('#808080'), orm = canvas('#ffcf00')
  const ink = '#242628', cream = '#e4dac2'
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
  function crease(p: number[][]) {
    line(p,'#111c2120',8)
    line(p,'#1a23251f',4)
    line(p,'#555555',4,[],height)
    line(p.map(([x,y])=>[x,y+5]),'#ffffff1c',3)
  }
  // Jacket front is centered. Run a single band all the way around the back.
  c.fillStyle='#4F6B5D'
  c.fillRect(4,4,1236,624)
  const X = 622
  for(const s of [-1,1]){
    const at = (x:number,y:number): [number, number] => [X+s*x,y]
    shade(...at(304,220),133,165,.33)
    shade(...at(610,148),228,148,.47)
    shade(...at(49,285),20,108,.20)
    shade(...at(127,463),44,93,.16)
    line([at(620,204),at(27,204),at(27,388),at(192,408)],cream,6)
    stitch([at(17,213),at(17,397),at(190,418)])
    stitch([at(48,238),at(48,357)])
    line([at(48,238),at(48,357)],cream,5)
    line([at(48,233),at(48,258)],ink,6)
    line([at(48,234),at(48,242)],'#a4a69d',3)
    const zip=[at(116,437),at(150,545)]
    line(zip,'#263b33',11)
    line(zip,'#161f1e',4)
    stitch([at(108,437),at(142,545)])
    line([at(116,438),at(114,469)],ink,7)
    line([at(116,438),at(115,447)],'#adb3aa',3)
    crease([at(275,272),at(213,299),at(154,309)])
    crease([at(220,362),at(164,347),at(143,345)])
    crease([at(277,524),at(214,538),at(171,533)])
    stitch([at(296,202),at(309,401),at(307,598)])
  }
  line([[X,12],[X,620]],'#364c41',15)
  stitch([[X+7,18],[X+7,613]])
  stitch([[8,601],[1236,601]])
  line([[8,615],[1236,615]],'#3a5046',10)
  c.fillStyle='#CFC9B8'
  c.font='italic 900 25px Arial, sans-serif'
  c.fillText('SEND IT',688,255,99)

  // Leg front at 1642. Mirror the UVs so the cargo shadow stays outside.
  shade(1464,111,154,207,.46)
  shade(1837,165,94,86,.32)
  shade(1837,226,78,20,.29)
  stitch([[1827,182],[1829,580]])
  for (const y of [316,465,554]) {
    const p=[]
    for(let x=1252;x<=2032;x+=12) p.push([x,y+17*Math.sin((x-1642)*Math.PI/390+y*.018)])
    crease(p)
  }
  stitch([[1255,607],[2029,607]])
  // Match the sleeve yoke to the shell in the relaxed A-pose.
  c.fillStyle='#4F6B5D'
  c.fillRect(1618,639,422,370)
  c.fillStyle='#394F46'
  c.fillRect(1618,641,422,26)
  const yoke=[]
  for(let i=-110;i<=110;i++){
    const t=Math.PI*i/110
    yoke.push([1829+205*i/110,646+354*(1.43-.744+.09*Math.sin(t))/1.21])
  }
  line(yoke,cream,5)
  line([[1829,847],[1829,676]],cream,5)
  stitch([[1625,670],[2034,670]])
  shade(1930,864,89,112,.24)
  crease([[1694,758],[1741,772],[1772,774]])
  crease([[1883,723],[1935,736],[1966,733]])
  // Ribbed knit with shorter, finer ribs on the dome.
  for(let i=0;i<96;i++){
    const x=1104+i*500/96
    line([[x,680],[x,1002]],'#ffffff8a',2,[],height)
    line([[x,883],[x,1002]],'#ffffff',2.7,[],height)
    line([[x,708],[x,1002]],'#12131559',1.7)
  }

  // Toe rand and raised heel counter. Boot front is at 357.
  c.fillStyle='#353638'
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
    line([[904+s*48,676],[904+s*46,970]],ink,6)
    for(let i=0;i<4;i++){
      const y=702+62*i
      const path=[[904+s*41,y],[904-s*41,y+59]]
      line(path,'#574e40',13)
      line(path,ink,9)
      line(path,'#c6c6c644',2)
      line(path,'#c7c7c7',10,[],height)
    }
  }

  // Deterministic fine weave, plus a tangent-space normal from the height field.
  const bump = height.getImageData(0,0,2048,1024).data
  const rough = orm.getImageData(0,0,2048,1024)
  const normal = height.createImageData(2048,1024)
  let seed=7
  for(let i=0;i<bump.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const grain=(seed>>>24)/255-.5
    rough.data[i+1]+=grain*13
    normal.data[i]=128+((bump[i-4]??128)-(bump[i+4]??128))*.42+grain*6
    normal.data[i+1]=128+((bump[i+8192]??128)-(bump[i-8192]??128))*.42-grain*6
    normal.data[i+2]=normal.data[i+3]=255
  }
  height.putImageData(normal,0,0)
  orm.putImageData(rough,0,0)
  return [c.canvas,orm.canvas,height.canvas]
}

// Share the three maps across meshes. Keep color sharp for lettering, but
// downsample scalar detail before GPU upload to save 12 MiB with mipmaps.
export function dressHunter(scene: THREE.Object3D) {
  const maps = hunterFabric().map((source, index) => {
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
}
