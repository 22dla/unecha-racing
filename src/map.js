// Загрузка карты.
// Источник: map/unecha.osm.json (сырые данные OpenStreetMap, обновляются tools/download-map.ps1).
// Если файла нет, строится город-заглушка. В обоих случаях generate.js достраивает дома и деревья.
//
// Формат карты в игре (метры, X — восток, Z — юг):
//   roads:     [{ kind, w, name, surface: 'asphalt'|'dirt', pts: [[x, z], ...] }]
//   buildings: [{ h, pts, type?: 'house'|'shed', roof?: 'gable' }]
//   railways:  [{ pts }]           waterways: [{ w, pts }]
//   areas:     [{ kind: 'forest'|'water'|'park'|..., pts }]
//   trees:     [[x, z, scale]]
import { convertOsm } from './osm.js';
import { populate } from './generate.js';
import { generateArena } from './arena.js';
import { generateField } from './field.js';

// По умолчанию — поле. Арена: ?map=arena в адресе, город Унеча: ?map=unecha.
export async function loadMap() {
  const which = new URLSearchParams(location.search).get('map');
  if (which === 'arena') return generateArena();
  if (which !== 'unecha') return generateField();

  let map = null;
  try {
    const res = await fetch('map/unecha.osm.json');
    if (res.ok) map = convertOsm(await res.json());
  } catch (e) {
    console.warn('map/unecha.osm.json не загрузилась, используем заглушку', e);
  }
  return populate(map || generatePlaceholder());
}

function generatePlaceholder() {
  const N = 8, B = 100, half = (N * B) / 2;
  const roads = [], buildings = [];
  for (let i = 0; i <= N; i++) {
    const c = -half + i * B;
    const main = i === N / 2;
    const road = (name, pts) => roads.push({ kind: main ? 'primary' : 'residential', w: main ? 12 : 7, name, surface: 'asphalt', pts });
    road(main ? 'ул. Главная' : `${i + 1}-я улица`, [[c, -half], [c, half]]);
    road(main ? 'пр. Центральный' : `${i + 1}-й переулок`, [[-half, c], [half, c]]);
  }
  // Пара пятиэтажек в центре
  buildings.push({ h: 15, pts: [[15, 15], [75, 15], [75, 28], [15, 28]] });
  buildings.push({ h: 15, pts: [[15, 60], [75, 60], [75, 73], [15, 73]] });
  return {
    name: 'Город-заглушка', source: 'заглушка', roads, buildings,
    railways: [{ pts: [[-half - 50, half + 40], [half + 50, half + 40]] }],
  };
}
