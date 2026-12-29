import * as THREE from 'three';
import { SAVE, type FallSave } from '../rider/fallSave';

/**
 * The Save (private test): a ring closing on Hunter during a fall. Press JUMP
 * when it meets the inner one. Made only when the test is on. Writes a few
 * style strings per frame, but only while a ring shows (under a second per fall).
 */
export class SaveRing {
  private readonly el = document.createElement('div');
  private readonly ring: HTMLElement;
  private readonly at = new THREE.Vector3();
  private shown = false;
  /** The words help for the first few falls, then get out of the way. */
  private lessons = 4;

  constructor(private readonly camera: THREE.Camera) {
    this.el.id = 'saveRing';
    this.el.hidden = true;
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = '<i class="to"></i><i class="in"></i><b>JUMP</b>';
    this.ring = this.el.querySelector('.in')!;
    document.getElementById('touchButtons')!.before(this.el);
  }

  update(fall: FallSave, rider: THREE.Vector3, width: number, height: number) {
    const on = fall.phase === 'open' && fall.wait !== Infinity;
    if (on !== this.shown) {
      this.shown = on;
      this.el.hidden = !on;
      if (on) this.el.classList.toggle('words', this.lessons-- > 0);
    }
    if (!on) return;
    this.at.copy(rider).project(this.camera);
    const x = THREE.MathUtils.clamp((this.at.x + 1) / 2, 0.15, 0.85) * width, y = THREE.MathUtils.clamp((1 - this.at.y) / 2, 0.2, 0.75) * height;
    this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.ring.style.transform = `scale(${Math.max(0.6, 1 + (fall.wait / SAVE.lead) * 1.7).toFixed(3)})`;
    this.el.classList.toggle('now', Math.abs(fall.wait) <= SAVE.windows[1]);
  }
}
