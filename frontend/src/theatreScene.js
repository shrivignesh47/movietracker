import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THEATRE_SCREEN_Z as screenZ } from './theatrePreview.js';

const chairColors = { available: '#7d2029', unavailable: '#33201f', unknown: '#4a3a3c' };
const labelColors = { available: '#ffdcae', unavailable: '#a08088', unknown: '#a599a5' };
const SCREEN_PIXEL_WIDTH = 960;
const SCREEN_PIXEL_HEIGHT = 402;
const TOUR_SPEED = Math.PI * 2 / 18_000;

function coveGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const light = context.createLinearGradient(0, 0, 0, 64);
  light.addColorStop(0, 'rgba(255,150,80,0)');
  light.addColorStop(0.5, 'rgba(255,170,100,0.3)');
  light.addColorStop(1, 'rgba(255,150,80,0)');
  context.fillStyle = light;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function wallWash() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  for (const direction of [-1, 1]) {
    ctx.save();
    ctx.translate(64, 96 + 15 * direction);
    ctx.scale(0.55, direction);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 21, 60);
    glow.addColorStop(0, 'rgba(255,205,149,0.82)');
    glow.addColorStop(0.32, 'rgba(245,157,89,0.43)');
    glow.addColorStop(0.68, 'rgba(215,97,44,0.18)');
    glow.addColorStop(1, 'rgba(209,93,39,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-110, -15, 220, 94);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function matteScreen() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(canvas.width, canvas.height);
  let seed = 173;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0;
      const dx = x / canvas.width - 0.51;
      const dy = y / canvas.height - 0.64;
      const reflection = 17 * Math.exp(-dx * dx * 7 - dy * dy * 5);
      const brightness = Math.round(31 + reflection + (seed >>> 30));
      const offset = (y * canvas.width + x) * 4;
      pixels.data.set([brightness, brightness, brightness + 3, 255], offset);
    }
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Film art on the cinema screen: wide stills fill it, posters sit on a blurred copy of themselves. */
function artworkTexture(image) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round(canvas.width * SCREEN_PIXEL_HEIGHT / SCREEN_PIXEL_WIDTH);
  const context = canvas.getContext('2d');
  const draw = (scale) => {
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  };
  const fill = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  if (image.naturalWidth > image.naturalHeight) draw(fill);
  else {
    context.filter = 'blur(22px) brightness(0.55)';
    draw(fill * 1.1);
    context.filter = 'none';
    draw(canvas.height / image.naturalHeight);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function loadArtwork(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    // YouTube answers a missing still with a tiny grey placeholder.
    image.onload = () => (image.naturalWidth > 200 ? resolve(image) : reject(new Error('No artwork')));
    image.onerror = reject;
    image.src = url;
  });
}

function fabricTexture(repeatX, repeatY) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grains = ctx.createImageData(128, 128);
  let seed = 2166136261;
  for (let index = 0; index < grains.data.length; index += 4) {
    seed = Math.imul(seed ^ (index + 1), 16777619);
    const thread = (index / 4 % 2) * 15;
    grains.data.set([190 + (seed >>> 27) + thread, 190 + (seed >>> 27) + thread,
      190 + (seed >>> 27) + thread, 255], index);
  }
  ctx.putImageData(grains, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  return texture;
}

function roundedSeatBack() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.255, -0.28);
  shape.lineTo(0.255, -0.28);
  shape.lineTo(0.255, 0.205);
  shape.quadraticCurveTo(0.255, 0.28, 0.18, 0.28);
  shape.lineTo(-0.18, 0.28);
  shape.quadraticCurveTo(-0.255, 0.28, -0.255, 0.205);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.14, curveSegments: 3, bevelEnabled: false });
  return geometry.translate(0, 0, -0.07);
}

/** Heavy velvet folds: a flat sheet pushed in and out along its width. */
function drape(width, height, folds, depth) {
  const geometry = new THREE.PlaneGeometry(width, height, folds * 6, 1);
  const { position } = geometry.attributes;
  for (let index = 0; index < position.count; index++) {
    const turn = (position.getX(index) / width + 0.5) * folds * Math.PI * 2;
    position.setZ(index, (Math.sin(turn) + 0.28 * Math.sin(turn * 2.3)) * depth);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Pinpoint fibre-optic lights, scattered the same way every time. */
function starCeiling(width, length, count) {
  let seed = 9187;
  const random = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed / 0x7fffffff; };
  const positions = [];
  const colors = [];
  for (let index = 0; index < count; index++) {
    positions.push((random() - 0.5) * width, 0, (random() - 0.5) * length);
    const light = 0.3 + random() ** 3 * 0.9;
    const warm = random();
    colors.push(light, light * (0.84 + warm * 0.12), light * (0.66 + warm * 0.4));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.055, vertexColors: true, toneMapped: false }));
}

/** Light from the projector, fading out before it reaches the screen. */
function projectorBeam(from, to, halfWidth, halfHeight) {
  const source = [from.x, from.y, from.z];
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => [to.x + x * halfWidth, to.y + y * halfHeight, to.z]);
  const positions = [];
  const colors = [];
  corners.forEach((corner, index) => {
    positions.push(...source, ...corner, ...corners[(index + 1) % 4]);
    colors.push(0.034, 0.03, 0.026, 0, 0, 0, 0, 0, 0);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }));
}

function exitSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 48;
  const context = canvas.getContext('2d');
  context.fillStyle = '#06351f';
  context.fillRect(0, 0, 128, 48);
  context.fillStyle = '#7dffb8';
  context.font = 'bold 32px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('EXIT', 64, 26);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function disposeHall(hall) {
  const resources = new Set();
  hall.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    if (object.geometry) resources.add(object.geometry);
    if (object.material) {
      resources.add(object.material);
      if (object.material.map) resources.add(object.material.map);
    }
  });
  resources.forEach((resource) => resource.dispose());
  hall.removeFromParent();
}

function buildSeatLabels(seats) {
  const cellWidth = 64;
  const cellHeight = 32;
  const cellsPerRow = 16;
  const textKey = ({ label, status }) => `${status}:${label}`;
  const labels = new Map();
  for (const seat of seats) {
    const key = textKey(seat);
    if (!labels.has(key)) labels.set(key, { index: labels.size, text: seat.label, status: seat.status });
  }
  const atlas = document.createElement('canvas');
  atlas.width = cellsPerRow * cellWidth;
  atlas.height = Math.max(1, Math.ceil(labels.size / cellsPerRow)) * cellHeight;
  const context = atlas.getContext('2d');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 22px sans-serif';
  for (const { index, text, status } of labels.values()) {
    const left = index % cellsPerRow * cellWidth;
    const top = Math.floor(index / cellsPerRow) * cellHeight;
    context.fillStyle = labelColors[status] || labelColors.unknown;
    context.fillText(String(text), left + cellWidth / 2, top + cellHeight / 2, cellWidth - 10);
  }
  const texture = new THREE.CanvasTexture(atlas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const positions = [];
  const uvs = [];
  const indices = [];
  seats.forEach((seat, index) => {
    const cell = labels.get(textKey(seat)).index;
    const left = (cell % cellsPerRow * cellWidth + 0.5) / atlas.width;
    const top = 1 - (Math.floor(cell / cellsPerRow) * cellHeight + 0.5) / atlas.height;
    const right = left + (cellWidth - 1) / atlas.width;
    const bottom = top - (cellHeight - 1) / atlas.height;
    const { x, y, z } = seat;
    positions.push(
      x - 0.17, y + 0.74, z + 0.305, x + 0.17, y + 0.74, z + 0.305,
      x + 0.17, y + 0.91, z + 0.285, x - 0.17, y + 0.91, z + 0.285,
    );
    uvs.push(left, bottom, right, bottom, right, top, left, top);
    const offset = index * 4;
    indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5 }));
}

function buildHall(seats, { edge, screenWidth }, lightweight) {
  const hall = new THREE.Group();
  // Each side of the room can be hidden on its own, so the hall can be seen from any direction.
  const sides = Object.fromEntries(['room', 'left', 'right', 'front', 'rear', 'roof', 'beam'].map((name) => [name, new THREE.Group()]));
  hall.add(...Object.values(sides));
  const back = Math.max(0, ...seats.map(({ z }) => z));
  const rise = Math.max(0, ...seats.map(({ y }) => y));
  const front = Math.min(back, ...seats.map(({ z }) => z));
  const slope = rise / Math.max(1, back - front);
  // A broad cinema screen follows the width inferred from the actual seat grid.
  // The provider feed does not include measured physical screen dimensions.
  const screenHeight = screenWidth * SCREEN_PIXEL_HEIGHT / SCREEN_PIXEL_WIDTH;
  const screenY = screenHeight / 2 + 1.15;
  const box = new THREE.BoxGeometry();
  const carpet = new THREE.MeshStandardMaterial({ color: '#33222b', roughness: 0.97, map: fabricTexture(18, 9) });
  const panels = new THREE.MeshStandardMaterial({ color: '#1b1519', roughness: 0.62 });
  const ceilingPaint = new THREE.MeshStandardMaterial({ color: '#0b090c', roughness: 1 });
  const wallFabric = new THREE.MeshStandardMaterial({ color: '#46302f', roughness: 0.99, map: fabricTexture(3, 9) });
  const metal = new THREE.MeshStandardMaterial({ color: '#2c2528', roughness: 0.42, metalness: 0.5 });
  const trim = new THREE.MeshStandardMaterial({ color: '#c8965a', roughness: 0.3, metalness: 0.85 });
  const cove = new THREE.MeshBasicMaterial({ color: '#ffb26b', toneMapped: false });
  const stepLight = new THREE.MeshBasicMaterial({ color: '#b86f38', toneMapped: false });
  const velvet = new THREE.MeshStandardMaterial({ color: '#5e1119', roughness: 0.82, side: THREE.DoubleSide });
  const aisleLight = new THREE.MeshBasicMaterial({ color: '#ffe0ac' });
  const glow = new THREE.MeshBasicMaterial({ map: coveGlow(), depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const sample = new THREE.Object3D();
  const color = new THREE.Color();
  const boxes = new Map();
  const addBox = (width, height, length, x, y, z, material, side = 'room') => {
    if (!boxes.has(side)) boxes.set(side, new Map());
    const materials = boxes.get(side);
    if (!materials.has(material)) materials.set(material, []);
    materials.get(material).push(new THREE.Matrix4().makeScale(width, height, length).setPosition(x, y, z));
  };
  const length = back - screenZ + 2;
  const mid = (back + screenZ + 2) / 2;
  const ceiling = Math.max(screenHeight + 2.4, rise + THREE.MathUtils.clamp(edge * 0.36, 3.6, 5) + 1);
  addBox(edge * 2 + 1, 0.22, length, 0, -0.16, mid, carpet);
  addBox(screenWidth + 0.5, 0.23, 1.1, 0, 0.04, screenZ + 0.42, panels);
  addBox(screenWidth + 0.5, 0.02, 0.03, 0, 0.14, screenZ + 0.98, cove);
  addBox(edge * 2, 0.25, length, 0, ceiling, mid, ceilingPaint, 'roof');
  const stars = starCeiling(edge * 1.9, length * 0.96, Math.min(700, Math.round(edge * length * 1.6)));
  stars.position.set(0, ceiling - 0.15, mid);
  sides.roof.add(stars);
  for (let i = -2; i <= 2; i++) {
    const x = i * edge * 0.36;
    addBox(0.42, 0.25, length, x, ceiling - 0.18, mid, ceilingPaint, 'roof');
    if (Math.abs(i) === 2) {
      for (const lip of [-0.23, 0.23]) addBox(0.03, 0.02, length * 0.94, x + lip, ceiling - 0.29, mid, cove, 'roof');
    }
    if (Math.abs(i) === 1) {
      for (let bay = 1; bay <= 5; bay++) {
        const z = screenZ + length * bay / 6;
        addBox(0.3, 0.032, 0.18, x, ceiling - 0.32, z, trim, 'roof');
        addBox(0.18, 0.018, 0.1, x, ceiling - 0.341, z, aisleLight, 'roof');
      }
    }
  }
  const haloPlane = new THREE.PlaneGeometry(length - 0.25, 1.85);
  const lampsPerSide = Math.max(2, Math.min(7, Math.floor(length / 4.5)));
  const wallLighting = new THREE.MeshBasicMaterial({
    map: wallWash(), depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
  const washPlane = new THREE.PlaneGeometry(2.9, 4.45);
  const panelBay = (length - 0.15) / (lampsPerSide * 2);
  for (const x of [-edge, edge]) {
    const side = Math.sign(x);
    const wall = side < 0 ? 'left' : 'right';
    const wallWashes = new THREE.InstancedMesh(washPlane, wallLighting, lampsPerSide);
    addBox(0.25, ceiling, length, x, ceiling / 2, mid, panels, wall);
    for (let bay = 0; bay < lampsPerSide * 2; bay++) {
      const z = mid - (length - 0.15) / 2 + panelBay * (bay + 0.5);
      addBox(0.075, ceiling * 0.52, panelBay - 0.055, x - side * 0.16, ceiling * 0.52, z, wallFabric, wall);
      addBox(0.05, ceiling * 0.52, 0.03, x - side * 0.2, ceiling * 0.52, z + panelBay / 2, trim, wall);
    }
    addBox(0.085, 0.075, length - 0.15, x - side * 0.21, ceiling * 0.26, mid, trim, wall);
    const coveY = ceiling * 0.59;
    addBox(0.045, 0.026, length - 0.25, x - side * 0.24, coveY, mid, cove, wall);
    const halo = new THREE.Mesh(haloPlane, glow);
    halo.position.set(x - side * 0.207, coveY, mid);
    halo.rotation.y = Math.PI / 2;
    sides[wall].add(halo);
    for (let index = 0; index < lampsPerSide; index++) {
      const z = screenZ + (index + 0.75) * length / lampsPerSide;
      const y = 3.25 + Math.max(0, Math.min(back, z) - front) * slope;
      const lightX = x - side * 0.29;
      addBox(0.11, 0.39, 0.14, lightX, y, z, trim, wall);
      addBox(0.06, 0.29, 0.053, lightX - side * 0.064, y, z, aisleLight, wall);
      sample.position.set(lightX, y, z);
      sample.rotation.set(0, Math.PI / 2, 0);
      sample.updateMatrix();
      wallWashes.setMatrixAt(index, sample.matrix);
    }
    sides[wall].add(wallWashes);
    const wing = Math.max(0.3, edge - screenWidth / 2);
    addBox(wing * 0.87, screenHeight + 0.55, 0.22, side * (screenWidth / 2 + wing / 2), screenY, screenZ - 0.1, panels, 'front');
    const curtain = new THREE.Mesh(drape(wing - 0.2, ceiling - 0.05, Math.max(4, Math.round(wing * 3.2)), 0.085), velvet);
    curtain.position.set(side * (screenWidth / 2 + 0.16 + (wing - 0.2) / 2), ceiling / 2, screenZ + 0.12);
    sides.front.add(curtain);
  }
  // One-sided, so it closes the room from a seat but never blocks the hall view behind it.
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(edge * 2, ceiling), wallFabric);
  backWall.position.set(0, ceiling / 2, back + 1.95);
  backWall.rotation.y = Math.PI;
  sides.rear.add(backWall);
  const rearZ = back + 1.95;
  const boothY = ceiling - 1.05;
  const fins = Math.max(6, Math.round(edge * 1.6));
  for (let index = 1; index < fins; index++) {
    addBox(0.035, ceiling - rise - 3.1, 0.05, edge * (index / fins * 2 - 1), (ceiling + rise + 2.5) / 2, rearZ - 0.03, trim, 'rear');
  }
  const rearWash = new THREE.InstancedMesh(washPlane, wallLighting, 3);
  [-0.33, 0, 0.33].forEach((x, index) => {
    addBox(0.14, 0.39, 0.1, x * edge, rise + 1.75, rearZ - 0.06, trim, 'rear');
    addBox(0.06, 0.29, 0.06, x * edge, rise + 1.75, rearZ - 0.12, aisleLight, 'rear');
    rearWash.setMatrixAt(index, new THREE.Matrix4().makeRotationY(Math.PI).setPosition(x * edge, rise + 1.75, rearZ - 0.09));
  });
  sides.rear.add(rearWash);
  addBox(2.3, 0.86, 0.1, 0, boothY, rearZ - 0.05, trim, 'rear');
  addBox(2.2, 0.76, 0.1, 0, boothY, rearZ - 0.07, panels, 'rear');
  addBox(0.62, 0.34, 0.06, 0, boothY, rearZ - 0.12, aisleLight, 'rear');
  addBox(edge * 2, 0.05, 0.05, 0, rise + 2.75, rearZ - 0.04, trim, 'rear');
  addBox(edge * 2, 0.025, 0.04, 0, ceiling - 0.3, rearZ - 0.05, cove, 'rear');
  const sign = new THREE.MeshBasicMaterial({ map: exitSign(), toneMapped: false });
  for (const side of [-1, 1]) {
    const doorX = side * edge * 0.66;
    addBox(1.62, 2.2, 0.06, doorX, rise + 1.1, rearZ - 0.03, trim, 'rear');
    for (const leaf of [-0.38, 0.38]) {
      addBox(0.73, 2.12, 0.06, doorX + leaf, rise + 1.06, rearZ - 0.06, velvet, 'rear');
      addBox(0.03, 0.42, 0.05, doorX + leaf * 0.24, rise + 1.05, rearZ - 0.12, trim, 'rear');
    }
    const exit = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.23), sign);
    exit.position.set(doorX, rise + 2.45, rearZ - 0.08);
    exit.rotation.y = Math.PI;
    sides.rear.add(exit);
  }
  sides.beam.add(projectorBeam(new THREE.Vector3(0, boothY, rearZ - 0.16),
    new THREE.Vector3(0, screenY + (boothY - screenY) * 0.35, screenZ + length * 0.3), screenWidth * 0.2, screenHeight * 0.2));
  const rowDepths = [...new Map(seats.map(({ z, y }) => [z, y])).entries()].sort(([a], [b]) => a - b);
  rowDepths.forEach(([z, y], index) => {
    const next = rowDepths[index + 1]?.[0] ?? z + 2.55;
    const length = next - z;
    addBox(edge * 1.96, y + 0.12, length, 0, (y - 0.12) / 2, z - 0.54 + length / 2, carpet);
    if (index > 0) {
      addBox(edge * 1.96, 0.014, 0.02, 0, y - 0.035, z - 0.55, stepLight);
      for (const x of [-edge * 0.925, edge * 0.925]) {
        addBox(0.26, 0.022, 0.05, x, y + 0.01, z - 0.50, aisleLight);
      }
    }
  });
  const frame = new THREE.MeshStandardMaterial({ color: '#494244', roughness: 0.88 });
  const masking = new THREE.MeshStandardMaterial({ color: '#151217', roughness: 0.99 });
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, screenHeight),
    new THREE.MeshBasicMaterial({ map: matteScreen(), toneMapped: false }));
  screenFace.position.set(0, screenY, screenZ - 0.003);
  sides.front.add(screenFace);
  // Part of the screen face, so both hide together during playback. The trailer
  // plays behind the canvas and would be covered by anything opaque here.
  const backing = new THREE.Mesh(box, masking);
  backing.scale.set(screenWidth + 0.73, screenHeight + 0.64, 0.24);
  backing.position.z = -0.167;
  screenFace.add(backing);
  const upperEdge = screenY + screenHeight / 2;
  const above = Math.max(0.3, ceiling - upperEdge);
  addBox(edge * 2, above, 0.18, 0, upperEdge + above / 2, screenZ - 0.06, masking, 'front');
  const pelmet = new THREE.Mesh(drape(screenWidth + 0.5, Math.max(0.2, above - 0.18), Math.round(screenWidth * 2.2), 0.06), velvet);
  pelmet.position.set(0, upperEdge + 0.16 + Math.max(0.2, above - 0.18) / 2, screenZ + 0.2);
  sides.front.add(pelmet);
  for (const x of [-1, 1]) {
    addBox(0.12, screenHeight + 0.24, 0.13, x * (screenWidth / 2 + 0.06), screenY, screenZ, frame, 'front');
    addBox(screenWidth + 0.24, 0.12, 0.13, 0, screenY + x * (screenHeight / 2 + 0.06), screenZ, frame, 'front');
  }
  for (const [side, materials] of boxes) {
    for (const [material, instances] of materials) {
      const mesh = new THREE.InstancedMesh(box, material, instances.length);
      instances.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      sides[side].add(mesh);
    }
  }

  const fabric = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  const leather = new THREE.MeshStandardMaterial({ roughness: 0.46 });
  const armrest = new THREE.MeshStandardMaterial({ color: '#1d1619', roughness: 0.38 });
  const upholstered = (width, height, depth, radius) => lightweight
    ? new THREE.BoxGeometry(width, height, depth)
    : new RoundedBoxGeometry(width, height, depth, 1, radius);
  const chairParts = [
    [lightweight ? roundedSeatBack() : upholstered(0.51, 0.56, 0.14, 0.045), 0, 0.67, 0.22, -0.13],
    [upholstered(0.45, 0.17, 0.13, 0.055), 0, 0.885, 0.215, -0.1],
    [upholstered(0.49, 0.15, 0.46, 0.06), 0, 0.42, -0.05, 0],
    [upholstered(0.47, 0.24, 0.07, 0.03), 0, 0.24, -0.255, 0.12],
    [upholstered(0.085, 0.3, 0.5, 0.03), -0.29, 0.47, -0.01, 0, armrest],
    [upholstered(0.085, 0.3, 0.5, 0.03), 0.29, 0.47, -0.01, 0, armrest],
  ];
  const chairs = chairParts.map(([geometry, dx, dy, dz, angle, material = leather]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, seats.length);
    seats.forEach((seat, i) => {
      sample.position.set(seat.x + dx, seat.y + dy, seat.z + dz);
      sample.rotation.set(angle, 0, 0);
      sample.updateMatrix();
      mesh.setMatrixAt(i, sample.matrix);
      if (material === leather) mesh.setColorAt(i, color.set(chairColors[seat.status] || chairColors.unknown));
    });
    hall.add(mesh);
    return mesh;
  });

  hall.add(buildSeatLabels(seats));

  const occupied = seats.filter(({ status, offSale }) => status === 'unavailable' && !offSale);
  const round = lightweight ? [10, 8] : [16, 12];
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.112, ...round), fabric, occupied.length);
  // Hair over the top and back of each head, which is what the rows behind see.
  const hair = new THREE.InstancedMesh(new THREE.SphereGeometry(0.124, ...round, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(0.75), fabric, occupied.length);
  const bodies = new THREE.InstancedMesh(upholstered(0.32, 0.36, 0.22, 0.08), fabric, occupied.length);
  const legs = new THREE.InstancedMesh(upholstered(0.115, 0.14, 0.29, 0.05), fabric, occupied.length * 2);
  occupied.forEach((seat, i) => {
    sample.rotation.set(0, 0, 0);
    sample.position.set(seat.x, seat.y + 0.93, seat.z + 0.03);
    sample.updateMatrix();
    heads.setMatrixAt(i, sample.matrix);
    hair.setMatrixAt(i, sample.matrix);
    hair.setColorAt(i, color.set(['#1d1514', '#2b1d18', '#15120f', '#3a2620', '#4b4644'][i * 7 % 5]));
    sample.rotation.set(0, 0, 0);
    sample.position.set(seat.x, seat.y + 0.68, seat.z + 0.045);
    sample.updateMatrix();
    bodies.setMatrixAt(i, sample.matrix);
    bodies.setColorAt(i, color.set(['#3f3a4a', '#2b3247', '#4a3a38', '#37453f', '#56504e'][i * 3 % 5]));
    for (let leg = 0; leg < 2; leg++) {
      sample.position.set(seat.x + (leg ? 0.075 : -0.075), seat.y + 0.48, seat.z - 0.16);
      sample.updateMatrix();
      legs.setMatrixAt(i * 2 + leg, sample.matrix);
      legs.setColorAt(i * 2 + leg, color.set('#26222a'));
    }
    heads.setColorAt(i, color.set(['#9e7469', '#77554b', '#69473e', '#856052'][i % 4]));
  });
  hall.add(heads, hair, bodies, legs);
  // Looking out from a taken seat must not show the inside of the person in it.
  let restoreSeated;
  const hideSeated = (id) => {
    restoreSeated?.();
    restoreSeated = undefined;
    const i = occupied.findIndex((seat) => seat.id === id);
    if (i < 0) return;
    const parts = [[heads, i], [hair, i], [bodies, i], [legs, i * 2], [legs, i * 2 + 1]].map(([mesh, at]) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(at, matrix);
      return [mesh, at, matrix];
    });
    const place = (hidden) => parts.forEach(([mesh, at, matrix]) => {
      mesh.setMatrixAt(at, hidden ? new THREE.Matrix4().makeScale(0, 0, 0) : matrix);
      mesh.instanceMatrix.needsUpdate = true;
    });
    place(true);
    restoreSeated = () => place(false);
  };
  return { hall, hideSeated, sides, chairs, edge, front, back, rise, ceiling, screenWidth, screenHeight, screenY, screenFace, wallLighting };
}

export function createTheatreScene(stage, videoLayer, screenElement, onSeat, onReady, onLookAway, onTour) {
  const mobile = window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.domElement.className = 'theatre-canvas';
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  videoLayer.append(screenElement);
  // Soft reflections, so leather and brass catch the light.
  const reflections = new THREE.PMREMGenerator(renderer);
  const surroundings = new RoomEnvironment();
  const reflected = reflections.fromScene(surroundings, 0.04);
  scene.environment = reflected.texture;
  surroundings.dispose();
  reflections.dispose();
  const screenPlane = new THREE.Matrix4();
  const screenTransform = new THREE.Matrix4();
  const viewport = new THREE.Matrix4();
  const houseLights = new THREE.HemisphereLight('#ffdcc0', '#3a2c33', 1.5);
  scene.add(houseLights);
  const screenSpill = [-1, 1].map(() => new THREE.PointLight('#fbeee0', 14, 30, 1.55));
  scene.add(...screenSpill);
  const camera = new THREE.PerspectiveCamera(49, 1, 0.07, 1500);
  const targetCamera = camera.clone();
  const flightAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  const viewAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  const corner = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let seats = [];
  let world;
  let focusedId;
  let seatPopup;
  let seatPopupId;
  const popupPoint = new THREE.Vector3();
  let frame = 0;
  let lastFrame = 0;
  let cameraMoving = false;
  let cameraChanged = true;
  let snap = true;
  let yaw = 0;
  let pitch = 0;
  let zoom = 1;
  // What is on screen now; it glides after yaw, pitch and zoom.
  const shown = { yaw: 0, pitch: 0, zoom: 1 };
  let focusedSeat;
  let touring = false;
  let tourSpeed = 0;
  let frameTime = 16;
  let pixelRatio = 1;
  let drag;
  let pinch;
  let flight;
  let spin = { yaw: 0, pitch: 0 };
  let lookingAway = false;
  const activePointers = new Map();
  let ignoreClick = false;
  let cinemaFraming = false;
  let lightsDimmed = false;
  let hasRendered = false;
  let artwork;
  let artworkRequest = 0;
  let stageWidth = 1;
  let stageHeight = 1;
  let popupSize;

  function positionCamera(output = targetCamera, pose = { focusedId, cinemaFraming, yaw, pitch, zoom }) {
    if (!world) return;
    const { edge, front, back, rise, screenY, screenWidth, screenHeight } = world;
    const seat = pose.focusedId === focusedId ? focusedSeat : seats.find(({ id }) => id === pose.focusedId);
    if (seat) {
      output.position.set(seat.x, seat.y + 1.10, seat.z + 0.02);
      output.lookAt(0, screenY, screenZ);
    } else if (pose.cinemaFraming) {
      output.position.set(0, rise * 0.58 + 1.25, front + (back - front) * 0.58 + 0.65);
      output.lookAt(0, screenY, screenZ);
    } else {
      const fit = edge / Math.max(camera.aspect, 0.5);
      const centreZ = back * 0.30 - 0.8;
      const startX = edge * 0.12;
      // Tall phone stages move in and look down, so the seats stay big enough to tap.
      const tall = THREE.MathUtils.clamp((1.35 - camera.aspect) / 0.45, 0, 1);
      const depth = back + Math.max(4.6, fit * THREE.MathUtils.lerp(1.34, 0.62, tall)) - centreZ;
      // Dragging orbits the whole hall; the wall, screen or ceiling in the way is hidden.
      const centreY = Math.max(1.2, rise * 0.32 + screenY * 0.36) * (1 - tall * 0.1);
      const height = rise + Math.max(3.4, edge * 0.59) - centreY;
      const angle = Math.atan2(startX, depth) - pose.yaw;
      const reach = Math.hypot(startX, depth);
      // The hall is longer than it is wide, so stand further back at its sides.
      const radius = Math.hypot(reach, height) * (1 + 0.28 * (Math.sin(angle) ** 2));
      const elevation = THREE.MathUtils.clamp(Math.atan2(height, reach) + pose.pitch, 0.14, 1.45);
      output.position.set(Math.sin(angle) * Math.cos(elevation) * radius, centreY + Math.sin(elevation) * radius,
        centreZ + Math.cos(angle) * Math.cos(elevation) * radius);
      output.lookAt(0, centreY, centreZ);
      output.fov = 48 + tall * 16;
    }
    const fitsScreen = pose.cinemaFraming || Boolean(seat);
    if (fitsScreen) {
      output.updateMatrixWorld();
      let screenExtent = 0;
      for (const x of [-screenWidth / 2, screenWidth / 2]) {
        for (const y of [screenY - screenHeight / 2, screenY + screenHeight / 2]) {
          corner.set(x, y, screenZ).applyMatrix4(output.matrixWorldInverse);
          const tangent = Math.max(Math.abs(corner.x) / output.aspect, Math.abs(corner.y)) / Math.max(0.1, -corner.z);
          screenExtent = Math.max(screenExtent, tangent);
        }
      }
      const fill = pose.cinemaFraming ? 0.91 : 0.86;
      const fitFov = THREE.MathUtils.radToDeg(2 * Math.atan(screenExtent / fill));
      output.fov = pose.cinemaFraming ? fitFov : Math.max(54, fitFov);
    }
    viewAngles.setFromQuaternion(output.quaternion);
    if (fitsScreen) {
      viewAngles.y += pose.yaw;
      viewAngles.x = THREE.MathUtils.clamp(viewAngles.x + pose.pitch, -1.2, 1.2);
    }
    output.quaternion.setFromEuler(viewAngles);
    const halfFov = THREE.MathUtils.degToRad(output.fov / 2);
    output.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) * pose.zoom)), 22, 105);
  }

  function turn(nextYaw, nextPitch) {
    yaw = nextYaw;
    pitch = THREE.MathUtils.clamp(nextPitch, -0.95, 1.1);
    const away = Boolean(focusedId) && (Math.cos(yaw) < 0.955 || Math.abs(pitch) > 0.25);
    if (away !== lookingAway) onLookAway?.(lookingAway = away);
    updateCamera();
  }

  /** Hide whichever side of the room the camera has moved outside of. */
  function openSides({ x, y, z }) {
    const { sides, edge, back, ceiling } = world;
    sides.left.visible = x > 0.35 - edge;
    sides.right.visible = x < edge - 0.35;
    sides.front.visible = z > screenZ + 0.2;
    sides.rear.visible = z < back + 1.7;
    sides.roof.visible = y < ceiling - 0.45;
    // From a seat the beam passes right overhead, where it would look like a solid block.
    sides.beam.visible = !focusedId && !cinemaFraming;
  }

  /** A phone that can't keep up draws fewer pixels, so turning stays smooth. */
  function keepSmooth(step) {
    frameTime += (step - frameTime) * 0.08;
    // Steady 30 frames a second is a power-saving limit, not a struggling phone.
    if (frameTime < 38 || pixelRatio <= 0.8) return;
    pixelRatio = Math.max(0.8, pixelRatio * 0.82);
    frameTime = 16;
    renderer.setPixelRatio(pixelRatio);
  }

  function setTour(enabled) {
    if (touring === enabled) return;
    touring = enabled;
    spin = { yaw: 0, pitch: 0 };
    onTour?.(enabled);
    schedule();
  }

  function flyToView() {
    if (!hasRendered || motion.matches) return;
    flight = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
  }

  function followFlight(time) {
    const distance = flight.position.distanceTo(targetCamera.position);
    flight.start ??= time;
    flight.duration ??= THREE.MathUtils.clamp(520 + distance * 38, 650, 1250);
    const progress = Math.min((time - flight.start) / flight.duration, 1);
    const eased = THREE.MathUtils.smootherstep(progress, 0, 1);
    camera.position.lerpVectors(flight.position, targetCamera.position, eased);
    // Rise over the rows in between instead of passing through them.
    camera.position.y = Math.min(camera.position.y + Math.sin(Math.PI * eased) * Math.min(1.4, distance * 0.12),
      Math.max(world.ceiling - 0.6, targetCamera.position.y));
    // Turn the short way round and stay level, however far apart the two views are.
    viewAngles.setFromQuaternion(flight.quaternion);
    flightAngles.setFromQuaternion(targetCamera.quaternion);
    viewAngles.y += Math.atan2(Math.sin(flightAngles.y - viewAngles.y), Math.cos(flightAngles.y - viewAngles.y)) * eased;
    viewAngles.x = THREE.MathUtils.lerp(viewAngles.x, flightAngles.x, eased);
    viewAngles.z = 0;
    camera.quaternion.setFromEuler(viewAngles);
    camera.fov = THREE.MathUtils.lerp(flight.fov, targetCamera.fov, eased);
    if (progress === 1) flight = null;
  }

  function render(time) {
    frame = 0;
    if (!world || document.hidden) return;
    // A still view has no recent frame, so start its next movement gently.
    const step = cameraMoving ? Math.min(time - lastFrame || 16, 80) : 16;
    lastFrame = time;
    if (!drag && (spin.yaw || spin.pitch)) {
      turn(yaw + spin.yaw * step, pitch + spin.pitch * step);
      const decay = Math.exp(-step / 430);
      spin = Math.hypot(spin.yaw, spin.pitch) * decay < 0.00002 ? { yaw: 0, pitch: 0 }
        : { yaw: spin.yaw * decay, pitch: spin.pitch * decay };
    }
    // The 360° tour starts and stops gently.
    tourSpeed += ((touring ? TOUR_SPEED : 0) - tourSpeed) * (1 - Math.exp(-step / 380));
    if (!touring && tourSpeed < TOUR_SPEED * 0.02) tourSpeed = 0;
    if (tourSpeed) turn(yaw + tourSpeed * step, pitch);
    if (cameraMoving) keepSmooth(step);
    if (cameraChanged) {
      positionCamera();
      cameraChanged = false;
    }
    const settling = drag || pinch ? 38 : 110;
    const blend = snap || motion.matches ? 1 : 1 - Math.exp(-step / settling);
    if (flight) {
      followFlight(time);
      Object.assign(shown, { yaw, pitch, zoom });
    } else {
      // Easing the angles, not the camera, keeps every turn on its arc and level.
      shown.yaw = THREE.MathUtils.lerp(shown.yaw, yaw, blend);
      shown.pitch = THREE.MathUtils.lerp(shown.pitch, pitch, blend);
      shown.zoom = THREE.MathUtils.lerp(shown.zoom, zoom, blend);
      positionCamera(camera, { focusedId, cinemaFraming, ...shown });
    }
    openSides(camera.position);
    const lightLevel = lightsDimmed ? 0.50 : 1.5;
    const spillLevel = lightsDimmed ? 86 : 14;
    houseLights.intensity = THREE.MathUtils.lerp(houseLights.intensity, lightLevel, blend);
    const spill = THREE.MathUtils.lerp(screenSpill[0].intensity, spillLevel, blend);
    scene.environmentIntensity = 0.1 + 0.16 * (houseLights.intensity - 0.5);
    world.wallLighting.opacity = 0.20 + 0.68 * (houseLights.intensity - 0.50);
    world.screenFace.visible = !lightsDimmed;
    snap = false;
    cameraMoving = Boolean(flight || tourSpeed || spin.yaw || spin.pitch)
      || Math.abs(shown.yaw - yaw) > 0.0004 || Math.abs(shown.pitch - pitch) > 0.0004 || Math.abs(shown.zoom - zoom) > 0.0008
      || Math.abs(houseLights.intensity - lightLevel) > 0.025
      || Math.abs(spill - spillLevel) > 0.25;
    if (!cameraMoving) {
      Object.assign(shown, { yaw, pitch, zoom });
      houseLights.intensity = lightLevel;
    }
    screenSpill.forEach((light) => { light.intensity = cameraMoving ? spill : spillLevel; });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    // Project the DOM player onto the same plane as the WebGL screen frame.
    screenTransform.copy(viewport).multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse).multiply(screenPlane);
    screenElement.style.transform = `matrix3d(${screenTransform.elements.join(',')})`;
    corner.set(0, world.screenY, screenZ).applyMatrix4(camera.matrixWorldInverse);
    screenElement.style.visibility = corner.z < 0 && world.sides.front.visible ? '' : 'hidden';
    positionSeatPopup();
    if (!hasRendered) {
      hasRendered = true;
      onReady?.();
    }
    if (cameraMoving) schedule();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function showArtwork() {
    if (!world || !artwork) return;
    const { material } = world.screenFace;
    material.map?.dispose();
    material.map = artworkTexture(artwork);
    schedule();
  }

  function updateCamera() {
    cameraChanged = true;
    schedule();
  }

  function positionSeatPopup() {
    if (!seatPopup || !seatPopupId || !world) return;
    const seat = seats.find(({ id }) => id === seatPopupId);
    if (!seat) { seatPopup.style.display = 'none'; return; }
    popupPoint.set(seat.x, seat.y + 1.1, seat.z).project(camera);
    if (popupPoint.z < -1 || popupPoint.z > 1 || Math.abs(popupPoint.x) > 1 || Math.abs(popupPoint.y) > 1) {
      seatPopup.style.display = 'none';
      return;
    }
    seatPopup.style.display = 'block';
    popupSize ??= { width: seatPopup.offsetWidth, height: seatPopup.offsetHeight };
    const x = (popupPoint.x + 1) * stageWidth / 2;
    const y = (1 - popupPoint.y) * stageHeight / 2;
    const { width: popupWidth, height: popupHeight } = popupSize;
    let left = x + 12;
    if (left + popupWidth > stageWidth - 8) left = x - popupWidth - 12;
    let top = y - popupHeight - 12;
    if (top < 8) top = y + 12;
    seatPopup.style.transform = `translate(${THREE.MathUtils.clamp(left, 8, Math.max(8, stageWidth - popupWidth - 8))}px, ${THREE.MathUtils.clamp(top, 8, Math.max(8, stageHeight - popupHeight - 8))}px)`;
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    stageWidth = width;
    stageHeight = height;
    popupSize = undefined;
    renderer.setSize(width, height, false);
    viewport.set(width / 2, 0, 0, width / 2, 0, -height / 2, 0, height / 2,
      0, 0, 1, 0, 0, 0, 0, 1);
    camera.aspect = width / height;
    targetCamera.aspect = camera.aspect;
    updateCamera();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', schedule);

  function pick(event) {
    if (!world || ignoreClick || screenElement.contains(event.target) || event.target.closest('button')) return;
    const bounds = stage.getBoundingClientRect();
    pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const [hit] = raycaster.intersectObjects(world.chairs, false);
    if (hit) { onSeat(seats[hit.instanceId].id); return; }
    if (focusedId) return;
    // Seats are small in the hall view, so a near miss picks the closest one.
    let nearest;
    let reach = 24;
    for (const seat of seats) {
      corner.set(seat.x, seat.y + 0.55, seat.z).project(camera);
      if (Math.abs(corner.z) > 1) continue;
      const distance = Math.hypot((corner.x - pointer.x) * bounds.width / 2, (corner.y - pointer.y) * bounds.height / 2);
      if (distance < reach) { reach = distance; nearest = seat; }
    }
    if (nearest) onSeat(nearest.id);
  }
  function zoomBy(factor) {
    zoom = THREE.MathUtils.clamp(zoom * factor, 0.62, 1.48);
    updateCamera();
  }
  function faceScreen() {
    setTour(false);
    tourSpeed = 0;
    spin = { yaw: 0, pitch: 0 };
    zoom = 1;
    // Go back the short way, not through every turn made so far.
    shown.yaw = Math.atan2(Math.sin(shown.yaw), Math.cos(shown.yaw));
    turn(0, 0);
  }
  function pointerDown(event) {
    if (activePointers.size >= 2 || event.button !== 0 || (event.pointerType !== 'touch' && !event.isPrimary)
      || screenElement.contains(event.target) || event.target.closest('button')) return;
    ignoreClick = false;
    setTour(false);
    tourSpeed = 0;
    spin = { yaw: 0, pitch: 0 };
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.pointerType === 'touch' && activePointers.size > 1) {
      const pair = [...activePointers.values()].slice(-2);
      pinch = { distance: Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y), zoom };
      drag = null;
      ignoreClick = true;
      try { stage.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional on older browsers. */ }
      return;
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch, time: event.timeStamp, speed: { yaw: 0, pitch: 0 } };
    try { stage.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional on older browsers. */ }
  }
  function pointerMove(event) {
    const point = activePointers.get(event.pointerId);
    if (point) activePointers.set(event.pointerId, { ...point, x: event.clientX, y: event.clientY });
    if (pinch && activePointers.size > 1) {
      const pair = [...activePointers.values()].slice(-2);
      const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
      if (pinch.distance > 0 && distance > 0) {
        zoom = THREE.MathUtils.clamp(pinch.zoom * pinch.distance / distance, 0.62, 1.48);
        updateCamera();
      }
      return;
    }
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!ignoreClick && Math.hypot(dx, dy) < 6) return;
    if (!ignoreClick) {
      ignoreClick = true;
    }
    const radiansPerPixel = (focusedId || cinemaFraming ? 1.7 : 2.5) / Math.max(300, Math.min(stageWidth, stageHeight));
    const sensitivity = radiansPerPixel * Math.min(zoom, 1);
    const before = { yaw, pitch };
    turn(drag.yaw + dx * sensitivity, drag.pitch + dy * sensitivity * 0.72);
    const elapsed = event.timeStamp - drag.time;
    if (elapsed <= 0) return;
    const weight = Math.min(elapsed / 40, 1);
    drag.speed.yaw += ((yaw - before.yaw) / elapsed - drag.speed.yaw) * weight;
    drag.speed.pitch += ((pitch - before.pitch) / elapsed - drag.speed.pitch) * weight;
    drag.time = event.timeStamp;
  }
  function pointerUp(event) {
    if (!activePointers.delete(event.pointerId)) return;
    if (drag?.id === event.pointerId) {
      // Glide on after a flick, but not after a pause or a tap.
      if (event.type === 'pointerup' && ignoreClick && drag.speed && event.timeStamp - drag.time < 60 && !motion.matches) {
        const limit = (value) => THREE.MathUtils.clamp(value, -0.006, 0.006);
        spin = { yaw: limit(drag.speed.yaw), pitch: limit(drag.speed.pitch) };
        schedule();
      }
      drag = null;
    }
    if (pinch) {
      pinch = null;
      const [remaining] = activePointers;
      drag = remaining ? { id: remaining[0], ...remaining[1], yaw, pitch, time: event.timeStamp, speed: { yaw: 0, pitch: 0 } } : null;
      ignoreClick = true;
    }
  }
  function contextMenu(event) {
    event.preventDefault();
  }
  function wheel(event) {
    if (screenElement.contains(event.target)) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stageHeight : 1);
    zoomBy(Math.exp(THREE.MathUtils.clamp(pixels, -125, 125) * 0.0011));
  }
  function keyDown(event) {
    if (event.target !== stage) return;
    const direction = {
      ArrowLeft: [0.22, 0], ArrowRight: [-0.22, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12],
    }[event.key];
    if (event.key === 'Home') {
      event.preventDefault();
      faceScreen();
    } else if (direction) {
      event.preventDefault();
      setTour(false);
      turn(yaw + direction[0], pitch + direction[1]);
    }
  }
  stage.addEventListener('click', pick);
  stage.addEventListener('pointerdown', pointerDown);
  stage.addEventListener('pointermove', pointerMove);
  stage.addEventListener('pointerup', pointerUp);
  stage.addEventListener('pointercancel', pointerUp);
  stage.addEventListener('lostpointercapture', pointerUp);
  stage.addEventListener('wheel', wheel, { passive: false });
  stage.addEventListener('keydown', keyDown);
  stage.addEventListener('contextmenu', contextMenu);
  return {
    setSeats(nextSeats, dimensions) {
      if (world) disposeHall(world.hall);
      seats = nextSeats;
      focusedSeat = seats.find(({ id }) => id === focusedId);
      const lightweight = seats.length > (mobile ? 320 : 700);
      pixelRatio = Math.min(window.devicePixelRatio || 1, lightweight ? 1.5 : 2);
      renderer.setPixelRatio(pixelRatio);
      world = buildHall(seats, dimensions, lightweight);
      scene.add(world.hall);
      world.hideSeated(focusedId);
      showArtwork();
      screenSpill.forEach((light, index) => {
        light.position.set((index ? 1 : -1) * world.screenWidth * 0.33, world.screenY * 0.62, screenZ + 1.8);
      });
      const scale = world.screenWidth / SCREEN_PIXEL_WIDTH;
      screenPlane.set(scale, 0, 0, -SCREEN_PIXEL_WIDTH / 2 * scale, 0, -scale, 0, world.screenY + SCREEN_PIXEL_HEIGHT / 2 * scale,
        0, 0, 1, screenZ, 0, 0, 0, 1);
      resize();
    },
    focus(id) {
      if (id !== focusedId) flyToView();
      focusedId = id;
      focusedSeat = seats.find((seat) => seat.id === id);
      world?.hideSeated(id);
      faceScreen();
    },
    setSeatPopup(element, id) {
      seatPopup = element;
      seatPopupId = id;
      popupSize = undefined;
      if (seatPopup) seatPopup.style.display = 'none';
      schedule();
    },
    faceScreen,
    setCinemaFraming(enabled) {
      if (cinemaFraming === enabled) return;
      flyToView();
      cinemaFraming = enabled;
      faceScreen();
    },
    captureSeat(id) {
      if (!world || !hasRendered || !seats.some((seat) => seat.id === id)) return null;
      const still = camera.clone();
      positionCamera(still, { focusedId: id, cinemaFraming: false, yaw: 0, pitch: 0, zoom: 1 });
      still.updateProjectionMatrix();
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = Math.round(canvas.width / still.aspect);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return null;
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const screenVisible = world.screenFace.visible;
      openSides(still.position);
      try {
        world.screenFace.visible = true;
        renderer.render(scene, still);
        ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.82);
      } finally {
        world.screenFace.visible = screenVisible;
        openSides(camera.position);
        renderer.render(scene, camera);
      }
    },
    async setArtwork(urls) {
      const request = ++artworkRequest;
      for (const url of urls) {
        const image = await loadArtwork(url).catch(() => null);
        if (request !== artworkRequest) return;
        if (image) { artwork = image; showArtwork(); return; }
      }
    },
    setLightsDimmed(enabled) {
      lightsDimmed = enabled;
      schedule();
    },
    zoomBy,
    setTour,
    dispose() {
      artworkRequest++;
      observer.disconnect();
      document.removeEventListener('visibilitychange', schedule);
      motion.removeEventListener('change', schedule);
      stage.removeEventListener('click', pick);
      stage.removeEventListener('pointerdown', pointerDown);
      stage.removeEventListener('pointermove', pointerMove);
      stage.removeEventListener('pointerup', pointerUp);
      stage.removeEventListener('pointercancel', pointerUp);
      stage.removeEventListener('lostpointercapture', pointerUp);
      stage.removeEventListener('wheel', wheel);
      stage.removeEventListener('keydown', keyDown);
      stage.removeEventListener('contextmenu', contextMenu);
      cancelAnimationFrame(frame);
      if (world) disposeHall(world.hall);
      screenElement.remove();
      reflected.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
