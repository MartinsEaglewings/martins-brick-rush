import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';


// Share one downloaded GLB between the home screen and game instances.
let characterLoadPromise: Promise<GLTF> | null = null;

export function preloadCharacter(): Promise<GLTF> {
  if (!characterLoadPromise) {
    characterLoadPromise = new GLTFLoader()
      .loadAsync('/models/female-cyber-character.glb')
      .catch((error) => {
        characterLoadPromise = null;
        throw error;
      });
  }
  return characterLoadPromise;
}

export interface GameCallbacks {
  onScore: (value: number) => void;
  onLives: (value: number) => void;
  onLevel: (value: number) => void;
  onMessage: (value: string) => void;
  onGameOver: () => void;
  onGameComplete: () => void;
  onLevelComplete: () => void;
  onPause: (value: boolean) => void;
}

interface Platform {
  group: THREE.Group;
  x: number;
  z: number;
  width: number;
  depth: number;
  type: 'safe' | 'fragile';
  timer: number | null;
  removed: boolean;
  goal: boolean;
  lastSecond: number;
  sinking: boolean;
  sinkAmount: number;
  baseX: number;
  moveAmplitude: number;
  moveSpeed: number;
  movePhase: number;
}

interface Coin {
  mesh: THREE.Group;
  collected: boolean;
}

export class Game {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(65, 1, 0.1, 150);
  private renderer: THREE.WebGLRenderer;
  private player = new THREE.Group();
  private characterMixer: THREE.AnimationMixer | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private activeCharacterAction: THREE.AnimationAction | null = null;
  private course = new THREE.Group();
  private platforms: Platform[] = [];
  private coins: Coin[] = [];
  private cityTraffic: Array<{
    car: THREE.Group;
    speed: number;
    direction: number;
  }> = [];
  private keys: Record<string, boolean> = {};
  private clock = new THREE.Clock();
  private raf = 0;
  private score = 0;
  private lives = 3;
  private level = 1;
  private startingLevel = 1;
  private yaw = 0;
  private pitch = 0.38;
  private cameraLookTarget = new THREE.Vector3();
  private cameraDesiredPosition = new THREE.Vector3();
  private cameraInitialized = false;
  private velocityY = 0;
  private grounded = true;
  private jumpsUsed = 0;
  private currentPlatform: Platform | null = null;
  private safeX = 0;
  private safeZ = 0;
  private moveX = 0;
  private moveForward = 0;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private gameOver = false;
  private paused = false;
  private transition = 0;
  private waitingForNextLevel = false;
  private elapsed = 0;
  private messageTimer = 0;
  private callbacks: GameCallbacks;
  private container: HTMLElement;

  // Lightweight game audio.
  private music: HTMLAudioElement;
  private footsteps: HTMLAudioElement;
  private characterScream: HTMLAudioElement;
  private characterSigh: HTMLAudioElement;
  private characterVoice: HTMLAudioElement;
  private victorySound: HTMLAudioElement;
  private audioEnabled = false;
  private footstepTimer = 0;
  private hasPlayedOpeningVoice = false;
  private characterVoiceTimer = 18;

  private resizeHandler: () => void;
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private visibilityHandler: () => void;
  private pointerDownHandler: (e: PointerEvent) => void;
  private pointerMoveHandler: (e: PointerEvent) => void;
  private pointerUpHandler: () => void;

  constructor(container: HTMLElement, callbacks: GameCallbacks, startingLevel = 1) {
    this.container = container;
    this.callbacks = callbacks;

    this.music = new Audio('/audio/martins-brick-rush-arcade-theme.wav');
    this.music.loop = true;
    this.music.volume = 0.24;
    this.music.preload = 'auto';

    this.footsteps = new Audio('/audio/martins-brick-rush-footstep.wav');
    this.footsteps.volume = 0.38;
    this.footsteps.preload = 'auto';

    this.characterScream = new Audio('/audio/cartoon-fall-scream.wav');
    this.characterScream.volume = 0.78;
    this.characterScream.preload = 'auto';

    this.characterSigh = new Audio('/audio/character-sigh.wav');
    this.characterSigh.volume = 0.48;
    this.characterSigh.preload = 'auto';

    this.characterVoice = new Audio('/audio/where-do-i-turn.wav');
    this.characterVoice.volume = 0.72;
    this.characterVoice.preload = 'auto';

    this.victorySound = new Audio('/audio/level-victory-fanfare.wav');
    this.victorySound.volume = 0.82;
    this.victorySound.preload = 'auto';

    this.startingLevel = Math.max(1, Math.min(100, Math.floor(startingLevel)));
    this.level = this.startingLevel;

    this.scene.background = new THREE.Color(0x78c9f7);
    this.scene.fog = new THREE.Fog(0x78c9f7, 35, 105);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'low-power'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = false;
    container.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x597b9c, 2.1));

    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(-8, 15, 9);
    this.scene.add(sun);

    this.scene.add(this.course);
    this.createCharacter();
    this.createSky();
    this.buildLevel();

    this.resizeHandler = () => this.resize();
    this.keyDownHandler = (e) => {
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys[e.code] = true;

      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
        e.code === 'KeyW' || e.code === 'KeyA' ||
        e.code === 'KeyS' || e.code === 'KeyD'
      ) {
        this.startAudio();
      }

      if (e.code === 'Space' && !e.repeat) this.jump();
      if (e.code === 'Escape') this.togglePause();
    };
    this.keyUpHandler = (e) => { this.keys[e.code] = false; };
    this.visibilityHandler = () => {
      if (document.hidden && !this.paused) this.togglePause();
    };
    this.pointerDownHandler = (e) => {
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.renderer.domElement.setPointerCapture(e.pointerId);
    };
    this.pointerMoveHandler = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.yaw -= dx * 0.0060;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0045, -0.65, 1.05);
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };
    this.pointerUpHandler = () => { this.dragging = false; };

    window.addEventListener('resize', this.resizeHandler);
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.renderer.domElement.addEventListener('pointerdown', this.pointerDownHandler);
    this.renderer.domElement.addEventListener('pointermove', this.pointerMoveHandler);
    this.renderer.domElement.addEventListener('pointerup', this.pointerUpHandler);
    this.renderer.domElement.addEventListener('pointercancel', this.pointerUpHandler);

    this.animate();
  }

  private material(color: number, roughness = 0.75): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness });
  }

  private createCharacter() {
    const blue = this.material(0x12a9ee);
    const skin = this.material(0xffc18a);
    const pants = this.material(0x263d79);
    const dark = this.material(0x29243a);
    const white = this.material(0xffffff);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.38), blue);
    body.position.y = 1.02;
    this.player.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skin);
    head.position.y = 1.57;
    this.player.add(head);

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 8),
      this.material(0x342116)
    );
    hair.scale.y = 0.48;
    hair.position.y = 1.76;
    this.player.add(hair);

    const legGeometry = new THREE.BoxGeometry(0.23, 0.52, 0.24);
    const leftLeg = new THREE.Mesh(legGeometry, pants);
    const rightLeg = leftLeg.clone();
    leftLeg.position.set(-0.16, 0.36, 0);
    rightLeg.position.set(0.16, 0.36, 0);
    this.player.add(leftLeg, rightLeg);

    const armGeometry = new THREE.BoxGeometry(0.18, 0.58, 0.2);
    const leftArm = new THREE.Mesh(armGeometry, skin);
    const rightArm = leftArm.clone();
    leftArm.position.set(-0.4, 1.04, 0);
    rightArm.position.set(0.4, 1.04, 0);
    this.player.add(leftArm, rightArm);

    const shoeGeometry = new THREE.BoxGeometry(0.27, 0.14, 0.36);
    const leftShoe = new THREE.Mesh(shoeGeometry, dark);
    const rightShoe = leftShoe.clone();
    leftShoe.position.set(-0.16, 0.08, -0.04);
    rightShoe.position.set(0.16, 0.08, -0.04);
    this.player.add(leftShoe, rightShoe);

    const eyeGeometry = new THREE.SphereGeometry(0.035, 8, 6);
    const eye1 = new THREE.Mesh(eyeGeometry, dark);
    const eye2 = eye1.clone();
    eye1.position.set(-0.095, 1.59, -0.245);
    eye2.position.set(0.095, 1.59, -0.245);
    this.player.add(eye1, eye2);

    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.025), white);
    badge.position.set(0, 1.12, -0.205);
    this.player.add(badge);

    this.scene.add(this.player);
    this.player.position.set(0, 0.34, 0);

    // Reuse the model downloaded while the home screen was visible.
    void preloadCharacter().then((gltf) => {
      const model = SkeletonUtils.clone(gltf.scene);

      // The imported model faces +Z; the game uses -Z as forward.
      model.rotation.y = Math.PI;

      const initialBounds = new THREE.Box3().setFromObject(model);
      const initialSize = initialBounds.getSize(new THREE.Vector3());

      if (initialSize.y <= 0) {
        console.error('Character model has invalid dimensions.');
        return;
      }

      // Make the character shorter without making her too skinny.
      const characterScale = 0.60 / initialSize.y;
      model.scale.set(
        characterScale * 1.18,
        characterScale,
        characterScale * 1.18
      );

      // Measure the actual skinned character geometry.
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model, true);
      const center = bounds.getCenter(new THREE.Vector3());

      // Player origin is 0.34 units above the rooftop.
      // Align the lowest character geometry with the rooftop.
      model.position.set(
        -center.x,
        -bounds.min.y,
        -center.z
      );
      model.updateMatrixWorld(true);

      // Martins Brick Rush signature character colour palette.
      // Preserve the original texture maps and tint only selected materials.
      const characterPalette: Record<string, string> = {
        Hair: '#A65CFF',
        HairToon: '#C18AFF',
        Boots: '#171D2B',
        BootsToon: '#00E5FF',
        Implants: '#00D9F5',
        ImplantToon: '#8AF7FF',
        Pants: '#171725',
        PantsToon: '#10131C',
        Pouch: '#087F9C',
        PouchToon: '#00E5F2',
        Switer: '#292039',
        Toon: '#00CFEA'
      };

      const tintedMaterials = new Map<string, THREE.Material>();
      const appliedCharacterColours = new Set<string>();

      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;

        object.frustumCulled = true;

        const tintMaterial = (original: THREE.Material): THREE.Material => {
          const materialName = original.name.toLowerCase();
          const meshName = object.name.toLowerCase();

          let paletteName = Object.keys(characterPalette).find(
            (name) => name.toLowerCase() === materialName
          );

          // Fallback: identify the material from its GLB mesh name.
          if (!paletteName) {
            paletteName = Object.keys(characterPalette).find((name) =>
              meshName.includes(`_${name.toLowerCase()}_`)
            );
          }

          if (!paletteName) return original;

          const cached = tintedMaterials.get(original.uuid);
          if (cached) return cached;

          const material = original.clone();
          const tint = characterPalette[paletteName];

          if (
            material instanceof THREE.MeshStandardMaterial ||
            material instanceof THREE.MeshToonMaterial ||
            material instanceof THREE.MeshBasicMaterial
          ) {
            material.color.set(tint);
          }

          material.needsUpdate = true;
          tintedMaterials.set(original.uuid, material);
          appliedCharacterColours.add(paletteName);

          return material;
        };

        if (Array.isArray(object.material)) {
          object.material = object.material.map(tintMaterial);
        } else {
          object.material = tintMaterial(object.material);
        }
      });

      console.log(
        'Character colours applied:',
        [...appliedCharacterColours]
      );
      console.log(
        'Character materials tinted:',
        tintedMaterials.size
      );

      this.player.clear();
      this.player.add(model);

      this.characterMixer = new THREE.AnimationMixer(model);

      const idleClip = gltf.animations.find((clip) =>
        clip.name.toLowerCase().includes('idle')
      );
      const walkClip = gltf.animations.find((clip) =>
        clip.name.toLowerCase().includes('walk')
      );

      if (idleClip) {
        this.idleAction = this.characterMixer.clipAction(idleClip);
        this.idleAction.play();
        this.activeCharacterAction = this.idleAction;
      }

      if (walkClip) {
        this.walkAction = this.characterMixer.clipAction(walkClip);
      }

      console.log(
        'Cyber character ready.',
        'Animations:',
        gltf.animations.map((clip) => clip.name)
      );
    }).catch((error) => {
      console.error('Could not load cyber character:', error);
    });
  }

  private setCharacterAnimation(moving: boolean) {
    const nextAction = moving ? this.walkAction : this.idleAction;

    if (!nextAction || nextAction === this.activeCharacterAction) return;

    nextAction.reset();
    nextAction.play();

    if (this.activeCharacterAction) {
      nextAction.crossFadeFrom(this.activeCharacterAction, 0.2, true);
    }

    this.activeCharacterAction = nextAction;
  }

  private createSky() {
    this.scene.background = new THREE.Color(0x080d24);
    this.scene.fog = new THREE.Fog(0x101a38, 48, 145);

    // Distant stars in one lightweight point cloud.
    const starPositions: number[] = [];
    for (let i = 0; i < 260; i++) {
      starPositions.push(
        (Math.random() - 0.5) * 125,
        5 + Math.random() * 48,
        -18 - Math.random() * 115
      );
    }

    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(starPositions, 3)
    );

    this.scene.add(new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: 0xc9e7ff,
        size: 0.16,
        transparent: true,
        opacity: 0.9,
        sizeAttenuation: true
      })
    ));

    // Distant luminous planet.
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(6.5, 20, 16),
      new THREE.MeshStandardMaterial({
        color: 0x3859a8,
        emissive: 0x263d91,
        emissiveIntensity: 1.1,
        roughness: 0.7,
        metalness: 0.15
      })
    );
    planet.position.set(-25, 21, -85);
    this.scene.add(planet);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(7.2, 18, 14),
      new THREE.MeshBasicMaterial({
        color: 0x567dff,
        transparent: true,
        opacity: 0.10,
        side: THREE.BackSide
      })
    );
    halo.position.copy(planet.position);
    this.scene.add(halo);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(8.5, 0.10, 6, 48),
      new THREE.MeshBasicMaterial({
        color: 0x8bbcff,
        transparent: true,
        opacity: 0.65
      })
    );
    ring.position.copy(planet.position);
    ring.rotation.set(1.12, -0.22, 0);
    this.scene.add(ring);

    // City ground and central avenue, below the playable rooftops.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 155),
      new THREE.MeshStandardMaterial({
        color: 0x111a2b,
        roughness: 0.95,
        metalness: 0.05
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -4.18, -58);
    this.scene.add(ground);

    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 150),
      new THREE.MeshStandardMaterial({
        color: 0x202a39,
        roughness: 0.9
      })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, -4.12, -58);
    this.scene.add(road);

    const roadLineMaterial = new THREE.MeshBasicMaterial({
      color: 0xf4c85d,
      transparent: true,
      opacity: 0.75
    });
    const roadLineGeometry = new THREE.BoxGeometry(0.09, 0.025, 2.1);
    for (let i = 0; i < 28; i++) {
      const line = new THREE.Mesh(roadLineGeometry, roadLineMaterial);
      line.position.set(0, -4.08, -i * 5.2 + 8);
      this.scene.add(line);
    }

    // Sidewalk strips.
    const sidewalkGeometry = new THREE.BoxGeometry(2.1, 0.18, 150);
    const sidewalkMaterial = new THREE.MeshStandardMaterial({
      color: 0x485363,
      roughness: 0.9
    });
    for (const side of [-1, 1]) {
      const sidewalk = new THREE.Mesh(sidewalkGeometry, sidewalkMaterial);
      sidewalk.position.set(side * 5.55, -4.02, -58);
      this.scene.add(sidewalk);
    }

    // Instanced architecture: many buildings, only a few draw calls.
    const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
    const roofGeometry = new THREE.BoxGeometry(1.035, 0.16, 1.035);

    // Luxurious midnight-blue, violet, teal and champagne architecture.
    const buildingMaterials = [
      new THREE.MeshStandardMaterial({
        color: 0x182846,
        roughness: 0.55,
        metalness: 0.48
      }),
      new THREE.MeshStandardMaterial({
        color: 0x292447,
        roughness: 0.52,
        metalness: 0.5
      }),
      new THREE.MeshStandardMaterial({
        color: 0x123849,
        roughness: 0.58,
        metalness: 0.46
      }),
      new THREE.MeshStandardMaterial({
        color: 0x3b3048,
        roughness: 0.56,
        metalness: 0.42
      })
    ];

    const roofColours = [
      0x33466c, 0x493a70, 0x235565, 0x68513e
    ];

    const roofMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.48,
      metalness: 0.58
    });

    const windowGeometry = new THREE.BoxGeometry(0.42, 0.48, 0.045);
    const windowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92
    });

    const windowPalette = [
      0x35dff2,
      0xa77bff,
      0xffd27a,
      0x6b9cff
    ];

    const buildings: Array<{
      x: number; z: number; width: number;
      depth: number; height: number; material: number;
    }> = [];

    for (let i = 0; i < 42; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      const height = 6 + Math.random() * 17;
      const width = 3.0 + Math.random() * 3.2;
      const depth = 3.5 + Math.random() * 5.0;

      buildings.push({
        x: side * (11.5 + Math.random() * 24),
        z: 5 - row * 5.0 - Math.random() * 3,
        width,
        depth,
        height,
        material: Math.floor(Math.random() * buildingMaterials.length)
      });
    }

    const cityMatrix = new THREE.Matrix4();
    const cityPosition = new THREE.Vector3();
    const cityScale = new THREE.Vector3();
    const cityQuaternion = new THREE.Quaternion();

    const buildingMeshes = buildingMaterials.map(material => {
      const count = buildings.filter(b => b.material === buildingMaterials.indexOf(material)).length;
      const mesh = new THREE.InstancedMesh(buildingGeometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      return mesh;
    });

    const roofMesh = new THREE.InstancedMesh(
      roofGeometry, roofMaterial, buildings.length
    );
    roofMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const windowTransforms: THREE.Matrix4[] = [];
    const windowColours: THREE.Color[] = [];

    buildings.forEach((building, index) => {
      cityPosition.set(
        building.x,
        -4.1 + building.height / 2,
        building.z
      );
      cityScale.set(building.width, building.height, building.depth);
      cityMatrix.compose(cityPosition, cityQuaternion, cityScale);

      const targetMesh = buildingMeshes[building.material];
      const localIndex = buildingMeshes
        .slice(0, building.material)
        .reduce((sum, mesh) => sum + mesh.count, 0);

      // Each material mesh receives a compact sequential instance index.
      let instanceIndex = 0;
      for (let j = 0; j < index; j++) {
        if (buildings[j].material === building.material) instanceIndex++;
      }
      targetMesh.setMatrixAt(instanceIndex, cityMatrix);

      cityPosition.set(building.x, -4.02 + building.height, building.z);
      cityScale.set(building.width, 1, building.depth);
      cityMatrix.compose(cityPosition, cityQuaternion, cityScale);
      roofMesh.setMatrixAt(index, cityMatrix);
      roofMesh.setColorAt(
        index,
        new THREE.Color(roofColours[building.material])
      );

      // Windows on the inward-facing side of each tower.
      const faceX = building.x - Math.sign(building.x) * (building.width / 2 + 0.035);
      const rotation = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0), Math.PI / 2
      );

      for (let floor = 1; floor < Math.floor(building.height / 2.2); floor++) {
        for (let column = 0; column < 3; column++) {
          const z = building.z + (column - 1) * building.depth * 0.25;
          cityPosition.set(faceX, -4.1 + floor * 2.0, z);
          cityScale.set(1, 1, 1);
          cityMatrix.compose(cityPosition, rotation, cityScale);
          windowTransforms.push(cityMatrix.clone());
          windowColours.push(
            new THREE.Color(
              windowPalette[(index + floor + column) % windowPalette.length]
            )
          );
        }
      }
    });

    for (const mesh of buildingMeshes) {
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh);
    }
    roofMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(roofMesh);

    // One instanced window mesh keeps the illuminated city inexpensive.
    const windows = new THREE.InstancedMesh(
      windowGeometry, windowMaterial, windowTransforms.length
    );
    windowTransforms.forEach((matrix, index) => {
      windows.setMatrixAt(index, matrix);
      windows.setColorAt(index, windowColours[index]);
    });
    windows.instanceMatrix.needsUpdate = true;
    if (windows.instanceColor) {
      windows.instanceColor.needsUpdate = true;
    }
    this.scene.add(windows);

    // Small rooftop antenna silhouettes on selected towers.
    const antennaGeometry = new THREE.BoxGeometry(0.09, 1.4, 0.09);
    const antennaMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8bd72,
      metalness: 0.72,
      roughness: 0.32
    });
    const antennaCount = 12;
    const antennas = new THREE.InstancedMesh(
      antennaGeometry, antennaMaterial, antennaCount
    );
    for (let i = 0; i < antennaCount; i++) {
      const building = buildings[i * 3];
      cityPosition.set(
        building.x,
        -4.1 + building.height + 0.7,
        building.z
      );
      cityScale.set(1, 1, 1);
      cityMatrix.compose(cityPosition, cityQuaternion, cityScale);
      antennas.setMatrixAt(i, cityMatrix);
    }
    antennas.instanceMatrix.needsUpdate = true;
    this.scene.add(antennas);

    // Animated futuristic traffic on the distant city avenue.
    this.createCityTraffic();
  }

  private createCityTraffic() {
    const bodyMaterials = [
      new THREE.MeshStandardMaterial({
        color: 0x172b49, metalness: 0.82, roughness: 0.25
      }),
      new THREE.MeshStandardMaterial({
        color: 0x542d70, metalness: 0.78, roughness: 0.28
      }),
      new THREE.MeshStandardMaterial({
        color: 0x126071, metalness: 0.8, roughness: 0.24
      })
    ];

    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0x80dfff,
      emissive: 0x164b70,
      emissiveIntensity: 0.7,
      metalness: 0.65,
      roughness: 0.16
    });

    const headlightMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff2c2
    });

    const tailLightMaterial = new THREE.MeshBasicMaterial({
      color: 0xff244f
    });

    const wheelMaterial = new THREE.MeshStandardMaterial({
      color: 0x10131c,
      roughness: 0.9
    });

    const bodyGeometry = new THREE.BoxGeometry(1.0, 0.34, 1.9);
    const cabinGeometry = new THREE.BoxGeometry(0.76, 0.34, 0.88);
    const wheelGeometry = new THREE.CylinderGeometry(0.17, 0.17, 0.12, 8);
    const lightGeometry = new THREE.BoxGeometry(0.19, 0.10, 0.055);

    const headlightGlow = new THREE.MeshBasicMaterial({
      color: 0xffe8a6,
      transparent: true,
      opacity: 0.16
    });

    // Two lanes, with vehicles travelling in opposite directions.
    const lanes = [
      { x: -2.0, direction: 1, positions: [-120, -70, -20] },
      { x:  2.0, direction: -1, positions: [-110, -60, -10] }
    ];

    lanes.forEach((lane, laneIndex) => {
      lane.positions.forEach((z, carIndex) => {
        const car = new THREE.Group();
        const bodyMaterial =
          bodyMaterials[(laneIndex + carIndex) % bodyMaterials.length];

        const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        car.add(body);

        const cabin = new THREE.Mesh(cabinGeometry, glassMaterial);
        cabin.position.set(0, 0.31, 0.12);
        car.add(cabin);

        // Four low-poly wheels.
        for (const side of [-1, 1]) {
          for (const end of [-1, 1]) {
            const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(side * 0.49, -0.16, end * 0.58);
            car.add(wheel);
          }
        }

        // Bright headlights at the front.
        for (const side of [-1, 1]) {
          const headlight = new THREE.Mesh(
            lightGeometry, headlightMaterial
          );
          headlight.position.set(side * 0.33, 0.015, -0.96);
          car.add(headlight);

          const glow = new THREE.Mesh(
            new THREE.BoxGeometry(0.29, 0.15, 0.07),
            headlightGlow
          );
          glow.position.set(side * 0.33, 0.015, -1.015);
          car.add(glow);

          const tailLight = new THREE.Mesh(
            lightGeometry, tailLightMaterial
          );
          tailLight.position.set(side * 0.33, 0.015, 0.96);
          car.add(tailLight);
        }

        // Face the direction of travel.
        car.rotation.y = lane.direction > 0 ? Math.PI : 0;
        car.position.set(lane.x, -3.78, z);

        this.scene.add(car);
        this.cityTraffic.push({
          car,
          speed: 8 + carIndex * 1.3 + laneIndex * 0.7,
          direction: lane.direction
        });
      });
    });
  }

  private updateCityTraffic(dt: number) {
    const startZ = -135;
    const endZ = 15;
    const length = endZ - startZ;

    for (const vehicle of this.cityTraffic) {
      vehicle.car.position.z += vehicle.speed * vehicle.direction * dt;

      if (vehicle.car.position.z > endZ) {
        vehicle.car.position.z -= length;
      } else if (vehicle.car.position.z < startZ) {
        vehicle.car.position.z += length;
      }
    }
  }

  private addPlatform(x: number, z: number, type: 'safe' | 'fragile', goal = false) {
    const group = new THREE.Group();
    const difficulty = (this.level - 1) / 99;
    const width = 3.2 - difficulty * 0.2;
    const depth = 3.5 - difficulty * 0.2;

    const platformIndex = this.platforms.length;
    const seed = Math.abs(Math.sin((platformIndex + 1) * 127.1 + this.level * 311.7));
    const buildingHeight = 4.5 + seed * 3.5;
    const buildingWidth = width * 0.88;
    const buildingDepth = depth * 0.88;
    const floors = Math.max(2, Math.floor(buildingHeight / 1.45));

    const palettes = type === 'safe'
      ? [0x66788d, 0x82909b, 0x52677b, 0x8b8277]
      : [0x895b4d, 0x79675c, 0x9b7160, 0x75645b];

    const facadeColor = palettes[Math.floor(seed * palettes.length)];

    const facadeMaterial = new THREE.MeshStandardMaterial({
      color: facadeColor,
      roughness: 0.82,
      metalness: 0.12
    });

    const roofMaterial = new THREE.MeshStandardMaterial({
      color: goal ? 0x473b75 : type === 'safe' ? 0x35485e : 0x754238,
      roughness: 0.72,
      metalness: 0.3
    });

    const trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x303b49,
      roughness: 0.65,
      metalness: 0.45
    });

    const glassMaterial = new THREE.MeshStandardMaterial({
      color: type === 'safe' ? 0x6cb6d6 : 0x66818b,
      roughness: 0.2,
      metalness: 0.65,
      emissive: type === 'safe' ? 0x183d55 : 0x14252c,
      emissiveIntensity: 0.35
    });

    const frameMaterial = new THREE.MeshStandardMaterial({
      color: 0x283746,
      roughness: 0.5,
      metalness: 0.55
    });

    // Main building structure. The roof remains at the original
    // platform height so existing landing physics stays unchanged.
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(buildingWidth, buildingHeight, buildingDepth),
      facadeMaterial
    );
    body.position.y = -0.325 - buildingHeight / 2;
    group.add(body);

    // Original playable rooftop.
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.65, depth),
      roofMaterial
    );
    roof.position.y = 0;
    group.add(roof);

    // Roof edge trim.
    const roofEdge = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.09, depth + 0.08),
      trimMaterial
    );
    roofEdge.position.y = -0.25;
    group.add(roofEdge);

    // Architectural corner columns.
    const cornerGeometry = new THREE.BoxGeometry(0.11, buildingHeight, 0.11);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const column = new THREE.Mesh(cornerGeometry, trimMaterial);
        column.position.set(
          sx * (buildingWidth / 2 - 0.055),
          -0.325 - buildingHeight / 2,
          sz * (buildingDepth / 2 - 0.055)
        );
        group.add(column);
      }
    }

    // Floor separation bands.
    const bandGeometry = new THREE.BoxGeometry(
      buildingWidth + 0.04, 0.065, buildingDepth + 0.04
    );

    for (let floor = 1; floor < floors; floor++) {
      const band = new THREE.Mesh(bandGeometry, trimMaterial);
      band.position.y = -0.325 - buildingHeight +
        (buildingHeight / floors) * floor;
      group.add(band);
    }

    // Front and rear windows.
    const windowFrameGeometry = new THREE.BoxGeometry(0.59, 0.76, 0.065);
    const windowGeometry = new THREE.BoxGeometry(0.48, 0.64, 0.035);

    for (let floor = 0; floor < floors; floor++) {
      const wy = -0.325 - buildingHeight +
        (buildingHeight / floors) * (floor + 0.5);

      for (let column = 0; column < 3; column++) {
        const wx = (column - 1) * buildingWidth * 0.29;

        for (const face of [-1, 1]) {
          const frame = new THREE.Mesh(windowFrameGeometry, frameMaterial);
          frame.position.set(wx, wy, face * (buildingDepth / 2 + 0.025));
          group.add(frame);

          const glass = new THREE.Mesh(windowGeometry, glassMaterial);
          glass.position.set(wx, wy, face * (buildingDepth / 2 + 0.064));
          group.add(glass);
        }
      }

      // Side-facing windows.
      for (let column = 0; column < 2; column++) {
        const wz = (column - 0.5) * buildingDepth * 0.48;

        for (const face of [-1, 1]) {
          const frame = new THREE.Mesh(
            new THREE.BoxGeometry(0.065, 0.76, 0.59),
            frameMaterial
          );
          frame.position.set(face * (buildingWidth / 2 + 0.025), wy, wz);
          group.add(frame);

          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(0.035, 0.64, 0.48),
            glassMaterial
          );
          glass.position.set(face * (buildingWidth / 2 + 0.064), wy, wz);
          group.add(glass);
        }
      }
    }

    // Small rooftop machinery, positioned away from the landing centre.
    const machineGeometry = new THREE.BoxGeometry(0.48, 0.32, 0.42);
    const machineMaterial = new THREE.MeshStandardMaterial({
      color: 0x69747d,
      roughness: 0.8,
      metalness: 0.55
    });

    for (const side of [-1, 1]) {
      const machine = new THREE.Mesh(machineGeometry, machineMaterial);
      machine.position.set(side * 0.95, 0.48, 0.82);
      group.add(machine);
    }

    // Fragile buildings have visible damage marks.
    if (type === 'fragile') {
      const crackMaterial = new THREE.LineBasicMaterial({
        color: 0x30231f,
        transparent: true,
        opacity: 0.8
      });

      for (let i = 0; i < 3; i++) {
        const cx = (seed - 0.5) * buildingWidth * 0.8 + i * 0.12;
        const cy = -0.325 - buildingHeight * (0.35 + i * 0.13);
        const cz = buildingDepth / 2 + 0.012;

        const crackGeometry = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(cx, cy + 0.42, cz),
          new THREE.Vector3(cx - 0.12, cy + 0.15, cz),
          new THREE.Vector3(cx + 0.06, cy - 0.05, cz),
          new THREE.Vector3(cx - 0.08, cy - 0.32, cz)
        ]);

        group.add(new THREE.Line(crackGeometry, crackMaterial));
      }
    }

    group.position.set(x, 0, z);
    this.course.add(group);

    const platform: Platform = {
      group, x, z, width, depth, type, timer: null, removed: false,
      goal, lastSecond: 5, sinking: false, sinkAmount: 0,
      baseX: x,
      moveAmplitude: goal || platformIndex === 0
        ? 0
        : 0.18 + difficulty * 0.35,
      moveSpeed: 0.85 + difficulty * 0.55,
      movePhase: platformIndex * 1.7
    };

    this.platforms.push(platform);

    if (goal) {
      const gold = new THREE.MeshStandardMaterial({
        color: 0xffd34e, emissive: 0x9b5700,
        emissiveIntensity: 1.1, metalness: 0.55, roughness: 0.25
      });
      const cyan = new THREE.MeshStandardMaterial({
        color: 0x28eaff, emissive: 0x087bba,
        emissiveIntensity: 1.4, metalness: 0.35, roughness: 0.2
      });
      const pink = new THREE.MeshStandardMaterial({
        color: 0xff4fb8, emissive: 0x9b145c,
        emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.25
      });
      const violet = new THREE.MeshStandardMaterial({
        color: 0x9d75ff, emissive: 0x4520bb,
        emissiveIntensity: 1.2, metalness: 0.4, roughness: 0.2
      });

      const portal = new THREE.Group();
      const rings = [
        { radius: 1.02, tube: 0.105, material: gold },
        { radius: 0.82, tube: 0.075, material: cyan },
        { radius: 0.62, tube: 0.055, material: pink }
      ];

      for (const ring of rings) {
        portal.add(new THREE.Mesh(
          new THREE.TorusGeometry(ring.radius, ring.tube, 8, 24),
          ring.material
        ));
      }

      portal.position.set(x, 1.55, z);
      this.course.add(portal);

      const pillarGeometry = new THREE.BoxGeometry(0.19, 2.35, 0.2);
      for (const [index, sideX] of [-1.02, 1.02].entries()) {
        const pillar = new THREE.Mesh(
          pillarGeometry, index === 0 ? cyan : pink
        );
        pillar.position.set(x + sideX, 0.88, z);
        this.course.add(pillar);
      }

      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(2.25, 0.19, 0.22), gold
      );
      beam.position.set(x, 2.08, z);
      this.course.add(beam);

      // Small colourful lights along the victory arch.
      for (let i = 0; i < 7; i++) {
        const angle = Math.PI * (0.12 + i * 0.126);
        const light = new THREE.Mesh(
          new THREE.SphereGeometry(0.075, 8, 6),
          [gold, cyan, pink, violet][i % 4]
        );
        light.position.set(
          x + Math.cos(angle) * 1.05,
          1.55 + Math.sin(angle) * 1.05,
          z
        );
        this.course.add(light);
      }

      platform.group.userData.portal = portal;
    }

    return platform;
  }

  private addCoin(x: number, z: number) {
    const group = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({
      color: 0xffcb32,
      metalness: 0.65,
      roughness: 0.22,
      emissive: 0x5b3500,
      emissiveIntensity: 0.25
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.085, 8, 16), gold);
    group.add(ring);

    const center = new THREE.Mesh(new THREE.CircleGeometry(0.17, 12), gold);
    center.position.z = 0.015;
    group.add(center);

    group.position.set(x, 1.38, z);
    this.course.add(group);
    this.coins.push({ mesh: group, collected: false });
  }

  private buildLevel() {
    this.course.clear();
    this.platforms = [];
    this.coins = [];

    const difficulty = (this.level - 1) / 99;
    const count = 10 + Math.floor(difficulty * 5);
    const spacing = 4.4 + difficulty * 0.2;
    const laneWidth = 4.05;

    const lanePattern = [
      0, -1, 0, 1, 0, 1, -1, 0,
      1, -1, 0, -1, 1, 0, 1, -1
    ];

    const safeInterval = 3 + Math.floor(difficulty * 2);

    for (let i = 0; i < count; i++) {
      const z = -i * spacing;

      // -1 = LEFT, 0 = MIDDLE, 1 = RIGHT.
      // Start and finish remain in the middle lane.
      const lane = i === 0 || i === count - 1
        ? 0
        : lanePattern[(i - 1 + this.level * 3) % lanePattern.length];

      const x = lane * laneWidth;

      const safe = i === 0 || i === count - 1 || i % safeInterval === 0;
      this.addPlatform(x, z, safe ? 'safe' : 'fragile', i === count - 1);

      if (i > 0 && i < count - 1) {
        this.addCoin(x + (i % 2 ? 0.25 : -0.25), z);
      }
    }

    this.safeX = 0;
    this.safeZ = 0;
    this.currentPlatform = this.platforms[0];
    this.grounded = true;
    this.velocityY = 0;
    this.jumpsUsed = 0;
  }

  private platformAt(x: number, z: number): Platform | undefined {
    const playerRadius = 0.28;
    return this.platforms.find(p =>
      !p.removed &&
      Math.abs(x - p.x) <= p.width / 2 + playerRadius &&
      Math.abs(z - p.z) <= p.depth / 2 + playerRadius
    );
  }

  private jump() {
    if (this.gameOver || this.paused) return;

    this.startAudio();

    if (this.grounded) {
      this.velocityY = 10.3;
      if (this.currentPlatform) this.currentPlatform.sinking = true;
      this.grounded = false;
      this.currentPlatform = null;
      this.jumpsUsed = 1;
      return;
    }

    // One extra jump is allowed before landing.
    if (this.jumpsUsed === 1) {
      this.velocityY = 9.4;
      this.jumpsUsed = 2;
      this.say('DOUBLE JUMP! 🚀');
    }
  }

  setMove(x: number, forward: number) {
    this.moveX = THREE.MathUtils.clamp(x, -1, 1);
    this.moveForward = THREE.MathUtils.clamp(forward, -1, 1);

    if (Math.abs(this.moveX) + Math.abs(this.moveForward) > 0.05) {
      this.startAudio();
    }
  }

  // Called after a real user interaction to satisfy mobile autoplay rules.
  startAudio() {
    if (this.gameOver || this.paused || this.waitingForNextLevel) return;

    this.audioEnabled = true;

    if (this.music.paused) {
      this.music.play().catch(() => {
        // A later user interaction can retry playback.
      });
    }

    if (!this.hasPlayedOpeningVoice) {
      this.hasPlayedOpeningVoice = true;
      this.characterVoice.currentTime = 0;
      this.characterVoice.play().then(() => {
        this.characterVoiceTimer = 18;
      }).catch(() => {
        this.hasPlayedOpeningVoice = false;
      });
    } else if (
      !this.characterVoice.ended &&
      this.characterVoice.currentTime > 0
    ) {
      this.characterVoice.play().catch(() => {});
    }
  }

  private pauseAudio() {
    this.music.pause();
    this.footsteps.pause();
    this.characterScream.pause();
    this.characterSigh.pause();
    this.characterVoice.pause();
    this.victorySound.pause();

  }

  private playVictorySound() {
    if (!this.audioEnabled) return;

    try {
      this.victorySound.currentTime = 0;
      this.victorySound.play().catch(() => {});
    } catch {}
  }

  private playCharacterSound(clip: HTMLAudioElement) {
    if (!this.audioEnabled) return;

    // Only one character voice can play at a time.
    this.characterScream.pause();
    this.characterSigh.pause();
    this.characterVoice.pause();

    try {
      clip.currentTime = 0;
      clip.play().catch(() => {});
    } catch {}
  }

  private updateCharacterVoice(dt: number) {
    if (
      !this.audioEnabled ||
      !this.hasPlayedOpeningVoice ||
      this.gameOver ||
      this.paused ||
      this.waitingForNextLevel
    ) return;

    this.characterVoiceTimer -= dt;

    if (this.characterVoiceTimer > 0) return;

    // Wait until the current recording finishes before replaying it.
    if (!this.characterVoice.paused && !this.characterVoice.ended) return;

    try {
      this.characterVoice.currentTime = 0;
      this.characterVoice.play().then(() => {
        this.characterVoiceTimer = 18;
      }).catch(() => {
        this.characterVoiceTimer = 2;
      });
    } catch {
      this.characterVoiceTimer = 2;
    }
  }

  private updateFootstepAudio(dt: number) {
    if (!this.audioEnabled || !this.grounded || this.gameOver) {
      this.footstepTimer = 0;
      return;
    }

    const moving =
      Math.abs(this.moveX) + Math.abs(this.moveForward) > 0.05 ||
      this.keys.ArrowLeft || this.keys.ArrowRight ||
      this.keys.ArrowUp || this.keys.ArrowDown ||
      this.keys.KeyA || this.keys.KeyD ||
      this.keys.KeyW || this.keys.KeyS;

    if (!moving) {
      this.footstepTimer = 0;
      return;
    }

    this.footstepTimer -= dt;

    if (this.footstepTimer <= 0) {
      this.footstepTimer = 0.30;

      try {
        this.footsteps.currentTime = 0;
        this.footsteps.play().catch(() => {});
      } catch {}
    }
  }

  pressJump() {
    this.jump();
  }


  togglePause() {
    if (this.gameOver || this.waitingForNextLevel) return;
    this.paused = !this.paused;
    this.callbacks.onPause(this.paused);

    if (this.paused) {
      this.pauseAudio();
    } else {
      this.clock.getDelta();
      this.startAudio();
    }
  }

  continueToNextLevel() {
    if (!this.waitingForNextLevel || this.gameOver || this.level >= 100) return;

    this.waitingForNextLevel = false;
    this.level++;
    this.callbacks.onLevel(this.level);

    this.player.position.set(0, 0.34, 0);
    this.yaw = 0;
    this.transition = 0;
    this.buildLevel();

    this.paused = false;
    this.callbacks.onPause(false);
    this.clock.getDelta();
    this.startAudio();
    this.say(`LEVEL ${this.level}! A tougher rooftop challenge awaits!`);
  }

  restart() {
    this.pauseAudio();
    this.audioEnabled = false;
    this.footstepTimer = 0;

    this.score = 0;
    this.lives = 3;
    this.level = this.startingLevel;
    this.gameOver = false;
    this.paused = false;
    this.waitingForNextLevel = false;
    this.transition = 0;
    this.elapsed = 0;
    this.characterVoice.currentTime = 0;
    this.hasPlayedOpeningVoice = false;
    this.characterVoiceTimer = 18;

    this.player.position.set(0, 0.34, 0);
    this.player.rotation.x = 0;
    this.player.scale.y = 1;
    this.yaw = 0;
    this.pitch = 0.38;
    this.buildLevel();
    this.callbacks.onScore(0);
    this.callbacks.onLives(3);
    this.callbacks.onLevel(this.level);
    this.callbacks.onPause(false);
    this.startAudio();
    this.say('Collect the coins and watch the red bricks!');
  }

  private say(message: string) {
    this.callbacks.onMessage(message);
    this.messageTimer = 2.8;
  }

  private respawn() {
    this.lives--;
    this.callbacks.onLives(this.lives);

    if (this.lives <= 0) {
      this.gameOver = true;
      this.pauseAudio();
      this.playCharacterSound(this.characterScream);
      this.callbacks.onGameOver();
      return;
    }

    this.playCharacterSound(this.characterScream);

    this.currentPlatform = this.platforms.find(p =>
      !p.removed && p.type === 'safe' && Math.abs(p.z - this.safeZ) < 0.1
    ) ?? this.platforms[0];

    if (this.currentPlatform) this.safeX = this.currentPlatform.x;

    const checkpointY = this.currentPlatform?.group.position.y ?? 0;
    this.player.position.set(this.safeX, checkpointY + 0.34, this.safeZ);
    this.velocityY = 0;
    this.grounded = true;
    this.jumpsUsed = 0;
    this.say(`You fell! ${this.lives} lives remaining.`);
  }

  private land(platform: Platform) {
    this.grounded = true;
    this.velocityY = 0;
    this.jumpsUsed = 0;
    this.player.position.y = platform.group.position.y + 0.34;
    this.currentPlatform = platform;
    platform.sinking = true;

    if (platform.type === 'safe') {
      this.safeX = platform.x;
      this.safeZ = platform.z;
    } else if (platform.timer === null) {
      platform.timer = 5;
      platform.lastSecond = 5;
      this.say('⚠ FRAGILE BRICK! 5 seconds!');
    }

    if (platform.goal && this.transition <= 0) {
      this.transition = 1.3;
      this.say('LEVEL COMPLETE! 🎉');
    }
  }

  private updatePlatforms(dt: number) {
    for (const p of this.platforms) {
      if (p.removed) continue;

      const portal = p.group.userData.portal as THREE.Group | undefined;
      if (portal) portal.rotation.z += dt * 0.45;

      // A touched brick sinks slowly, including briefly after the player jumps.
      if (p.sinking && p.sinkAmount < 0.9) {
        const sink = Math.min(0.38 * dt, 0.9 - p.sinkAmount);
        p.group.position.y -= sink;
        p.sinkAmount += sink;
      }

      if (p.timer === null) continue;

      p.timer -= dt;
      const second = Math.max(0, Math.ceil(p.timer));

      const block = p.group.children[0] as THREE.Mesh;
      const material = block.material as THREE.MeshStandardMaterial;

      if (p.timer < 2) {
        material.color.setHex(Math.floor(this.elapsed * 12) % 2 ? 0xff241b : 0xff7b30);
      }

      if (second !== p.lastSecond) {
        p.lastSecond = second;
        if (second > 0) this.say(`💥 Brick breaks in ${second}...`);
      }

      if (p.timer <= 0) {
        p.removed = true;
        this.course.remove(p.group);

        if (this.currentPlatform === p) {
          this.currentPlatform = null;
          this.grounded = false;
        }
        this.say('Brick disappeared! Keep jumping!');
      }
    }
  }

  private updateCoins(dt: number) {
    for (const coin of this.coins) {
      if (coin.collected) continue;

      coin.mesh.rotation.y += dt * 2.8;
      coin.mesh.position.y = 1.38 + Math.sin(this.elapsed * 2.5 + coin.mesh.position.z) * 0.12;

      const dx = this.player.position.x - coin.mesh.position.x;
      const dz = this.player.position.z - coin.mesh.position.z;
      const dy = this.player.position.y + 1 - coin.mesh.position.y;

      if (dx * dx + dz * dz < 0.8 && Math.abs(dy) < 1.3) {
        coin.collected = true;
        this.course.remove(coin.mesh);
        this.score++;
        this.callbacks.onScore(this.score);
        this.say('🪙 Coin collected! +1');
      }
    }
  }

  private update(dt: number) {
    this.elapsed += dt;


    // Smooth side-to-side movement. A player standing on a brick moves with it.
    for (const p of this.platforms) {
      if (p.removed || p.moveAmplitude <= 0) continue;

      const oldX = p.group.position.x;
      const newX = p.baseX +
        Math.sin(this.elapsed * p.moveSpeed + p.movePhase) * p.moveAmplitude;

      p.group.position.x = newX;
      p.x = newX;

      if (this.grounded && this.currentPlatform === p) {
        this.player.position.x += newX - oldX;
      }
    }

    let x = this.moveX;
    let forward = this.moveForward;

    if (this.keys.ArrowLeft || this.keys.KeyA) x -= 1;
    if (this.keys.ArrowRight || this.keys.KeyD) x += 1;
    if (this.keys.ArrowUp || this.keys.KeyW) forward += 1;
    if (this.keys.ArrowDown || this.keys.KeyS) forward -= 1;

    x = THREE.MathUtils.clamp(x, -1, 1);
    forward = THREE.MathUtils.clamp(forward, -1, 1);

    const length = Math.hypot(x, forward);
    if (length > 1) {
      x /= length;
      forward /= length;
    }

    // Camera-relative movement: controls follow the direction the camera faces.
    const speed = 5.8;
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const worldX = x * cosYaw - forward * sinYaw;
    const worldZ = -x * sinYaw - forward * cosYaw;

    this.player.position.x += worldX * speed * dt;
    this.player.position.z += worldZ * speed * dt;

    if (Math.abs(x) + Math.abs(forward) > 0.05) {
      this.player.rotation.y = Math.atan2(-worldX, -worldZ);
    }

    if (this.grounded) {
      const support = this.platformAt(this.player.position.x, this.player.position.z);
      if (!support) {
        this.grounded = false;
        this.currentPlatform = null;
      } else if (support !== this.currentPlatform) {
        this.land(support);
      }
    }

    if (!this.grounded) {
      const oldY = this.player.position.y;
      this.velocityY -= 20.5 * dt;
      this.player.position.y += this.velocityY * dt;

      if (this.velocityY <= 0) {
        const platform = this.platformAt(this.player.position.x, this.player.position.z);
        const top = platform ? platform.group.position.y + 0.34 : 0.34;

        if (platform && oldY >= top && this.player.position.y <= top) {
          this.land(platform);
        }
      }
    }

    if (this.player.position.y < -12) this.respawn();

    this.updatePlatforms(dt);

    // Keep the player's feet attached to the platform while standing on it.
    if (this.grounded && this.currentPlatform && !this.currentPlatform.removed) {
      this.player.position.y = this.currentPlatform.group.position.y + 0.34;
    }

    this.updateCoins(dt);

    if (this.transition > 0 && !this.gameOver) {
      this.transition -= dt;
      if (this.transition <= 0) {
        this.transition = 0;

        if (this.level >= 100) {
          this.gameOver = true;
          this.pauseAudio();
          this.playVictorySound();
          this.callbacks.onGameComplete();
          return;
        }

        this.waitingForNextLevel = true;
        this.paused = true;
        this.pauseAudio();
        this.playVictorySound();
        this.callbacks.onPause(true);
        this.callbacks.onLevelComplete();
      }
    }

    if (this.messageTimer > 0) this.messageTimer -= dt;

    const target = new THREE.Vector3(
      this.player.position.x,
      this.player.position.y + 1.0,
      this.player.position.z
    );

    const distance = 7;
    const horizontal = Math.cos(this.pitch) * distance;

    this.cameraDesiredPosition.set(
      target.x + Math.sin(this.yaw) * horizontal,
      target.y + Math.sin(this.pitch) * distance,
      target.z + Math.cos(this.yaw) * horizontal
    );

    // Initialize directly once, then smoothly follow and swing.
    if (!this.cameraInitialized) {
      this.camera.position.copy(this.cameraDesiredPosition);
      this.cameraLookTarget.copy(target);
      this.cameraInitialized = true;
    } else {
      const smooth = 1 - Math.exp(-9.5 * dt);
      this.camera.position.lerp(this.cameraDesiredPosition, smooth);
      this.cameraLookTarget.lerp(target, 1 - Math.exp(-10 * dt));
    }

    this.camera.lookAt(this.cameraLookTarget);

    const moving = Math.abs(x) + Math.abs(forward) > 0.05;
    this.setCharacterAnimation(moving && this.grounded);

    // Keep the character's feet level with the platform.
    // Walking animation handles leg movement; no artificial body bob.
    if (this.grounded && this.currentPlatform) {
      this.player.position.y =
        this.currentPlatform.group.position.y + 0.34;
    }
  }

  private animate = () => {
    this.raf = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.04);

    // Distant city traffic continues even while gameplay is paused.
    this.updateCityTraffic(dt);

    if (!this.paused && !this.gameOver) {
      this.update(dt);
      this.characterMixer?.update(dt);
      this.updateFootstepAudio(dt);
      this.updateCharacterVoice(dt);
    }
    this.renderer.render(this.scene, this.camera);
  };

  private resize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  dispose() {
    this.pauseAudio();
    this.music.removeAttribute('src');
    this.footsteps.removeAttribute('src');
    this.characterScream.removeAttribute('src');
    this.characterSigh.removeAttribute('src');
    this.characterVoice.removeAttribute('src');
    this.victorySound.removeAttribute('src');

    this.music.load();
    this.footsteps.load();
    this.characterScream.load();
    this.characterSigh.load();
    this.characterVoice.load();
    this.victorySound.load();

    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resizeHandler);
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    document.removeEventListener('visibilitychange', this.visibilityHandler);

    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDownHandler);
    this.renderer.domElement.removeEventListener('pointermove', this.pointerMoveHandler);
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUpHandler);
    this.renderer.domElement.removeEventListener('pointercancel', this.pointerUpHandler);

    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.scene.clear();
  }
}
