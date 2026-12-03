from pathlib import Path

p = Path("src/game/Game.ts")
s = p.read_text()

def replace_once(old, new, label):
    global s
    count = s.count(old)
    if count != 1:
        raise SystemExit(f"STOP: {label}: expected 1 match, found {count}. No changes saved.")
    s = s.replace(old, new, 1)

replace_once(
"""  onGameOver: () => void;
  onPause: (value: boolean) => void;""",
"""  onGameOver: () => void;
  onGameComplete: () => void;
  onPause: (value: boolean) => void;""",
"completion callback"
)

replace_once(
"""  x: number;
  z: number;
  type: 'safe' | 'fragile';""",
"""  x: number;
  z: number;
  width: number;
  depth: number;
  type: 'safe' | 'fragile';""",
"platform dimensions"
)

replace_once(
"""  private level = 1;
  private yaw = 0;""",
"""  private level = 1;
  private startingLevel = 1;
  private yaw = 0;""",
"starting level"
)

replace_once(
"""  constructor(container: HTMLElement, callbacks: GameCallbacks) {
    this.container = container;
    this.callbacks = callbacks;""",
"""  constructor(container: HTMLElement, callbacks: GameCallbacks, startingLevel = 1) {
    this.container = container;
    this.callbacks = callbacks;
    this.startingLevel = Math.max(1, Math.min(100, Math.floor(startingLevel)));
    this.level = this.startingLevel;""",
"constructor"
)

replace_once(
"""    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;""",
"""    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = false;""",
"cinematic lighting"
)

start = s.index("  private addPlatform(")
end = s.index("\n  private addCoin(", start)

s = s[:start] + """  private addPlatform(x: number, z: number, type: 'safe' | 'fragile', goal = false) {
    const group = new THREE.Group();
    const difficulty = (this.level - 1) / 99;
    const size = 3.25 - difficulty * 0.92;
    const width = size;
    const depth = size;
    const color = type === 'safe' ? 0x247de0 : 0xe64b46;
    const sideColor = type === 'safe' ? 0x1553a3 : 0x9e282a;

    const block = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.65, depth),
      this.material(color, 0.65)
    );
    block.position.y = 0;
    group.add(block);

    const side = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.04, 0.12, depth + 0.04),
      this.material(sideColor)
    );
    side.position.y = -0.29;
    group.add(side);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(width, 0.65, depth)),
      new THREE.LineBasicMaterial({ color: type === 'safe' ? 0x9edaff : 0xffb2a5 })
    );
    group.add(edges);

    group.position.set(x, 0, z);
    this.course.add(group);

    const platform: Platform = {
      group, x, z, width, depth, type, timer: null, removed: false, goal, lastSecond: 5
    };
    this.platforms.push(platform);

    if (goal) {
      const gateMaterial = new THREE.MeshStandardMaterial({
        color: 0x9a62ff,
        emissive: 0x5420c9,
        emissiveIntensity: 1.35,
        metalness: 0.45,
        roughness: 0.25
      });

      const portal = new THREE.Mesh(
        new THREE.TorusGeometry(0.9, 0.13, 10, 28),
        gateMaterial
      );
      portal.position.set(x, 1.55, z);
      this.course.add(portal);

      const pillarGeometry = new THREE.BoxGeometry(0.16, 2.35, 0.18);
      for (const sideX of [-1.02, 1.02]) {
        const pillar = new THREE.Mesh(pillarGeometry, gateMaterial);
        pillar.position.set(x + sideX, 0.88, z);
        this.course.add(pillar);
      }

      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.16, 0.18),
        gateMaterial
      );
      beam.position.set(x, 2.08, z);
      this.course.add(beam);
      platform.group.userData.portal = portal;
    }
    return platform;
  }
""" + s[end:]

start = s.index("  private buildLevel() {")
end = s.index("\n  private jump()", start)

s = s[:start] + """  private buildLevel() {
    this.course.clear();
    this.platforms = [];
    this.coins = [];

    const difficulty = (this.level - 1) / 99;
    const count = 12 + Math.floor(difficulty * 4);
    const spacing = 4.0 + difficulty * 0.48;
    const zigzag = 0.85 + difficulty * 0.65;
    const safeInterval = 3 + Math.floor(difficulty * 2);

    for (let i = 0; i < count; i++) {
      const z = -i * spacing;
      const x = i === 0 || i === count - 1
        ? 0
        : Math.sin(i * 1.12 + this.level * 0.65) * zigzag;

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
  }

  private platformAt(x: number, z: number): Platform | undefined {
    const playerRadius = 0.28;
    return this.platforms.find(p =>
      !p.removed &&
      Math.abs(x - p.x) <= p.width / 2 + playerRadius &&
      Math.abs(z - p.z) <= p.depth / 2 + playerRadius
    );
  }
""" + s[end:]

replace_once("    this.velocityY = 9.5;", "    this.velocityY = 10.3;", "jump height")

replace_once(
"""    this.lives = 3;
    this.level = 1;
    this.gameOver = false;""",
"""    this.lives = 3;
    this.level = this.startingLevel;
    this.gameOver = false;""",
"restart level"
)

replace_once(
"""      if (!support || support !== this.currentPlatform) {
        this.grounded = false;
        this.currentPlatform = null;
      }""",
"""      if (!support) {
        this.grounded = false;
        this.currentPlatform = null;
      } else if (support !== this.currentPlatform) {
        this.land(support);
      }""",
"platform support"
)

replace_once("      this.velocityY -= 22 * dt;", "      this.velocityY -= 20.5 * dt;", "jump gravity")

replace_once(
"""      if (this.transition <= 0) {
        this.level++;
        this.callbacks.onLevel(this.level);
        this.player.position.set(0, 0.34, 0);
        this.yaw = 0;
        this.buildLevel();
        this.say(`LEVEL ${this.level}! The challenge increases!`);
      }""",
"""      if (this.transition <= 0) {
        if (this.level >= 100) {
          this.gameOver = true;
          this.callbacks.onGameComplete();
          return;
        }
        this.level++;
        this.callbacks.onLevel(this.level);
        this.player.position.set(0, 0.34, 0);
        this.yaw = 0;
        this.buildLevel();
        this.say(`LEVEL ${this.level}! The challenge increases!`);
      }""",
"level 100 completion"
)

p.write_text(s)
print("Engine patch applied successfully.")
