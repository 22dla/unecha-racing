import * as THREE from 'three';
import { loadMap } from './map.js';
import { buildCity } from './city.js';
import { Car } from './car.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Animals } from './animals.js';
import { MODELS } from './models.js';
import { Sound } from './audio.js';

const SKY_TOP = 0x4f9be8;
const SKY_HORIZON = 0xcfe5f5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_HORIZON);
scene.fog = new THREE.Fog(SKY_HORIZON, 150, 850);

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.5, 1500);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Дневное небо: купол с градиентом, едет вместе с камерой
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1400, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(SKY_TOP) }, horizon: { value: new THREE.Color(SKY_HORIZON) } },
    vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vPos; void main(){ float h = clamp(normalize(vPos).y * 2.5, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, h), 1.0); }',
  }),
);
sky.renderOrder = -1;
scene.add(sky);

// Солнце с тенями. Камера теней ездит за машиной.
scene.add(new THREE.HemisphereLight(0xdcecff, 0x6b7f4a, 1.4));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.8);
const SUN_OFFSET = new THREE.Vector3(70, 120, 45);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 400 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

const map = await loadMap();
const world = buildCity(scene, map);
const input = new Input();
const car = new Car(scene, localStorage.getItem('model') || MODELS[0].id);
car.reset(world.spawn.position, world.spawn.heading);
const hud = new Hud(world, map);
const animals = new Animals(scene, world);
animals.populate(car.pos.x, car.pos.z);
const sound = new Sound();

camera.position.copy(car.pos).add(new THREE.Vector3(0, 5, -10));
document.getElementById('loading').remove();

// ---------- Меню выбора модели ----------
const menuEl = document.getElementById('menu');
const hudEl = document.getElementById('hud');
const nameEl = document.getElementById('model-name');
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, wasPressed: () => false };
let mode = 'menu';

function showModelName() {
  nameEl.textContent = car.def.name;
  document.getElementById('model-desc').textContent = car.def.desc;
  document.getElementById('help').textContent = car.def.help;
}

function switchModel(step) {
  const i = MODELS.findIndex((m) => m.id === car.modelId);
  const next = MODELS[(i + step + MODELS.length) % MODELS.length];
  car.setModel(next.id);
  localStorage.setItem('model', next.id);
  showModelName();
}

function openMenu() {
  mode = 'menu';
  menuEl.hidden = false;
  hudEl.hidden = true;
  car.reset(world.spawn.position, world.spawn.heading);
  showModelName();
}

function startGame() {
  mode = 'play';
  menuEl.hidden = true;
  hudEl.hidden = false;
  car.reset(world.spawn.position, world.spawn.heading);
  hud.resetScore();
  input.pressedOnce.clear();
}

// blur(): чтобы Пробел/Enter потом не "нажимали" кнопку повторно
document.getElementById('prev').onclick = (e) => { e.currentTarget.blur(); switchModel(-1); };
document.getElementById('next').onclick = (e) => { e.currentTarget.blur(); switchModel(1); };
document.getElementById('play').onclick = (e) => { e.currentTarget.blur(); startGame(); };
openMenu();

function handleMenuKeys() {
  if (input.wasPressed('ArrowLeft') || input.wasPressed('KeyA')) switchModel(-1);
  if (input.wasPressed('ArrowRight') || input.wasPressed('KeyD')) switchModel(1);
  if (input.wasPressed('Enter') || input.wasPressed('Space')) startGame();
}

// Насколько далеко держать камеру — у каждой модели может быть своё (Горыныч большой)
const DEFAULT_CAM = { back: 7.5, up: 3.2, look: 1, orbit: 9 };
const camSettings = () => car.model.cam || DEFAULT_CAM;

// В меню камера медленно облетает модель
function updateMenuCamera(time) {
  const a = car.heading + Math.PI * 0.75 + time * 0.35;
  const cam = camSettings();
  camera.position.set(car.pos.x + Math.sin(a) * cam.orbit, cam.up * 0.85, car.pos.z + Math.cos(a) * cam.orbit);
  camera.lookAt(car.pos.x, cam.look * 0.8, car.pos.z);
  camera.fov = 55;
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  sun.position.copy(car.pos).add(SUN_OFFSET);
  sun.target.position.copy(car.pos);
}

const fwd = new THREE.Vector3();
const desired = new THREE.Vector3();
const look = new THREE.Vector3();

function updateCamera(dt) {
  fwd.set(Math.sin(car.heading), 0, Math.cos(car.heading));
  const cam = camSettings();
  desired.copy(car.pos).addScaledVector(fwd, -cam.back);
  desired.y += cam.up + car.altitude;
  camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
  look.copy(car.pos).addScaledVector(fwd, 4);
  look.y += cam.look + car.altitude;
  camera.lookAt(look);
  const targetFov = 65 + Math.min(20, Math.abs(car.speed) * 0.3) + (car.nitroActive ? 8 : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();

  sky.position.copy(camera.position);
  sun.position.copy(car.pos).add(SUN_OFFSET);
  sun.target.position.copy(car.pos);
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  if (input.wasPressed('KeyM')) sound.toggleMute();

  if (mode === 'menu') {
    handleMenuKeys();
    car.update(dt, IDLE, world);
    updateMenuCamera(time);
  } else {
    if (input.wasPressed('Escape')) openMenu();
    if (input.wasPressed('KeyR')) car.reset(world.spawn.position, world.spawn.heading);
    car.update(dt, input, world);
    for (const type of animals.update(dt, car, time)) {
      car.chomp();
      sound.eat(type, car.model.sound);
      hud.addEat(type);
    }
    updateCamera(dt);
    hud.update(dt, car, animals.list);
  }
  sound.update(car, mode === 'play' && input.throttle, mode === 'play');
  renderer.render(scene, camera);
});
