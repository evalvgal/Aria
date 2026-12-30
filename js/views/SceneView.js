import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { Scenery } from './Scenery.js';

/**
 * VISTA — Escena 3D: renderitza l'avatar i l'animació expressiva.
 * Llegeix l'estat dels models (AvatarModel, ConversationModel) i el reflecteix.
 *
 * Suporta DOS formats d'avatar (segons l'URL configurada):
 *   • .vrm  → estàndard VRM (creat amb VRoid Studio, Avaturn, etc.):
 *             expressions estàndard (happy, sad, angry…), parpelleig i visemes
 *             gestionats pel ExpressionManager, mirada (lookAt) i ossos humanoides.
 *   • .glb  → avatar riggat amb blendshapes ARKit (format ReadyPlayerMe clàssic).
 *
 * Expressivitat en ambdós casos:
 *  - Emocions per expressions/blendshapes
 *  - Parpelleig aleatori natural
 *  - Sincronització labial per visemes mentre parla
 *  - Gestos procedurals (respiració, cap, braços) + contacte visual
 */
export class SceneView {
  constructor(avatarModel, conversationModel, settings, container) {
    this.avatarModel = avatarModel;
    this.conversationModel = conversationModel;
    this.settings = settings;
    this.container = container;

    this._clock = new THREE.Clock();
    this._avatar = null;        // THREE.Group de l'avatar carregat
    this._vrm = null;           // instància VRM (si el model és .vrm)
    this._morphMeshes = [];     // meshes amb morphTargetDictionary (mode GLB)
    this._bones = {};           // ossos per nom (mode GLB)
    this._mixer = null;
    this._blinkTimer = 0;
    this._nextBlink = 2 + Math.random() * 3;
    this._visemeTimer = 0;
    this._visemeCurrent = { name: 'aa', amount: 0 };
    this._emotionBlend = { current: 'neutral', progress: 1 };
    this._loading = true;

    this._initScene();
    this._initLights();
    this.scenery = new Scenery(this.scene);
    this._subscribe();
    this.loadAvatar(settings.get('avatarUrl'));

    settings.on('changed:avatarUrl', (url) => this.loadAvatar(url));
    window.addEventListener('resize', () => this._onResize());

    this._render();
  }

  /* ================== Escena base ================== */
  _initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
    this.camera.position.set(0, 1.45, 3.2);
    this.camera.lookAt(0, 1.35, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);
  }

  _initLights() {
    // Il·luminació d'estudi suau per realisme
    const key = new THREE.DirectionalLight(0xfff2d6, 1.7);
    key.position.set(2.5, 4, 3);
    const fill = new THREE.DirectionalLight(0x9db8ff, 0.9);
    fill.position.set(-3, 2, 2);
    const rim = new THREE.DirectionalLight(0xffffff, 1.1);
    rim.position.set(-1, 3, -3);
    const amb = new THREE.AmbientLight(0xffffff, 0.4);
    const hemi = new THREE.HemisphereLight(0x9fd4ff, 0x4f7a32, 0.7);
    [key, fill, rim, amb, hemi].forEach((l) => this.scene.add(l));
  }

  /* ================== Subscripció a models ================== */
  _subscribe() {
    this.avatarModel.on('emotion-changed', ({ emotion }) => {
      this._emotionBlend = { current: emotion, progress: 0 };
    });
    this.avatarModel.on('speaking-changed', () => {
      this._visemeCurrent = { name: 'aa', amount: 0 };
    });
    this.conversationModel.on('state-changed', ({ state, previous }) => {
      if (state === 'thinking') this._setLean('thinking');
      else if (previous === 'thinking') this._setLean('none');
    });
  }

  /* ================== Càrrega de l'avatar ================== */
  loadAvatar(url) {
    if (!url) return;
    this._loading = true;
    this.container.dispatchEvent(new CustomEvent('avatar-loading'));

    const loader = new GLTFLoader();
    // El plugin registra els models VRM; els GLB normals no es veuen afectats.
    loader.register((parser) => new VRMLoaderPlugin(parser));

    loader.load(
      url,
      (gltf) => {
        this._disposeAvatar();

        if (gltf.userData.vrm) {
          this._setupVRM(gltf.userData.vrm);
        } else {
          this._setupGLB(gltf);
        }

        this.scene.add(this._avatar);
        this._loading = false;
        this.container.dispatchEvent(new CustomEvent('avatar-ready'));
      },
      undefined,
      (err) => {
        console.error('[SceneView] Error carregant avatar:', err);
        this._loading = false;
        this.container.dispatchEvent(new CustomEvent('avatar-error'));
      }
    );
  }

  /* ---------- Mode VRM ---------- */
  _setupVRM(vrm) {
    this._vrm = vrm;
    this._avatar = vrm.scene;
    // VRM 0.x mira cap a -Z; el girem perquè miri la càmera (+Z)
    VRMUtils.rotateVRM0(vrm);
    VRMUtils.removeUnnecessaryVertices(vrm.scene);

    // La mirada segueix la càmera
    if (vrm.lookAt) vrm.lookAt.target = this.camera;

    // Desactiva el parpelleig automàtic del plugin: el fem nosaltres
    // manualment per controlar-ne el ritme.
    if (vrm.expressionManager) {
      this._vrmExpressions = vrm.expressionManager.expressions.map((e) => e.expressionName);
    }
  }

  /* ---------- Mode GLB (blendshapes ARKit) ---------- */
  _setupGLB(gltf) {
    this._vrm = null;
    this._avatar = gltf.scene;
    this._avatar.traverse((obj) => {
      if (obj.isMesh) {
        obj.frustumCulled = false;
        if (obj.morphTargetDictionary) this._morphMeshes.push(obj);
        if (obj.material) obj.material.envMapIntensity = 0.9;
      }
      if (obj.isBone) this._bones[obj.name] = obj;
    });
    this._initArms();
  }

  /* ---------- Braços (GLB): s'orienten per direcció, sigui quina sigui la pose original ---------- */
  _initArms() {
    this._avatar.updateMatrixWorld(true);
    this._arms = [];
    for (const [side, x] of [['Left', 1], ['Right', -1]]) {
      const get = (n) => this._bones[side + n];
      for (const [name, childName, part] of [['Arm', 'ForeArm', 'upper'], ['ForeArm', 'Hand', 'fore']]) {
        const bone = get(name), child = get(childName);
        if (!bone || !child) continue;
        const dir = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
        const rest = bone.getWorldQuaternion(new THREE.Quaternion());
        const base = part === 'upper' ? [0.18, -1, 0.02] : [0.08, -1, 0.14];
        this._arms.push({ bone, dir, rest, part, x, base, target: base, cur: new THREE.Vector3(x * base[0], base[1], base[2]).normalize() });
      }
    }
    this._gestureUntil = 0;
  }

  /** [braç, avantbraç] de cada gest; x positiva = cap enfora. */
  static GESTURES = [
    [[0.18, -1, 0.02], [0.08, -1, 0.14]],   // repòs
    [[0.22, -1, 0.18], [0.15, -0.2, 1]],    // explicar
    [[0.3, -1, 0.15], [0.7, -0.15, 0.7]],   // obrir la mà
    [[0.2, -1, 0.3], [-0.25, 0.35, 0.85]],  // mà cap al pit
    [[0.35, -0.9, 0.25], [0.2, 0.45, 0.8]], // emfatitzar
  ];

  _applyArms(dt, t) {
    if (!this._arms.length) return;
    const talking = this.avatarModel.isSpeaking;
    if (!talking) {
      this._arms.forEach((a) => { a.target = a.base; });
      this._gestureUntil = 0;
    } else if (t > this._gestureUntil) {
      this._gestureUntil = t + 1.2 + Math.random() * 1.4;
      const G = SceneView.GESTURES;
      const pick = () => G[Math.floor(Math.random() * G.length)];
      const both = Math.random() < 0.35 ? pick() : null;
      const byside = { 1: both ?? pick(), [-1]: both ?? (Math.random() < 0.5 ? pick() : G[0]) };
      this._arms.forEach((a) => { a.target = byside[a.x][a.part === 'upper' ? 0 : 1]; });
    }
    const want = new THREE.Vector3(), turn = new THREE.Quaternion(), parent = new THREE.Quaternion();
    for (const a of this._arms) {
      const beat = talking && a.part === 'fore' ? Math.sin(t * 5 + a.x) * 0.07 : 0;
      want.set(a.x * a.target[0], a.target[1] + beat, a.target[2]).normalize();
      a.cur.lerp(want, Math.min(1, dt * 3.5)).normalize();
      turn.setFromUnitVectors(a.dir, a.cur).multiply(a.rest);
      a.bone.parent.updateWorldMatrix(true, false);
      a.bone.parent.getWorldQuaternion(parent).invert();
      a.bone.quaternion.copy(parent.multiply(turn));
    }
  }

  _disposeAvatar() {
    if (!this._avatar) return;
    this.scene.remove(this._avatar);
    this._avatar.traverse((obj) => {
      obj.geometry?.dispose?.();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m?.dispose?.());
    });
    this._avatar = null;
    this._vrm = null;
    this._morphMeshes = [];
    this._bones = {};
    this._arms = [];
    this._mixer = null;
  }

  /** Índex d'un morph target (blendshape) per nom, cercant a tots els meshes. */
  _morphIndex(name) {
    for (const mesh of this._morphMeshes) {
      const idx = mesh.morphTargetDictionary?.[name];
      if (idx !== undefined) return { mesh, idx };
    }
    return null;
  }

  /* ================== Emocions ================== */
  /** Blendshapes ARKit per cada emoció (mode GLB). */
  static EMOTION_SHAPES = {
    neutral:     {},
    happy:       { mouthSmileLeft: 0.85, mouthSmileRight: 0.85, cheekSquintLeft: 0.45, cheekSquintRight: 0.45, eyeSquintLeft: 0.25, eyeSquintRight: 0.25, browInnerUp: 0.15 },
    sad:         { mouthFrownLeft: 0.6, mouthFrownRight: 0.6, browInnerUp: 0.6, eyeSquintLeft: 0.3, eyeSquintRight: 0.3, mouthPressLeft: 0.3, mouthPressRight: 0.3 },
    surprised:   { browInnerUp: 0.9, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, eyeWideLeft: 0.9, eyeWideRight: 0.9, jawOpen: 0.35, mouthPucker: 0.3 },
    angry:       { browDownLeft: 0.8, browDownRight: 0.8, noseSneerLeft: 0.4, noseSneerRight: 0.4, mouthPressLeft: 0.5, mouthPressRight: 0.5, eyeSquintLeft: 0.35, eyeSquintRight: 0.35 },
    thoughtful:  { browDownLeft: 0.45, browDownRight: 0.45, mouthPressLeft: 0.4, mouthPressRight: 0.4, mouthPucker: 0.2 },
    sympathetic: { mouthSmileLeft: 0.35, mouthSmileRight: 0.35, browInnerUp: 0.35, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 },
  };

  /** Expressions VRM estàndard per cada emoció (mode VRM). */
  static VRM_EMOTIONS = {
    neutral:     {},
    happy:       { happy: 1 },
    sad:         { sad: 1 },
    surprised:   { surprised: 1 },
    angry:       { angry: 1 },
    thoughtful:  { relaxed: 0.7 },
    sympathetic: { happy: 0.45, sad: 0.25 },
  };

  /** Aplica l'emoció amb suavitzat (mode VRM). */
  _applyVRMEmotion(dt) {
    const em = this.vrm?.expressionManager;
    if (!em) return;
    const target = SceneView.VRM_EMOTIONS[this._emotionBlend.current] ?? {};
    this._emotionBlend.progress = Math.min(1, this._emotionBlend.progress + dt * 4);
    const intensity = this.avatarModel.intensity;

    for (const name of ['happy', 'sad', 'angry', 'surprised', 'relaxed']) {
      const want = (target[name] ?? 0) * intensity;
      const cur = em.getValue(name) ?? 0;
      em.setValue(name, cur + (want - cur) * Math.min(1, dt * 8));
    }
  }

  /* ================== Emocions + visemes (mode GLB) ================== */
  _applyGLBExpressions(dt) {
    if (!this._morphMeshes.length) return;

    const target = SceneView.EMOTION_SHAPES[this._emotionBlend.current] ?? {};
    this._emotionBlend.progress = Math.min(1, this._emotionBlend.progress + dt * 4);
    const k = this._emotionBlend.progress;

    const active = new Set(Object.keys(target).concat(this._visemeCurrent.amount > 0 ? Object.keys(this._visemeValues ?? {}) : []));

    for (const mesh of this._morphMeshes) {
      for (const [name, idx] of Object.entries(mesh.morphTargetDictionary)) {
        if (name === 'eyeBlinkLeft' || name === 'eyeBlinkRight') continue;
        const want = (active.has(name) ? (target[name] ?? this._visemeValues?.[name] ?? 0) : 0)
          * this.avatarModel.intensity;
        const cur = mesh.morphTargetInfluences[idx];
        mesh.morphTargetInfluences[idx] = cur + (want - cur) * Math.min(1, dt * (/^(viseme_|jaw)/.test(name) ? 22 : 8 * k));
      }
    }
  }

  /* ================== Parpelleig ================== */
  _applyBlink(dt) {
    this._blinkTimer += dt;
    let blink = 0;
    const t = this._blinkTimer;
    if (t >= this._nextBlink && t <= this._nextBlink + 0.24) {
      const p = (t - this._nextBlink) / 0.24;
      blink = Math.sin(p * Math.PI);
    } else if (t > this._nextBlink + 0.24) {
      this._blinkTimer = 0;
      this._nextBlink = 2 + Math.random() * 4;
    }

    if (this.vrm?.expressionManager) {
      this.vrm.expressionManager.setValue('blink', blink);
    } else {
      for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
        const hit = this._morphIndex(name);
        if (hit) hit.mesh.morphTargetInfluences[hit.idx] = blink;
      }
    }
  }

  /* ================== Lip sync (visemes) ================== */
  /** Visemes VRM estàndard (vowels japoneses, cobreixen les nostres). */
  static VRM_VISEMES = ['aa', 'ih', 'ou', 'ee', 'oh'];
  /** Blendshapes ARKit per viseme (mode GLB). */
  static GLB_VISEMES = [
    { jawOpen: 0.55, mouthOpen: 0.4 },
    { mouthFunnel: 0.4, jawOpen: 0.15 },
    { mouthPucker: 0.45, jawOpen: 0.1 },
    { mouthStretchLeft: 0.3, mouthStretchRight: 0.3, jawOpen: 0.2 },
    { mouthSmileLeft: 0.25, mouthSmileRight: 0.25, jawOpen: 0.3 },
  ];

  /** Comença la seqüència labial d'un fragment de text. */
  lipStart(text = '', rate = 1) {
    this._lipText = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    this._lipPos = 0;
    this._lipStep = 0.07 / rate; // segons per lletra
  }

  /** Ressincronitza amb la paraula que la veu està dient. */
  lipSync(charIndex) { this._lipPos = charIndex; }

  /** Lletra → [viseme, obertura de mandíbula, VRM]. */
  static VISEME(c) {
    const map = {
      a: ['aa', 0.45, 'aa'], e: ['E', 0.3, 'ee'], i: ['I', 0.2, 'ih'], y: ['I', 0.2, 'ih'],
      o: ['O', 0.35, 'oh'], u: ['U', 0.2, 'ou'], w: ['U', 0.2, 'ou'],
    };
    if (map[c]) return map[c];
    const groups = { PP: 'pbm', FF: 'fv', DD: 'td', kk: 'kgqc', SS: 'szx', nn: 'nl', RR: 'r', CH: 'j' };
    const hit = Object.entries(groups).find(([, letters]) => letters.includes(c));
    return hit ? [hit[0], 0.08, 'ih'] : null;
  }

  _applyLipSync(dt) {
    this._visemeCurrent = { name: 'aa', amount: 0 };
    this._visemeValues = {};
    if (!this.avatarModel.isSpeaking || !this._lipText) return;
    this._lipPos += dt / this._lipStep;
    const v = SceneView.VISEME(this._lipText[Math.floor(this._lipPos)] ?? ' ');
    if (!v) return;
    this._visemeCurrent = { name: this.vrm ? v[2] : 'glb', amount: 0.8 };
    this._visemeValues = { [`viseme_${v[0]}`]: 0.8, jawOpen: v[1] };
  }

  /** Ajusta les expressions de visema al mode VRM (totes a 0 excepte l'actual). */
  _applyVRMVisemes(dt) {
    const em = this.vrm?.expressionManager;
    if (!em) return;
    const smooth = Math.min(1, dt * 20);
    for (const name of SceneView.VRM_VISEMES) {
      const want = this._visemeCurrent.name === name ? this._visemeCurrent.amount : 0;
      const cur = em.getValue(name) ?? 0;
      em.setValue(name, cur + (want - cur) * smooth);
    }
  }

  /* ================== Gestos procedurals ================== */
  /** Els ossos útils per als gestos, segons el format. */
  _gestureBones() {
    if (this.vrm?.humanoid) {
      const H = (n) => this.vrm.humanoid.getNormalizedBoneNode(n);
      return {
        head: H('head'), neck: H('neck'), spine: H('spine'),
        lArm: H('leftUpperArm'), rArm: H('rightUpperArm'),
      };
    }
    return {
      head: this._bones.Head || this._bones.head,
      neck: this._bones.Neck,
      spine: this._bones.Spine,
      lArm: this._bones.LeftArm ?? this._bones.left_arm,
      rArm: this._bones.RightArm ?? this._bones.right_arm,
    };
  }

  _applyProceduralGestures(dt, t) {
    const { head, neck, spine, lArm, rArm } = this._gestureBones();
    if (!head && !spine) return;

    const talking = this.avatarModel.isSpeaking;
    const listening = this.avatarModel.isListening;
    const state = this.conversationModel.state;

    const set = (bone, axis, value, speed = 3) => {
      if (!bone) return;
      const cur = bone.rotation[axis];
      bone.rotation[axis] = cur + (value - cur) * Math.min(1, dt * speed);
    };

    // Respiració / balanceig idle
    const breathe = Math.sin(t * 1.6) * 0.015;
    if (spine) { set(spine, 'x', breathe + 0.01, 2); set(spine, 'y', Math.sin(t * 0.7) * 0.02, 2); }

    if (head) {
      const targetX = talking ? Math.sin(t * 5.3) * 0.05 + 0.02
        : listening ? Math.sin(t * 2.2) * 0.04 - 0.06
        : Math.sin(t * 1.3) * 0.02;
      const targetY = talking ? Math.sin(t * 3.1) * 0.08
        : Math.sin(t * 0.9) * 0.04;
      const targetZ = listening ? 0.08 : Math.sin(t * 0.6) * 0.02;
      set(head, 'x', targetX, 4);
      set(head, 'y', targetY, 4);
      set(head, 'z', targetZ, 4);
    }
    if (neck) set(neck, 'x', Math.sin(t * 2.1) * 0.02, 2);

    this._applyArms(dt, t);

    if (this.vrm && lArm && rArm) {
      // El VRM té els braços en T-pose: cal baixar-los a la base.
      // Els GLB (RPM) ja venen en pose A.
      const isVRM = Boolean(this.vrm);
      const baseZ = isVRM ? 1.15 : -0.08; // mateix valor amb signe invertit per costat
      const amp = talking ? 0.12 : 0.03;
      set(lArm, 'z', -baseZ + Math.sin(t * 2.4) * amp, 3);
      set(rArm, 'z', baseZ - Math.sin(t * 2.4 + 1.3) * amp, 3);
      set(lArm, 'x', Math.sin(t * 1.8) * (talking ? 0.08 : 0.02), 3);
      set(rArm, 'x', Math.sin(t * 1.8 + 2.1) * (talking ? 0.08 : 0.02), 3);
    }

    // Pensatiu: inclina lleugerament el cap
    if (state === 'thinking') set(head, 'z', (head?.rotation.z ?? 0) * 0 + 0.12, 2);
  }

  _setLean(mode) { this._leanMode = mode; }

  /* ================== Bucle de render ================== */
  _render = () => {
    requestAnimationFrame(this._render);
    const dt = Math.min(this._clock.getDelta(), 0.05);
    const t = this._clock.elapsedTime;

    if (this.vrm) {
      // El VRM gestiona cabell/faldilles físics, mirada i suavitzat d'expressions
      this.vrm.update(dt);
      this._applyVRMEmotion(dt);
      this._applyVRMVisemes(dt);
    } else if (this._mixer) {
      this._mixer.update(dt);
    }

    this._applyProceduralGestures(dt, t);
    this._applyLipSync(dt);
    if (!this.vrm) this._applyGLBExpressions(dt);
    this._applyBlink(dt);

    this.scenery.update(dt, t);
    this.renderer.render(this.scene, this.camera);
  };

  get vrm() { return this._vrm; }

  /* Mirada cap a la càmera en mode GLB (en VRM ho fa vrm.lookAt) */
  _applyEyeContact(dt) {
    if (this.vrm) return;
    const head = this._bones?.Head || this._bones?.head;
    if (!head) return;
    const dir = new THREE.Vector3().subVectors(this.camera.position, head.getWorldPosition(new THREE.Vector3()));
    const yaw = Math.atan2(dir.x, dir.z) * 0.25;
    const pitch = -Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 0.15;
    head.rotation.y += (yaw - head.rotation.y) * Math.min(1, dt * 2);
    head.rotation.x += (pitch - head.rotation.x) * Math.min(1, dt * 2);
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
