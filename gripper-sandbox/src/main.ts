import './style.css';
import { liftPose } from './liftSequence';
import { LINK_MM, evaluateGrip } from './physics';
import { TradeoffPlot } from './plot';
import { GripperScene } from './scene';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const slider = byId<HTMLInputElement>('link');
const status = byId('status');
const verdict = byId('verdict');

let linkMm: number = LINK_MM.initial;
/** Timestamp of the frame where the current lift began. */
let liftStartMs: number | null = null;
let lifting = false;

function showReadout() {
  const grip = evaluateGrip(linkMm);
  byId('link-value').textContent = `${linkMm} mm`;
  slider.setAttribute('aria-valuetext', `${linkMm} millimeters`);
  byId('opening').textContent = `${grip.maxOpeningMm.toFixed(1)} mm`;
  byId('angle').textContent = `${grip.contactAngleDeg.toFixed(1)}°`;
  byId('force').textContent = `${grip.forcePerFingerN.toFixed(2)} N`;
  byId('required').textContent = `${grip.requiredForceN.toFixed(2)} N`;
  verdict.textContent = grip.held ? 'HELD' : 'SLIPS';
  verdict.dataset.held = String(grip.held);
  plot.setLink(linkMm);
}

const plot = new TradeoffPlot(byId('plots'));
let scene: GripperScene | null = null;

GripperScene.create(byId('view')).then(
  (created) => {
    scene = created;
    reset();
  },
  (error) => {
    console.error(error);
    byId('view').innerHTML =
      '<p class="view-error">The 3D view could not start. It needs WebGL 2, which this browser may have turned off. The readout and charts still work.</p>';
  },
);

function reset() {
  lifting = false;
  liftStartMs = null;
  status.textContent = '';
  scene?.setPose(linkMm, liftPose(0, linkMm));
}

slider.min = String(LINK_MM.min);
slider.max = String(LINK_MM.max);
slider.value = String(LINK_MM.initial);
byId('link-min').textContent = `${LINK_MM.min} mm`;
byId('link-max').textContent = `${LINK_MM.max} mm`;

slider.addEventListener('input', () => {
  linkMm = slider.valueAsNumber;
  showReadout();
  reset();
});

byId('lift').addEventListener('click', () => {
  reset();
  lifting = true;
});

byId('reset').addEventListener('click', reset);

function frame(nowMs: number) {
  if (lifting) {
    liftStartMs ??= nowMs;
    const pose = liftPose((nowMs - liftStartMs) / 1000, linkMm);
    scene?.setPose(linkMm, pose);
    if (pose.done) {
      lifting = false;
      status.textContent = evaluateGrip(linkMm).held
        ? 'The box rose with the gripper.'
        : 'The pads slid off. The box stayed on the table.';
    }
  }
  scene?.render(nowMs);
  requestAnimationFrame(frame);
}

showReadout();
reset();
requestAnimationFrame(frame);
