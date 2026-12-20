import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THEATRE_SCREEN_Z as screenZ, theatreWidth } from './theatrePreview.js';

const chairColors = { available: '#286959', unavailable: '#4a2737', unknown: '#393448' };

function disposeHall(hall) {
  const resources = new Set();
  hall.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    if (object.geometry) resources.add(object.geometry);
    if (object.material) resources.add(object.material);
  });
  resources.forEach((resource) => resource.dispose());
  hall.removeFromParent();
}

function buildHall(seats) {
  const hall = new THREE.Group();
  const { edge, screenWidth } = theatreWidth(seats);
  const back = Math.max(0, ...seats.map(({ z }) => z));
  const rise = Math.max(0, ...seats.map(({ y }) => y));
  const screenHeight = screenWidth * 9 / 16;
  const screenY = screenHeight / 2 + 0.85;
  const box = new THREE.BoxGeometry();
  const carpet = new THREE.MeshStandardMaterial({ color: '#121116', roughness: 0.97 });
  const panels = new THREE.MeshStandardMaterial({ color: '#09090c', roughness: 0.88 });
  const trim = new THREE.MeshBasicMaterial({ color: '#883347' });
  const darkTrim = new THREE.MeshBasicMaterial({ color: '#251922' });
  const sample = new THREE.Object3D();
  const color = new THREE.Color();
  const addBox = (width, height, length, x, y, z, material) => {
    const mesh = new THREE.Mesh(box, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, length);
    hall.add(mesh);
  };
  const length = back - screenZ + 2;
  const mid = (back + screenZ + 2) / 2;
  addBox(edge * 2 + 1, 0.22, length, 0, -0.16, mid, carpet);
  addBox(screenWidth + 0.5, 0.23, 1.1, 0, 0.04, screenZ + 0.42, panels);
  for (const x of [-edge, edge]) {
    addBox(0.25, screenHeight + 2, length, x, screenHeight / 2 + 0.6, mid, panels);
    addBox(0.045, 0.045, length, x * 0.984, 0.38, mid, trim);
    addBox(0.045, 0.04, length, x * 0.984, screenHeight * 0.72 + 0.9, mid, darkTrim);
    for (let z = screenZ + 1; z < back + 1; z += 2.5) {
      addBox(0.05, 0.85, 0.075, x * 0.982, 1.45, z, trim);
    }
  }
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
  const frame = new THREE.MeshBasicMaterial({ color: '#b35c85' });
  for (const x of [-1, 1]) {
    addBox(0.05, screenHeight + 0.1, 0.08, x * (screenWidth / 2 + 0.025), screenY, screenZ, frame);
    addBox(screenWidth + 0.1, 0.05, 0.08, 0, screenY + x * (screenHeight / 2 + 0.025), screenZ, frame);
  }

  const fabric = new THREE.MeshStandardMaterial({ roughness: 0.83 });
  const chairParts = [
    [new RoundedBoxGeometry(0.51, 0.56, 0.14, 1, 0.045), 0, 0.67, 0.22, -0.13],
    [new RoundedBoxGeometry(0.49, 0.13, 0.44, 1, 0.055), 0, 0.43, -0.04, 0],
    [new RoundedBoxGeometry(0.07, 0.23, 0.49, 1, 0.025), -0.268, 0.51, -0.005, 0],
    [new RoundedBoxGeometry(0.07, 0.23, 0.49, 1, 0.025), 0.268, 0.51, -0.005, 0],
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

  const occupied = seats.filter(({ status }) => status === 'unavailable');
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 10, 8), fabric, occupied.length);
  const bodies = new THREE.InstancedMesh(new RoundedBoxGeometry(0.32, 0.36, 0.22, 1, 0.08), fabric, occupied.length);
  const legs = new THREE.InstancedMesh(new RoundedBoxGeometry(0.115, 0.14, 0.29, 1, 0.05), fabric, occupied.length * 2);
  heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  occupied.forEach((seat, i) => {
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
    heads.setColorAt(i, color.set(['#d7a68c', '#ae765e', '#8c584b', '#bd9278'][i % 4]));
  });
  hall.add(heads, bodies, legs);
  function animateAudience(time) {
    occupied.forEach((seat, i) => {
      const shift = Math.sin(time * 0.0013 + i * 1.9);
      sample.position.set(seat.x + shift * 0.026, seat.y + 0.93 + shift * 0.009, seat.z + 0.03);
      sample.rotation.set(0, 0, shift * 0.12);
      sample.updateMatrix();
      heads.setMatrixAt(i, sample.matrix);
    });
    heads.instanceMatrix.needsUpdate = true;
  }
  animateAudience(0);
  return { hall, chairs, edge, back, rise, screenWidth, screenY, occupied, animateAudience };
}

export function createTheatreScene(stage, videoLayer, screenElement, onSeat) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.domElement.className = 'theatre-canvas';
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  videoLayer.append(screenElement);
  const screenPlane = new THREE.Matrix4();
  const screenTransform = new THREE.Matrix4();
  const viewport = new THREE.Matrix4();
  scene.add(new THREE.HemisphereLight('#f3c9ec', '#201227', 2.35));
  const projector = new THREE.PointLight('#bdc7eb', 59, 0, 1.35);
  projector.position.set(0, 4, screenZ + 0.7);
  scene.add(projector);
  const camera = new THREE.PerspectiveCamera(49, 1, 0.07, 1500);
  const targetCamera = camera.clone();
  const viewAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let seats = [];
  let world;
  let focusedId;
  let frame = 0;
  let lastFrame = 0;
  let lastRendered = 0;
  let cameraMoving = false;
  let needsRender = true;
  let snap = true;
  let yaw = 0;
  let pitch = 0;
  let zoom = 1;
  let drag;
  let ignoreClick = false;

  function positionCamera() {
    if (!world) return;
    const { edge, back, rise, screenY, screenWidth } = world;
    const seat = seats.find(({ id }) => id === focusedId);
    if (seat) {
      targetCamera.position.set(seat.x, seat.y + 1.10, seat.z + 0.02);
      targetCamera.lookAt(0, screenY, screenZ);
      const horizontal = Math.atan2(screenWidth / 2 + Math.abs(seat.x) * 0.25, seat.z - screenZ);
      const vertical = Math.atan(Math.tan(horizontal) / camera.aspect);
      targetCamera.fov = Math.min(106, Math.max(48, THREE.MathUtils.radToDeg(vertical * 2) * 1.12));
    } else {
      const fit = edge / Math.max(camera.aspect, 0.5);
      targetCamera.position.set(edge * 0.12, rise + Math.max(3.4, edge * 0.59), back + Math.max(4.6, fit * 1.34));
      targetCamera.lookAt(0, Math.max(1.2, rise * 0.32 + screenY * 0.36), back * 0.30 - 0.8);
      targetCamera.fov = 48;
    }
    viewAngles.setFromQuaternion(targetCamera.quaternion);
    viewAngles.y += yaw;
    viewAngles.x = THREE.MathUtils.clamp(viewAngles.x + pitch, -1.1, 1.1);
    targetCamera.quaternion.setFromEuler(viewAngles);
    targetCamera.fov = THREE.MathUtils.clamp(targetCamera.fov * zoom, 25, 108);
  }

  function render(time) {
    frame = 0;
    if (!world || document.hidden) return;
    if (!cameraMoving && !needsRender && time - lastRendered < 45) {
      schedule();
      return;
    }
    const step = Math.min(time - lastFrame || 16, 40);
    lastFrame = time;
    const blend = snap || motion.matches ? 1 : 1 - Math.exp(-step / 100);
    camera.position.lerp(targetCamera.position, blend);
    camera.quaternion.slerp(targetCamera.quaternion, blend);
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetCamera.fov, blend);
    camera.updateProjectionMatrix();
    snap = false;
    cameraMoving = camera.position.distanceToSquared(targetCamera.position) > 0.0001
      || camera.quaternion.angleTo(targetCamera.quaternion) > 0.002
      || Math.abs(camera.fov - targetCamera.fov) > 0.05;
    const animatedAudience = !motion.matches && world.occupied.length > 0;
    if (animatedAudience) world.animateAudience(time);
    renderer.render(scene, camera);
    // Project the DOM player onto the same plane as the WebGL screen frame.
    screenTransform.copy(viewport).multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse).multiply(screenPlane);
    screenElement.style.transform = `matrix3d(${screenTransform.elements.join(',')})`;
    lastRendered = time;
    needsRender = false;
    if (cameraMoving || animatedAudience) schedule();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    viewport.set(width / 2, 0, 0, width / 2, 0, -height / 2, 0, height / 2,
      0, 0, 1, 0, 0, 0, 0, 1);
    camera.aspect = width / height;
    positionCamera();
    needsRender = true;
    schedule();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', schedule);

  function pick(event) {
    if (!world || ignoreClick || screenElement.contains(event.target)) return;
    const bounds = stage.getBoundingClientRect();
    pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const [hit] = raycaster.intersectObjects(world.chairs, false);
    if (hit) onSeat(seats[hit.instanceId].id);
  }
  function zoomBy(factor) {
    zoom = THREE.MathUtils.clamp(zoom * factor, 0.55, 1.35);
    positionCamera();
    needsRender = true;
    schedule();
  }
  function faceScreen() {
    yaw = 0;
    pitch = 0;
    zoom = 1;
    positionCamera();
    needsRender = true;
    schedule();
  }
  function pointerDown(event) {
    if (event.button !== 0 || !event.isPrimary || screenElement.contains(event.target)) return;
    ignoreClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch };
  }
  function pointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!ignoreClick && Math.hypot(dx, dy) < 6) return;
    if (!ignoreClick) {
      ignoreClick = true;
      stage.setPointerCapture(event.pointerId);
    }
    yaw = THREE.MathUtils.clamp(drag.yaw + dx * 0.004, -0.85, 0.85);
    pitch = THREE.MathUtils.clamp(drag.pitch + dy * 0.004, -0.55, 0.55);
    positionCamera();
    needsRender = true;
    schedule();
  }
  function pointerUp(event) {
    if (drag?.id === event.pointerId) drag = null;
  }
  function wheel(event) {
    if (screenElement.contains(event.target)) return;
    event.preventDefault();
    zoomBy(event.deltaY > 0 ? 1.10 : 1 / 1.10);
  }
  stage.addEventListener('click', pick);
  stage.addEventListener('pointerdown', pointerDown);
  stage.addEventListener('pointermove', pointerMove);
  stage.addEventListener('pointerup', pointerUp);
  stage.addEventListener('pointercancel', pointerUp);
  stage.addEventListener('lostpointercapture', pointerUp);
  stage.addEventListener('wheel', wheel, { passive: false });
  return {
    setSeats(nextSeats) {
      if (world) disposeHall(world.hall);
      seats = nextSeats;
      world = buildHall(seats);
      scene.add(world.hall);
      const scale = world.screenWidth / 640;
      screenPlane.set(scale, 0, 0, -320 * scale, 0, -scale, 0, world.screenY + 180 * scale,
        0, 0, 1, screenZ, 0, 0, 0, 1);
      resize();
    },
    focus(id) {
      focusedId = id;
      faceScreen();
    },
    faceScreen,
    zoomBy,
    dispose() {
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
      cancelAnimationFrame(frame);
      if (world) disposeHall(world.hall);
      screenElement.remove();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
