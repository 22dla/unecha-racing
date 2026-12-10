import * as THREE from 'three';
import { loadMap } from './map.js';
import { buildCity } from './city.js';
import { Car } from './car.js';
import { Input } from './input.js';
import { Hud } from './hud.js';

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
const car = new Car(scene);
car.reset(world.spawn.position, world.spawn.heading);
const hud = new Hud(world, map);

camera.position.copy(car.pos).add(new THREE.Vector3(0, 5, -10));
document.getElementById('loading').remove();

const fwd = new THREE.Vector3();
const desired = new THREE.Vector3();
const look = new THREE.Vector3();

function updateCamera(dt) {
  fwd.set(Math.sin(car.heading), 0, Math.cos(car.heading));
  desired.copy(car.pos).addScaledVector(fwd, -7.5);
  desired.y += 3.2;
  camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
  look.copy(car.pos).addScaledVector(fwd, 4);
  look.y += 1;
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
  if (input.wasPressed('KeyR')) car.reset(world.spawn.position, world.spawn.heading);
  car.update(dt, input, world);
  updateCamera(dt);
  hud.update(dt, car);
  renderer.render(scene, camera);
});
