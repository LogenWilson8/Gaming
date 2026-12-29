import * as THREE from 'three';

/** A rear-view mirror for riders in the snowball hunt (private test, game/hunt.ts): what is coming, in the corner of the screen. */
export class HuntMirror {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private readonly eye = new THREE.PerspectiveCamera(46, 2.4, 0.3, 420);
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly glass: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly page = new THREE.Scene();
  private readonly frame = document.createElement('div');
  private readonly back = new THREE.Vector3();
  private turn = 0;
  private shown = false;
  constructor(private readonly phone: boolean) {
    // Mirrored left to right, as a mirror is.
    this.glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.target.texture, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.glass.frustumCulled = false;
    this.page.add(this.glass);
    this.frame.id = 'huntMirror';
    this.frame.hidden = true;
    document.body.append(this.frame);
  }
  /** After the frame is drawn. `at`: the rider, `away`: down the hill. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, on: boolean, at: THREE.Vector3, away: THREE.Vector3) {
    if (on !== this.shown) this.frame.hidden = !(this.shown = on);
    if (!on) return;
    const box = this.frame.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const auto = renderer.shadowMap.autoUpdate, clear = renderer.autoClear;
    renderer.shadowMap.autoUpdate = false;
    if (this.turn++ % (this.phone ? 3 : 2) === 0) {
      const k = Math.min(1.5, renderer.getPixelRatio()), w = Math.round(box.width * k), h = Math.round(box.height * k);
      if (w !== this.target.width || h !== this.target.height) this.target.setSize(w, h);
      this.eye.aspect = w / h;
      this.eye.updateProjectionMatrix();
      this.eye.position.copy(at).addScaledVector(away, 3.4);
      this.eye.position.y += 2.1;
      this.eye.lookAt(this.back.copy(at).addScaledVector(away, -14).setY(at.y + 14 * away.y * -1 + 1.2));
      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(scene, this.eye);
      renderer.setRenderTarget(null);
    }
    this.glass.scale.set((-2 * box.width) / W, (2 * box.height) / H, 1);
    this.glass.position.set(((box.left + box.width / 2) / W) * 2 - 1, 1 - ((box.top + box.height / 2) / H) * 2, -0.5);
    renderer.autoClear = false;
    renderer.render(this.page, this.flat);
    renderer.autoClear = clear;
    renderer.shadowMap.autoUpdate = auto;
  }
}
