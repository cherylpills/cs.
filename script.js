// Edit these three strings to personalize the card.
const giftMessage = {
  title: "You make ordinary moments feel magical.",
  body:
    "Whenever I think of you, I find a little more warmth in the world. " +
    "This bouquet is only a small reminder of how deeply you are appreciated, " +
    "admired, and loved.",
  signoff: "With all my love ♡"
};

const canvas = document.getElementById("bouquetCanvas");
const gift = document.getElementById("gift");
const messageOverlay = document.getElementById("messageOverlay");
const surpriseButton = document.getElementById("surpriseButton");
const closeButton = document.getElementById("closeButton");
const replayButton = document.getElementById("replayButton");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let renderer;
let camera;
let sceneTarget;
let glowTargetA;
let glowTargetB;
let postScene;
let postCamera;
let postQuad;
let glowExtractMaterial;
let glowBlurMaterial;
let glowCompositeMaterial;
let bouquetGroup;
let formationParticles;
let ambientParticles;
let accentSparkles;
let butterflies = [];
let animationFrame = 0;
let startTime = 0;
let formationDuration = 4.2;
let pointerX = 0;
let pointerY = 0;
let dragStartX = 0;
let dragStartY = 0;
let dragRotationY = 0;
let dragRotationX = 0;
let dragging = false;
let hasWebGL = false;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, amount) => a + (b - a) * amount;
const randomBetween = (min, max) => min + Math.random() * (max - min);

function makeSparkTexture() {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 64;
  textureCanvas.height = 64;
  const context = textureCanvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.11, "rgba(255,247,224,0.98)");
  gradient.addColorStop(0.34, "rgba(255,204,222,0.5)");
  gradient.addColorStop(1, "rgba(255,160,197,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.needsUpdate = true;
  return texture;
}

let sparkTexture;

function setupGlowPass() {
  const width = Math.max(1, Math.floor(window.innerWidth * renderer.getPixelRatio()));
  const height = Math.max(1, Math.floor(window.innerHeight * renderer.getPixelRatio()));
  sceneTarget = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true
  });
  glowTargetA = new THREE.WebGLRenderTarget(Math.ceil(width / 2), Math.ceil(height / 2), {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: false
  });
  glowTargetB = glowTargetA.clone();
  postScene = new THREE.Scene();
  postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  postCamera.position.z = 1;
  const vertexShader = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;
  const fullscreenOptions = {
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader
  };

  glowExtractMaterial = new THREE.ShaderMaterial({
    ...fullscreenOptions,
    uniforms: {
      tDiffuse: { value: null },
      threshold: { value: 0.72 }
    },
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float threshold;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(tDiffuse, vUv).rgb;
        float brightness = max(max(color.r, color.g), color.b);
        float contribution = smoothstep(threshold, threshold + 0.48, brightness);
        gl_FragColor = vec4(color * contribution, 1.0);
      }
    `
  });

  glowBlurMaterial = new THREE.ShaderMaterial({
    ...fullscreenOptions,
    uniforms: {
      tDiffuse: { value: null },
      texelStep: { value: new THREE.Vector2(1, 0) }
    },
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 texelStep;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(tDiffuse, vUv).rgb * 0.227027;
        color += texture2D(tDiffuse, vUv + texelStep * 1.384615).rgb * 0.316216;
        color += texture2D(tDiffuse, vUv - texelStep * 1.384615).rgb * 0.316216;
        color += texture2D(tDiffuse, vUv + texelStep * 3.230769).rgb * 0.070270;
        color += texture2D(tDiffuse, vUv - texelStep * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(color, 1.0);
      }
    `
  });

  glowCompositeMaterial = new THREE.ShaderMaterial({
    ...fullscreenOptions,
    uniforms: {
      tScene: { value: null },
      tGlow: { value: null },
      strength: { value: 0.62 }
    },
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tGlow;
      uniform float strength;
      varying vec2 vUv;
      void main() {
        vec3 sceneColor = texture2D(tScene, vUv).rgb;
        vec3 glowColor = texture2D(tGlow, vUv).rgb;
        gl_FragColor = vec4(sceneColor + glowColor * strength, 1.0);
        #include <encodings_fragment>
      }
    `
  });

  postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowExtractMaterial);
  postScene.add(postQuad);
}

function resizeGlowTargets() {
  if (!sceneTarget) return;
  const width = Math.max(1, Math.floor(window.innerWidth * renderer.getPixelRatio()));
  const height = Math.max(1, Math.floor(window.innerHeight * renderer.getPixelRatio()));
  sceneTarget.setSize(width, height);
  glowTargetA.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  glowTargetB.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
}

function renderWithGlow() {
  renderer.setRenderTarget(sceneTarget);
  renderer.clear();
  renderer.render(scene, camera);

  glowExtractMaterial.uniforms.tDiffuse.value = sceneTarget.texture;
  postQuad.material = glowExtractMaterial;
  renderer.setRenderTarget(glowTargetA);
  renderer.clear();
  renderer.render(postScene, postCamera);

  const glowWidth = glowTargetA.width;
  const glowHeight = glowTargetA.height;
  glowBlurMaterial.uniforms.tDiffuse.value = glowTargetA.texture;
  glowBlurMaterial.uniforms.texelStep.value.set(1 / glowWidth, 0);
  postQuad.material = glowBlurMaterial;
  renderer.setRenderTarget(glowTargetB);
  renderer.clear();
  renderer.render(postScene, postCamera);

  glowBlurMaterial.uniforms.tDiffuse.value = glowTargetB.texture;
  glowBlurMaterial.uniforms.texelStep.value.set(0, 1 / glowHeight);
  renderer.setRenderTarget(glowTargetA);
  renderer.clear();
  renderer.render(postScene, postCamera);

  glowCompositeMaterial.uniforms.tScene.value = sceneTarget.texture;
  glowCompositeMaterial.uniforms.tGlow.value = glowTargetA.texture;
  postQuad.material = glowCompositeMaterial;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(postScene, postCamera);
}

function createPetalGeometry() {
  const rows = 30;
  const columns = 12;
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const petalBase = new THREE.Color(0xc82f5b);
  const petalMid = new THREE.Color(0xee7895);
  const petalTip = new THREE.Color(0xffe6e9);

  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    const width = 0.54 * Math.pow(Math.sin(Math.PI * t), 0.72) * (0.3 + 0.7 * t);
    const longitudinalColor = t < 0.72
      ? petalBase.clone().lerp(petalMid, t / 0.72)
      : petalMid.clone().lerp(petalTip, (t - 0.72) / 0.28);

    for (let column = 0; column <= columns; column += 1) {
      const u = (column / columns) * 2 - 1;
      const x = u * width;
      const y = t * 1.9;
      const z = 0.04 + 0.27 * t * t + 0.16 * (1 - u * u) * Math.sin(Math.PI * t);
      positions.push(x, y, z);
      const petalColor = longitudinalColor.clone().lerp(new THREE.Color(0xfff4f4), Math.abs(u) * 0.2);
      colors.push(petalColor.r, petalColor.g, petalColor.b);
      uvs.push(column / columns, t);

      if (row < rows && column < columns) {
        const index = row * (columns + 1) + column;
        indices.push(index, index + columns + 1, index + 1);
        indices.push(index + 1, index + columns + 1, index + columns + 2);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const petalGeometry = createPetalGeometry();

function tubeBetween(parent, start, end, radius, material, segments = 10) {
  const path = new THREE.LineCurve3(start, end);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(path, segments, radius, 6, false), material);
  parent.add(mesh);
  return mesh;
}

function curveTube(parent, points, radius, material, segments = 24, radialSegments = 7) {
  const curve = new THREE.CatmullRomCurve3(points);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, segments, radius, radialSegments, false),
    material
  );
  parent.add(mesh);
  return mesh;
}

function makeStemMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x426e43,
    roughness: 0.7,
    metalness: 0.04
  });
}

function addSpottedLily(parent, position, size, rotation = [0, 0, 0]) {
  const lily = new THREE.Group();
  lily.position.set(position[0], position[1], position[2]);
  lily.rotation.set(rotation[0], rotation[1], rotation[2]);
  lily.scale.setScalar(size);
  lily.userData.petals = [];
  parent.add(lily);

  const petalColors = [0xf8d0d6, 0xffe0e5, 0xf4c5d0, 0xffd7df, 0xf0bdc9, 0xffe7e8];
  const petalMaterials = petalColors.map((color) => new THREE.MeshPhysicalMaterial({
    color,
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.3,
    side: THREE.DoubleSide
  }));
  const spotMaterial = new THREE.MeshBasicMaterial({ color: 0x8e153d, side: THREE.DoubleSide });
  const spotGeometry = new THREE.SphereGeometry(0.026, 8, 6);

  for (let layer = 0; layer < 2; layer += 1) {
    const count = layer === 0 ? 6 : 3;
    const lengthScale = layer === 0 ? 1 : 0.91;
    const offsetAngle = layer === 0 ? 0 : Math.PI / 3;

    for (let petalIndex = 0; petalIndex < count; petalIndex += 1) {
      const angle = offsetAngle + (petalIndex / count) * Math.PI * 2 + randomBetween(-0.035, 0.035);
      const petal = new THREE.Mesh(petalGeometry, petalMaterials[(petalIndex + layer * 2) % petalMaterials.length]);
      petal.scale.set(0.98, lengthScale, 1);
      petal.rotation.z = angle;
      petal.rotation.x = randomBetween(-0.12, 0.12);
      petal.castShadow = true;
      petal.receiveShadow = true;
      petal.userData.baseRotation = angle;
      petal.userData.swayPhase = randomBetween(0, Math.PI * 2);
      lily.userData.petals.push(petal);
      lily.add(petal);

      const vein = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0.12, 0.11),
            new THREE.Vector3(0.015, 0.66, 0.2),
            new THREE.Vector3(0, 1.24, 0.29),
            new THREE.Vector3(-0.012, 1.68, 0.3)
          ]),
          18,
          0.006,
          4,
          false
        ),
        new THREE.MeshBasicMaterial({ color: 0xfff0f1, transparent: true, opacity: 0.26 })
      );
      petal.add(vein);

      if (layer === 0) {
        for (let row = 0; row < 3; row += 1) {
          const t = 0.62 + row * 0.095;
          const width = 0.54 * Math.pow(Math.sin(Math.PI * t), 0.72) * (0.3 + 0.7 * t);
          for (const side of [-1, 1]) {
            const spot = new THREE.Mesh(spotGeometry, spotMaterial);
            spot.position.set(side * width * (0.48 + row * 0.035), t * 1.9, 0.17 + 0.27 * t * t);
            spot.scale.set(1.05, 0.8, 0.08);
            petal.add(spot);
          }
        }
        for (let i = 0; i < 2; i += 1) {
          const smallSpot = new THREE.Mesh(spotGeometry, spotMaterial);
          const t = 0.73 + i * 0.09;
          smallSpot.position.set(randomBetween(-0.055, 0.055), t * 1.9, 0.19 + 0.27 * t * t);
          smallSpot.scale.set(0.72, 0.68, 0.08);
          petal.add(smallSpot);
        }
      }
    }
  }

  const centerMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf7a6ae,
    roughness: 0.34,
    clearcoat: 0.5
  });
  const center = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 18), centerMaterial);
  center.castShadow = true;
  center.scale.z = 0.52;
  center.position.z = 0.2;
  lily.add(center);

  const filamentMaterial = new THREE.MeshStandardMaterial({ color: 0xf5c078, roughness: 0.42 });
  const antherMaterial = new THREE.MeshStandardMaterial({
    color: 0xd87943,
    roughness: 0.56,
    emissive: 0x2a0900,
    emissiveIntensity: 0.1
  });

  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    const end = new THREE.Vector3(Math.cos(angle) * 0.46, 0.42 + Math.sin(angle) * 0.04, 0.46);
    curveTube(
      lily,
      [
        new THREE.Vector3(0, 0.08, 0.18),
        new THREE.Vector3(Math.cos(angle) * 0.14, 0.26, 0.36),
        end
      ],
      0.018,
      filamentMaterial,
      10,
      5
    );
    const anther = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), antherMaterial);
    anther.position.copy(end);
    anther.scale.set(1.75, 0.66, 0.72);
    anther.rotation.z = angle;
    lily.add(anther);
  }

  lily.userData.bloomScale = size;
  lily.userData.bloomPhase = randomBetween(0, 1);
  return lily;
}

function createPompomGroup(parent, center, radius, color, highlight) {
  const flower = new THREE.Group();
  flower.position.set(center[0], center[1], center[2]);
  parent.add(flower);

  const baseMaterial = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.42,
    clearcoat: 0.2
  });
  const base = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.77, 24, 20), baseMaterial);
  base.castShadow = true;
  flower.add(base);

  const lobeGeometry = new THREE.SphereGeometry(radius * 0.25, 10, 8);
  const lobeMaterial = new THREE.MeshPhysicalMaterial({
    color: highlight,
    roughness: 0.38,
    clearcoat: 0.28
  });
  const lobeCount = 100;
  const lobes = new THREE.InstancedMesh(lobeGeometry, lobeMaterial, lobeCount);
  const dummy = new THREE.Object3D();

  for (let index = 0; index < lobeCount; index += 1) {
    const y = 1 - (index / (lobeCount - 1)) * 2;
    const ringRadius = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const direction = new THREE.Vector3(Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius);
    dummy.position.copy(direction).multiplyScalar(radius * 0.72);
    dummy.position.addScaledVector(direction, radius * 0.1 * Math.sin(index * 3.71));
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const scale = 0.77 + 0.3 * ((index * 17) % 11) / 10;
    dummy.scale.set(scale * 0.92, scale * 1.12, scale * 0.92);
    dummy.updateMatrix();
    lobes.setMatrixAt(index, dummy.matrix);
    const tint = index % 4 === 0 ? color : highlight;
    lobes.setColorAt(index, new THREE.Color(tint).lerp(new THREE.Color(0xffffff), (index % 7) * 0.004));
  }

  lobes.instanceMatrix.needsUpdate = true;
  lobes.castShadow = true;
  flower.add(lobes);
  flower.userData.bloomScale = 1;
  flower.userData.bloomPhase = randomBetween(0, 1);
  return flower;
}

function createMiniFlower(parent, position, scale = 1) {
  const flower = new THREE.Group();
  flower.position.set(position[0], position[1], position[2]);
  flower.scale.setScalar(scale);
  parent.add(flower);

  const petalMaterial = new THREE.MeshBasicMaterial({
    color: 0xff7414,
    toneMapped: false,
    side: THREE.DoubleSide
  });
  for (let i = 0; i < 8; i += 1) {
    const petal = new THREE.Mesh(petalGeometry, petalMaterial);
    const angle = (i / 8) * Math.PI * 2;
    petal.position.set(Math.cos(angle) * 0.05, Math.sin(angle) * 0.05, 0);
    petal.scale.set(0.16, 0.2, 0.18);
    petal.rotation.z = angle;
    petal.castShadow = true;
    flower.add(petal);
  }
  const center = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xf9d071, roughness: 0.42 })
  );
  center.position.z = 0.08;
  flower.add(center);
  flower.userData.bloomScale = scale;
  flower.userData.bloomPhase = randomBetween(0, 1);
  return flower;
}

function createLeaf(parent, position, angle, scale = 1, green = 0x598255) {
  const leafGroup = new THREE.Group();
  leafGroup.position.set(position[0], position[1], position[2]);
  leafGroup.rotation.z = angle;
  leafGroup.scale.setScalar(scale);
  leafGroup.userData.baseRotation = angle;
  parent.add(leafGroup);

  const geometry = petalGeometry.clone();
  geometry.scale(0.63, 1.18, 0.44);
  const material = new THREE.MeshPhysicalMaterial({
    color: green,
    roughness: 0.52,
    clearcoat: 0.22,
    side: THREE.DoubleSide
  });
  const leaf = new THREE.Mesh(geometry, material);
  leaf.rotation.z = -Math.PI / 2;
  leaf.rotation.x = -0.1;
  leaf.castShadow = true;
  leaf.receiveShadow = true;
  leafGroup.add(leaf);

  const veinMaterial = new THREE.MeshStandardMaterial({ color: 0xa2bd82, roughness: 0.7 });
  curveTube(
    leafGroup,
    [
      new THREE.Vector3(0, 0.04, 0.08),
      new THREE.Vector3(0.23, -0.22, 0.12),
      new THREE.Vector3(0.42, -0.54, 0.12),
      new THREE.Vector3(0, -1.02, 0.08)
    ],
    0.009,
    veinMaterial,
    12,
    4
  );
  leafGroup.userData.sway = randomBetween(0, Math.PI * 2);
  return leafGroup;
}

function addWrap(parent) {
  const wrapMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x8f3156,
    roughness: 0.3,
    metalness: 0.22,
    clearcoat: 0.7,
    clearcoatRoughness: 0.24,
    side: THREE.DoubleSide
  });
  const wrap = new THREE.Mesh(
    new THREE.CylinderGeometry(1.86, 0.37, 3.48, 64, 20, true),
    wrapMaterial
  );
  wrap.position.y = -1.48;
  wrap.castShadow = true;
  wrap.receiveShadow = true;
  parent.add(wrap);

  const panelColors = [0xc45678, 0x903352, 0x70203e, 0xb03c62, 0x82304c, 0xc15476, 0x6f2945, 0x9a3e60];
  for (let panelIndex = 0; panelIndex < panelColors.length; panelIndex += 1) {
    const start = (panelIndex / panelColors.length) * Math.PI * 2;
    const panel = new THREE.Mesh(
      new THREE.CylinderGeometry(
        1.89,
        0.38,
        3.5,
        10,
        12,
        true,
        start,
        (Math.PI * 2) / panelColors.length + 0.035
      ),
      new THREE.MeshPhysicalMaterial({
        color: panelColors[panelIndex],
        roughness: 0.34,
        metalness: 0.16,
        clearcoat: 0.55,
        side: THREE.DoubleSide
      })
    );
    panel.position.y = -1.48;
    panel.castShadow = true;
    panel.receiveShadow = true;
    parent.add(panel);
  }

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.84, 0.055, 10, 72),
    new THREE.MeshStandardMaterial({ color: 0xffc1d0, metalness: 0.18, roughness: 0.33 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.26;
  rim.castShadow = true;
  rim.receiveShadow = true;
  parent.add(rim);

  const satin = new THREE.MeshPhysicalMaterial({
    color: 0xfff5ef,
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.94,
    clearcoatRoughness: 0.12,
    side: THREE.DoubleSide
  });
  const ribbonBand = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.105, 16, 80), satin);
  ribbonBand.rotation.x = Math.PI / 2;
  ribbonBand.position.set(0, -1.18, 0);
  ribbonBand.castShadow = true;
  ribbonBand.receiveShadow = true;
  parent.add(ribbonBand);

  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, -1.16, 1.17);
  parent.add(bowGroup);
  const bowShape = (mirror) => {
    const shape = new THREE.Shape();
    const sign = mirror ? -1 : 1;
    shape.moveTo(0, 0);
    shape.bezierCurveTo(sign * 0.39, 0.37, sign * 1.05, 0.55, sign * 1.22, 0.2);
    shape.bezierCurveTo(sign * 1.4, -0.15, sign * 0.86, -0.38, sign * 0.51, -0.25);
    shape.bezierCurveTo(sign * 0.24, -0.16, sign * 0.14, -0.03, 0, 0);
    return shape;
  };
  const extrudeSettings = { depth: 0.075, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.035, bevelThickness: 0.035 };
  for (const mirror of [false, true]) {
    const loop = new THREE.Mesh(new THREE.ExtrudeGeometry(bowShape(mirror), extrudeSettings), satin);
    loop.position.z = 0.08;
    loop.castShadow = true;
    loop.receiveShadow = true;
    bowGroup.add(loop);
    const highlight = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.02, 0.17),
          new THREE.Vector3(mirror ? -0.52 : 0.52, 0.29, 0.18),
          new THREE.Vector3(mirror ? -1.08 : 1.08, 0.27, 0.18)
        ]),
        16,
        0.012,
        5,
        false
      ),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.56 })
    );
    bowGroup.add(highlight);
  }

  const tailShape = (mirror) => {
    const shape = new THREE.Shape();
    const sign = mirror ? -1 : 1;
    shape.moveTo(0, 0);
    shape.bezierCurveTo(sign * 0.13, -0.48, sign * 0.38, -0.98, sign * 0.66, -1.34);
    shape.lineTo(sign * 0.37, -1.24);
    shape.lineTo(sign * 0.22, -1.42);
    shape.bezierCurveTo(sign * 0.02, -0.94, sign * 0.02, -0.42, 0, 0);
    return shape;
  };
  for (const mirror of [false, true]) {
    const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(tailShape(mirror), extrudeSettings), satin);
    tail.position.set(mirror ? 0.02 : -0.02, -0.08, 0.1);
    tail.rotation.z = mirror ? -0.16 : 0.16;
    tail.castShadow = true;
    tail.receiveShadow = true;
    bowGroup.add(tail);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 16), satin);
  knot.scale.set(1.18, 0.76, 0.64);
  knot.position.set(0, 0, 0.22);
  bowGroup.add(knot);

  return wrap;
}

function createButterfly(parent, scale, phase, radius) {
  const butterfly = new THREE.Group();
  butterfly.scale.setScalar(scale);
  parent.add(butterfly);

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x163855,
    roughness: 0.26,
    metalness: 0.22,
    clearcoat: 0.7
  });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), bodyMaterial);
  body.scale.y = 3.8;
  butterfly.add(body);

  const makeWing = (mirror) => {
    const sign = mirror ? -1 : 1;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(sign * 0.2, 0.28, sign * 0.62, 0.65, sign * 0.92, 0.43);
    shape.bezierCurveTo(sign * 1.12, 0.29, sign * 0.84, -0.06, sign * 0.6, -0.18);
    shape.bezierCurveTo(sign * 0.36, -0.28, sign * 0.17, -0.08, 0, 0);
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(shape, 16),
      new THREE.MeshPhysicalMaterial({
        color: mirror ? 0x147cdf : 0x39b5ff,
        emissive: 0x06315b,
        emissiveIntensity: 0.32,
        roughness: 0.26,
        metalness: 0.16,
        clearcoat: 0.9,
        side: THREE.DoubleSide
      })
    );
    const positions = mesh.geometry.attributes.position;
    for (let index = 0; index < positions.count; index += 1) {
      const x = positions.getX(index);
      const y = positions.getY(index);
      positions.setZ(index, 0.08 + 0.12 * Math.sin(Math.PI * Math.abs(x) / 1.12) * Math.cos(y * 1.8));
    }
    positions.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.position.z = 0.025;
    mesh.userData.side = mirror ? -1 : 1;
    return mesh;
  };

  const leftWing = makeWing(false);
  const rightWing = makeWing(true);
  butterfly.add(leftWing, rightWing);
  butterfly.userData.leftWing = leftWing;
  butterfly.userData.rightWing = rightWing;
  butterfly.userData.phase = phase;
  butterfly.userData.radius = radius;
  butterfly.position.set(Math.sin(phase) * radius, Math.cos(phase) * radius * 0.4 + 0.5, 2);
  return butterfly;
}

function addBouquetGeometry() {
  bouquetGroup = new THREE.Group();
  bouquetGroup.position.y = -0.85;
  bouquetGroup.scale.setScalar(0.001);
  bouquetGroup.rotation.order = "YXZ";
  scene.add(bouquetGroup);

  const stemMaterial = makeStemMaterial();
  const stems = [
    { start: [-0.12, -3.2, -0.12], end: [-1.28, 1.9, -0.18] },
    { start: [0.03, -3.2, 0], end: [-0.08, 2.42, -0.05] },
    { start: [0.13, -3.2, 0.08], end: [1.2, 1.88, -0.12] },
    { start: [-0.02, -3.2, 0.08], end: [0.9, 0.88, 0.22] },
    { start: [-0.04, -3.2, -0.03], end: [-1.1, 0.84, 0.26] },
    { start: [0.07, -3.2, -0.08], end: [0.02, 1.03, 0.38] },
    { start: [0.12, -3.2, 0.04], end: [1.18, 0.75, -0.03] },
    { start: [-0.1, -3.2, -0.04], end: [-1.36, 0.78, -0.08] }
  ];

  for (const stem of stems) {
    const start = new THREE.Vector3(...stem.start);
    const end = new THREE.Vector3(...stem.end);
    const curve = new THREE.QuadraticBezierCurve3(
      start,
      new THREE.Vector3(lerp(start.x, end.x, 0.43) + randomBetween(-0.15, 0.15), -0.25, (start.z + end.z) / 2),
      end
    );
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.035, 7, false), stemMaterial);
    mesh.castShadow = true;
    bouquetGroup.add(mesh);
  }

  const leaves = [
    [-1.05, -2.05, 0.12, -0.62, 0.8], [0.94, -1.98, 0.1, 2.12, 0.86],
    [-0.8, -1.44, 0.34, -0.94, 0.72], [0.74, -1.47, 0.35, 2.28, 0.78],
    [-1.19, -0.77, 0.14, -0.56, 0.64], [1.08, -0.75, 0.18, 2.63, 0.69],
    [-1.58, 0.92, 0.48, -0.82, 0.58], [1.55, 0.95, 0.46, 2.4, 0.6],
    [-1.42, 0.14, 0.86, 2.4, 0.62], [1.42, 0.14, 0.86, -0.5, 0.62],
    [-0.62, -0.45, 0.52, -0.7, 0.55], [0.51, -0.39, 0.56, 2.5, 0.62],
    [-1.5, 0.04, -0.12, -0.56, 0.6], [1.45, 0.14, -0.08, 2.42, 0.6],
    [-0.56, 0.72, -0.15, -0.82, 0.49], [0.68, 0.8, -0.15, 2.24, 0.53],
    [-1.26, -0.12, 0.45, -0.82, 0.56], [1.2, -0.02, 0.42, 2.2, 0.58]
  ];
  const leafMeshes = leaves.map((leaf) =>
    createLeaf(bouquetGroup, leaf.slice(0, 3), leaf[3], leaf[4], 0x356b3b)
  );

  addWrap(bouquetGroup);

  const lilyHeads = [
    addSpottedLily(bouquetGroup, [-1.28, 2.02, 0.02], 0.95, [0.02, 0.11, 0.28]),
    addSpottedLily(bouquetGroup, [-0.12, 2.73, 0.12], 1.13, [-0.05, -0.06, -0.05]),
    addSpottedLily(bouquetGroup, [1.2, 2.02, 0], 0.97, [0.03, -0.12, -0.29])
  ];

  const berries = [
    [-1.44, 0.86, 0.48, 0.45, 0xf2e5d2, 0xd9c4a8],
    [-0.72, 0.55, 0.55, 0.43, 0x4d152d, 0x8b2947],
    [0.02, 1.12, 0.63, 0.46, 0xf8ead7, 0xe0c6a9],
    [0.77, 0.57, 0.53, 0.45, 0x4d152d, 0x8b2947],
    [1.45, 0.88, 0.42, 0.42, 0xf5e7d4, 0xdac2a8],
    [-1.02, 1.38, -0.04, 0.38, 0x4d152d, 0x8b2947],
    [1.03, 1.36, -0.03, 0.38, 0xf5e8d8, 0xdac6af]
  ];
  const pompomFlowers = berries.map((berry) =>
    createPompomGroup(bouquetGroup, berry.slice(0, 3), berry[3], berry[4], berry[5])
  );

  const miniFlowerPositions = [
    [-1.62, 3.34, 0.88], [0.02, 3.82, 0.88], [1.61, 3.34, 0.88]
  ];
  const miniFlowers = miniFlowerPositions.map((position, index) =>
    createMiniFlower(bouquetGroup, position, index === 1 ? 0.84 : 0.72)
  );

  for (let index = 0; index < miniFlowerPositions.length; index += 1) {
    const [x, y, z] = miniFlowerPositions[index];
    curveTube(
      bouquetGroup,
      [
        new THREE.Vector3(x, y - 0.16, z - 0.08),
        new THREE.Vector3(x * 0.92, y - 0.7, z - 0.12),
        new THREE.Vector3(x * 0.72, y - 1.35, -0.1)
      ],
      0.022,
      stemMaterial,
      16,
      5
    );
  }

  const bloomables = [...lilyHeads, ...pompomFlowers, ...miniFlowers, ...leafMeshes];
  for (const item of bloomables) {
    item.userData.targetScale = item.scale.clone();
    item.scale.multiplyScalar(0.001);
  }
}

function createFormationParticles() {
  const count = window.innerWidth < 700 ? 1700 : 2800;
  const positions = new Float32Array(count * 3);
  const destinations = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const part = Math.random();
    let x;
    let y;
    let z;

    if (part < 0.64) {
      y = randomBetween(1.05, 4.05);
      const width = 0.52 + Math.sin(((y - 1.05) / 3) * Math.PI) * 1.05;
      x = randomBetween(-width, width);
      z = randomBetween(-0.82, 0.95);
    } else if (part < 0.86) {
      y = randomBetween(-3.1, -0.2);
      const fraction = (y + 3.1) / 2.9;
      const width = 0.38 + fraction * 1.37;
      x = randomBetween(-width, width);
      z = randomBetween(-0.45, 0.65);
    } else {
      x = randomBetween(-1.65, 1.65);
      y = randomBetween(-3.25, 0.7);
      z = randomBetween(-0.15, 0.65);
    }

    const index = i * 3;
    destinations[index] = x;
    destinations[index + 1] = y - 0.85;
    destinations[index + 2] = z;
    positions[index] = x * 2.2 + randomBetween(-3.3, 3.3);
    positions[index + 1] = randomBetween(-5.4, 5.4);
    positions[index + 2] = randomBetween(-3.6, 3.6);
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aDestination", new THREE.BufferAttribute(destinations, 3));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 16);

  const material = new THREE.PointsMaterial({
    map: sparkTexture,
    color: 0xffd4e4,
    size: window.innerWidth < 700 ? 0.036 : 0.032,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  formationParticles = new THREE.Points(geometry, material);
  formationParticles.renderOrder = 4;
  scene.add(formationParticles);
}

function createAmbientParticles() {
  const count = window.innerWidth < 700 ? 720 : 1200;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color(0xffd5e0),
    new THREE.Color(0xffecc8),
    new THREE.Color(0x9edcff),
    new THREE.Color(0xf6a0c0)
  ];

  for (let i = 0; i < count; i += 1) {
    const index = i * 3;
    positions[index] = randomBetween(-10, 10);
    positions[index + 1] = randomBetween(-7, 7);
    positions[index + 2] = randomBetween(-5, 4);
    const color = palette[Math.floor(Math.random() * palette.length)];
    colors[index] = color.r;
    colors[index + 1] = color.g;
    colors[index + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 18);

  const material = new THREE.PointsMaterial({
    map: sparkTexture,
    size: window.innerWidth < 700 ? 0.042 : 0.037,
    vertexColors: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  ambientParticles = new THREE.Points(geometry, material);
  ambientParticles.renderOrder = 1;
  scene.add(ambientParticles);
}

function createAccentSparkles() {
  const count = window.innerWidth < 700 ? 52 : 96;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let index = 0; index < count; index += 1) {
    const offset = index * 3;
    positions[offset] = randomBetween(-2.2, 2.2);
    positions[offset + 1] = randomBetween(-3.1, 4.25) - 0.85;
    positions[offset + 2] = randomBetween(0.65, 1.65);
    phases[index] = randomBetween(0, Math.PI * 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);
  const material = new THREE.PointsMaterial({
    map: sparkTexture,
    color: 0xfff0d7,
    size: window.innerWidth < 700 ? 0.09 : 0.075,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  accentSparkles = new THREE.Points(geometry, material);
  accentSparkles.renderOrder = 5;
  scene.add(accentSparkles);
}

let scene;

function initScene() {
  if (!window.THREE) {
    document.getElementById("webglMessage").hidden = false;
    return;
  }

  sparkTexture = makeSparkTexture();

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: window.innerWidth > 700,
      powerPreference: "high-performance"
    });
  } catch (error) {
    document.getElementById("webglMessage").hidden = false;
    console.error("Could not initialize the WebGL bouquet renderer.", error);
    return;
  }

  hasWebGL = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 1.85));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  setupGlowPass();

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.018);
  camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 80);
  camera.position.set(0, 0.15, 13.7);

  scene.add(new THREE.HemisphereLight(0xffd9e3, 0x17121a, 0.36));
  const keyLight = new THREE.DirectionalLight(0xffd7df, 0.95);
  keyLight.position.set(-4, 7, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 22;
  scene.add(keyLight);

  const fillLight = new THREE.PointLight(0xff86ac, 3.4, 12, 2);
  fillLight.position.set(4, 1.7, 4);
  scene.add(fillLight);
  const leafLight = new THREE.PointLight(0x9fcfa1, 1.4, 8, 2);
  leafLight.position.set(-4, -1.3, 2);
  scene.add(leafLight);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4.4;
  floor.position.z = -1.4;
  floor.receiveShadow = true;
  scene.add(floor);

  addBouquetGeometry();
  createFormationParticles();
  createAmbientParticles();
  createAccentSparkles();
  butterflies = [
    createButterfly(scene, 0.62, 0.3, 3.25),
    createButterfly(scene, 0.43, 2.8, 3.8),
    createButterfly(scene, 0.52, 4.9, 3.1)
  ];

  startTime = performance.now();
  animationFrame = requestAnimationFrame(renderFrame);
}

function updateFormation(progress, elapsed) {
  const geometry = formationParticles.geometry;
  const positions = geometry.attributes.position.array;
  const destinations = geometry.attributes.aDestination.array;
  const phases = geometry.attributes.aPhase.array;
  const eased = 1 - Math.pow(1 - progress, 3);
  const count = phases.length;

  if (reducedMotion.matches) {
    for (let i = 0; i < count; i += 1) {
      const offset = i * 3;
      positions[offset] = destinations[offset];
      positions[offset + 1] = destinations[offset + 1];
      positions[offset + 2] = destinations[offset + 2];
    }
    geometry.attributes.position.needsUpdate = true;
    formationParticles.material.opacity = 1;
    return;
  }

  for (let i = 0; i < count; i += 1) {
    const offset = i * 3;
    const shimmer = progress >= 1 ? 0.012 : 0;
    positions[offset] = lerp(positions[offset], destinations[offset], eased * 0.032) +
      Math.sin(elapsed * 1.2 + phases[i]) * shimmer;
    positions[offset + 1] = lerp(positions[offset + 1], destinations[offset + 1], eased * 0.032) +
      Math.cos(elapsed * 0.8 + phases[i]) * shimmer;
    positions[offset + 2] = lerp(positions[offset + 2], destinations[offset + 2], eased * 0.032);
  }

  geometry.attributes.position.needsUpdate = true;
  formationParticles.material.opacity = Math.min(1, progress * 1.6);
}

function renderFrame(now) {
  if (!hasWebGL) return;
  if (!reducedMotion.matches) animationFrame = requestAnimationFrame(renderFrame);
  const elapsed = (now - startTime) / 1000;
  const bloomProgress = reducedMotion.matches ? 1 : clamp(elapsed / formationDuration, 0, 1);

  if (formationParticles) updateFormation(bloomProgress, elapsed);

  const fitScale = window.innerWidth < 700 ? 0.74 : 0.78;
  const grow = reducedMotion.matches ? fitScale : fitScale * (0.015 + 0.985 * (1 - Math.pow(1 - bloomProgress, 2)));
  bouquetGroup.scale.setScalar(grow);

  for (const child of bouquetGroup.children) {
    if (!child.userData.targetScale) continue;
    const phase = child.userData.bloomPhase || 0;
    const stagger = clamp((elapsed - phase * 0.26) / (formationDuration * 0.55), 0, 1);
    const bloom = reducedMotion.matches ? 1 : 1 - Math.pow(1 - stagger, 3);
    child.scale.copy(child.userData.targetScale).multiplyScalar(Math.max(0.001, bloom));
    if (child.userData.sway !== undefined && !reducedMotion.matches) {
      child.rotation.z = child.userData.baseRotation +
        Math.sin(elapsed * 0.72 + child.userData.sway) * 0.035;
    }
    if (child.userData.petals && !reducedMotion.matches) {
      child.userData.petals.forEach((petal) => {
        petal.rotation.z = petal.userData.baseRotation +
          Math.sin(elapsed * 0.7 + petal.userData.swayPhase) * 0.008;
      });
    }
  }

  if (!reducedMotion.matches) {
    const targetY = pointerX * 0.22 + dragRotationY;
    const targetX = -pointerY * 0.1 + dragRotationX;
    bouquetGroup.rotation.y += (targetY + Math.sin(elapsed * 0.24) * 0.045 - bouquetGroup.rotation.y) * 0.025;
    bouquetGroup.rotation.x += (targetX - bouquetGroup.rotation.x) * 0.025;
    ambientParticles.rotation.y = Math.sin(elapsed * 0.025) * 0.018;
    ambientParticles.rotation.x = Math.cos(elapsed * 0.018) * 0.01;
    accentSparkles.material.opacity = 0.58 + Math.sin(elapsed * 1.8) * 0.2;
    accentSparkles.rotation.y = Math.sin(elapsed * 0.2) * 0.025;

    butterflies.forEach((butterfly, index) => {
      const phase = elapsed * (0.45 + index * 0.045) + butterfly.userData.phase;
      const radius = butterfly.userData.radius;
      butterfly.position.set(
        Math.sin(phase) * radius,
        Math.cos(phase * 0.8) * 1.5 + 0.45 + Math.sin(elapsed * 0.64 + index) * 0.14,
        1.8 + Math.cos(phase * 1.2) * 1.15
      );
      butterfly.rotation.y = Math.sin(phase) * 0.42;
      butterfly.rotation.z = Math.cos(phase) * 0.13;
      const flap = Math.sin(elapsed * 18 + index * 2) * 0.8;
      butterfly.userData.leftWing.rotation.y = flap;
      butterfly.userData.rightWing.rotation.y = -flap;
    });
  }

  renderWithGlow();
}

function resizeScene() {
  if (!hasWebGL) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 1.85));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  resizeGlowTargets();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.position.z = window.innerWidth < 700 ? 15.8 : 13.7;
  camera.fov = window.innerWidth < 700 ? 39 : 36;
  camera.updateProjectionMatrix();
  if (reducedMotion.matches) renderWithGlow();
}

function replayBloom() {
  closeMessage();
  if (!hasWebGL) return;
  const positions = formationParticles.geometry.attributes.position.array;
  const destinations = formationParticles.geometry.attributes.aDestination.array;
  const phases = formationParticles.geometry.attributes.aPhase.array;
  for (let i = 0; i < phases.length; i += 1) {
    const offset = i * 3;
    positions[offset] = destinations[offset] + randomBetween(-3.6, 3.6);
    positions[offset + 1] = destinations[offset + 1] + randomBetween(-4.3, 4.3);
    positions[offset + 2] = destinations[offset + 2] + randomBetween(-3.4, 3.4);
  }
  formationParticles.geometry.attributes.position.needsUpdate = true;
  formationParticles.material.opacity = 0;
  bouquetGroup.scale.setScalar(0.001);
  bouquetGroup.children.forEach((child) => {
    if (child.userData.targetScale) child.scale.multiplyScalar(0.001);
  });
  startTime = performance.now();
  if (reducedMotion.matches) renderFrame(startTime);
}

function openMessage() {
  document.getElementById("messageTitle").textContent = giftMessage.title;
  document.getElementById("personalMessage").textContent = giftMessage.body;
  document.getElementById("messageSignoff").textContent = giftMessage.signoff;
  messageOverlay.classList.add("is-open");
  messageOverlay.setAttribute("aria-hidden", "false");
  surpriseButton.setAttribute("aria-expanded", "true");
  window.setTimeout(() => closeButton.focus(), 150);
}

function closeMessage() {
  messageOverlay.classList.remove("is-open");
  messageOverlay.setAttribute("aria-hidden", "true");
  surpriseButton.setAttribute("aria-expanded", "false");
  surpriseButton.focus();
}

function pointerMove(event) {
  if (reducedMotion.matches || dragging) return;
  pointerX = clamp((event.clientX / window.innerWidth - 0.5) * 2, -1, 1);
  pointerY = clamp((event.clientY / window.innerHeight - 0.5) * 2, -1, 1);
}

function pointerDown(event) {
  if (!hasWebGL || event.target !== canvas) return;
  dragging = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
}

function pointerDrag(event) {
  if (!dragging || reducedMotion.matches) return;
  dragRotationY += (event.clientX - dragStartX) * 0.006;
  dragRotationX = clamp(dragRotationX + (event.clientY - dragStartY) * 0.004, -0.3, 0.3);
  dragStartX = event.clientX;
  dragStartY = event.clientY;
}

function pointerUp() {
  dragging = false;
}

surpriseButton.addEventListener("click", openMessage);
closeButton.addEventListener("click", closeMessage);
replayButton.addEventListener("click", replayBloom);
messageOverlay.addEventListener("click", (event) => {
  if (event.target === messageOverlay) closeMessage();
});
document.addEventListener("keydown", (event) => {
  if (!messageOverlay.classList.contains("is-open")) return;
  if (event.key === "Escape") {
    closeMessage();
    return;
  }
  if (event.key === "Tab") {
    const activeElement = document.activeElement;
    if (activeElement !== closeButton && activeElement !== replayButton) {
      event.preventDefault();
      (event.shiftKey ? replayButton : closeButton).focus();
    } else if (event.shiftKey && activeElement === closeButton) {
      event.preventDefault();
      replayButton.focus();
    } else if (!event.shiftKey && activeElement === replayButton) {
      event.preventDefault();
      closeButton.focus();
    }
  }
});
window.addEventListener("pointermove", pointerMove, { passive: true });
canvas.addEventListener("pointerdown", pointerDown);
canvas.addEventListener("pointermove", pointerDrag);
canvas.addEventListener("pointerup", pointerUp);
canvas.addEventListener("pointercancel", pointerUp);
window.addEventListener("resize", resizeScene, { passive: true });
window.addEventListener("pagehide", () => cancelAnimationFrame(animationFrame), { once: true });

initScene();
