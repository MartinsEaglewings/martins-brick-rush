from pathlib import Path

p = Path("src/game/Game.ts")
s = p.read_text()

def replace_once(old, new, label):
    global s
    count = s.count(old)
    if count != 1:
        raise SystemExit(f"STOP: {label}: expected 1 match, found {count}")
    s = s.replace(old, new, 1)
    print("Patched:", label)

replace_once(
    "  private coins: Coin[] = [];",
    "  private coins: Coin[] = [];\n  private portals: THREE.Mesh[] = [];",
    "portal tracking"
)

replace_once(
    "      this.course.add(portal);",
    "      this.course.add(portal);\n      this.portals.push(portal);",
    "portal registration"
)

needle = "  private buildLevel() {"
method = """  private clearCourse() {
    this.course.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.course.clear();
    this.platforms = [];
    this.coins = [];
    this.portals = [];
  }

"""
replace_once(needle, method + needle, "level cleanup helper")

replace_once(
    "    this.course.clear();\n    this.platforms = [];\n    this.coins = [];",
    "    this.clearCourse();",
    "level cleanup"
)

replace_once(
    "    this.callbacks.onLevel(1);",
    "    this.callbacks.onLevel(this.startingLevel);",
    "restart level callback"
)

replace_once(
    "    this.player.position.y += this.grounded && moving ? Math.sin(this.elapsed * 13) * 0.018 : 0;",
    """    this.player.position.y = this.grounded
      ? 0.34 + (moving ? Math.sin(this.elapsed * 13) * 0.018 : 0)
      : this.player.position.y;""",
    "walking height correction"
)

replace_once(
    "  private update(dt: number) {\n    this.elapsed += dt;",
    """  private update(dt: number) {
    this.elapsed += dt;
    for (const portal of this.portals) {
      portal.rotation.y += dt * 0.75;
      const pulse = 1 + Math.sin(this.elapsed * 3.2) * 0.035;
      portal.scale.set(pulse, pulse, pulse);
    }""",
    "animated finish portals"
)

sky_end = """      cloud.position.set(x, y, z);
      this.scene.add(cloud);
    }
  }"""
sun_addition = """      cloud.position.set(x, y, z);
      this.scene.add(cloud);
    }

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe8b0 })
    );
    sun.position.set(-17, 20, -55);
    this.scene.add(sun);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.07, 8, 48),
      new THREE.MeshBasicMaterial({
        color: 0xffd98a,
        transparent: true,
        opacity: 0.48
      })
    );
    halo.position.copy(sun.position);
    halo.rotation.x = 0.35;
    this.scene.add(halo);
  }"""
replace_once(sky_end, sun_addition, "cinematic sun and halo")

replace_once(
    "    this.renderer.dispose();\n    this.renderer.domElement.remove();\n    this.scene.clear();",
    """    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.scene.clear();""",
    "final GPU resource cleanup"
)

p.write_text(s)
print("All engine fixes applied.")
