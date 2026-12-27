// Koltuk eşyası: dört sandalye ve çay bardakları (örnekli). Boş koltukta sandalye masaya itilir, bardak kalkar.
import * as THREE from 'three';
import { box, merge, part } from './geo';
import { placeYaw, seatSpot, type Place } from './layout';
import { CONTACTS, teaGlass } from './room';
import { blobTexture } from './toon';
import { COLORS as C, LAYOUT as L } from './tuning';

function chairGeometry() {
  // Oturan masaya (-z) bakar, arkalık +z'de.
  const g = [part(box(3, 0.5, 2.8, 0, 1.75, 0, 0.16), C.wood), part(box(2.5, 0.24, 2.3, 0, 2.18, 0, 0.1), C.cushion)];
  for (const x of [-1.12, 1.12]) {
    g.push(part(box(0.56, 1.85, 0.56, x, 0, -1, 0.12), C.woodDark));
    g.push(part(box(0.56, 4.9, 0.56, x, 0, 1.12, 0.12), C.woodDark));
  }
  g.push(part(box(2.9, 0.85, 0.42, 0, 3.95, 1.12, 0.14), C.wood));
  g.push(part(box(2, 0.5, 0.34, 0, 3, 1.12, 0.1), C.woodLight));
  return merge(g);
}

function glassGeometry() {
  const g: THREE.BufferGeometry[] = [];
  teaGlass((geo, c, paint) => g.push(part(geo, c, paint)));
  return merge(g);
}

export class SeatProps {
  readonly group = new THREE.Group();
  private chairs: THREE.InstancedMesh;
  private glasses: THREE.InstancedMesh;
  private lines: THREE.InstancedMesh[];
  /** Yere oturma lekeleri: durağan eşya, sandalyeler, bardaklar. */
  private blobs: THREE.InstancedMesh;

  constructor(toon: THREE.Material, outline: THREE.Material) {
    this.chairs = new THREE.InstancedMesh(chairGeometry(), toon, 4);
    this.glasses = new THREE.InstancedMesh(glassGeometry(), toon, 4);
    this.lines = [this.chairs, this.glasses].map((m) => {
      const line = new THREE.InstancedMesh(m.geometry, outline, 4);
      line.instanceMatrix = m.instanceMatrix;
      return line;
    });
    const white = new THREE.Color(1, 1, 1);
    for (const m of [this.chairs, this.glasses]) {
      m.castShadow = m.receiveShadow = true;
      for (let i = 0; i < 4; i++) m.setColorAt(i, white);
    }
    const shade = new THREE.MeshBasicMaterial({ map: blobTexture(0.35), color: '#1c0f14', transparent: true, opacity: 0.5, depthWrite: false });
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, CONTACTS.length + 8);
    CONTACTS.forEach(([x, z, w, d], i) => this.blobs.setMatrixAt(i, M.compose(P.set(x, 0.02, z), Q.identity(), S.set(w, 1, d))));
    this.group.add(this.chairs, this.glasses, ...this.lines, this.blobs);
    this.group.traverse((o) => (o.frustumCulled = false));
    this.set([]);
  }

  setOutline(on: boolean) {
    for (const l of this.lines) l.visible = on;
  }

  /** Dolu koltuklar ve renkleri. */
  set(used: readonly { place: Place; color: string }[]) {
    for (const place of [0, 1, 2, 3] as const) {
      const seat = used.find((u) => u.place === place);
      Q.setFromAxisAngle(UP, placeYaw(place));
      const c = seatSpot(place, 0, -(L.rim + (seat ? L.chairOut : L.chairIn)));
      this.chairs.setMatrixAt(place, M.compose(P.set(c.x, 0, c.z), Q, S.setScalar(1)));
      const base = CONTACTS.length;
      this.blobs.setMatrixAt(base + place, M.compose(P.set(c.x, 0.03, c.z), Q, S.setScalar(4.4)));
      const g = seatSpot(place, L.glassSide, L.glassInset);
      this.glasses.setMatrixAt(place, M.compose(P.set(g.x, L.feltY, g.z), Q, S.setScalar(seat ? 0.92 : 0)));
      this.blobs.setMatrixAt(base + 4 + place, M.compose(P.set(g.x, L.feltY + 0.012, g.z), Q, S.setScalar(seat ? 2 : 0)));
      if (seat) this.glasses.setColorAt(place, TINT.set(seat.color));
    }
    this.chairs.instanceMatrix.needsUpdate = this.glasses.instanceMatrix.needsUpdate = this.blobs.instanceMatrix.needsUpdate = true;
    this.glasses.instanceColor!.needsUpdate = true;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const M = new THREE.Matrix4();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const Q = new THREE.Quaternion();
const TINT = new THREE.Color();
