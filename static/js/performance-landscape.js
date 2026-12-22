/* ============================================================================
   performance-landscape.js — Signature Interactive 3D Mountain Landscape
   One continuous connected topographic terrain representing all seven CPU
   scheduling algorithms using Three.js + custom GLSL contour shader.
   ============================================================================ */

(function (global) {
  'use strict';

  // Seven recognizable peak regions arranged so none occlude each other from default camera.
  const PEAK_LAYOUT = [
    { id: 'FCFS', shortName: 'FCFS', x: -11.4, z: -3.6, sx: 3.1, sz: 2.9 },
    { id: 'SJF', shortName: 'SJF', x: -3.8, z: -5.4, sx: 3.05, sz: 2.9 },
    { id: 'SRTF', shortName: 'SRTF', x: 4.1, z: -5.1, sx: 3.1, sz: 2.9 },
    { id: 'RR', shortName: 'Round Robin', x: 10.9, z: -2.9, sx: 3.15, sz: 2.95 },
    { id: 'PRIORITY', shortName: 'Priority', x: -6.1, z: 4.5, sx: 3.1, sz: 2.95 },
    { id: 'PRIORITY_PREEMPTIVE', shortName: 'Priority (P)', x: 0.9, z: 4.6, sx: 3.15, sz: 2.95 },
    { id: 'PRIORITY_RR', shortName: 'Priority + RR', x: 8.1, z: 3.9, sx: 3.15, sz: 2.95 },
  ];

  const DEFAULT_CAMERA_POS = { x: 1.2, y: 21.8, z: 33.8 };
  const DEFAULT_TARGET = { x: 1.4, y: 1.6, z: 0.2 };
  const MAX_PEAK_HEIGHT = 7.2;
  const MIN_DATA_HEIGHT = 1.05;

  const VERTEX_SHADER = `
    uniform float uHeights[7];
    uniform float uScores[7];
    uniform vec2 uPeakPos[7];
    uniform vec2 uPeakSpread[7];
    uniform float uHasData;

    varying float vElevation;
    varying float vScore;
    varying float vDominantWeight;
    varying vec3 vWorldPos;
    varying vec3 vNormalDir;
    varying float vWeights[7];

    float evalTerrain(vec2 p, out float outScore, out float outWeights[7], out float outMaxW) {
      float h = 0.0;
      float weightedScore = 0.0;
      float totalW = 0.0;
      float maxW = 0.0;

      // Subtle deterministic ridge noise so peaks look geological and connected.
      float ridgeA = sin(p.x * 0.58 + p.y * 0.34) * cos(p.y * 0.52 - p.x * 0.27);
      float ridgeB = sin(p.x * 1.12 - p.y * 0.85) * 0.4;
      float ridgeDetail = (ridgeA * 0.55 + ridgeB * 0.35);

      for (int i = 0; i < 7; i++) {
        vec2 d = (p - uPeakPos[i]) / uPeakSpread[i];
        float r2 = dot(d, d);
        float w = exp(-r2 * 1.08);
        outWeights[i] = w;
        if (w > maxW) maxW = w;

        // Slightly sharper peak crest while keeping sweeping saddles between regions.
        float shaped = pow(w, 1.24);
        float lobe = uHeights[i] * shaped;
        // Connect neighboring peaks softly with gentle ridges when data exists.
        lobe += uHasData * uHeights[i] * 0.14 * w * (0.35 + 0.65 * (0.5 + 0.5 * ridgeDetail));
        h += lobe;

        weightedScore += uScores[i] * w;
        totalW += w;
      }

      // Very gentle connecting foothills (strictly zero when no data is loaded).
      float valleyFloor = uHasData * (0.28 + 0.2 * ridgeA * maxW);
      outMaxW = maxW;
      outScore = totalW > 0.001 ? clamp(weightedScore / totalW, 0.0, 1.0) : 0.0;
      return max(0.0, h + valleyFloor * smoothstep(0.0, 0.65, maxW));
    }

    void main() {
      vec3 pos = position;
      vec2 p = pos.xz;

      float score;
      float maxW;
      float wArr[7];
      float elev = evalTerrain(p, score, wArr, maxW);

      // Finite-difference normal for crisp dynamic mountain lighting.
      float eps = 0.22;
      float dummyS, dummyM;
      float dummyW[7];
      float hL = evalTerrain(p + vec2(-eps, 0.0), dummyS, dummyW, dummyM);
      float hR = evalTerrain(p + vec2(eps, 0.0), dummyS, dummyW, dummyM);
      float hD = evalTerrain(p + vec2(0.0, -eps), dummyS, dummyW, dummyM);
      float hU = evalTerrain(p + vec2(0.0, eps), dummyS, dummyW, dummyM);

      vec3 norm = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));

      pos.y = elev;
      vElevation = elev;
      vScore = score;
      vDominantWeight = maxW;
      vNormalDir = norm;
      for (int i = 0; i < 7; i++) {
        vWeights[i] = wArr[i];
      }

      vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
      vWorldPos = worldPosition.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `;

  const FRAGMENT_SHADER = `
    uniform float uHasData;
    uniform float uHighlights[7];
    uniform float uSelected[7];
    uniform float uDimAmount;
    uniform float uTime;

    varying float vElevation;
    varying float vScore;
    varying float vDominantWeight;
    varying vec3 vWorldPos;
    varying vec3 vNormalDir;
    varying float vWeights[7];

    vec3 perfRamp(float t) {
      vec3 lowCol  = vec3(0.29, 0.31, 0.58); // muted indigo-violet
      vec3 midCol  = vec3(0.18, 0.62, 0.56); // scientific teal
      vec3 highCol = vec3(0.28, 0.84, 0.91); // cyan
      vec3 peakCol = vec3(0.96, 0.72, 0.38); // warm amber summit

      if (t < 0.42) {
        return mix(lowCol, midCol, t / 0.42);
      } else if (t < 0.78) {
        return mix(midCol, highCol, (t - 0.42) / 0.36);
      }
      return mix(highCol, peakCol, (t - 0.78) / 0.22);
    }

    void main() {
      vec3 n = normalize(vNormalDir);
      vec3 lightDir = normalize(vec3(0.45, 0.82, 0.38));
      vec3 rimDir = normalize(vec3(-0.6, 0.35, -0.7));
      vec3 viewDir = normalize(cameraPosition - vWorldPos);

      float diff = max(dot(n, lightDir), 0.0);
      float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0) * max(dot(n, rimDir) + 0.4, 0.0);

      // Subtle base grid on the valley floor for scientific precision.
      float gridX = abs(fract(vWorldPos.x * 0.5 - 0.5) - 0.5) / fwidth(vWorldPos.x * 0.5);
      float gridZ = abs(fract(vWorldPos.z * 0.5 - 0.5) - 0.5) / fwidth(vWorldPos.z * 0.5);
      float gridLine = 1.0 - min(min(gridX, gridZ), 1.0);

      vec3 valleyCol = vec3(0.055, 0.086, 0.165);
      vec3 gridCol = vec3(0.16, 0.28, 0.44);

      if (uHasData < 0.01) {
        // Resting completely flat topographic wireframe plane before real simulation data.
        vec3 base = mix(valleyCol, gridCol, gridLine * 0.42);
        float edgeFade = smoothstep(21.0, 9.0, length(vWorldPos.xz * vec2(0.76, 1.05)));
        gl_FragColor = vec4(base * (0.45 + 0.55 * edgeFade), 1.0);
        return;
      }

      // Compute peak focus (hover/selection) blend from dominant region weights.
      float focusAmt = 0.0;
      float selectedAmt = 0.0;
      float sumW = 0.0;
      for (int i = 0; i < 7; i++) {
        focusAmt += uHighlights[i] * vWeights[i];
        selectedAmt += uSelected[i] * vWeights[i];
        sumW += vWeights[i];
      }
      if (sumW > 0.001) {
        focusAmt = clamp(focusAmt / max(sumW, 0.25), 0.0, 1.0);
        selectedAmt = clamp(selectedAmt / max(sumW, 0.25), 0.0, 1.0);
      }

      float normH = clamp(vElevation / 8.1, 0.0, 1.0);
      vec3 slopeColor = perfRamp(clamp(vScore * 0.72 + normH * 0.34, 0.0, 1.0));
      vec3 baseColor = mix(valleyCol, slopeColor, smoothstep(0.04, 0.52, vDominantWeight + normH * 0.55));

      // Directional + hemisphere shading.
      vec3 lit = baseColor * (0.42 + 0.62 * diff) + vec3(0.16, 0.36, 0.52) * rim * 0.42;

      // Topographic contour lines (anti-aliased).
      float contourFreq = 1.65;
      float cCoord = vElevation * contourFreq;
      float cLine = abs(fract(cCoord - 0.5) - 0.5) / max(fwidth(cCoord), 0.0001);
      float contourMask = (1.0 - min(cLine, 1.0)) * smoothstep(0.12, 0.65, vElevation);

      vec3 contourColor = mix(vec3(0.32, 0.78, 0.90), vec3(0.98, 0.80, 0.46), smoothstep(0.65, 1.0, normH));
      float contourStrength = 0.28 + focusAmt * 0.48 + selectedAmt * 0.36;
      lit = mix(lit, contourColor, contourMask * contourStrength);

      // Subtle valley reference grid.
      float valleyMask = 1.0 - smoothstep(0.1, 0.65, vDominantWeight);
      lit = mix(lit, gridCol, gridLine * valleyMask * 0.35);

      // Summit warm crest glow for highest peaks.
      float summitGlow = smoothstep(0.68, 0.98, normH) * smoothstep(0.55, 0.95, vScore);
      lit += vec3(0.95, 0.72, 0.35) * summitGlow * 0.22;

      // Hover / Selection highlight and gentle dimming of non-focused peaks.
      float dimFactor = mix(1.0, mix(0.64, 1.12, clamp(focusAmt + selectedAmt * 0.85, 0.0, 1.0)), uDimAmount);
      lit *= dimFactor;
      lit += vec3(0.12, 0.38, 0.46) * focusAmt * 0.26;
      lit += vec3(0.18, 0.44, 0.52) * selectedAmt * 0.22;

      // Soft radial fog into deep navy background.
      float distFog = smoothstep(23.0, 11.5, length(vWorldPos.xz * vec2(0.72, 1.02)));
      vec3 fogCol = vec3(0.027, 0.043, 0.086);
      vec3 finalCol = mix(fogCol, lit, clamp(distFog, 0.0, 1.0));

      gl_FragColor = vec4(finalCol, 1.0);
    }
  `;

  function isWebGLAvailable() {
    try {
      const c = document.createElement('canvas');
      return Boolean(
        window.WebGLRenderingContext &&
        (c.getContext('webgl') || c.getContext('experimental-webgl')) &&
        typeof THREE !== 'undefined' &&
        typeof THREE.OrbitControls !== 'undefined'
      );
    } catch (_e) {
      return false;
    }
  }

  class PerformanceLandscape {
    constructor(opts) {
      this.container = document.getElementById(opts.containerId);
      this.labelsContainer = document.getElementById(opts.labelsId);
      this.tooltip = document.getElementById(opts.tooltipId);
      this.onSelect = opts.onSelect || (() => {});
      this.onHover = opts.onHover || (() => {});

      this.available = isWebGLAvailable();
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.hasData = false;
      this.items = []; // normalized algorithm entries matching PEAK_LAYOUT order
      this.metricMeta = null;

      this.currentHeights = new Array(7).fill(0);
      this.targetHeights = new Array(7).fill(0);
      this.currentScores = new Array(7).fill(0);
      this.targetScores = new Array(7).fill(0);
      this.highlightVals = new Array(7).fill(0);
      this.selectedVals = new Array(7).fill(0);

      this.hoveredIdx = -1;
      this.selectedIdx = -1;
      this.dimAmount = 0;

      this.rafId = null;
      this.resizeObserver = null;
      this.cameraAnim = null;
      this.beacons = [];
      this.labelEls = [];
      this.pointer = { x: 0, y: 0, clientX: 0, clientY: 0, inside: false };

      if (this.available) {
        this._initScene();
      }
    }

    _initScene() {
      const w = this.container.clientWidth || 960;
      const h = this.container.clientHeight || 600;

      this.scene = new THREE.Scene();
      this.scene.background = null; // lets CSS radial backdrop shine softly around fogged terrain

      this.camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 160);
      this.camera.position.set(DEFAULT_CAMERA_POS.x, DEFAULT_CAMERA_POS.y, DEFAULT_CAMERA_POS.z);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.container.insertBefore(this.renderer.domElement, this.labelsContainer);

      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.target.set(DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.enablePan = false;
      this.controls.minDistance = 12;
      this.controls.maxDistance = 48;
      this.controls.minPolarAngle = 0.35;
      this.controls.maxPolarAngle = Math.PI * 0.44;
      this.controls.update();

      // Continuous connected terrain plane
      this.terrainGeo = new THREE.PlaneGeometry(36, 26, 128, 92);
      this.terrainGeo.rotateX(-Math.PI / 2);

      this.uniforms = {
        uHeights: { value: this.currentHeights.slice() },
        uScores: { value: this.currentScores.slice() },
        uPeakPos: { value: PEAK_LAYOUT.map((p) => new THREE.Vector2(p.x, p.z)) },
        uPeakSpread: { value: PEAK_LAYOUT.map((p) => new THREE.Vector2(p.sx, p.sz)) },
        uHasData: { value: 0.0 },
        uHighlights: { value: this.highlightVals.slice() },
        uSelected: { value: this.selectedVals.slice() },
        uDimAmount: { value: 0.0 },
        uTime: { value: 0.0 },
      };

      this.terrainMat = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        extensions: { derivatives: true },
        side: THREE.FrontSide,
      });

      this.terrainMesh = new THREE.Mesh(this.terrainGeo, this.terrainMat);
      this.scene.add(this.terrainMesh);

      // Subtle wireframe overlay slightly elevated? Not needed — GLSL contour lines are razor sharp!

      // Summit beacon stems + glowing summit spheres + projected HTML labels
      const pipGeo = new THREE.SphereGeometry(0.18, 16, 16);
      PEAK_LAYOUT.forEach((peak, idx) => {
        const stemMat = new THREE.LineBasicMaterial({
          color: 0x48d6e8,
          transparent: true,
          opacity: 0.0,
        });
        const stemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(peak.x, 0, peak.z),
          new THREE.Vector3(peak.x, 0.9, peak.z),
        ]);
        const stem = new THREE.Line(stemGeo, stemMat);
        this.scene.add(stem);

        const pipMat = new THREE.MeshBasicMaterial({
          color: 0x48d6e8,
          transparent: true,
          opacity: 0.0,
        });
        const pip = new THREE.Mesh(pipGeo, pipMat);
        pip.position.set(peak.x, 0.9, peak.z);
        this.scene.add(pip);

        // Invisible hit cone helper for effortless raycasting around summits
        const hitGeo = new THREE.ConeGeometry(2.8, 1.0, 12);
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitMesh = new THREE.Mesh(hitGeo, hitMat);
        hitMesh.position.set(peak.x, 0.5, peak.z);
        hitMesh.userData = { peakIndex: idx };
        this.scene.add(hitMesh);

        this.beacons.push({ stem, stemMat, pip, pipMat, hitMesh, peak });

        const lbl = document.createElement('div');
        lbl.className = 'mountain-label';
        lbl.hidden = true;
        this.labelsContainer.appendChild(lbl);
        this.labelEls.push(lbl);
      });

      this.raycaster = new THREE.Raycaster();
      this._bindEvents();
      this._startLoop();
    }

    _bindEvents() {
      const dom = this.renderer.domElement;

      this._onMove = (e) => {
        const rect = dom.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.pointer.clientX = e.clientX;
        this.pointer.clientY = e.clientY;
        this.pointer.inside = true;
        this._updateRaycast();
      };

      this._onLeave = () => {
        this.pointer.inside = false;
        if (this.hoveredIdx !== -1) {
          this.hoveredIdx = -1;
          this.tooltip.hidden = true;
          this.onHover(null);
        }
      };

      this._onDown = (e) => {
        this._downPos = { x: e.clientX, y: e.clientY };
      };

      this._onUp = (e) => {
        if (!this._downPos) return;
        const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
        if (dist < 6 && this.hasData) {
          this._updateRaycast();
          if (this.hoveredIdx >= 0 && this.items[this.hoveredIdx]) {
            this.selectAlgorithm(this.items[this.hoveredIdx].algorithmId, true);
          }
        }
      };

      dom.addEventListener('pointermove', this._onMove);
      dom.addEventListener('pointerleave', this._onLeave);
      dom.addEventListener('pointerdown', this._onDown);
      dom.addEventListener('pointerup', this._onUp);

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    _computeHeightAtPeak(idx) {
      // Matches shader formula closely so beacons & labels sit right on each summit.
      const peak = PEAK_LAYOUT[idx];
      let h = 0;
      let maxW = 0;
      for (let i = 0; i < 7; i++) {
        const p = PEAK_LAYOUT[i];
        const dx = (peak.x - p.x) / p.sx;
        const dz = (peak.z - p.z) / p.sz;
        const w = Math.exp(-(dx * dx + dz * dz) * 1.08);
        if (w > maxW) maxW = w;
        const ridgeA = Math.sin(peak.x * 0.58 + peak.z * 0.34) * Math.cos(peak.z * 0.52 - peak.x * 0.27);
        const ridgeB = Math.sin(peak.x * 1.12 - peak.z * 0.85) * 0.4;
        const ridgeDetail = ridgeA * 0.55 + ridgeB * 0.35;
        h += this.currentHeights[i] * Math.pow(w, 1.24);
        h += (this.hasData ? 1 : 0) * this.currentHeights[i] * 0.14 * w * (0.35 + 0.65 * (0.5 + 0.5 * ridgeDetail));
      }
      if (this.hasData) {
        const ridgeA = Math.sin(peak.x * 0.58 + peak.z * 0.34) * Math.cos(peak.z * 0.52 - peak.x * 0.27);
        const valley = 0.28 + 0.2 * ridgeA * maxW;
        h += valley * Math.min(1, maxW / 0.65);
      }
      return Math.max(0, h);
    }

    _updateRaycast() {
      if (!this.hasData || !this.pointer.inside) return;

      this.raycaster.setFromCamera(this.pointer, this.camera);

      // First test summit hit cones directly, then fallback to flat/terrain intersection.
      const hitMeshes = this.beacons.map((b) => b.hitMesh);
      const hits = this.raycaster.intersectObjects(hitMeshes, false);

      let foundIdx = -1;
      if (hits.length > 0) {
        foundIdx = hits[0].object.userData.peakIndex;
      } else {
        const planeHits = this.raycaster.intersectObject(this.terrainMesh, false);
        if (planeHits.length > 0) {
          const pt = planeHits[0].point;
          let bestW = 0;
          PEAK_LAYOUT.forEach((p, idx) => {
            const dx = (pt.x - p.x) / p.sx;
            const dz = (pt.z - p.z) / p.sz;
            const w = Math.exp(-(dx * dx + dz * dz));
            if (w > bestW) {
              bestW = w;
              foundIdx = idx;
            }
          });
          if (bestW < 0.28) foundIdx = -1;
        }
      }

      if (foundIdx !== this.hoveredIdx) {
        this.hoveredIdx = foundIdx;
        this.renderer.domElement.style.cursor = foundIdx >= 0 ? 'pointer' : 'grab';
        this.onHover(foundIdx >= 0 ? this.items[foundIdx] : null);
      }

      if (foundIdx >= 0 && this.items[foundIdx]) {
        const item = this.items[foundIdx];
        const m = this.metricMeta;
        this.tooltip.hidden = false;
        this.tooltip.innerHTML = `
          <div class="tooltip-title">
            <span>${item.algorithmName}</span>
            <span class="rank-pill" style="font-size:10px;padding:1px 6px;">#${item.rank}</span>
          </div>
          <div class="tooltip-row"><span>${m.label}</span><strong>${item.formattedValue}</strong></div>
          <div class="tooltip-row"><span>Normalized Score</span><strong>${(item.normalizedScore * 100).toFixed(1)} / 100</strong></div>
          <div class="tooltip-row"><span>Type</span><strong>${item.algorithmType}</strong></div>
        `;
        const x = Math.min(window.innerWidth - 260, this.pointer.clientX + 16);
        const y = Math.max(66, this.pointer.clientY - 12);
        this.tooltip.style.left = `${x}px`;
        this.tooltip.style.top = `${y}px`;
      } else {
        this.tooltip.hidden = true;
      }
    }

    _scoreColorHex(score) {
      if (score >= 0.85) return 0xf4b860;
      if (score >= 0.55) return 0x48d6e8;
      if (score >= 0.3) return 0x42c6a5;
      return 0x9b8cff;
    }

    _projectLabels() {
      if (!this.hasData) {
        this.labelEls.forEach((el) => { el.hidden = true; });
        return;
      }
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const vec = new THREE.Vector3();

      this.beacons.forEach((b, idx) => {
        const item = this.items[idx];
        const el = this.labelEls[idx];
        if (!item) {
          el.hidden = true;
          return;
        }
        const summitY = this._computeHeightAtPeak(idx);
        vec.set(b.peak.x, summitY + 1.15, b.peak.z);
        vec.project(this.camera);

        if (vec.z > 1) {
          el.hidden = true;
          return;
        }
        const sx = (vec.x * 0.5 + 0.5) * w;
        const sy = (-vec.y * 0.5 + 0.5) * h;

        el.hidden = false;
        el.style.left = `${sx}px`;
        el.style.top = `${sy}px`;

        const isFocused = idx === this.hoveredIdx || idx === this.selectedIdx;
        const anyFocus = this.hoveredIdx >= 0 || this.selectedIdx >= 0;
        el.className = 'mountain-label' +
          (item.rank === 1 ? ' is-best' : '') +
          (isFocused ? ' is-highlighted' : '') +
          (anyFocus && !isFocused ? ' is-dimmed' : '');

        el.innerHTML = `
          <span class="m-tag"><span class="m-rank">#${item.rank}</span>${item.shortName}</span>
          <span class="m-val">${item.formattedValue}</span>
        `;
      });
    }

    _startLoop() {
      const clock = new THREE.Clock();

      const tick = () => {
        this.rafId = requestAnimationFrame(tick);
        const dt = Math.min(clock.getDelta(), 0.05);
        const lerpRate = this.reducedMotion ? 1.0 : Math.min(1.0, dt * 6.5);

        if (this.cameraAnim) {
          this.cameraAnim.t += dt / this.cameraAnim.dur;
          const k = Math.min(1, this.cameraAnim.t);
          const ease = 1 - Math.pow(1 - k, 3);
          this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, ease);
          this.controls.target.lerpVectors(this.cameraAnim.fromTgt, this.cameraAnim.toTgt, ease);
          if (k >= 1) this.cameraAnim = null;
        }

        this.controls.update();

        const targetDim = (this.hoveredIdx >= 0 || this.selectedIdx >= 0) ? 1.0 : 0.0;
        this.dimAmount += (targetDim - this.dimAmount) * Math.min(1, dt * 8);

        for (let i = 0; i < 7; i++) {
          this.currentHeights[i] += (this.targetHeights[i] - this.currentHeights[i]) * lerpRate;
          this.currentScores[i] += (this.targetScores[i] - this.currentScores[i]) * lerpRate;

          const hTarget = i === this.hoveredIdx ? 1.0 : 0.0;
          const sTarget = i === this.selectedIdx ? 1.0 : 0.0;
          this.highlightVals[i] += (hTarget - this.highlightVals[i]) * Math.min(1, dt * 10);
          this.selectedVals[i] += (sTarget - this.selectedVals[i]) * Math.min(1, dt * 8);

          // Update summit beacons and raycast hit cones
          const summitY = this._computeHeightAtPeak(i);
          const b = this.beacons[i];
          const posAttr = b.stem.geometry.attributes.position;
          posAttr.setY(0, summitY);
          posAttr.setY(1, summitY + 0.85);
          posAttr.needsUpdate = true;

          b.pip.position.set(b.peak.x, summitY + 0.85, b.peak.z);
          const colHex = this._scoreColorHex(this.currentScores[i]);
          b.pipMat.color.setHex(colHex);
          b.stemMat.color.setHex(colHex);

          const isActive = i === this.hoveredIdx || i === this.selectedIdx;
          const targetOp = this.hasData ? (isActive ? 0.98 : 0.55) : 0.0;
          b.pipMat.opacity += (targetOp - b.pipMat.opacity) * Math.min(1, dt * 8);
          b.stemMat.opacity += ((targetOp * 0.72) - b.stemMat.opacity) * Math.min(1, dt * 8);
          const pipScale = isActive ? 1.45 : 1.0;
          b.pip.scale.lerp(new THREE.Vector3(pipScale, pipScale, pipScale), Math.min(1, dt * 10));

          const coneH = Math.max(1.2, summitY + 0.6);
          b.hitMesh.scale.set(1, coneH, 1);
          b.hitMesh.position.set(b.peak.x, coneH * 0.5, b.peak.z);
        }

        this.uniforms.uHeights.value = this.currentHeights;
        this.uniforms.uScores.value = this.currentScores;
        this.uniforms.uHighlights.value = this.highlightVals;
        this.uniforms.uSelected.value = this.selectedVals;
        this.uniforms.uDimAmount.value = this.dimAmount;
        this.uniforms.uHasData.value = this.hasData ? 1.0 : 0.0;
        this.uniforms.uTime.value = clock.elapsedTime;

        this.renderer.render(this.scene, this.camera);
        this._projectLabels();
      };

      tick();
    }

    updateData(rankedItems, metricMeta) {
      this.hasData = true;
      this.metricMeta = metricMeta;

      // Map items onto fixed PEAK_LAYOUT positions so each algorithm always owns its mountain.
      this.items = PEAK_LAYOUT.map((slot) => rankedItems.find((it) => it.algorithmId === slot.id) || null);

      this.items.forEach((item, idx) => {
        if (!item) {
          this.targetHeights[idx] = 0;
          this.targetScores[idx] = 0;
        } else {
          this.targetScores[idx] = item.normalizedScore;
          this.targetHeights[idx] = MIN_DATA_HEIGHT + item.normalizedScore * MAX_PEAK_HEIGHT;
        }
      });

      if (!this.available) return;
      if (this.hoveredIdx >= 0 && this.items[this.hoveredIdx]) {
        this._updateRaycast();
      }
    }

    selectAlgorithm(algorithmId, notify = false) {
      const idx = PEAK_LAYOUT.findIndex((p) => p.id === algorithmId);
      this.selectedIdx = idx;
      if (this.tooltip) this.tooltip.hidden = true;
      if (notify && idx >= 0 && this.items[idx]) {
        this.onSelect(this.items[idx]);
      }
    }

    clearSelection() {
      this.selectedIdx = -1;
    }

    resetCamera() {
      if (!this.available) return;
      if (this.reducedMotion) {
        this.camera.position.set(DEFAULT_CAMERA_POS.x, DEFAULT_CAMERA_POS.y, DEFAULT_CAMERA_POS.z);
        this.controls.target.set(DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z);
        this.controls.update();
        return;
      }
      this.cameraAnim = {
        fromPos: this.camera.position.clone(),
        toPos: new THREE.Vector3(DEFAULT_CAMERA_POS.x, DEFAULT_CAMERA_POS.y, DEFAULT_CAMERA_POS.z),
        fromTgt: this.controls.target.clone(),
        toTgt: new THREE.Vector3(DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z),
        t: 0,
        dur: 0.65,
      };
    }

    resize() {
      if (!this.available || !this.container) return;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      if (w <= 0 || h <= 0) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }

    dispose() {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.resizeObserver) this.resizeObserver.disconnect();
      if (!this.available) return;
      const dom = this.renderer.domElement;
      dom.removeEventListener('pointermove', this._onMove);
      dom.removeEventListener('pointerleave', this._onLeave);
      dom.removeEventListener('pointerdown', this._onDown);
      dom.removeEventListener('pointerup', this._onUp);
      this.terrainGeo.dispose();
      this.terrainMat.dispose();
      this.renderer.dispose();
    }
  }

  global.PerformanceLandscape = PerformanceLandscape;
})(window);
