/* ============================================================================
   algorithm-explorer.js — Interactive 3D Space Constellation
   Represents the seven CPU scheduling algorithms as luminous planetary nodes
   connected by conceptual relationship edges in Three.js (with SVG fallback).
   ============================================================================ */

(function (global) {
  'use strict';

  const NODE_POSITIONS = {
    FCFS: { x: -7.8, y: 1.5, z: 1.4, r: 0.72 },
    SJF: { x: -2.8, y: 3.3, z: -1.4, r: 0.74 },
    SRTF: { x: 2.5, y: 2.7, z: -2.2, r: 0.8 },
    RR: { x: -2.6, y: -2.4, z: 2.4, r: 0.78 },
    PRIORITY: { x: 3.9, y: -2.9, z: 1.2, r: 0.72 },
    PRIORITY_PREEMPTIVE: { x: 7.4, y: 0.6, z: -0.4, r: 0.84 },
    PRIORITY_RR: { x: 1.2, y: -0.3, z: 4.9, r: 0.8 },
  };

  // Conceptual scheduling relationships between algorithms.
  const EDGES = [
    ['FCFS', 'SJF'],
    ['SJF', 'SRTF'],
    ['FCFS', 'RR'],
    ['FCFS', 'PRIORITY'],
    ['PRIORITY', 'PRIORITY_PREEMPTIVE'],
    ['PRIORITY', 'PRIORITY_RR'],
    ['RR', 'PRIORITY_RR'],
    ['PRIORITY_PREEMPTIVE', 'PRIORITY_RR'],
    ['SRTF', 'PRIORITY_PREEMPTIVE'],
  ];

  const DEFAULT_CAM = { x: 0.0, y: 4.2, z: 18.0 };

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

  class AlgorithmExplorer {
    constructor(opts) {
      this.container = document.getElementById(opts.containerId);
      this.labelsContainer = document.getElementById(opts.labelsId);
      this.tooltip = document.getElementById(opts.tooltipId);
      this.fallbackWrap = document.getElementById(opts.fallbackId);
      this.svgHost = document.getElementById(opts.svgHostId);
      this.algorithms = opts.algorithms || [];
      this.onSelect = opts.onSelect || (() => {});

      this.available = isWebGLAvailable();
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.nodes = [];
      this.edges = [];
      this.hoveredId = null;
      this.selectedId = null;
      this.rafId = null;
      this.cameraAnim = null;
      this.initialized = false;
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;

      if (!this.available) {
        this.container.hidden = true;
        this.fallbackWrap.hidden = false;
        this._renderSvgFallback();
        return;
      }

      const w = this.container.clientWidth || 960;
      const h = this.container.clientHeight || 620;

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 160);
      this.camera.position.set(DEFAULT_CAM.x, DEFAULT_CAM.y, DEFAULT_CAM.z);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.container.insertBefore(this.renderer.domElement, this.labelsContainer);

      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.enablePan = false;
      this.controls.minDistance = 8;
      this.controls.maxDistance = 30;
      this.controls.update();

      // Restrained star field for scientific depth.
      const starCount = 480;
      const starPos = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        const radius = 26 + Math.random() * 44;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        starPos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        starPos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        starPos[i * 3 + 2] = radius * Math.cos(phi);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      const starMat = new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.14, transparent: true, opacity: 0.55 });
      this.stars = new THREE.Points(starGeo, starMat);
      this.scene.add(this.stars);

      // Subtle lighting
      const ambient = new THREE.AmbientLight(0xffffff, 0.55);
      this.scene.add(ambient);
      const key = new THREE.PointLight(0x48d6e8, 1.4, 48);
      key.position.set(10, 14, 12);
      this.scene.add(key);

      // Delicate orbital reference rings
      [6.2, 9.8].forEach((radius, idx) => {
        const ringGeo = new THREE.RingGeometry(radius - 0.018, radius + 0.018, 96);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x263650,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: idx === 0 ? 0.35 : 0.2,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2 - 0.28;
        this.scene.add(ring);
      });

      // Build planetary nodes
      const byId = {};
      this.algorithms.forEach((alg) => {
        const layout = NODE_POSITIONS[alg.id] || { x: 0, y: 0, z: 0, r: 0.7 };
        const color = new THREE.Color(alg.accentColor || '#48D6E8');
        const group = new THREE.Group();
        group.position.set(layout.x, layout.y, layout.z);

        const coreGeo = new THREE.SphereGeometry(layout.r, 32, 32);
        const coreMat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.38,
          roughness: 0.28,
          metalness: 0.25,
          transparent: true,
          opacity: 1.0,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.userData = { algId: alg.id };
        group.add(core);

        // Soft outer halo shell
        const haloGeo = new THREE.SphereGeometry(layout.r * 1.38, 24, 24);
        const haloMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        group.add(halo);

        // Thin equatorial ring for Preemptive algorithms
        let ring = null;
        if (alg.type === 'Preemptive') {
          const rGeo = new THREE.TorusGeometry(layout.r * 1.48, 0.025, 10, 48);
          const rMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 });
          ring = new THREE.Mesh(rGeo, rMat);
          ring.rotation.x = Math.PI * 0.36;
          ring.rotation.y = Math.random() * 0.6;
          group.add(ring);
        }

        this.scene.add(group);

        const lbl = document.createElement('div');
        lbl.className = 'node-label';
        lbl.textContent = alg.shortName;
        this.labelsContainer.appendChild(lbl);

        const node = { alg, group, core, coreMat, halo, haloMat, ring, lbl, baseY: layout.y, phase: Math.random() * Math.PI * 2 };
        this.nodes.push(node);
        byId[alg.id] = node;
      });

      // Constellation connecting lines
      EDGES.forEach(([aId, bId]) => {
        const a = byId[aId];
        const b = byId[bId];
        if (!a || !b) return;
        const geo = new THREE.BufferGeometry().setFromPoints([
          a.group.position.clone(),
          b.group.position.clone(),
        ]);
        const mat = new THREE.LineBasicMaterial({
          color: 0x3b5882,
          transparent: true,
          opacity: 0.42,
        });
        const line = new THREE.Line(geo, mat);
        this.scene.add(line);
        this.edges.push({ aId, bId, line, mat });
      });

      this.raycaster = new THREE.Raycaster();
      this.pointer = { x: 0, y: 0, clientX: 0, clientY: 0, inside: false };

      this._bindEvents();
      this._startLoop();
    }

    _bindEvents() {
      const dom = this.renderer.domElement;

      dom.addEventListener('pointermove', (e) => {
        const rect = dom.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.pointer.clientX = e.clientX;
        this.pointer.clientY = e.clientY;
        this.pointer.inside = true;
        this._checkHover();
      });

      dom.addEventListener('pointerleave', () => {
        this.pointer.inside = false;
        this.hoveredId = null;
        this.tooltip.hidden = true;
      });

      dom.addEventListener('pointerdown', (e) => {
        this._downPos = { x: e.clientX, y: e.clientY };
      });

      dom.addEventListener('pointerup', (e) => {
        if (!this._downPos) return;
        if (Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y) < 6) {
          this._checkHover();
          if (this.hoveredId) {
            this.selectNode(this.hoveredId);
          }
        }
      });

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    _checkHover() {
      if (!this.pointer.inside) return;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.nodes.map((n) => n.core), false);
      const foundId = hits.length ? hits[0].object.userData.algId : null;
      this.hoveredId = foundId;
      this.renderer.domElement.style.cursor = foundId ? 'pointer' : 'grab';

      if (foundId) {
        const node = this.nodes.find((n) => n.alg.id === foundId);
        const a = node.alg;
        this.tooltip.hidden = false;
        this.tooltip.innerHTML = `
          <div class="tooltip-title"><span>${a.name}</span></div>
          <div style="font-size:10.5px;color:${a.type === 'Preemptive' ? '#48D6E8' : '#42C6A5'};margin-bottom:4px;font-weight:600;text-transform:uppercase;">${a.type}</div>
          <div style="color:#94A3B8;font-size:11.5px;">${a.summary}</div>
        `;
        const x = Math.min(window.innerWidth - 270, this.pointer.clientX + 16);
        const y = Math.max(66, this.pointer.clientY - 10);
        this.tooltip.style.left = `${x}px`;
        this.tooltip.style.top = `${y}px`;
      } else {
        this.tooltip.hidden = true;
      }
    }

    selectNode(algId) {
      this.selectedId = algId;
      this.tooltip.hidden = true;
      const node = this.nodes.find((n) => n.alg.id === algId);
      if (!node) return;
      this.onSelect(node.alg);

      // Gentle camera focus keeping the inspector panel area clear.
      const p = node.group.position;
      const dir = p.clone().normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
      const targetPos = new THREE.Vector3(p.x + 2.5, p.y + 2.2, p.z + 11.5);
      if (!this.reducedMotion) {
        this.cameraAnim = {
          fromPos: this.camera.position.clone(),
          toPos: targetPos,
          fromTgt: this.controls.target.clone(),
          toTgt: new THREE.Vector3(p.x + 1.4, p.y, p.z),
          t: 0,
          dur: 0.7,
        };
      }
    }

    clearSelection() {
      this.selectedId = null;
    }

    resetCamera() {
      if (!this.available) return;
      if (this.reducedMotion) {
        this.camera.position.set(DEFAULT_CAM.x, DEFAULT_CAM.y, DEFAULT_CAM.z);
        this.controls.target.set(0, 0, 0);
        this.controls.update();
        return;
      }
      this.cameraAnim = {
        fromPos: this.camera.position.clone(),
        toPos: new THREE.Vector3(DEFAULT_CAM.x, DEFAULT_CAM.y, DEFAULT_CAM.z),
        fromTgt: this.controls.target.clone(),
        toTgt: new THREE.Vector3(0, 0, 0),
        t: 0,
        dur: 0.65,
      };
    }

    _startLoop() {
      const clock = new THREE.Clock();
      const vec = new THREE.Vector3();

      const tick = () => {
        this.rafId = requestAnimationFrame(tick);
        const dt = Math.min(clock.getDelta(), 0.05);
        const t = clock.elapsedTime;

        if (this.cameraAnim) {
          this.cameraAnim.t += dt / this.cameraAnim.dur;
          const k = Math.min(1, this.cameraAnim.t);
          const ease = 1 - Math.pow(1 - k, 3);
          this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, ease);
          this.controls.target.lerpVectors(this.cameraAnim.fromTgt, this.cameraAnim.toTgt, ease);
          if (k >= 1) this.cameraAnim = null;
        }

        this.controls.update();

        if (!this.reducedMotion) {
          this.stars.rotation.y += dt * 0.012;
        }

        const focusId = this.hoveredId || this.selectedId;
        const connected = new Set();
        if (focusId) {
          connected.add(focusId);
          EDGES.forEach(([a, b]) => {
            if (a === focusId) connected.add(b);
            if (b === focusId) connected.add(a);
          });
        }

        const w = this.container.clientWidth;
        const h = this.container.clientHeight;

        this.nodes.forEach((n) => {
          if (!this.reducedMotion) {
            n.group.position.y = n.baseY + Math.sin(t * 0.7 + n.phase) * 0.14;
            if (n.ring) n.ring.rotation.z += dt * 0.25;
          }

          const isFocus = n.alg.id === focusId;
          const isDim = focusId && !connected.has(n.alg.id);
          const targetEmissive = isFocus ? 0.92 : (isDim ? 0.15 : 0.42);
          const targetHalo = isFocus ? 0.34 : (isDim ? 0.04 : 0.14);
          const targetScale = isFocus ? 1.18 : 1.0;

          n.coreMat.emissiveIntensity += (targetEmissive - n.coreMat.emissiveIntensity) * 0.12;
          n.coreMat.opacity += ((isDim ? 0.42 : 1.0) - n.coreMat.opacity) * 0.12;
          n.haloMat.opacity += (targetHalo - n.haloMat.opacity) * 0.12;
          n.group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.12);

          vec.copy(n.group.position);
          vec.project(this.camera);
          n.lbl.hidden = vec.z > 1;
          n.lbl.style.left = `${(vec.x * 0.5 + 0.5) * w}px`;
          n.lbl.style.top = `${(-vec.y * 0.5 + 0.5) * h}px`;
          n.lbl.className = 'node-label' +
            (isDim ? ' is-dimmed' : '') +
            (n.alg.id === this.selectedId || n.alg.id === this.hoveredId ? ' is-selected' : '');
        });

        this.edges.forEach((edge) => {
          const isHit = focusId && (edge.aId === focusId || edge.bId === focusId);
          const targetOp = focusId ? (isHit ? 0.9 : 0.08) : 0.42;
          edge.mat.opacity += (targetOp - edge.mat.opacity) * 0.12;
          edge.mat.color.setHex(isHit ? 0x48d6e8 : 0x3b5882);

          const a = this.nodes.find((n) => n.alg.id === edge.aId);
          const b = this.nodes.find((n) => n.alg.id === edge.bId);
          const pos = edge.line.geometry.attributes.position;
          pos.setXYZ(0, a.group.position.x, a.group.position.y, a.group.position.z);
          pos.setXYZ(1, b.group.position.x, b.group.position.y, b.group.position.z);
          pos.needsUpdate = true;
        });

        this.renderer.render(this.scene, this.camera);
      };
      tick();
    }

    _renderSvgFallback() {
      const coords = {
        FCFS: [110, 180], SJF: [250, 95], SRTF: [420, 90],
        RR: [250, 270], PRIORITY: [430, 265], PRIORITY_PREEMPTIVE: [590, 180], PRIORITY_RR: [430, 180],
      };
      const lines = EDGES.map(([a, b]) =>
        `<line x1="${coords[a][0]}" y1="${coords[a][1]}" x2="${coords[b][0]}" y2="${coords[b][1]}" stroke="#263650" stroke-width="1.5"/>`
      ).join('');
      const circles = this.algorithms.map((a) => `
        <g data-alg="${a.id}" style="cursor:pointer">
          <circle cx="${coords[a.id][0]}" cy="${coords[a.id][1]}" r="20" fill="${a.accentColor}" fill-opacity="0.22" stroke="${a.accentColor}" stroke-width="2"/>
          <text x="${coords[a.id][0]}" y="${coords[a.id][1] + 34}" text-anchor="middle" fill="#F1F5F9" font-size="11" font-family="Inter, sans-serif">${a.shortName}</text>
        </g>
      `).join('');

      this.svgHost.innerHTML = `<svg viewBox="0 0 700 360" width="100%" style="max-width:720px">${lines}${circles}</svg>`;
      this.svgHost.querySelectorAll('[data-alg]').forEach((g) => {
        g.addEventListener('click', () => {
          const alg = this.algorithms.find((x) => x.id === g.dataset.alg);
          if (alg) this.onSelect(alg);
        });
      });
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
  }

  global.AlgorithmExplorer = AlgorithmExplorer;
})(window);
