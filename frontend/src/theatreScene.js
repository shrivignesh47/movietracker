import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THEATRE_SCREEN_Z as screenZ } from './theatrePreview.js';

const chairColors = { available: '#293a61', unavailable: '#222940', unknown: '#333247' };
const labelColors = { available: '#9bb8af', unavailable: '#8c7c82', unknown: '#818191' };
const SCREEN_PIXEL_WIDTH = 960;
const SCREEN_PIXEL_HEIGHT = 402;

function coveGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const light = context.createLinearGradient(0, 0, 0, 64);
  light.addColorStop(0, 'rgba(118,40,79,0)');
  light.addColorStop(0.5, 'rgba(189,76,113,0.24)');
  light.addColorStop(1, 'rgba(118,40,79,0)');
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
  const back = Math.max(0, ...seats.map(({ z }) => z));
  const rise = Math.max(0, ...seats.map(({ y }) => y));
  // A broad cinema screen follows the width inferred from the actual seat grid.
  // The provider feed does not include measured physical screen dimensions.
  const screenHeight = screenWidth * SCREEN_PIXEL_HEIGHT / SCREEN_PIXEL_WIDTH;
  const screenY = screenHeight / 2 + 1.15;
  const box = new THREE.BoxGeometry();
  const carpet = new THREE.MeshStandardMaterial({ color: '#2a2030', roughness: 0.97, map: fabricTexture(18, 9) });
  const panels = new THREE.MeshStandardMaterial({ color: '#201a1e', roughness: 0.88 });
  const wallFabric = new THREE.MeshStandardMaterial({ color: '#604449', roughness: 0.99, map: fabricTexture(3, 9) });
  const metal = new THREE.MeshStandardMaterial({ color: '#443e43', roughness: 0.68, metalness: 0.24 });
  const trim = new THREE.MeshBasicMaterial({ color: '#946a50' });
  const cove = new THREE.MeshBasicMaterial({ color: '#743b46' });
  const aisleLight = new THREE.MeshBasicMaterial({ color: '#ffe0ac' });
  const glow = new THREE.MeshBasicMaterial({ map: coveGlow(), depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const sample = new THREE.Object3D();
  const color = new THREE.Color();
  const boxes = new Map();
  const addBox = (width, height, length, x, y, z, material) => {
    const instances = boxes.get(material) ?? [];
    instances.push(new THREE.Matrix4().makeScale(width, height, length).setPosition(x, y, z));
    boxes.set(material, instances);
  };
  const length = back - screenZ + 2;
  const mid = (back + screenZ + 2) / 2;
  const ceiling = Math.max(screenHeight + 2, rise + Math.max(3.4, edge * 0.59) + 1.75);
  addBox(edge * 2 + 1, 0.22, length, 0, -0.16, mid, carpet);
  addBox(screenWidth + 0.5, 0.23, 1.1, 0, 0.04, screenZ + 0.42, panels);
  addBox(edge * 2, 0.25, length, 0, ceiling, mid, panels);
  for (let i = -2; i <= 2; i++) {
    const x = i * edge * 0.36;
    addBox(0.42, 0.25, length, x, ceiling - 0.18, mid, metal);
    if (Math.abs(i) === 2) addBox(0.035, 0.018, length * 0.72, x, ceiling - 0.32, mid, cove);
    if (Math.abs(i) === 1) {
      for (let bay = 1; bay <= 5; bay++) {
        const z = screenZ + length * bay / 6;
        addBox(0.3, 0.032, 0.18, x, ceiling - 0.32, z, panels);
        addBox(0.16, 0.018, 0.095, x, ceiling - 0.341, z, trim);
      }
    }
  }
  const haloPlane = new THREE.PlaneGeometry(length - 0.25, 1.85);
  const lampsPerSide = Math.max(2, Math.min(7, Math.floor(length / 4.5)));
  const wallLighting = new THREE.MeshBasicMaterial({
    map: wallWash(), depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
  const wallWashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.9, 4.45), wallLighting, lampsPerSide * 2);
  const panelBay = (length - 0.15) / (lampsPerSide * 2);
  let washIndex = 0;
  for (const x of [-edge, edge]) {
    const side = Math.sign(x);
    addBox(0.25, ceiling, length, x, ceiling / 2, mid, panels);
    for (let bay = 0; bay < lampsPerSide * 2; bay++) {
      const z = mid - (length - 0.15) / 2 + panelBay * (bay + 0.5);
      addBox(0.075, ceiling * 0.52, panelBay - 0.055, x - side * 0.16, ceiling * 0.52, z, wallFabric);
    }
    addBox(0.085, 0.075, length - 0.15, x - side * 0.21, ceiling * 0.26, mid, metal);
    const coveY = ceiling * 0.59;
    addBox(0.045, 0.026, length - 0.25, x - side * 0.24, coveY, mid, cove);
    const halo = new THREE.Mesh(haloPlane, glow);
    halo.position.set(x - side * 0.207, coveY, mid);
    halo.rotation.y = Math.PI / 2;
    hall.add(halo);
    for (let index = 0; index < lampsPerSide; index++) {
      const z = screenZ + (index + 0.75) * length / lampsPerSide;
      const y = 3.25 + Math.max(0, z) * 0.17;
      const lightX = x - side * 0.29;
      addBox(0.11, 0.39, 0.14, lightX, y, z, metal);
      addBox(0.06, 0.29, 0.053, lightX - side * 0.064, y, z, aisleLight);
      sample.position.set(lightX, y, z);
      sample.rotation.set(0, Math.PI / 2, 0);
      sample.updateMatrix();
      wallWashes.setMatrixAt(washIndex++, sample.matrix);
    }
    const wing = Math.max(0.3, edge - screenWidth / 2);
    addBox(wing * 0.87, screenHeight + 0.55, 0.22, side * (screenWidth / 2 + wing / 2), screenY, screenZ - 0.1, panels);
    addBox(0.045, screenHeight + 0.45, 0.04, side * (screenWidth / 2 + wing * 0.73), screenY, screenZ + 0.04, trim);
  }
  hall.add(wallWashes);
  // One-sided, so it closes the room from a seat but never blocks the hall view behind it.
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(edge * 2, ceiling), wallFabric);
  backWall.position.set(0, ceiling / 2, back + 1.95);
  backWall.rotation.y = Math.PI;
  hall.add(backWall);
  const rowDepths = [...new Map(seats.map(({ z, y }) => [z, y])).entries()].sort(([a], [b]) => a - b);
  rowDepths.forEach(([z, y], index) => {
    const next = rowDepths[index + 1]?.[0] ?? z + 1.4;
    const length = next - z;
    addBox(edge * 1.96, y + 0.12, length, 0, (y - 0.12) / 2, z - 0.54 + length / 2, carpet);
    if (index > 0) {
      for (const x of [-edge * 0.925, edge * 0.925]) {
        addBox(0.22, 0.018, 0.045, x, y + 0.01, z - 0.50, trim);
      }
    }
  });
  const frame = new THREE.MeshStandardMaterial({ color: '#494244', roughness: 0.88 });
  const masking = new THREE.MeshStandardMaterial({ color: '#151217', roughness: 0.99 });
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, screenHeight),
    new THREE.MeshBasicMaterial({ map: matteScreen() }));
  screenFace.position.set(0, screenY, screenZ - 0.003);
  hall.add(screenFace);
  // Part of the screen face, so both hide together during playback. The trailer
  // plays behind the canvas and would be covered by anything opaque here.
  const backing = new THREE.Mesh(box, masking);
  backing.scale.set(screenWidth + 0.73, screenHeight + 0.64, 0.24);
  backing.position.z = -0.167;
  screenFace.add(backing);
  const upperEdge = screenY + screenHeight / 2;
  addBox(edge * 2, 1, 0.18, 0, upperEdge + 0.5, screenZ - 0.06, masking);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 6; index++) {
      const x = screenWidth / 2 + 0.24 + index * 0.15;
      if (x >= edge - 0.18) break;
      addBox(0.055, screenHeight + 0.48, 0.11, x * side, screenY, screenZ + 0.015, wallFabric);
    }
  }
  for (const x of [-1, 1]) {
    addBox(0.12, screenHeight + 0.24, 0.13, x * (screenWidth / 2 + 0.06), screenY, screenZ, frame);
    addBox(screenWidth + 0.24, 0.12, 0.13, 0, screenY + x * (screenHeight / 2 + 0.06), screenZ, frame);
  }
  for (const [material, instances] of boxes) {
    const mesh = new THREE.InstancedMesh(box, material, instances.length);
    instances.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    hall.add(mesh);
  }

  const fabric = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  const upholstered = (width, height, depth, radius) => lightweight
    ? new THREE.BoxGeometry(width, height, depth)
    : new RoundedBoxGeometry(width, height, depth, 1, radius);
  const chairParts = [
    [lightweight ? roundedSeatBack() : upholstered(0.51, 0.56, 0.14, 0.045), 0, 0.67, 0.22, -0.13],
    [upholstered(0.49, 0.13, 0.44, 0.055), 0, 0.43, -0.04, 0],
    [upholstered(0.07, 0.23, 0.49, 0.025), -0.268, 0.51, -0.005, 0],
    [upholstered(0.07, 0.23, 0.49, 0.025), 0.268, 0.51, -0.005, 0],
  ];
  const chairs = chairParts.map(([geometry, dx, dy, dz, angle]) => {
    const mesh = new THREE.InstancedMesh(geometry, fabric, seats.length);
    seats.forEach((seat, i) => {
      sample.position.set(seat.x + dx, seat.y + dy, seat.z + dz);
      sample.rotation.set(angle, 0, 0);
      sample.updateMatrix();
      mesh.setMatrixAt(i, sample.matrix);
      mesh.setColorAt(i, color.set(chairColors[seat.status] || chairColors.unknown));
    });
    hall.add(mesh);
    return mesh;
  });

  hall.add(buildSeatLabels(seats));

  const occupied = seats.filter(({ status }) => status === 'unavailable');
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), fabric, occupied.length);
  const bodies = new THREE.InstancedMesh(upholstered(0.32, 0.36, 0.22, 0.08), fabric, occupied.length);
  const legs = new THREE.InstancedMesh(upholstered(0.115, 0.14, 0.29, 0.05), fabric, occupied.length * 2);
  occupied.forEach((seat, i) => {
    sample.rotation.set(0, 0, 0);
    sample.position.set(seat.x, seat.y + 0.93, seat.z + 0.03);
    sample.updateMatrix();
    heads.setMatrixAt(i, sample.matrix);
    sample.rotation.set(0, 0, 0);
    sample.position.set(seat.x, seat.y + 0.68, seat.z + 0.045);
    sample.updateMatrix();
    bodies.setMatrixAt(i, sample.matrix);
    bodies.setColorAt(i, color.set(['#9271a3', '#485082', '#ac674f', '#657f6d'][i % 4]));
    for (let leg = 0; leg < 2; leg++) {
      sample.position.set(seat.x + (leg ? 0.075 : -0.075), seat.y + 0.48, seat.z - 0.16);
      sample.updateMatrix();
      legs.setMatrixAt(i * 2 + leg, sample.matrix);
      legs.setColorAt(i * 2 + leg, color.set('#44405c'));
    }
    heads.setColorAt(i, color.set(['#9e7469', '#77554b', '#69473e', '#856052'][i % 4]));
  });
  hall.add(heads, bodies, legs);
  return { hall, chairs, edge, back, rise, ceiling, screenWidth, screenHeight, screenY, screenFace, wallLighting };
}

export function createTheatreScene(stage, videoLayer, screenElement, onSeat, onReady, onLookAway) {
  const mobile = window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !mobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.15 : 1.4));
  renderer.domElement.className = 'theatre-canvas';
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  videoLayer.append(screenElement);
  const screenPlane = new THREE.Matrix4();
  const screenTransform = new THREE.Matrix4();
  const viewport = new THREE.Matrix4();
  const houseLights = new THREE.HemisphereLight('#ffe3d3', '#51405a', 1.5);
  scene.add(houseLights);
  const screenSpill = [-1, 1].map(() => new THREE.PointLight('#dce5fa', 14, 30, 1.55));
  scene.add(...screenSpill);
  const camera = new THREE.PerspectiveCamera(49, 1, 0.07, 1500);
  const targetCamera = camera.clone();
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
    const { edge, back, rise, screenY, screenWidth, screenHeight } = world;
    const seat = seats.find(({ id }) => id === pose.focusedId);
    if (seat) {
      output.position.set(seat.x, seat.y + 1.10, seat.z + 0.02);
      output.lookAt(0, screenY, screenZ);
    } else if (pose.cinemaFraming) {
      output.position.set(0, rise * 0.58 + 1.25, back * 0.58 + 0.65);
      output.lookAt(0, screenY, screenZ);
    } else {
      const fit = edge / Math.max(camera.aspect, 0.5);
      const centreZ = back * 0.30 - 0.8;
      const startX = edge * 0.12;
      // Tall phone stages move in and look down, so the seats stay big enough to tap.
      const tall = THREE.MathUtils.clamp((1.35 - camera.aspect) / 0.45, 0, 1);
      const depth = back + Math.max(4.6, fit * THREE.MathUtils.lerp(1.34, 0.62, tall)) - centreZ;
      // Dragging orbits the seats, held inside the side walls.
      const angle = Math.atan2(startX, depth) - pose.yaw;
      const radius = Math.hypot(startX, depth);
      output.position.set(THREE.MathUtils.clamp(Math.sin(angle) * radius, -edge * 0.84, edge * 0.84),
        rise + Math.max(3.4, edge * 0.59), centreZ + Math.cos(angle) * radius);
      output.lookAt(0, Math.max(1.2, rise * 0.32 + screenY * 0.36) * (1 - tall * 0.45), centreZ);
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
    if (fitsScreen) viewAngles.y += pose.yaw;
    viewAngles.x = THREE.MathUtils.clamp(viewAngles.x + pose.pitch, -1.1, 1.1);
    output.quaternion.setFromEuler(viewAngles);
    const halfFov = THREE.MathUtils.degToRad(output.fov / 2);
    output.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) * pose.zoom)), 22, 105);
  }

  function turn(nextYaw, nextPitch) {
    const limit = cinemaFraming ? 0.65 : focusedId ? 1.25 : 0.95;
    yaw = THREE.MathUtils.clamp(nextYaw, -limit, limit);
    pitch = THREE.MathUtils.clamp(nextPitch, -0.46, 0.46);
    const away = Boolean(focusedId) && (Math.abs(yaw) > 0.3 || Math.abs(pitch) > 0.25);
    if (away !== lookingAway) onLookAway?.(lookingAway = away);
    updateCamera();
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
    camera.quaternion.slerpQuaternions(flight.quaternion, targetCamera.quaternion, eased);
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
      const decay = Math.exp(-step / 190);
      spin = Math.hypot(spin.yaw, spin.pitch) * decay < 0.00003 ? { yaw: 0, pitch: 0 }
        : { yaw: spin.yaw * decay, pitch: spin.pitch * decay };
    }
    if (cameraChanged) {
      positionCamera();
      cameraChanged = false;
    }
    const settling = drag || pinch ? 34 : 85;
    const blend = snap || motion.matches ? 1 : 1 - Math.exp(-step / settling);
    if (flight) followFlight(time);
    else {
      camera.position.lerp(targetCamera.position, blend);
      camera.quaternion.slerp(targetCamera.quaternion, blend);
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetCamera.fov, blend);
    }
    const lightLevel = lightsDimmed ? 0.50 : 1.5;
    const spillLevel = lightsDimmed ? 86 : 14;
    houseLights.intensity = THREE.MathUtils.lerp(houseLights.intensity, lightLevel, blend);
    const spill = THREE.MathUtils.lerp(screenSpill[0].intensity, spillLevel, blend);
    world.wallLighting.opacity = 0.20 + 0.68 * (houseLights.intensity - 0.50);
    world.screenFace.visible = !lightsDimmed;
    snap = false;
    cameraMoving = Boolean(flight || spin.yaw || spin.pitch) || camera.position.distanceToSquared(targetCamera.position) > 0.0001
      || camera.quaternion.angleTo(targetCamera.quaternion) > 0.002
      || Math.abs(camera.fov - targetCamera.fov) > 0.05
      || Math.abs(houseLights.intensity - lightLevel) > 0.025
      || Math.abs(spill - spillLevel) > 0.25;
    if (!cameraMoving) {
      camera.position.copy(targetCamera.position);
      camera.quaternion.copy(targetCamera.quaternion);
      camera.fov = targetCamera.fov;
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
    screenElement.style.visibility = corner.z < 0 ? '' : 'hidden';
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
    spin = { yaw: 0, pitch: 0 };
    zoom = 1;
    turn(0, 0);
  }
  function pointerDown(event) {
    if (activePointers.size >= 2 || event.button !== 0 || (event.pointerType !== 'touch' && !event.isPrimary)
      || screenElement.contains(event.target) || event.target.closest('button')) return;
    ignoreClick = false;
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
    const radiansPerPixel = (focusedId ? 0.85 : 1.12) / Math.max(260, Math.min(stageWidth, stageHeight));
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
        const limit = (value) => THREE.MathUtils.clamp(value, -0.0035, 0.0035);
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
      ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12],
    }[event.key];
    if (event.key === 'Home') {
      event.preventDefault();
      faceScreen();
    } else if (direction) {
      event.preventDefault();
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
      const lightweight = mobile || seats.length > 400;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lightweight ? 1.15 : 1.4));
      world = buildHall(seats, dimensions, lightweight);
      scene.add(world.hall);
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
      try {
        world.screenFace.visible = true;
        renderer.render(scene, still);
        ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.82);
      } finally {
        world.screenFace.visible = screenVisible;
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
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
