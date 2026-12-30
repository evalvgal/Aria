import * as THREE from 'three';

/** VISTA — Paisatge 3D: cel, sol, núvols, camp, ocells i papallones. */
const rand = (a, b) => a + Math.random() * (b - a);
const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

export class Scenery {
  constructor(scene) {
    this.scene = scene;
    scene.background = new THREE.Color(0x8fd0f7);
    scene.fog = new THREE.Fog(0xbfe4fa, 22, 65);
    this._initSky();
    this._initSun();
    this._initClouds();
    this._initField();
    this._birds = this._initFlock();
    this._butterflies = [0xff8a1f, 0xffd93b, 0xb566ff, 0xff5fa2].map((c, i) => this._butterfly(c, i));
  }

  _add(mesh, x = 0, y = 0, z = 0, parent = this.scene) {
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /* Cúpula amb degradat: blau intens a dalt, clar a l'horitzó */
  _initSky() {
    const geo = new THREE.SphereGeometry(80, 24, 24);
    const top = new THREE.Color(0x2f86e0);
    const low = new THREE.Color(0xc4e8fc);
    const pos = geo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const c = low.clone().lerp(top, THREE.MathUtils.clamp(pos.getY(i) / 30, 0, 1));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this._add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })));
  }

  _initSun() {
    const ball = (r, color, opacity) => new THREE.Mesh(
      new THREE.SphereGeometry(r, 32, 32),
      new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false, depthWrite: opacity === 1 })
    );
    this._sun = this._add(new THREE.Group(), -9, 6.3, -22);
    this._add(ball(0.9, 0xffe14d, 1), 0, 0, 0, this._sun);
    this._halo = this._add(ball(1.35, 0xfff3a0, 0.3), 0, 0, 0, this._sun);
    this._add(ball(1.9, 0xfff3a0, 0.12), 0, 0, 0, this._sun);
  }

  /* Cada núvol són unes quantes boles blanques */
  _initClouds() {
    const geo = new THREE.SphereGeometry(1, 16, 12);
    const mat = lambert(0xffffff, { emissive: 0x8899aa, fog: false });
    this._clouds = [[-12, 5, -24], [-3, 7, -28], [6, 5.5, -22], [13, 7.5, -27], [2, 4, -34]].map(([x, y, z]) => {
      const cloud = this._add(new THREE.Group(), x, y, z);
      for (let i = 0; i < 6; i++) {
        const puff = this._add(new THREE.Mesh(geo, mat), (i - 2.5) * 0.7, rand(-0.1, 0.35), rand(-0.4, 0.4), cloud);
        const s = rand(0.6, 0.95) * (i === 0 || i === 5 ? 0.6 : 1);
        puff.scale.set(s, s * 0.75, s);
      }
      cloud.userData.speed = rand(0.15, 0.4);
      return cloud;
    });
  }

  _initField() {
    const ground = this._add(new THREE.Mesh(new THREE.CircleGeometry(70, 64), lambert(0x5da83a)), 0, -0.02, 0);
    ground.rotation.x = -Math.PI / 2;

    // Turons al fons
    const hill = new THREE.SphereGeometry(1, 32, 16);
    [[-18, -35, 14, 3.5, 0x4f9a3c], [4, -42, 18, 4, 0x6cb24a], [24, -34, 13, 3.2, 0x458c38]].forEach(([x, z, w, h, c]) => {
      this._add(new THREE.Mesh(hill, lambert(c)), x, -0.5, z).scale.set(w, h, 6);
    });

    // Arbres
    const trunk = new THREE.CylinderGeometry(0.15, 0.22, 1.2, 8);
    const crown = new THREE.IcosahedronGeometry(0.9, 1);
    [[-6, -9], [-9, -15], [7, -12], [11, -18], [-14, -20]].forEach(([x, z]) => {
      this._add(new THREE.Mesh(trunk, lambert(0x7a4f2a)), x, 0.6, z);
      this._add(new THREE.Mesh(crown, lambert(0x2f7d32, { flatShading: true })), x, 1.8, z);
    });

    // Herba i flors (InstancedMesh: milers d'elements amb molt poc cost)
    const dummy = new THREE.Object3D();
    const scatter = (geo, mat, count, y, tint) => {
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      for (let i = 0; i < count; i++) {
        dummy.position.set(rand(-10, 10), y, rand(-14, 2));
        dummy.rotation.y = rand(0, Math.PI);
        dummy.scale.setScalar(rand(0.6, 1.4));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (tint) mesh.setColorAt(i, new THREE.Color(tint[i % tint.length]));
      }
      this.scene.add(mesh);
    };
    scatter(new THREE.ConeGeometry(0.02, 0.16, 4), lambert(0x6fc043), 3500, 0.05);
    scatter(new THREE.SphereGeometry(0.035, 8, 6), lambert(0xffffff), 260, 0.1, [0xffffff, 0xffe14d, 0xff6f91, 0xb388ff]);
  }

  /* Ala amb la base a l'eix, perquè pugui batre */
  _wing(points, color, side) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * side, y)));
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  }

  _initFlock() {
    const flock = this._add(new THREE.Group(), -30, 5, -16);
    const body = new THREE.SphereGeometry(0.09, 8, 6);
    const wing = [[0, 0.08], [0.3, 0.12], [0.65, -0.08], [0.25, -0.04], [0, -0.08]];
    const birds = [[0, 0], [-0.9, 0.4], [-1, -0.45], [-1.9, 0.75], [-2, -0.8]].map(([x, y]) => {
      const bird = this._add(new THREE.Group(), x, y, rand(-0.5, 0.5), flock);
      const mat = new THREE.MeshBasicMaterial({ color: 0x27303f });
      this._add(new THREE.Mesh(body, mat), 0, 0, 0, bird).scale.set(2.2, 0.8, 0.8);
      const wings = [1, -1].map((s) => {
        const w = this._wing(wing, 0x27303f, s);
        w.rotation.order = 'YXZ';
        w.rotation.y = Math.PI / 2; // vola cap a +X: les ales surten pels costats
        bird.add(w);
        return w;
      });
      return { wings, phase: rand(0, 6) };
    });
    // La primera bandada apareix al cap de 2 segons
    return { group: flock, birds, wait: 2, active: false, dir: 1 };
  }

  _butterfly(color, i) {
    const group = this._add(new THREE.Group(), 0, -5, 0);
    const outline = [[0, 0], [0.05, 0.11], [0.13, 0.12], [0.11, 0.02], [0.09, -0.08], [0.03, -0.07]];
    const wings = [1, -1].map((s) => group.add(this._wing(outline, color, s)) && group.children.at(-1));
    const body = this._add(new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), lambert(0x222222)), 0, 0, 0, group);
    body.scale.z = 6;
    group.rotation.x = 0.6; // inclinada perquè les ales es vegin des de la càmera
    group.visible = false;
    return { group, wings, wait: 1 + i * 3, active: false, dir: 1, y: 1, phase: rand(0, 6) };
  }

  /* Gestiona les passades: espera, travessa l'escena i torna a esperar */
  _pass(o, dt, speed, limit, pause, onStart) {
    if (!o.active) {
      o.group.visible = false;
      o.wait -= dt;
      if (o.wait > 0) return;
      o.active = true;
      o.dir = Math.random() < 0.5 ? 1 : -1;
      o.group.position.x = -o.dir * limit;
      onStart();
    }
    o.group.visible = true;
    o.group.position.x += o.dir * speed * dt;
    if (o.group.position.x * o.dir > limit) {
      o.active = false;
      o.wait = rand(...pause);
    }
  }

  update(dt, t) {
    this._halo.scale.setScalar(1 + Math.sin(t * 1.5) * 0.06);
    for (const c of this._clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 24) c.position.x = -24;
    }

    const f = this._birds;
    this._pass(f, dt, 3.2, 15, [8, 16], () => {
      f.group.position.y = rand(3.5, 5.5);
      f.group.scale.x = f.dir;
    });
    for (const b of f.birds) {
      const flap = Math.sin(t * 8 + b.phase) * 0.55;
      b.wings[0].rotation.z = -flap;
      b.wings[1].rotation.z = flap;
    }

    for (const b of this._butterflies) {
      this._pass(b, dt, 0.55, 3.2, [5, 12], () => {
        b.y = rand(0.7, 1.7);
        b.group.position.z = rand(-1.4, -0.4); // darrere de l'avatar
        b.group.rotation.y = -b.dir * Math.PI / 2;
      });
      b.group.position.y = b.y + Math.sin(t * 2.3 + b.phase) * 0.22;
      const flap = Math.sin(t * 16 + b.phase) * 1.0;
      b.wings[0].rotation.z = flap;
      b.wings[1].rotation.z = -flap;
    }
  }
}
