// Effect browser: one WebGL canvas behind the page, every visible contact-sheet
// cell rendered into its own scissored viewport, then a single bloom + tone-map
// pass over the whole frame.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXSystem, FXDefaults } from 'three-binbun-vfx';
import { TABS, PALETTES } from './cells.js';

const $ = (id) => document.getElementById(id);
const PAGE_BG = new THREE.Color(0x0b0c10);
const CELL_BG = new THREE.Color(0x0e1015);
FXDefaults.lightScale = 2.5;

const state = { tab: null, speed: 1, paused: false, intensity: 1, detail: null };

// ------------------------------------------------------------------ renderer

const canvas = $('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  $('fail').hidden = false;
  $('fail').textContent = 'WebGL 2 is not available in this browser, so the effect previews cannot run.';
  throw e;
}
renderer.autoClear = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

/** Renders every active view into the composer's buffer. */
class CellsPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.views = [];
  }
  render(r, writeBuffer, readBuffer) {
    const rt = readBuffer;
    const pr = r.getPixelRatio();
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
    r.setRenderTarget(rt);
    r.setClearColor(PAGE_BG, 1);
    r.clear();
    for (const { rect, cell } of this.views) {
      const w = Math.round(rect.width * pr);
      const h = Math.round(rect.height * pr);
      if (w < 2 || h < 2) continue;
      const x = Math.round(rect.left * pr);
      const y = rt.height - Math.round(rect.bottom * pr);
      rt.viewport.set(x, y, w, h);
      rt.scissor.set(x, y, w, h);
      rt.scissorTest = true;
      r.setRenderTarget(rt);
      r.setClearColor(CELL_BG, 1);
      r.clear();
      cell.camera.aspect = w / h;
      cell.camera.updateProjectionMatrix();
      r.render(cell.scene, cell.camera);
    }
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
    rt.scissor.set(0, 0, rt.width, rt.height);
    r.setRenderTarget(null);
  }
}

const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
const cellsPass = new CellsPass();
const bloomPass = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.28, 0.35, 1.0);
composer.addPass(cellsPass);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

function resize() {
  const w = document.documentElement.clientWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

// --------------------------------------------------------------------- cells

const groundGeo = new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x20232b, roughness: 0.95 });

class Cell {
  constructor(def) {
    this.def = def;
    this.built = false;
    this.time = 0;
    this.fx = new Set();
    this.timers = [];
    this.ticks = [];
    this.actions = {};
  }

  build() {
    this.built = true;
    const scene = (this.scene = new THREE.Scene());
    scene.add(new THREE.Mesh(groundGeo, groundMat));
    const grid = new THREE.GridHelper(40, 40, 0x343946, 0x272b35);
    grid.position.y = 0.002;
    scene.add(grid);
    scene.add(new THREE.HemisphereLight(0x9fb0d0, 0x15161c, 0.7));
    const sun = new THREE.DirectionalLight(0xffffff, 0.5);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    scene.fog = new THREE.Fog(CELL_BG, 12, 30);
    this.camera = new THREE.PerspectiveCamera(38, 4 / 3, 0.1, 100);
    this.resetCamera();
    this.system = new FXSystem(scene);
    const self = this;
    const ctx = {
      scene,
      system: this.system,
      add(fx, pos) {
        if (pos) fx.position.copy(pos);
        scene.add(fx);
        self.fx.add(fx);
        return fx;
      },
      track(fx) {
        self.fx.add(fx);
        return fx;
      },
      remove(fx) {
        self.fx.delete(fx);
        fx.dispose();
      },
      every(period, fn, offset = 0.15) {
        self.timers.push({ period, steps: [[offset, fn]], last: -1 });
      },
      sequence(period, steps) {
        self.timers.push({ period, steps, last: -1 });
      },
      onTick(fn) {
        self.ticks.push(fn);
      },
    };
    this.actions = this.def.setup(ctx) || {};
  }

  resetCamera() {
    const [pos, look] = this.def.cam;
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  update(dt) {
    const prev = this.time;
    this.time += dt;
    for (const t of this.timers) {
      const a = prev % t.period;
      const b = a + dt;
      for (const [at, fn] of t.steps) {
        if ((a <= at && at < b) || (b >= t.period && at < b - t.period)) fn();
      }
    }
    for (const fn of this.ticks) fn(dt, this.time);
    this.camera.updateMatrixWorld();
    for (const fx of this.fx) {
      if (fx.intensity !== state.intensity) fx.intensity = state.intensity;
      fx.update(dt, this.camera);
    }
    for (const fx of this.system.effects) if (fx.intensity !== state.intensity) fx.intensity = state.intensity;
    this.system.update(dt, this.camera);
  }
}

// ------------------------------------------------------------------------ UI

const tabsEl = $('tabs');
const grid = $('grid');
const guide = $('guide');
const tabList = [...TABS, { id: 'guide', label: 'Guide' }];
const cellsByTab = new Map();

function actionButtons(container, actions) {
  container.replaceChildren();
  for (const [label, fn] of Object.entries(actions)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    container.append(b);
  }
}

function buildTab(tab) {
  const list = [];
  for (const def of tab.cells) {
    const cell = new Cell(def);
    const el = document.createElement('article');
    el.className = 'cell';
    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'view';
    view.setAttribute('aria-label', `Open ${def.title} in the inspector`);
    view.addEventListener('click', () => openDetail(cell));
    const meta = document.createElement('div');
    meta.className = 'meta';
    const h = document.createElement('h3');
    h.textContent = def.title;
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = def.tag;
    const p = document.createElement('p');
    p.textContent = def.desc;
    const actions = document.createElement('div');
    actions.className = 'actions';
    meta.append(h, tag, p, actions);
    el.append(view, meta);
    cell.el = el;
    cell.view = view;
    cell.actionsEl = actions;
    list.push(cell);
  }
  cellsByTab.set(tab.id, list);
  return list;
}

function selectTab(id) {
  if (!tabList.some((t) => t.id === id)) id = tabList[0].id;
  state.tab = id;
  for (const b of tabsEl.children) {
    const on = b.dataset.tab === id;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
  }
  const isGuide = id === 'guide';
  guide.hidden = !isGuide;
  grid.hidden = isGuide;
  const tab = TABS.find((t) => t.id === id);
  $('lede').textContent = isGuide
    ? ''
    : `${tab.cells.length} looping demos ported from Binbun3D's “${tab.source}”. Each cell shows one way to activate or configure the effect; click a preview to orbit it and copy the code.`;
  if (!isGuide) {
    const list = cellsByTab.get(id) || buildTab(tab);
    grid.replaceChildren(...list.map((c) => c.el));
  }
  if (location.hash.slice(1) !== id) history.replaceState(null, '', `#${id}`);
  window.scrollTo(0, 0);
}

for (const t of tabList) {
  const b = document.createElement('button');
  b.type = 'button';
  b.role = 'tab';
  b.dataset.tab = t.id;
  b.textContent = t.label;
  b.addEventListener('click', () => selectTab(t.id));
  tabsEl.append(b);
}
tabsEl.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const i = tabList.findIndex((t) => t.id === state.tab);
  const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabList.length) % tabList.length;
  selectTab(tabList[n].id);
  tabsEl.children[n].focus();
});

// palette swatches in the guide
for (const [name, p] of Object.entries(PALETTES)) {
  const s = document.createElement('div');
  s.className = 'swatch';
  const row = document.createElement('div');
  for (const k of ['primary', 'secondary', 'tertiary']) {
    const i = document.createElement('i');
    i.style.background = p[k];
    row.append(i);
  }
  const label = document.createElement('span');
  label.textContent = name;
  s.append(row, label);
  $('swatches').append(s);
}

// toolbar
$('bloom').addEventListener('change', (e) => (bloomPass.enabled = e.target.checked));
$('tonemap').addEventListener('change', (e) => {
  renderer.toneMapping = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, none: THREE.NoToneMapping }[e.target.value];
});
$('intensity').addEventListener('input', (e) => {
  state.intensity = +e.target.value;
  $('intensityOut').textContent = state.intensity.toFixed(2);
});
$('speed').addEventListener('input', (e) => {
  state.speed = +e.target.value;
  $('speedOut').textContent = `${state.speed.toFixed(1)}×`;
});
$('pause').addEventListener('click', (e) => {
  state.paused = !state.paused;
  e.target.setAttribute('aria-pressed', state.paused);
  e.target.textContent = state.paused ? 'Resume' : 'Pause';
});

// ------------------------------------------------------------------ inspector

const detail = $('detail');
const stage = $('stage');
let controls = null;
let lastFocus = null;

function openDetail(cell) {
  if (!cell.built) cell.build();
  state.detail = cell;
  lastFocus = document.activeElement;
  document.body.classList.add('detail-open');
  detail.hidden = false;
  $('dTitle').textContent = cell.def.title;
  $('dTag').textContent = cell.def.tag;
  $('dDesc').textContent = cell.def.desc;
  $('dCode').textContent = cell.def.code;
  actionButtons($('dActions'), cell.actions);
  controls = new OrbitControls(cell.camera, stage);
  controls.target.copy(cell.def.cam[1]);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 1.5;
  controls.maxDistance = 20;
  $('dClose').focus();
}

function closeDetail() {
  const cell = state.detail;
  if (!cell) return;
  controls.dispose();
  controls = null;
  cell.resetCamera();
  state.detail = null;
  detail.hidden = true;
  document.body.classList.remove('detail-open');
  if (lastFocus) lastFocus.focus();
}
$('dClose').addEventListener('click', closeDetail);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDetail();
});
$('dCopy').addEventListener('click', async (e) => {
  try {
    await navigator.clipboard.writeText($('dCode').textContent);
    e.target.textContent = 'Copied';
  } catch {
    e.target.textContent = 'Copy failed: select the text instead';
  }
  setTimeout(() => (e.target.textContent = 'Copy code'), 1400);
});

// ---------------------------------------------------------------------- loop

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.min((now - last) / 1000, 0.05);
  last = now;
  const dt = state.paused ? 0 : raw * state.speed;
  canvas.style.transform = `translateY(${window.scrollY}px)`;

  const views = [];
  if (state.detail) {
    views.push({ rect: stage.getBoundingClientRect(), cell: state.detail });
    controls.update();
  } else if (state.tab !== 'guide') {
    const vh = window.innerHeight;
    for (const cell of cellsByTab.get(state.tab) || []) {
      const rect = cell.view.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > vh) continue;
      if (!cell.built) {
        cell.build();
        actionButtons(cell.actionsEl, cell.actions);
      }
      views.push({ rect, cell });
    }
  }
  if (dt > 0) for (const v of views) v.cell.update(dt);
  cellsPass.views = views;
  composer.render();
}

selectTab(location.hash.slice(1) || 'hit');
window.addEventListener('hashchange', () => selectTab(location.hash.slice(1)));
requestAnimationFrame(frame);

// handy for poking at things from the console
window.__fx = { state, cellsByTab, renderer, composer, bloomPass };
