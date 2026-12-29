(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  if (!window.THREE) { $('songStatus').textContent = '3D engine did not load.'; return; }

  let R;
  try {
    R = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    $('songStatus').textContent = 'WebGL unavailable on this device.';
    return;
  }

  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  R.setPixelRatio(dpr);
  R.outputEncoding = THREE.sRGBEncoding;
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.08;
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFSoftShadowMap;

  const col = h => new THREE.Color(h).convertSRGBToLinear();
  const S = new THREE.Scene();
  S.fog = new THREE.FogExp2(col(0xe2a07c), 0.0028);

  const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.16, 1500);

  /* ---- Day / Dusk / Night Lighting & Sky Dome ---- */
  const hemi = new THREE.HemisphereLight(col(0xb2cbff), col(0x8c5d42), 0.96);
  S.add(hemi);
  const sun = new THREE.DirectionalLight(col(0xffc180), 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 2, far: 190 });
  sun.shadow.bias = -0.0007;
  S.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(col(0x6c92ff), 0.42);
  rim.position.set(-50, 26, -30);
  S.add(rim);

  /* Lighting-reactive material/mesh registries */
  const headBeams = [];
  const lampBulbs = [];
  const lampPools = [];
  const mallGlassMats = [];
  const autoFairyLights = [];
  let timeMode = 'dusk';

  const sunDir = new THREE.Vector3(0.45, 0.18, -0.87).normalize();
  const skyUniforms = {
    uSunDir: { value: sunDir },
    uBot: { value: new THREE.Vector3(0.96, 0.57, 0.36) },
    uMid: { value: new THREE.Vector3(0.68, 0.40, 0.50) },
    uTop: { value: new THREE.Vector3(0.15, 0.23, 0.45) },
    uSunCol: { value: new THREE.Vector3(1.0, 0.72, 0.38) },
    uStars: { value: 0.0 }
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1320, 28, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: skyUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: [
        'uniform vec3 uSunDir, uBot, uMid, uTop, uSunCol; uniform float uStars; varying vec3 vD;',
        'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
        'void main(){',
        '  vec3 d = normalize(vD);',
        '  float h = clamp(d.y, 0.0, 1.0);',
        '  vec3 c = mix(uBot, uMid, smoothstep(0.0, 0.28, h));',
        '  c = mix(c, uTop, smoothstep(0.22, 0.85, h));',
        '  float s = max(dot(d, normalize(uSunDir)), 0.0);',
        '  c += uSunCol * pow(s, 14.0) * 0.55;',
        '  c += vec3(1.0, 0.96, 0.86) * smoothstep(0.9965, 0.9988, s) * 1.35;',
        '  if (uStars > 0.01 && h > 0.08) {',
        '    vec2 sp = floor(d.xz / max(d.y, 0.12) * 90.0);',
        '    float st = smoothstep(0.993, 0.999, hash(sp));',
        '    c += vec3(0.9, 0.94, 1.0) * st * uStars * smoothstep(0.08, 0.35, h);',
        '  }',
        '  gl_FragColor = vec4(c, 1.0);',
        '}'
      ].join('\n')
    })
  );
  S.add(sky);

  /* ---- Deterministic helpers & textures ---- */
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const maxAniso = Math.min(4, R.capabilities.getMaxAnisotropy ? R.capabilities.getMaxAnisotropy() : 4);
  function makeTex(w, h, draw, rx, ry, ws, wt) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = ws || THREE.RepeatWrapping; t.wrapT = wt || THREE.RepeatWrapping;
    t.repeat.set(rx || 1, ry || 1); t.anisotropy = maxAniso;
    return t;
  }
  function grain(g, w, h, n, a) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,' + a + ')' : 'rgba(255,255,255,' + a + ')';
      g.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
  }
  const std = o => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.82, metalness: 0.04 }, o));
  const matCache = {};
  const mat = (c, r, m) => {
    const k = c + '|' + r + '|' + m;
    return matCache[k] || (matCache[k] = std({ color: col(c), roughness: r === undefined ? 0.78 : r, metalness: m || 0 }));
  };
  const geoCache = {};
  const boxG = (w, h, d) => geoCache[w + ',' + h + ',' + d] || (geoCache[w + ',' + h + ',' + d] = new THREE.BoxGeometry(w, h, d));
  function addM(geo, m, x, y, z, p, noShadow) {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x || 0, y || 0, z || 0);
    o.castShadow = !noShadow; o.receiveShadow = true;
    (p || S).add(o);
    return o;
  }
  const box = (w, h, d, c, x, y, z, p, r, m, ns) => addM(boxG(w, h, d), mat(c, r, m), x, y, z, p, ns);
  const cyl = (rt, rb, h, c, x, y, z, p, seg, r, m, ns) => addM(new THREE.CylinderGeometry(rt, rb, h, seg || 12), mat(c, r, m), x, y, z, p, ns);
  const ball = (rad, c, x, y, z, p, r, m, ns) => addM(new THREE.SphereGeometry(rad, 12, 9), mat(c, r, m), x, y, z, p, ns);

  function makeSignTex(title, subtitle, w, h, bg, fg, accent, evilEye) {
    const pw = 768, ph = Math.max(128, Math.round(768 * h / w));
    return makeTex(pw, ph, (g, W, H) => {
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, bg); gr.addColorStop(1, accent || bg);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = fg; g.lineWidth = Math.max(6, Math.round(H * 0.045));
      g.strokeRect(10, 10, W - 20, H - 20);
      if (evilEye) {
        for (const ex of [48, W - 48]) {
          g.fillStyle = '#0e62c7'; g.beginPath(); g.arc(ex, H / 2, H * 0.22, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ex, H / 2, H * 0.13, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#111111'; g.beginPath(); g.arc(ex, H / 2, H * 0.07, 0, Math.PI * 2); g.fill();
        }
      }
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      let f = Math.min(92, subtitle ? H * 0.40 : H * 0.56);
      const maxW = evilEye ? W - 150 : W - 56;
      do { g.font = '800 ' + f + 'px "Noto Sans Devanagari","Kohinoor Devanagari","Segoe UI",sans-serif'; f -= 3; } while (g.measureText(title).width > maxW && f > 18);
      g.fillText(title, W / 2, subtitle ? H * 0.40 : H * 0.52);
      if (subtitle) {
        g.font = '700 ' + Math.min(34, H * 0.19) + 'px "Segoe UI","Noto Sans Devanagari",sans-serif';
        g.save(); g.globalAlpha = 0.86; g.fillStyle = fg; g.fillText(subtitle, W / 2, H * 0.72); g.restore();
      }
    }, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  }
  function signPlane(title, subtitle, w, h, bg, fg, accent, evilEye) {
    const t = makeSignTex(title, subtitle, w, h, bg, fg, accent, evilEye);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
    mesh.userData.signDims = [w, h];
    return mesh;
  }
  function updateSignPlane(mesh, title, subtitle, bg, fg, accent, evilEye) {
    const [w, h] = mesh.userData.signDims || [1, 0.3];
    const old = mesh.material.map;
    mesh.material.map = makeSignTex(title, subtitle, w, h, bg, fg, accent, evilEye);
    mesh.material.needsUpdate = true;
    if (old && old.dispose) old.dispose();
  }

  /* =====================================================================
   * 1. ENDLESS ~2.1 KM SEAMLESS CLOSED LUCKNOW LOOP (NO DEAD ENDS!)
   *    Clockwise traversal: LEFT-HAND lane is OUTSIDE (lx, lz).
   * ===================================================================== */
  const ROAD = {
    HALF: 7.2,         // 14.4 m total asphalt (4 generous lanes!)
    KERB_W: 0.35,
    FP_W: 2.65,
    EDGE_W: 3.0,       // kerb + footpath
    CLEAR_DIST: 6.0,   // footpath + mandatory 3.0 m clear buffer
    KERB_H: 0.19,
    GROUND_Y: -0.10,
    SKIRT_Y: -0.26
  };

  // 12 graceful control points scaled 2.5× -> ~4.8 km endless Lucknow ring (~340-400 m between stops!)
  const LOOP_SCALE = 2.5;
  const LOOP_CTRL = [
    new THREE.Vector3(   0 * LOOP_SCALE, 0,  310 * LOOP_SCALE),  // Charbagh Junction
    new THREE.Vector3(-150 * LOOP_SCALE, 0,  295 * LOOP_SCALE),  // Alambagh
    new THREE.Vector3(-255 * LOOP_SCALE, 0,  185 * LOOP_SCALE),  // Dubagga approach
    new THREE.Vector3(-265 * LOOP_SCALE, 0,   20 * LOOP_SCALE),  // Dubagga / Aminabad
    new THREE.Vector3(-230 * LOOP_SCALE, 0, -150 * LOOP_SCALE),  // Imambara / Wave
    new THREE.Vector3(-120 * LOOP_SCALE, 0, -275 * LOOP_SCALE),  // Gomti Nagar
    new THREE.Vector3(  25 * LOOP_SCALE, 0, -310 * LOOP_SCALE),  // LuLu Mall
    new THREE.Vector3( 185 * LOOP_SCALE, 0, -270 * LOOP_SCALE),  // Phoenix / Ekana
    new THREE.Vector3( 265 * LOOP_SCALE, 0, -135 * LOOP_SCALE),  // Chinhat
    new THREE.Vector3( 270 * LOOP_SCALE, 0,   40 * LOOP_SCALE),  // Kamta Chauraha
    new THREE.Vector3( 220 * LOOP_SCALE, 0,  200 * LOOP_SCALE),  // Umrao Mall
    new THREE.Vector3( 130 * LOOP_SCALE, 0,  295 * LOOP_SCALE)   // Hazratganj -> Charbagh!
  ];
  const spline = new THREE.CatmullRomCurve3(LOOP_CTRL, true, 'centripetal', 0.5);
  const SAMPLES = 620;
  const totalLen = spline.getLength();
  const centerLoop = [];
  for (let i = 0; i < SAMPLES; i++) {
    const u = i / SAMPLES;
    const p = spline.getPointAt(u);
    const t = spline.getTangentAt(u).normalize();
    // +Y up, forward (t.x, t.z): LEFT = (t.z, -t.x), RIGHT = (-t.z, t.x)
    centerLoop.push({ x: p.x, z: p.z, tx: t.x, tz: t.z, lx: t.z, lz: -t.x, rx: -t.z, rz: t.x, s: u * totalLen, u });
  }

  /* Fast closest-point query on the closed spline loop */
  function roadQuery(x, z) {
    let bestI = 0, bd2 = Infinity;
    for (let i = 0; i < SAMPLES; i++) {
      const p = centerLoop[i];
      const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
      if (d2 < bd2) { bd2 = d2; bestI = i; }
    }
    const a = centerLoop[bestI];
    const b = centerLoop[(bestI + 1) % SAMPLES];
    const c = centerLoop[(bestI - 1 + SAMPLES) % SAMPLES];
    // Refine onto the closer neighboring segment for sub-centimeter precision
    let p0 = a, p1 = b;
    const dNext = (x - b.x) * (x - b.x) + (z - b.z) * (z - b.z);
    const dPrev = (x - c.x) * (x - c.x) + (z - c.z) * (z - c.z);
    if (dPrev < dNext) { p0 = c; p1 = a; }
    const dx = p1.x - p0.x, dz = p1.z - p0.z, L2 = dx * dx + dz * dz || 1;
    const f = Math.max(0, Math.min(1, ((x - p0.x) * dx + (z - p0.z) * dz) / L2));
    const px = p0.x + dx * f, pz = p0.z + dz * f;
    const segL = Math.sqrt(L2);
    const tx = dx / segL, tz = dz / segL;
    const lx = tz, lz = -tx; // left/outward normal
    const lat = (x - px) * lx + (z - pz) * lz; // + = outside/left, - = inside/right
    const sVal = ((p0.s + f * segL) % totalLen + totalLen) % totalLen;
    return { px, pz, tx, tz, lx, lz, rx: -lx, rz: -lz, lat, edgeDist: Math.abs(lat) - ROAD.HALF, s: sVal, i: bestI };
  }

  function sampleCenter(sVal) {
    const s = ((sVal % totalLen) + totalLen) % totalLen;
    const segLen = totalLen / SAMPLES;
    const fi = s / segLen;
    const i0 = Math.floor(fi) % SAMPLES;
    const i1 = (i0 + 1) % SAMPLES;
    const f = fi - Math.floor(fi);
    const a = centerLoop[i0], b = centerLoop[i1];
    const tx = a.tx + (b.tx - a.tx) * f, tz = a.tz + (b.tz - a.tz) * f;
    const TL = Math.hypot(tx, tz) || 1;
    const ntx = tx / TL, ntz = tz / TL;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: ntx, tz: ntz, lx: ntz, lz: -ntx, rx: -ntz, rz: ntx, s };
  }

  function createGeo() {
    const pos = [], uv = [], idx = [];
    const v = (x, y, z, u, w) => { pos.push(x, y, z); uv.push(u, w); return pos.length / 3 - 1; };
    const triUp = (a, b, c) => {
      const x0 = pos[a * 3], z0 = pos[a * 3 + 2], x1 = pos[b * 3], z1 = pos[b * 3 + 2], x2 = pos[c * 3], z2 = pos[c * 3 + 2];
      const cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      if (Math.abs(cy) < 1e-8) return;
      if (cy > 0) idx.push(a, b, c); else idx.push(a, c, b);
    };
    const quadUp = (a, b, c, d) => { triUp(a, b, c); triUp(b, d, c); };
    const wall = (p0, p1, y0, y1, u0, u1, v0, v1, nx, nz) => {
      const a = v(p0.x, y0, p0.z, u0, v0), b = v(p1.x, y0, p1.z, u1, v0), c = v(p1.x, y1, p1.z, u1, v1), d = v(p0.x, y1, p0.z, u0, v1);
      const e1x = p1.x - p0.x, e1z = p1.z - p0.z, dy = y1 - y0;
      if ((-e1z * dy) * nx + (e1x * dy) * nz >= 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
    };
    const build = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    };
    return { v, triUp, quadUp, wall, build };
  }

  /* ---- Massive continuous Lucknow Ground & Gomti Park Interior ---- */
  const groundTex = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#977c60'; g.fillRect(0, 0, w, h); grain(g, w, h, 2600, 0.08);
    for (let i = 0; i < 20; i++) { g.fillStyle = 'rgba(65,98,48,0.14)'; g.fillRect(rnd() * w, rnd() * h, 22 + rnd() * 30, 12 + rnd() * 20); }
  }, 110, 110);
  addM(new THREE.PlaneGeometry(3400, 3400), std({ map: groundTex, roughness: 0.96 }), 0, ROAD.GROUND_Y, 0, null, true).rotation.x = -Math.PI / 2;

  /* Gomti Riverfront shimmer lake & central botanical park inside the endless loop */
  const parkLawn = addM(new THREE.CircleGeometry(340, 56), std({ map: makeTex(128, 128, (g, w, h) => { g.fillStyle = '#3f6e34'; g.fillRect(0, 0, w, h); grain(g, w, h, 1400, 0.08); }, 18, 18), roughness: 0.95 }), 12, ROAD.GROUND_Y + 0.03, 0, null, true);
  parkLawn.rotation.x = -Math.PI / 2;
  const gomtiWater = addM(new THREE.PlaneGeometry(170, 560), std({ color: col(0x286783), roughness: 0.16, metalness: 0.45 }), -70, ROAD.GROUND_Y + 0.05, -40, null, true);
  gomtiWater.rotation.x = -Math.PI / 2;

  /* ---- Road Asphalt, Dual Kerbs, Dual Footpaths & Continuous Markings ---- */
  const asphaltTex = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3c3b42'; g.fillRect(0, 0, w, h); grain(g, w, h, 4600, 0.11);
    for (let i = 0; i < 600; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(18,18,22,0.16)' : 'rgba(104,102,110,0.10)'; g.fillRect(rnd() * w, rnd() * h, 3, 3); }
  });
  const kerbTex = makeTex(256, 64, (g, w, h) => {
    g.fillStyle = '#f2e8d2'; g.fillRect(0, 0, w / 2, h);
    g.fillStyle = '#242020'; g.fillRect(w / 2, 0, w / 2, h);
    g.fillStyle = '#f2b82a'; g.fillRect(w / 2, 0, w / 2, 16);
    grain(g, w, h, 380, 0.06);
  });
  const fpTex = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#b99374'; g.fillRect(0, 0, w, h);
    const cw = w / 4, rh = h / 8;
    for (let r = 0; r < 8; r++) for (let c = -1; c <= 4; c++) {
      g.fillStyle = (r + c) % 3 === 0 ? '#a8795f' : (r + c) % 3 === 1 ? '#c3a082' : '#b48d6f';
      g.fillRect(c * cw + (r % 2) * (cw / 2) + 2, r * rh + 2, cw - 4, rh - 4);
    }
    grain(g, w, h, 1400, 0.05);
  });

  const roadG = createGeo(), kerbG = createGeo(), fpG = createGeo();
  const wsG = createGeo(), asG = createGeo(), wdG = createGeo();
  const dashCycles = Math.max(10, Math.round(totalLen / 6.0));
  const dashCycleLen = totalLen / dashCycles;

  for (let i = 0; i < SAMPLES; i++) {
    const ni = (i + 1) % SAMPLES;
    const p0 = centerLoop[i], p1 = centerLoop[ni];
    const s0 = p0.s, s1 = ni === 0 ? totalLen : p1.s;
    const pt = (p, side, d) => ({ x: p.x + p.lx * side * d, z: p.z + p.lz * side * d });

    // Asphalt (continuous ribbon, isotropic world-space UVs)
    const aL0 = pt(p0, 1, ROAD.HALF), aR0 = pt(p0, -1, ROAD.HALF);
    const aL1 = pt(p1, 1, ROAD.HALF), aR1 = pt(p1, -1, ROAD.HALF);
    roadG.quadUp(
      roadG.v(aL0.x, 0, aL0.z, aL0.x / 8, aL0.z / 8), roadG.v(aR0.x, 0, aR0.z, aR0.x / 8, aR0.z / 8),
      roadG.v(aL1.x, 0, aL1.z, aL1.x / 8, aL1.z / 8), roadG.v(aR1.x, 0, aR1.z, aR1.x / 8, aR1.z / 8)
    );

    // Kerbs & Footpaths on BOTH sides (+1 = outer/left, -1 = inner/right)
    for (const side of [1, -1]) {
      const kIn0 = pt(p0, side, ROAD.HALF), kIn1 = pt(p1, side, ROAD.HALF);
      const kO0 = pt(p0, side, ROAD.HALF + ROAD.KERB_W), kO1 = pt(p1, side, ROAD.HALF + ROAD.KERB_W);
      const fO0 = pt(p0, side, ROAD.HALF + ROAD.EDGE_W), fO1 = pt(p1, side, ROAD.HALF + ROAD.EDGE_W);
      const nx = p0.lx * side, nz = p0.lz * side;
      kerbG.wall(kIn0, kIn1, -0.05, ROAD.KERB_H, s0 / 2.2, s1 / 2.2, 0, 1, -nx, -nz);
      kerbG.quadUp(
        kerbG.v(kIn0.x, ROAD.KERB_H, kIn0.z, s0 / 2.2, 0), kerbG.v(kO0.x, ROAD.KERB_H, kO0.z, s0 / 2.2, 1),
        kerbG.v(kIn1.x, ROAD.KERB_H, kIn1.z, s1 / 2.2, 0), kerbG.v(kO1.x, ROAD.KERB_H, kO1.z, s1 / 2.2, 1)
      );
      fpG.quadUp(
        fpG.v(kO0.x, ROAD.KERB_H, kO0.z, s0 / 2.65, 0), fpG.v(fO0.x, ROAD.KERB_H, fO0.z, s0 / 2.65, 1),
        fpG.v(kO1.x, ROAD.KERB_H, kO1.z, s1 / 2.65, 0), fpG.v(fO1.x, ROAD.KERB_H, fO1.z, s1 / 2.65, 1)
      );
      fpG.wall(fO0, fO1, ROAD.SKIRT_Y, ROAD.KERB_H, s0 / 2.65, s1 / 2.65, 0, 0.2, nx, nz);

      // Continuous solid white edge line
      const e0 = pt(p0, side, ROAD.HALF - 0.36), e1 = pt(p0, side, ROAD.HALF - 0.52);
      const e2 = pt(p1, side, ROAD.HALF - 0.36), e3 = pt(p1, side, ROAD.HALF - 0.52);
      wsG.quadUp(wsG.v(e0.x, 0.015, e0.z, 0, s0 / 4), wsG.v(e1.x, 0.015, e1.z, 1, s0 / 4), wsG.v(e2.x, 0.015, e2.z, 0, s1 / 4), wsG.v(e3.x, 0.015, e3.z, 1, s1 / 4));

      // Double amber center line
      const c0 = pt(p0, side, 0.11), c1 = pt(p0, side, 0.23);
      const c2 = pt(p1, side, 0.11), c3 = pt(p1, side, 0.23);
      asG.quadUp(asG.v(c0.x, 0.015, c0.z, 0, s0 / 4), asG.v(c1.x, 0.015, c1.z, 1, s0 / 4), asG.v(c2.x, 0.015, c2.z, 0, s1 / 4), asG.v(c3.x, 0.015, c3.z, 1, s1 / 4));

      // Dashed white lane divider at ±3.6 m (seamless exact integer cycles!)
      const d0 = pt(p0, side, 3.53), d1 = pt(p0, side, 3.67);
      const d2 = pt(p1, side, 3.53), d3 = pt(p1, side, 3.67);
      wdG.quadUp(wdG.v(d0.x, 0.015, d0.z, 0, s0 / dashCycleLen), wdG.v(d1.x, 0.015, d1.z, 1, s0 / dashCycleLen), wdG.v(d2.x, 0.015, d2.z, 0, s1 / dashCycleLen), wdG.v(d3.x, 0.015, d3.z, 1, s1 / dashCycleLen));
    }
  }
  addM(roadG.build(), std({ map: asphaltTex, roughness: 0.88, metalness: 0.04 }), 0, 0, 0, null, true);
  addM(kerbG.build(), std({ map: kerbTex, roughness: 0.82 }), 0, 0, 0, null, true);
  addM(fpG.build(), std({ map: fpTex, roughness: 0.90 }), 0, 0, 0, null, true);
  addM(wsG.build(), std({ map: makeTex(16, 16, (g, w, h) => { g.fillStyle = '#f3ebda'; g.fillRect(0, 0, w, h); }), roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0, 0, 0, null, true);
  addM(asG.build(), std({ map: makeTex(16, 16, (g, w, h) => { g.fillStyle = '#f5be2c'; g.fillRect(0, 0, w, h); }), roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0, 0, 0, null, true);
  addM(wdG.build(), std({ map: makeTex(32, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#f3ebda'; g.fillRect(0, 0, w, Math.round(h * 0.48)); }), transparent: true, depthWrite: false, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0, 0, 0, null, true);

  /* =====================================================================
   * 2. ALL 10 REAL LUCKNOW LANDMARKS, ARCHES, MALLS & ANCHORED BANNERS
   * ===================================================================== */
  const STOPS = [
    { id: 'charbagh',   name: 'चारबाग़',        eng: 'CHARBAGH',      sub: 'CHARBAGH JN · HUB',      frac: 0.00, kind: 'arch',   bg: '#7c2414' },
    { id: 'alambagh',   name: 'आलमबाग़',        eng: 'ALAMBAGH',      sub: 'ALAMBAGH BAZAAR',        frac: 0.07, kind: 'market', bg: '#9a3412' },
    { id: 'dubagga',    name: 'दुबग्गा',        eng: 'DUBAGGA',       sub: 'DUBAGGA CHAURAHA',       frac: 0.15, kind: 'market', bg: '#166534' },
    { id: 'aminabad',   name: 'अमीनाबाद',       eng: 'AMINABAD',      sub: 'AMINABAD MARKET',        frac: 0.22, kind: 'market', bg: '#8a2f22' },
    { id: 'imambara',   name: 'बड़ा इमामबाड़ा',  eng: 'BARA IMAMBARA', sub: 'OLD LUCKNOW HERITAGE',   frac: 0.29, kind: 'arch',   bg: '#7c2414' },
    { id: 'wave',       name: 'वेव मॉल',        eng: 'WAVE MALL',     sub: 'WAVE MALL · GOMTI',      frac: 0.36, kind: 'mall',   bg: '#1d4ed8' },
    { id: 'gomtinagar', name: 'गोमती नगर',      eng: 'GOMTI NAGAR',   sub: 'GOMTI NAGAR PLAZA',      frac: 0.43, kind: 'market', bg: '#0f5c5c' },
    { id: 'lulu',       name: 'लूलू मॉल',       eng: 'LULU MALL',     sub: 'LULU MALL LUCKNOW',      frac: 0.50, kind: 'mall',   bg: '#0f766e' },
    { id: 'phoenix',    name: 'फ़ीनिक्स मॉल',   eng: 'PHOENIX MALL',  sub: 'PHOENIX PALASSIO',       frac: 0.58, kind: 'mall',   bg: '#8b2635' },
    { id: 'ekana',      name: 'इकाना स्टेडियम',  eng: 'EKANA STADIUM', sub: 'CRICKET STADIUM',        frac: 0.65, kind: 'mall',   bg: '#1e3a8a' },
    { id: 'chinhat',    name: 'चिनहट',          eng: 'CHINHAT',       sub: 'CHINHAT MARKET',         frac: 0.72, kind: 'market', bg: '#6d28d9' },
    { id: 'kamta',      name: 'कमता चौक',       eng: 'KAMTA CHOWK',   sub: 'KAMTA CHAURAHA',         frac: 0.79, kind: 'market', bg: '#b45309' },
    { id: 'umrao',      name: 'उमराओ मॉल',      eng: 'UMRAO MALL',    sub: 'UMRAO MALL',             frac: 0.86, kind: 'mall',   bg: '#0369a1' },
    { id: 'hazratganj', name: 'हज़रतगंज',       eng: 'HAZRATGANJ',    sub: 'HAZRATGANJ · HERITAGE',  frac: 0.93, kind: 'arch',   bg: '#7c2414' }
  ];
  STOPS.forEach(st => {
    st.s = st.frac * totalLen;
    const p = sampleCenter(st.s);
    st.x = p.x; st.z = p.z; st.tx = p.tx; st.tz = p.tz; st.lx = p.lx; st.lz = p.lz;
    // STRICTLY kerbside pull-over bay hugging the left bus-stop / mall edge (never mid-road!)
    st.bayLat = ROAD.HALF - 1.55;
    st.ringX = p.x + p.lx * st.bayLat; st.ringZ = p.z + p.lz * st.bayLat;
  });

  // 4 Signalized Junctions along the endless loop (clearly spaced from stops & banners)
  const SIGNAL_SPECS = [
    { id: 'J1', name: 'आलमबाग़ क्रॉसिंग', eng: 'ALAMBAGH CROSSING',   frac: 0.13, offset: 0 },
    { id: 'J2', name: 'गोमती क्रॉसिंग',    eng: 'GOMTI CROSSING',      frac: 0.39, offset: 6 },
    { id: 'J3', name: 'चिनहट क्रॉसिंग',    eng: 'CHINHAT CROSSING',    frac: 0.61, offset: 11 },
    { id: 'J4', name: 'हज़रतगंज क्रॉसिंग', eng: 'HAZRATGANJ CROSSING', frac: 0.89, offset: 16 }
  ];
  const SIG_G = 10.5, SIG_Y = 2.5, SIG_R = 8.5, SIG_CYCLE = SIG_G + SIG_Y + SIG_R;
  const signals = SIGNAL_SPECS.map(sp => {
    const s = sp.frac * totalLen;
    const p = sampleCenter(s);
    return { ...sp, s, p, state: 'green', prevState: 'green', warnCd: 0, hornDone: false, heads: [], police: null, crossPeds: [] };
  });

  function nearSignalS(sVal, padM) {
    return signals.some(sg => {
      let d = Math.abs(sVal - sg.s);
      d = Math.min(d, totalLen - d);
      return d < padM;
    });
  }

  // Painted yellow/white kerbside Bus-Stop / Mall Drop-Off Bays (NOT across middle lanes!)
  const bayG = createGeo();
  for (const st of STOPS) {
    for (let ds = -6.0; ds < 6.0; ds += 1.5) {
      const p0 = sampleCenter((st.s + ds + totalLen) % totalLen);
      const p1 = sampleCenter((st.s + ds + 1.5 + totalLen) % totalLen);
      const dIn = ROAD.HALF - 2.65, dOut = ROAD.HALF - 2.38;
      bayG.quadUp(
        bayG.v(p0.x + p0.lx * dIn, 0.016, p0.z + p0.lz * dIn, 0, 0),
        bayG.v(p0.x + p0.lx * dOut, 0.016, p0.z + p0.lz * dOut, 1, 0),
        bayG.v(p1.x + p1.lx * dIn, 0.016, p1.z + p1.lz * dIn, 0, 1),
        bayG.v(p1.x + p1.lx * dOut, 0.016, p1.z + p1.lz * dOut, 1, 1)
      );
    }
    // Diagonal yellow bay ends
    for (const endS of [-6.2, 6.2]) {
      const pe = sampleCenter((st.s + endS + totalLen) % totalLen);
      bayG.quadUp(
        bayG.v(pe.x + pe.lx * (ROAD.HALF - 2.65) - pe.tx * 0.16, 0.016, pe.z + pe.lz * (ROAD.HALF - 2.65) - pe.tz * 0.16, 0, 0),
        bayG.v(pe.x + pe.lx * (ROAD.HALF - 0.15) - pe.tx * 0.16, 0.016, pe.z + pe.lz * (ROAD.HALF - 0.15) - pe.tz * 0.16, 1, 0),
        bayG.v(pe.x + pe.lx * (ROAD.HALF - 2.65) + pe.tx * 0.16, 0.016, pe.z + pe.lz * (ROAD.HALF - 2.65) + pe.tz * 0.16, 0, 1),
        bayG.v(pe.x + pe.lx * (ROAD.HALF - 0.15) + pe.tx * 0.16, 0.016, pe.z + pe.lz * (ROAD.HALF - 0.15) + pe.tz * 0.16, 1, 1)
      );
    }
  }
  addM(bayG.build(), std({ map: makeTex(16, 16, (g, w, h) => { g.fillStyle = '#ffc820'; g.fillRect(0, 0, w, h); }), roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0, 0, 0, null, true);

  // Zebra crossings & crisp stop lines at EVERY signalized junction
  const zG = createGeo(), slG = createGeo();
  for (const sg of signals) {
    const p = sg.p;
    for (let off = -6.0; off <= 6.0; off += 1.2) {
      const bx = p.x + p.lx * off, bz = p.z + p.lz * off;
      const hx = p.lx * 0.28, hz = p.lz * 0.28, fx = p.tx * 1.45, fz = p.tz * 1.45;
      zG.quadUp(
        zG.v(bx - hx - fx, 0.016, bz - hz - fz, 0, 0), zG.v(bx + hx - fx, 0.016, bz + hz - fz, 1, 0),
        zG.v(bx - hx + fx, 0.016, bz - hz + fz, 0, 1), zG.v(bx + hx + fx, 0.016, bz + hz + fz, 1, 1)
      );
    }
    // CW stop line (+lx side before zebra) & CCW stop line (-lx side before zebra)
    for (const dir of [1, -1]) {
      const sp = sampleCenter((sg.s - dir * 4.5 + totalLen) % totalLen);
      const iOff = dir * 0.35, oOff = dir * (ROAD.HALF - 0.35);
      const fx = sp.tx * 0.36, fz = sp.tz * 0.36;
      slG.quadUp(
        slG.v(sp.x + sp.lx * iOff - fx, 0.017, sp.z + sp.lz * iOff - fz, 0, 0),
        slG.v(sp.x + sp.lx * oOff - fx, 0.017, sp.z + sp.lz * oOff - fz, 1, 0),
        slG.v(sp.x + sp.lx * iOff + fx, 0.017, sp.z + sp.lz * iOff + fz, 0, 1),
        slG.v(sp.x + sp.lx * oOff + fx, 0.017, sp.z + sp.lz * oOff + fz, 1, 1)
      );
    }
  }
  const whitePaintMat = std({ map: makeTex(16, 16, (g, w, h) => { g.fillStyle = '#f5eedc'; g.fillRect(0, 0, w, h); }), roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  addM(zG.build(), whitePaintMat, 0, 0, 0, null, true);
  addM(slG.build(), whitePaintMat, 0, 0, 0, null, true);

  const ruleItems = [];
  const placedBuildings = [];
  const placedBanners = [];
  const stopZones = STOPS.map(st => ({ x: st.x, z: st.z, s: st.s }));
  const regRule = (obj, kind, label) => { obj.updateMatrixWorld(true); ruleItems.push({ obj, kind, label }); return obj; };

  function nearStopS(sVal, padM) {
    return STOPS.some(st => {
      let d = Math.abs(sVal - st.s);
      d = Math.min(d, totalLen - d);
      return d < padM;
    });
  }
  const hitBuilding = (x, z, r) => placedBuildings.some(b => Math.hypot(x - b.x, z - b.z) < b.r + r);
  const nearBanner = (x, z, r) => placedBanners.some(b => Math.hypot(x - b.x, z - b.z) < b.r + r);

  function objMinEdgeDist(obj) {
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    let minD = Infinity, tested = false;
    obj.traverse(ch => {
      if (!ch.isMesh || ch.userData.ignoreRule || !ch.geometry || !ch.geometry.attributes.position) return;
      const p = ch.geometry.attributes.position;
      if (p.count > 140) return;
      tested = true;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(ch.matrixWorld);
        if (v.y < -0.26) continue;
        const d = roadQuery(v.x, v.z).edgeDist;
        if (d < minD) minD = d;
      }
    });
    if (!tested) {
      for (const x of [b.min.x, (b.min.x + b.max.x) / 2, b.max.x])
        for (const z of [b.min.z, (b.min.z + b.max.z) / 2, b.max.z])
          minD = Math.min(minD, roadQuery(x, z).edgeDist);
    }
    return { box3: b, minD, minY: b.min.y };
  }

  /* Heritage Arches (Charbagh & Hazratganj) — zero ads, pillars >= 3.3 m past footpath, soffit >= 7.6 m! */
  function buildArch(st) {
    const gPillar = new THREE.Group(), gSpan = new THREE.Group();
    const ang = Math.atan2(st.tx, st.tz);
    gPillar.position.set(st.x, 0, st.z); gPillar.rotation.y = ang;
    gSpan.position.set(st.x, 0, st.z); gSpan.rotation.y = ang;
    const pOff = ROAD.HALF + ROAD.CLEAR_DIST + 2.3; // 15.5 m
    for (const s of [-1, 1]) {
      const px = s * pOff;
      box(3.8, 0.9, 3.8, 0x6b5848, px, 0.2, 0, gPillar, 0.9, 0, true);
      box(3.1, 9.6, 3.1, 0xb85a3d, px, 4.95, 0, gPillar);
      for (const py of [2.6, 5.2, 7.6]) box(3.38, 0.26, 3.38, 0xf2e3c8, px, py, 0, gPillar, 0.8, 0, true);
      box(3.55, 0.42, 3.55, 0xf2e3c8, px, 9.85, 0, gPillar, 0.8, 0, true);
      for (const cx of [-0.75, 0.75]) for (const cz of [-0.75, 0.75]) cyl(0.1, 0.12, 1.5, 0xf2e3c8, px + cx, 10.8, cz, gSpan, 8, 0.8, 0, true);
      addM(new THREE.SphereGeometry(1.4, 14, 9, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf4e6cc, 0.72), px, 11.75, 0, gSpan, true);
      cyl(0.07, 0.1, 1.1, 0xd8a82b, px, 13.4, 0, gSpan, 8, 0.25, 0.8, true);
    }
    const spanW = pOff * 2;
    box(spanW, 2.3, 2.0, 0xb85a3d, 0, 8.9, 0, gSpan);
    box(spanW + 0.5, 0.34, 2.35, 0xf2e3c8, 0, 10.18, 0, gSpan, 0.8, 0, true);
    box(spanW + 0.5, 0.26, 2.25, 0xf2e3c8, 0, 7.72, 0, gSpan, 0.8, 0, true);
    cyl(1.6, 1.85, 0.9, 0xb85a3d, 0, 10.7, 0, gSpan, 10, 0.8, 0, true);
    addM(new THREE.SphereGeometry(1.65, 14, 9, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf4e6cc, 0.7), 0, 11.15, 0, gSpan, true);
    const sf = signPlane(st.name, st.sub, 12.2, 1.9, '#fff2d8', '#7c2414', '#f0dcba');
    sf.position.set(0, 8.9, 1.03); gSpan.add(sf);
    const sb = signPlane(st.name, st.sub, 12.2, 1.9, '#fff2d8', '#7c2414', '#f0dcba');
    sb.position.set(0, 8.9, -1.03); sb.rotation.y = Math.PI; gSpan.add(sb);
    S.add(gPillar, gSpan);
    regRule(gPillar, 'arch-pillar', st.name + ' pillars');
    regRule(gSpan, 'arch-span', st.name + ' arch span');
  }

  function buildBusShelter(st) {
    const grp = new THREE.Group();
    const dOff = ROAD.HALF + ROAD.CLEAR_DIST + 1.65; // canopy overhang clears 3 m buffer -> 0 violations!
    const bx = st.x + st.lx * dOff, bz = st.z + st.lz * dOff;
    grp.position.set(bx, 0, bz);
    grp.rotation.y = Math.atan2(-st.lx, -st.lz);
    // Steel posts, tinted back panel, curved/cantilever canopy, bench & Bus Stop sign
    for (const sx of [-2.4, 2.4]) box(0.14, 2.7, 0.14, 0x26323f, sx, 1.35, -0.5, grp, 0.4, 0.7, true);
    box(5.2, 0.16, 2.2, 0x0f5c6e, 0, 2.75, 0.1, grp, 0.35, 0.4, true);
    box(4.8, 1.6, 0.1, 0x8cc0d8, 0, 1.4, -0.65, grp, 0.15, 0.5, true);
    box(3.8, 0.12, 0.52, 0x7c4f2b, 0, 0.58, -0.15, grp, 0.75, 0, true);
    const label = st.kind === 'mall' ? 'DROP-OFF · ऑटो बे' : 'BUS STOP · ऑटो स्टैंड';
    const sg = signPlane(st.name + ' · ' + st.eng, label, 3.9, 0.66, '#0f3d4f', '#ffe04d');
    sg.position.set(0, 2.92, 1.21); grp.add(sg);
    S.add(grp);
    regRule(grp, 'shelter', st.name + ' stop shelter');
  }

  /* Iconic Malls (LuLu, Phoenix, Wave, Umrao) & Local Markets seated cleanly outside 3 m buffer! */
  function buildLandmark(st) {
    if (st.kind !== 'arch') buildBusShelter(st);
    if (st.kind === 'arch') { buildArch(st); buildBusShelter(st); return; }
    const grp = new THREE.Group();
    const isMall = st.kind === 'mall';
    const dOff = ROAD.HALF + ROAD.CLEAR_DIST + (isMall ? 11.8 : 9.2);
    const lx = st.x + st.lx * dOff, lz = st.z + st.lz * dOff;
    const ang = Math.atan2(-st.lx, -st.lz); // face the road!
    grp.position.set(lx, 0, lz); grp.rotation.y = ang;

    if (isMall) {
      box(24, 15.5, 13, 0xe8dfd2, 0, 7.75, 0, grp, 0.55, 0.15);
      // Modern glass atrium facade (lights up warmly at night!)
      const gMat = std({ color: col(0x265978), roughness: 0.12, metalness: 0.68, emissive: col(0xffcf78), emissiveIntensity: 0.16 });
      mallGlassMats.push(gMat);
      addM(boxG(21, 10.5, 0.35), gMat, 0, 6.2, 6.55, grp, true);
      box(24.6, 1.1, 13.8, st.bg, 0, 15.6, 0, grp, 0.38, 0.25, true);
      addM(new THREE.SphereGeometry(4.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf6ecd8, 0.4, 0.3), 0, 16.0, 0, grp, true);
      const sg = signPlane(st.name, st.sub, 14.5, 2.8, st.bg, '#fff4dc', '#111827');
      sg.position.set(0, 13.4, 6.72); grp.add(sg);
      placedBuildings.push({ x: lx, z: lz, r: 15.5 });
    } else {
      box(14, 7.2, 9, 0xd9b38c, 0, 3.6, 0, grp, 0.85, 0, true);
      box(14.8, 0.55, 9.6, st.bg, 0, 7.3, 0, grp, 0.6, 0, true);
      const sg = signPlane(st.name, st.sub, 10.2, 2.1, st.bg, '#fff4dc', '#1f1614');
      sg.position.set(0, 5.4, 4.58); grp.add(sg);
      placedBuildings.push({ x: lx, z: lz, r: 10.0 });
    }
    S.add(grp);
    regRule(grp, 'building', st.name + ' landmark');
  }
  STOPS.forEach(buildLandmark);

  /* Single unified localStorage namespace: "gamingconsole" */
  const GC_KEY = 'gamingconsole';
  function readGC() {
    try { return JSON.parse(localStorage.getItem(GC_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeGC(mutator) {
    try {
      const store = readGC();
      mutator(store);
      localStorage.setItem(GC_KEY, JSON.stringify(store));
    } catch (e) {}
  }
  // Admin View is unlocked ONLY via ?admin=1 or #admin (hidden from general public!)
  const IS_ADMIN = (new URLSearchParams(window.location.search).get('admin') === '1' || window.location.hash === '#admin');

  /* Registry of commercial Ad boards — loaded from ads.json for ALL players, editable ONLY in Admin View! */
  const adSlots = [];
  let savedAds = IS_ADMIN ? (readGC().ads || {}) : {};
  function applyAdData(slot, d) {
    slot.cur = Object.assign({}, d);
    for (const m of slot.meshes) updateSignPlane(m, d.title, d.sub, d.bg, '#fff4dc', d.acc);
  }
  function applyAdImage(slot, imgUrl) {
    const loader = new THREE.TextureLoader();
    loader.load(imgUrl, tex => {
      tex.encoding = THREE.sRGBEncoding;
      for (const m of slot.meshes) {
        const old = m.material.map;
        m.material.map = tex; m.material.needsUpdate = true;
        if (old && old !== tex && old.dispose) old.dispose();
      }
      slot.hasImage = true;
    });
  }

  /* Signal Gantry Arches (>= 6.0 m soffit, pillars well past 3 m clear zone -> 0 violations!) */
  signals.forEach(sg => {
    const p = sg.p;
    const gPillar = new THREE.Group(), gSpan = new THREE.Group();
    const ang = Math.atan2(p.tx, p.tz);
    gPillar.position.set(p.x, 0, p.z); gPillar.rotation.y = ang;
    gSpan.position.set(p.x, 0, p.z); gSpan.rotation.y = ang;
    const pOff = ROAD.HALF + ROAD.CLEAR_DIST + 0.65; // 13.85 m -> 6.65 m outside asphalt!
    for (const s of [-1, 1]) {
      const px = s * pOff;
      box(0.85, 0.7, 0.85, 0x3b4048, px, 0.25, 0, gPillar, 0.6, 0.6, true);
      cyl(0.18, 0.22, 7.2, 0x262b32, px, 3.85, 0, gPillar, 10, 0.45, 0.72, true);
      // Yellow-black hazard stripes near pole base
      for (const hy of [0.85, 1.45, 2.05]) cyl(0.23, 0.23, 0.26, 0xffc820, px, hy, 0, gPillar, 10, 0.55, 0.1, true);
    }
    cyl(0.14, 0.14, pOff * 2, 0x2c323b, 0, 7.42, 0, gSpan, 10, 0.42, 0.78, true).rotation.z = Math.PI / 2;
    // Two hanging dual-sided 3-lens LED traffic lights (bottom Y = 6.13 m >= 6.0 m!)
    for (const hx of [-4.2, 4.2]) {
      box(0.56, 1.18, 0.36, 0x161a1f, hx, 6.72, 0, gSpan, 0.4, 0.7, true);
      const redM = new THREE.MeshBasicMaterial({ color: 0x3a0f0f });
      const yelM = new THREE.MeshBasicMaterial({ color: 0x3a2c0c });
      const grnM = new THREE.MeshBasicMaterial({ color: 0x0c381f });
      for (const fz of [-0.19, 0.19]) {
        addM(new THREE.CircleGeometry(0.14, 14), redM, hx, 7.06, fz, gSpan, true).rotation.y = fz < 0 ? Math.PI : 0;
        addM(new THREE.CircleGeometry(0.14, 14), yelM, hx, 6.72, fz, gSpan, true).rotation.y = fz < 0 ? Math.PI : 0;
        addM(new THREE.CircleGeometry(0.14, 14), grnM, hx, 6.38, fz, gSpan, true).rotation.y = fz < 0 ? Math.PI : 0;
      }
      sg.heads.push({ redM, yelM, grnM });
    }
    // Bilingual Hindi + English Traffic Light Board & Editable Ad Panel mounted above gantry bar (y = 8.45 m!)
    box(11.4, 1.65, 0.24, 0x1d232a, 0, 8.45, 0, gSpan, 0.45, 0.65, true);
    const defTitle = sg.name + ' · ' + sg.eng;
    const defSub = 'लाल बत्ती पर रुकें · STOP ON RED';
    const defBg = '#1b4965', defAcc = '#0f2a3b';
    const sF = signPlane(defTitle, defSub, 10.9, 1.42, defBg, '#fff4dc', defAcc);
    sF.position.set(0, 8.45, 0.14); gSpan.add(sF);
    const sB = signPlane(defTitle, defSub, 10.9, 1.42, defBg, '#fff4dc', defAcc);
    sB.position.set(0, 8.45, -0.14); sB.rotation.y = Math.PI; gSpan.add(sB);
    const jSlot = {
      id: sg.id, label: 'Signal · ' + sg.eng, meshes: [sF, sB],
      def: { title: defTitle, sub: defSub, bg: defBg, acc: defAcc },
      cur: { title: defTitle, sub: defSub, bg: defBg, acc: defAcc }
    };
    if (savedAds[sg.id]) applyAdData(jSlot, savedAds[sg.id]);
    adSlots.push(jSlot);
    S.add(gPillar, gSpan);
    regRule(gPillar, 'arch-pillar', sg.name + ' signal poles');
    regRule(gSpan, 'arch-span', sg.name + ' signal gantry');
  });

  /* Anchored Steel Banners (concrete footing + steel columns + rear truss struts, >= 4.4 m past footpath!) */
  function createBanner(id, label, title, sub, frac, side, bg, acc) {
    const p = sampleCenter(frac * totalLen);
    const off = ROAD.HALF + ROAD.CLEAR_DIST + 4.4;
    const x = p.x + p.lx * side * off, z = p.z + p.lz * side * off;
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = Math.atan2(-p.lx * side, -p.lz * side);
    for (const ox of [-3.2, 3.2]) {
      box(0.95, 0.62, 1.05, 0x736c66, ox, 0.08, 0, grp, 0.92, 0, true);
      box(0.62, 0.08, 0.62, 0x2b2d32, ox, 0.42, 0, grp, 0.45, 0.7, true);
      box(0.28, 4.9, 0.28, 0x3b4048, ox, 2.85, 0, grp, 0.45, 0.72, true);
      box(0.68, 0.46, 0.68, 0x736c66, ox, 0.02, -1.55, grp, 0.92, 0, true);
      const brace = box(0.14, 3.4, 0.14, 0x353a42, ox, 1.65, -0.78, grp, 0.45, 0.72, true);
      brace.rotation.x = 0.46;
    }
    box(6.6, 0.2, 0.2, 0x30343a, 0, 3.9, 0, grp, 0.45, 0.72, true);
    box(8.5, 3.6, 0.26, 0x23262c, 0, 6.2, -0.05, grp, 0.5, 0.65, true);
    const f = signPlane(title, sub, 8.0, 3.15, bg, '#fff4dc', acc); f.position.set(0, 6.2, 0.10); grp.add(f);
    const b = signPlane(title, sub, 8.0, 3.15, bg, '#fff4dc', acc); b.position.set(0, 6.2, -0.20); b.rotation.y = Math.PI; grp.add(b);
    const slot = { id, label, meshes: [f, b], def: { title, sub, bg, acc }, cur: { title, sub, bg, acc } };
    if (savedAds[id]) applyAdData(slot, savedAds[id]);
    adSlots.push(slot);
    S.add(grp);
    placedBanners.push({ id, x, z, r: 7.5 });
    regRule(grp, 'banner', 'Banner ' + id);
  }
  // Bilingual Hindi + English roadside billboards (clean player-facing defaults — editable via ?admin=1!)
  createBanner('B1', 'Road · Chikankari', 'चिकनकारी हाउस · Chikankari House', 'HAZRATGANJ · EST. 1962', 0.05, 1, '#1c5a44', '#103528');
  createBanner('B2', 'Road · Sharma Chai', 'शर्मा जी चाय वाला · Sharma Chai', 'कुल्हड़ चाय व मक्खन बन · KULHAD CHAI', 0.16, -1, '#7c2d1d', '#4d190f');
  createBanner('B3', 'Road · Metro', 'लखनऊ मेट्रो · Lucknow Metro', 'CHARBAGH ⇄ MUNSHIPULIA · चारबाग़', 0.28, 1, '#1b4965', '#0f2a3b');
  createBanner('B4', 'Road · Malai Makhan', 'मलाई मक्खन · Malai Makhan', 'ताज़ा लखनवी स्वाद · CHOWK LUCKNOW', 0.50, 1, '#5a245e', '#36123a');
  createBanner('B5', 'Road · Tunday Kababi', 'टुंडे कबाबी · Tunday Kababi', 'अमीनाबाद · ORIGINAL LUCKNOW TASTE', 0.71, 1, '#8a2f22', '#4a150e');
  createBanner('B6', 'Road · Gomti Riverfront', 'गोमती रिवरफ्रंट · Gomti Riverfront', 'स्मार्ट सिटी लखनऊ · SMART CITY', 0.96, -1, '#0f5c5c', '#093434');
  // Dedicated Roundabout / Chowk Hoardings (non-heritage chowks ONLY — NO ads on heritage arches!)
  createBanner('R1', 'Roundabout · Alambagh', 'आलमबाग़ चौराहा · ALAMBAGH CHOWK', 'नवाबों का शहर · WELCOME TO LUCKNOW', 0.10, -1, '#b45309', '#78350f');
  createBanner('R2', 'Roundabout · Dubagga', 'दुबग्गा चौराहा · DUBAGGA CHOWK', 'धीमे चलें · DRIVE SAFE LUCKNOW', 0.21, -1, '#166534', '#0e3f20');
  createBanner('R3', 'Roundabout · Kamta', 'कमता चौराहा · KAMTA CHOWK', 'स्वच्छ लखनऊ · CLEAN & GREEN CITY', 0.76, -1, '#5a245e', '#36123a');

  // Load owner-published ads.json automatically for ALL public players (admin localStorage preview overrides in Admin View only!)
  fetch('ads.json', { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(pubAds => {
      if (!pubAds || typeof pubAds !== 'object') return;
      adSlots.forEach(slot => {
        if (pubAds[slot.id]) {
          slot.def = Object.assign({}, slot.def, pubAds[slot.id]);
          if (!(IS_ADMIN && savedAds[slot.id])) applyAdData(slot, slot.def);
        }
      });
    })
    .catch(() => {});

  /* Elevated Lucknow Metro Viaduct soaring overhead across the expanded city interior! */
  const metroGrp = new THREE.Group();
  box(5.6, 1.35, 1950, 0xc8c0b6, 260, 14.2, 0, metroGrp, 0.85, 0, true);
  box(6.2, 0.35, 1950, 0x0f766e, 260, 15.0, 0, metroGrp, 0.7, 0, true);
  for (let z = -920; z <= 920; z += 90) {
    if (roadQuery(260, z).edgeDist < ROAD.CLEAR_DIST + 2.0) continue; // never block road or footpath!
    box(2.2, 14.2, 2.2, 0xbab1a6, 260, 7.0, z, metroGrp, 0.88, 0, true);
  }
  const metroTrain = new THREE.Group();
  const metroWinMat = mat(0x223847, 0.15, 0.5);
  for (let k = 0; k < 4; k++) {
    box(3.0, 3.1, 13.0, 0xe8edf0, 0, 16.8, k * 14.4, metroTrain, 0.3, 0.4, true);
    box(3.08, 0.52, 13.02, 0xc82b2b, 0, 15.9, k * 14.4, metroTrain, 0.35, 0.3, true);
    addM(boxG(3.1, 0.92, 11.2), metroWinMat, 0, 17.2, k * 14.4, metroTrain, true);
  }
  metroTrain.position.set(260, 0, 0); metroGrp.add(metroTrain); S.add(metroGrp);

  /* ---- Hazratganj Facade Buildings (strictly outside 3 m buffer, lightweight shadows!) ---- */
  function makeFacade(baseHex, litC) {
    return std({
      map: makeTex(256, 256, (g, w, h) => {
        g.fillStyle = baseHex; g.fillRect(0, 0, w, h); grain(g, w, h, 1000, 0.06);
        for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) {
          const x = 22 + k * 80, y = 20 + r * 82;
          g.fillStyle = '#f6ebd5'; g.beginPath(); g.moveTo(x - 5, y + 60); g.lineTo(x - 5, y + 20); g.arc(x + 22, y + 20, 27, Math.PI, 0); g.lineTo(x + 49, y + 60); g.fill();
          g.fillStyle = rnd() < litC ? '#ffd278' : '#2e3844'; g.beginPath(); g.moveTo(x, y + 56); g.lineTo(x, y + 20); g.arc(x + 22, y + 20, 22, Math.PI, 0); g.lineTo(x + 44, y + 56); g.fill();
          g.fillStyle = '#f6ebd5'; g.fillRect(x + 20, y, 4, 56);
        }
        for (let k = 0; k < 3; k++) {
          g.fillStyle = '#53392c'; g.fillRect(14 + k * 82, 186, 68, 70);
          g.fillStyle = rnd() < 0.72 ? 'rgba(255,212,130,0.45)' : 'rgba(255,255,255,0.12)';
          g.fillRect(20 + k * 82, 194, 56, 56);
        }
        g.fillStyle = ['#1a6644', '#8e2d22', '#20456f', '#c97e24'][Math.floor(rnd() * 4)];
        g.fillRect(0, 168, w, 16);
      })
    });
  }
  const facades = [makeFacade('#d89c70', 0.44), makeFacade('#c26e54', 0.38), makeFacade('#e7cfa2', 0.46), makeFacade('#cfb09c', 0.36), makeFacade('#b89a82', 0.40)];
  const roofMat = mat(0x7d513e);

  // Place buildings evenly along BOTH sides of the expanded ~4.8 km loop (balanced for smooth FPS!)
  for (let s = 26; s < totalLen - 18; s += 54) {
    const p = sampleCenter(s);
    for (const side of [1, -1]) {
      if (nearStopS(s, 22) || nearSignalS(s, 14)) continue;
      const distOff = ROAD.HALF + ROAD.CLEAR_DIST + 6.8 + rnd() * 2.5;
      const bx = p.x + p.lx * side * distOff, bz = p.z + p.lz * side * distOff;
      if (roadQuery(bx, bz).edgeDist < ROAD.CLEAR_DIST + 5.0 || nearBanner(bx, bz, 12) || hitBuilding(bx, bz, 9.5)) continue;
      const h = 6.5 + rnd() * 8.5, w = 9.0, d = 8.4;
      const grp = new THREE.Group();
      grp.position.set(bx, 0, bz);
      grp.rotation.y = Math.atan2(-p.lx * side, -p.lz * side);
      const bg = new THREE.BoxGeometry(w, h, d);
      const uv = bg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (h / 8.0));
      addM(bg, facades[Math.floor(rnd() * facades.length)], 0, h / 2, 0, grp, true);
      addM(boxG(w + 0.7, 0.45, d + 0.7), roofMat, 0, h + 0.22, 0, grp, true);
      if (rnd() < 0.28) addM(new THREE.SphereGeometry(1.4, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf2e4c8), 0, h + 0.44, 0, grp, true);
      S.add(grp);
      placedBuildings.push({ x: bx, z: bz, r: 7.4 });
      regRule(grp, 'building', 'Building');
    }
  }

  /* =====================================================================
   * 3. REALISTIC MULTI-TIER TREES & BOULEVARD LAMPS (behind 3 m buffer!)
   * ===================================================================== */
  function makeRealisticTree(kind) {
    const g = new THREE.Group();
    if (kind === 0) {
      // Wide-canopy Neem / Banyan with flared trunk + angled branches + layered leaf puffs
      cyl(0.24, 0.46, 3.2, 0x5c3d28, 0, 1.55, 0, g, 8, 0.92, 0, true);
      const branches = [[0.55, 3.1, 0.35, -0.5, 0.3], [-0.52, 3.0, -0.35, 0.45, -0.35], [0.1, 3.3, -0.55, 0.2, 0.52]];
      for (const [bx, by, bz, rz, rx] of branches) {
        const br = cyl(0.08, 0.16, 1.9, 0x5a3b27, bx * 0.6, by, bz * 0.6, g, 6, 0.92, 0, true);
        br.rotation.z = rz; br.rotation.x = rx;
      }
      const leaves = [
        [0, 4.9, 0, 1.55, 0x38692c], [1.05, 4.2, 0.55, 1.15, 0x457c35], [-1.05, 4.15, -0.55, 1.2, 0x2f5a24],
        [0.45, 4.5, -0.95, 1.05, 0x4f8a3c], [-0.55, 4.55, 0.95, 1.0, 0x3b6e2e], [0.2, 5.6, 0.2, 1.05, 0x558f3e]
      ];
      for (const [lx, ly, lz, r, c] of leaves) {
        const m = addM(new THREE.IcosahedronGeometry(r, 1), mat(c, 0.88), lx, ly, lz, g, true);
        m.scale.set(1.15, 0.72, 1.1);
      }
    } else {
      // Tall graceful Ashoka avenue tree (tiered dark-green cones + straight bark trunk)
      cyl(0.16, 0.26, 2.8, 0x593d2b, 0, 1.4, 0, g, 8, 0.92, 0, true);
      for (let t = 0; t < 4; t++) {
        const cone = addM(new THREE.ConeGeometry(1.18 - t * 0.22, 2.2 - t * 0.25, 9), mat(t % 2 ? 0x2f5e2c : 0x3c7134, 0.88), 0, 2.9 + t * 1.15, 0, g, true);
        cone.rotation.y = t * 0.5;
      }
    }
    return g;
  }

  const lampGlowMat = new THREE.MeshBasicMaterial({
    map: makeTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,214,120,0.45)'); gr.addColorStop(1, 'rgba(255,170,70,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
  });

  let treeIdx = 0;
  for (let s = 16; s < totalLen; s += 42) {
    const p = sampleCenter(s);
    const side = (treeIdx % 2 === 0) ? 1 : -1;
    const isLamp = (treeIdx++ % 3 === 2);
    if (nearStopS(s, 17) || nearSignalS(s, 12)) continue;
    const off = ROAD.HALF + ROAD.CLEAR_DIST + (isLamp ? 0.9 : 2.6);
    const px = p.x + p.lx * side * off, pz = p.z + p.lz * side * off;
    if (roadQuery(px, pz).edgeDist < ROAD.CLEAR_DIST + 0.4 || nearBanner(px, pz, 4) || hitBuilding(px, pz, 2.4)) continue;
    if (isLamp) {
      const g = new THREE.Group(); g.position.set(px, 0, pz);
      box(0.48, 0.42, 0.48, 0x6f6862, 0, 0.08, 0, g, 0.9, 0, true);
      cyl(0.08, 0.12, 5.5, 0x2c3238, 0, 2.85, 0, g, 8, 0.45, 0.7, true);
      const bulbM = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });
      addM(new THREE.SphereGeometry(0.26, 8, 6), bulbM, 0, 5.65, 0, g, true);
      lampBulbs.push(bulbM);
      const poolM = lampGlowMat.clone();
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 8.5), poolM);
      pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.21, 0);
      pool.userData.ignoreRule = true; // ground light glow decal, not a solid obstacle!
      g.add(pool);
      lampPools.push(poolM);
      S.add(g); regRule(g, 'pole', 'Boulevard lamp');
    } else {
      const t = makeRealisticTree(treeIdx % 2);
      t.position.set(px, 0, pz);
      S.add(t); regRule(t, 'tree', 'Tree');
    }
  }

  /* =====================================================================
   * 4. ARTICULATED HUMANS (legs, knees, arms, elbows, walking & arguing!)
   * ===================================================================== */
  const SKIN_TONES = [0xb67b54, 0xc9926c, 0x9c6440, 0xd4a17d];
  const SHIRTS = [0x265c96, 0x9b2c22, 0x1e6b44, 0xd88826, 0x7c2d68, 0xe8e2d8, 0x0f766e, 0xc2410c];
  const PANTS = [0x283040, 0x3b3532, 0x1e3a5f, 0x4b5563];

  function makeHuman(opts) {
    const o = opts || {};
    const skin = o.skin !== undefined ? o.skin : SKIN_TONES[Math.floor(rnd() * SKIN_TONES.length)];
    const shirt = o.shirt !== undefined ? o.shirt : SHIRTS[Math.floor(rnd() * SHIRTS.length)];
    const pants = o.pants !== undefined ? o.pants : PANTS[Math.floor(rnd() * PANTS.length)];
    const root = new THREE.Group();
    const hip = new THREE.Group(); hip.position.y = 0.86; root.add(hip);
    // Torso + neck + head + hair/helmet
    const torso = box(0.42, 0.56, 0.24, shirt, 0, 0.30, 0, hip, 0.78, 0, !o.shadow);
    cyl(0.065, 0.075, 0.12, skin, 0, 0.62, 0, hip, 8, 0.8, 0, true);
    const head = new THREE.Group(); head.position.set(0, 0.79, 0); hip.add(head);
    ball(0.165, skin, 0, 0, 0, head, 0.75, 0, true);
    if (o.policeCap) {
      cyl(0.18, 0.17, 0.09, 0xffffff, 0, 0.12, 0, head, 12, 0.5, 0, true);
      cyl(0.175, 0.175, 0.035, 0x1a3058, 0, 0.085, 0, head, 12, 0.5, 0, true);
      box(0.22, 0.025, 0.12, 0x161d2b, 0, 0.065, 0.14, head, 0.3, 0.2, true);
    } else if (o.helmet) {
      ball(0.19, o.helmet, 0, 0.03, -0.01, head, 0.2, 0.6, true);
      box(0.24, 0.08, 0.09, 0x0b0e14, 0, 0.0, 0.16, head, 0.08, 0.9, true);
    } else {
      ball(0.17, o.hair || 0x1b1310, 0, 0.05, -0.03, head, 0.85, 0, true);
      if (o.glasses) box(0.22, 0.06, 0.05, 0x111318, 0, 0.01, 0.15, head, 0.1, 0.8, true);
    }
    if (o.safetyVest) {
      const s1 = box(0.06, 0.58, 0.26, 0xd8f028, 0, 0.30, 0, hip, 0.4, 0.1, true); s1.rotation.z = 0.48;
      const s2 = box(0.45, 0.08, 0.26, 0xd8f028, 0, 0.10, 0, hip, 0.4, 0.1, true); void s2;
    }
    // Articulated arms (shoulder pivot -> upper arm -> elbow pivot -> forearm + hand)
    const makeArm = side => {
      const sh = new THREE.Group(); sh.position.set(side * 0.26, 0.52, 0); hip.add(sh);
      cyl(0.056, 0.048, 0.28, shirt, 0, -0.14, 0, sh, 7, 0.8, 0, true);
      const el = new THREE.Group(); el.position.set(0, -0.28, 0); sh.add(el);
      cyl(0.044, 0.038, 0.26, skin, 0, -0.13, 0, el, 7, 0.75, 0, true);
      ball(0.048, skin, 0, -0.28, 0, el, 0.75, 0, true);
      return { sh, el };
    };
    // Articulated legs (hip pivot -> thigh -> knee pivot -> shin + shoe)
    const makeLeg = side => {
      const lg = new THREE.Group(); lg.position.set(side * 0.115, 0, 0); hip.add(lg);
      cyl(0.072, 0.060, 0.42, pants, 0, -0.21, 0, lg, 7, 0.85, 0, true);
      const kn = new THREE.Group(); kn.position.set(0, -0.42, 0); lg.add(kn);
      cyl(0.058, 0.048, 0.40, pants, 0, -0.20, 0, kn, 7, 0.85, 0, true);
      box(0.11, 0.08, 0.20, 0x1a1715, 0, -0.42, 0.05, kn, 0.7, 0, true);
      return { lg, kn };
    };
    const armL = makeArm(1), armR = makeArm(-1);
    const legL = makeLeg(1), legR = makeLeg(-1);
    return { root, hip, torso, head, armL, armR, legL, legR };
  }

  function poseWalk(h, phase) {
    const s = Math.sin(phase);
    h.hip.position.y = 0.86 + Math.abs(Math.cos(phase)) * 0.045;
    h.legL.lg.rotation.x = s * 0.56; h.legL.kn.rotation.x = Math.max(0, -s * 0.58);
    h.legR.lg.rotation.x = -s * 0.56; h.legR.kn.rotation.x = Math.max(0, s * 0.58);
    h.armL.sh.rotation.x = -s * 0.48; h.armL.el.rotation.x = -Math.max(0.12, -s * 0.35);
    h.armR.sh.rotation.x = s * 0.48; h.armR.el.rotation.x = -Math.max(0.12, s * 0.35);
    h.armL.sh.rotation.z = 0.08; h.armR.sh.rotation.z = -0.08;
    h.head.rotation.set(0, 0, 0);
  }
  function poseWave(h, t) {
    h.hip.position.y = 0.86;
    h.legL.lg.rotation.x = h.legR.lg.rotation.x = 0;
    h.legL.kn.rotation.x = h.legR.kn.rotation.x = 0;
    h.armR.sh.rotation.set(-2.2, 0, -0.35 + Math.sin(t * 7) * 0.35);
    h.armR.el.rotation.x = -0.4;
    h.armL.sh.rotation.set(-0.1, 0, 0.14); h.armL.el.rotation.x = -0.25;
  }
  function poseArgue(h, t, phaseOff, speaking) {
    const a = t * (speaking ? 11 : 4.5) + phaseOff;
    if (speaking) {
      h.hip.position.y = 0.84 + Math.abs(Math.sin(a * 0.5)) * 0.06;
      h.torso.rotation.x = 0.22 + Math.sin(a) * 0.09;
      h.head.rotation.set(Math.sin(a * 1.4) * 0.18, Math.sin(a * 0.9) * 0.30, 0);
      h.armL.sh.rotation.set(-1.35 + Math.sin(a) * 0.55, 0, 0.38 + Math.cos(a * 0.7) * 0.25);
      h.armL.el.rotation.x = -0.65 + Math.sin(a * 1.3) * 0.42;
      h.armR.sh.rotation.set(-1.65 - Math.sin(a * 1.1) * 0.62, 0, -0.32 - Math.sin(a * 0.8) * 0.25);
      h.armR.el.rotation.x = -0.45 - Math.cos(a) * 0.38;
      h.legL.lg.rotation.x = 0.15 * Math.sin(a * 0.5); h.legR.lg.rotation.x = -0.15 * Math.sin(a * 0.5);
    } else {
      // Listening stance: hands on hips / head shake!
      h.hip.position.y = 0.86;
      h.torso.rotation.x = -0.04;
      h.head.rotation.set(0.05, Math.sin(a) * 0.24, 0);
      h.armL.sh.rotation.set(-0.2, 0, 0.52); h.armL.el.rotation.x = -1.15;
      h.armR.sh.rotation.set(-0.2, 0, -0.52); h.armR.el.rotation.x = -1.15;
      h.legL.lg.rotation.x = 0.05; h.legR.lg.rotation.x = -0.05;
    }
  }
  function posePolice(h, state, t) {
    h.hip.position.y = 0.86; h.torso.rotation.x = 0; h.legL.lg.rotation.x = h.legR.lg.rotation.x = 0;
    if (state === 'red') {
      // Firm STOP palm forward + raised baton
      h.armL.sh.rotation.set(-1.55, 0, 0.12); h.armL.el.rotation.x = -0.25;
      h.armR.sh.rotation.set(-2.3, 0, -0.18 + Math.sin(t * 4) * 0.08); h.armR.el.rotation.x = -0.2;
      h.head.rotation.set(0, Math.sin(t * 2) * 0.15, 0);
    } else if (state === 'yellow') {
      // Caution / slow down raised waving hand
      h.armR.sh.rotation.set(-2.0, 0, -0.3 + Math.sin(t * 8) * 0.25); h.armR.el.rotation.x = -0.35;
      h.armL.sh.rotation.set(-0.9, 0, 0.25); h.armL.el.rotation.x = -0.45;
      h.head.rotation.set(0, 0, 0);
    } else {
      // GREEN: lively beckoning wave forward!
      h.armR.sh.rotation.set(-1.2 + Math.sin(t * 6.5) * 0.55, 0, -0.25); h.armR.el.rotation.x = -0.75 + Math.sin(t * 6.5) * 0.35;
      h.armL.sh.rotation.set(-0.85, 0, 0.25 + Math.cos(t * 6.5) * 0.2); h.armL.el.rotation.x = -0.5;
      h.head.rotation.set(0, 0.45, 0);
    }
  }
  function poseSeated(h, kind) {
    if (kind === 'bikeRider') {
      h.hip.position.y = 0.92;
      h.torso.rotation.x = 0.30;
      h.legL.lg.rotation.set(-0.95, 0, 0.24); h.legL.kn.rotation.x = 1.25;
      h.legR.lg.rotation.set(-0.95, 0, -0.24); h.legR.kn.rotation.x = 1.25;
      h.armL.sh.rotation.set(-1.12, 0, 0.15); h.armL.el.rotation.x = -0.45;
      h.armR.sh.rotation.set(-1.12, 0, -0.15); h.armR.el.rotation.x = -0.45;
    } else if (kind === 'pillion') {
      h.hip.position.y = 0.94;
      h.torso.rotation.x = 0.18;
      h.legL.lg.rotation.set(-0.92, 0, 0.30); h.legL.kn.rotation.x = 1.22;
      h.legR.lg.rotation.set(-0.92, 0, -0.30); h.legR.kn.rotation.x = 1.22;
      h.armL.sh.rotation.set(-0.85, 0, 0.22); h.armL.el.rotation.x = -0.55;
      h.armR.sh.rotation.set(-0.85, 0, -0.22); h.armR.el.rotation.x = -0.55;
    } else {
      // Auto driver or passenger seated cleanly on bench
      h.hip.position.y = 0.72;
      h.torso.rotation.x = 0.05;
      h.legL.lg.rotation.set(-1.45, 0, 0.05); h.legL.kn.rotation.x = 1.48;
      h.legR.lg.rotation.set(-1.45, 0, -0.05); h.legR.kn.rotation.x = 1.48;
      const drive = kind === 'autoDriver';
      h.armL.sh.rotation.set(drive ? -1.05 : -0.55, 0, 0.1); h.armL.el.rotation.x = drive ? -0.35 : -0.85;
      h.armR.sh.rotation.set(drive ? -1.05 : -0.55, 0, -0.1); h.armR.el.rotation.x = drive ? -0.35 : -0.85;
    }
  }

  /* =====================================================================
   * 5. UPGRADED REALISTIC AUTO (6 seats + "बुरी नज़र वाले तेरा मुँह काला") & BIKE (3 seats!)
   * ===================================================================== */
  const tyreGeo = new THREE.TorusGeometry(0.32, 0.13, 10, 20);
  const rimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.18, 12);
  const bikeTyreGeo = new THREE.TorusGeometry(0.38, 0.105, 10, 22);
  const bikeRimGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.075, 16);
  const headConeMat = new THREE.MeshBasicMaterial({
    map: makeTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,248,210,0.92)'); gr.addColorStop(0.45, 'rgba(255,220,140,0.38)'); gr.addColorStop(1, 'rgba(255,200,90,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });

  function makeWheel(x, y, z, p, isBike) {
    const g = new THREE.Group(); g.position.set(x, y, z); p.add(g);
    addM(isBike ? bikeTyreGeo : tyreGeo, mat(0x161618, 0.92), 0, 0, 0, g, true).rotation.y = Math.PI / 2;
    addM(isBike ? bikeRimGeo : rimGeo, mat(0xcad0d8, 0.24, 0.88), 0, 0, 0, g, true).rotation.z = Math.PI / 2;
    return g;
  }
  function profile(pts, w, c, p, r, m, ns) {
    const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]);
    for (const q of pts.slice(1)) q.length === 4 ? s.quadraticCurveTo(q[0], q[1], q[2], q[3]) : s.lineTo(q[0], q[1]);
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.055, bevelThickness: 0.055, bevelSegments: 2 });
    g.rotateY(-Math.PI / 2); g.translate(w / 2, 0, 0);
    return addM(g, mat(c, r === undefined ? 0.34 : r, m === undefined ? 0.22 : m), 0, 0, 0, p, ns);
  }

  /* ---- Random UP 32 Plates + Custom Auto Themes & Goodies ---- */
  const PLATE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  function randomLucknowPlate() {
    const l1 = PLATE_CHARS[Math.floor(Math.random() * PLATE_CHARS.length)];
    const l2 = PLATE_CHARS[Math.floor(Math.random() * PLATE_CHARS.length)];
    const num = String(1000 + Math.floor(Math.random() * 9000));
    return { letters: l1 + l2, digits: num };
  }
  const PAINT_THEMES = {
    classic: { body: 0x116b3f, canopy: 0xffc820, rhymeBg: '#0f3d26', rhymeFg: '#ffe04d' },
    teal:    { body: 0x0f5c6e, canopy: 0xffd257, rhymeBg: '#0b3a47', rhymeFg: '#ffe88a' },
    maroon:  { body: 0x7a1f2b, canopy: 0xf5c15d, rhymeBg: '#4c111a', rhymeFg: '#ffe082' },
    saffron: { body: 0x9a3b14, canopy: 0xffe082, rhymeBg: '#5c210b', rhymeFg: '#fff2b0' }
  };
  let garageUnlocked = false;
  const customAuto = {
    plate: randomLucknowPlate(),
    rhyme: 'बुरी नज़र वाले तेरा मुँह काला',
    paint: 'classic',
    garland: false,
    mirchi: false,
    fairy: false,
    bumper: false,
    hornMode: 'cycle'
  };
  const savedCustom = readGC().customAuto;
  if (savedCustom && savedCustom.plate && savedCustom.plate.letters && savedCustom.plate.digits) {
    Object.assign(customAuto, savedCustom);
    garageUnlocked = true;
  }
  const formatPlate = p => 'UP32 · ' + (p.letters || 'LN') + ' ' + (p.digits || '4821');

  function buildAutoModel(isPlayer) {
    const root = new THREE.Group(), pivot = new THREE.Group(); root.add(pivot);
    const wheels = [];
    // Wide Bajaj-RE-inspired lower body (seats 4 across rear + 2 jump seats!)
    const bodyMesh = profile([[-1.82, 0.56], [1.22, 0.56], [1.62, 0.68], [2.25, 0.72, 2.20, 1.24], [1.98, 1.56, 1.38, 1.56], [1.05, 1.06], [-0.55, 1.06], [-1.82, 1.46]], 2.02, 0x116b3f, pivot, 0.32, 0.2);
    const trimMesh = box(2.12, 0.16, 2.95, 0xffc820, 0, 1.08, -0.35, pivot, 0.34, 0.1, true);
    // Yellow canopy canvas roof with ribbed supports & rear apron
    const canopyMesh = profile([[-1.88, 2.48], [-1.92, 2.92, -1.25, 2.96], [0.72, 2.98], [1.56, 2.92, 1.62, 2.48]], 2.12, 0xffc820, pivot, 0.42, 0.08, !isPlayer);
    // Open rear canopy frame (corner posts + rolled yellow valance) so all 6 seated passengers are VISIBLE from Chase Cam!
    const postMeshes = [];
    for (const sx of [-0.94, 0.94]) {
      postMeshes.push(cyl(0.05, 0.05, 1.12, 0xffc820, sx, 1.98, -1.78, pivot, 8, 0.42, 0.1, true));
    }
    const flapMesh = box(2.02, 0.22, 0.14, 0xffc820, 0, 2.44, -1.80, pivot, 0.42, 0.1, true); // rolled-up rear flap
    // Optional player goodies groups (Marigold Garland, Nimbu-Mirchi, LED Fairy Lights, Chrome Bumper)
    const garlandGrp = new THREE.Group(); garlandGrp.visible = false;
    for (let gx = -0.82; gx <= 0.82; gx += 0.22) {
      const c = Math.round((gx + 1) * 5) % 2 ? 0xff7b18 : 0xffc820;
      ball(0.095, c, gx, 2.38 - Math.abs(gx) * 0.06, 1.48, garlandGrp, 0.7, 0, true);
      ball(0.09, c, gx, 2.36 - Math.abs(gx) * 0.05, -1.88, garlandGrp, 0.7, 0, true);
    }
    pivot.add(garlandGrp);
    const mirchiGrp = new THREE.Group(); mirchiGrp.visible = false;
    cyl(0.01, 0.01, 0.28, 0x222222, 0, 1.02, 2.28, mirchiGrp, 5, 0.8, 0, true);
    ball(0.075, 0xd8d820, 0, 0.88, 2.28, mirchiGrp, 0.55, 0, true);
    for (let mc = 0; mc < 3; mc++) cyl(0.018, 0.032, 0.09, 0x239b38, (mc - 1) * 0.04, 0.78 - mc * 0.05, 2.28, mirchiGrp, 5, 0.6, 0, true);
    cyl(0.01, 0.01, 0.22, 0x222222, 0.72, 0.84, -2.02, mirchiGrp, 5, 0.8, 0, true);
    ball(0.06, 0xd8d820, 0.72, 0.71, -2.02, mirchiGrp, 0.55, 0, true);
    pivot.add(mirchiGrp);
    const fairyGrp = new THREE.Group(); fairyGrp.visible = false;
    for (let fz = -1.7; fz <= 1.4; fz += 0.44) {
      for (const sx of [-1.07, 1.07]) {
        const fc = [0xffcf40, 0xff5a6f, 0x45f59c, 0x4fd1ff][Math.abs(Math.round(fz * 4 + sx)) % 4];
        const lm = new THREE.MeshBasicMaterial({ color: fc });
        addM(new THREE.SphereGeometry(0.048, 6, 5), lm, sx, 2.50, fz, fairyGrp, true);
        if (isPlayer) autoFairyLights.push(lm);
      }
    }
    pivot.add(fairyGrp);
    const bumperGrp = new THREE.Group(); bumperGrp.visible = false;
    box(1.96, 0.14, 0.16, 0xd4dae2, 0, 0.76, 2.29, bumperGrp, 0.2, 0.9, true);
    for (const sx of [-0.62, 0.62]) box(0.10, 0.34, 0.14, 0xd4dae2, sx, 0.86, 2.29, bumperGrp, 0.2, 0.9, true);
    pivot.add(bumperGrp);
    // Frame pillars, windshield frame, wiper & mirrors (open view from Driver POV!)
    for (const sx of [-0.94, 0.94]) {
      cyl(0.045, 0.045, 1.44, 0x1a1c20, sx, 1.82, 1.42, pivot, 8, 0.4, 0.7, true).rotation.x = -0.10;
      cyl(0.045, 0.045, 1.44, 0x1a1c20, sx, 1.82, -0.10, pivot, 8, 0.4, 0.7, true);
      box(0.04, 0.08, 0.42, 0x1a1c20, sx * 1.15, 1.92, 1.42, pivot, 0.3, 0.6, true);
      addM(boxG(0.18, 0.13, 0.04), mat(0x9fc8d8, 0.1, 0.85), sx * 1.19, 1.92, 1.24, pivot, true);
    }
    // Raised dashboard cowl, handlebars & glowing speedometer (clearly visible in Driver POV!)
    box(1.82, 0.24, 0.36, 0x1f2228, 0, 1.38, 1.32, pivot, 0.6, 0.3, true);
    cyl(0.036, 0.040, 0.82, 0x1a1c20, 0, 1.50, 1.14, pivot, 8, 0.35, 0.7, true).rotation.z = Math.PI / 2;
    // Detailed real gauge-face speedometer texture (dark dial, ticks, km/h, red needle!)
    const speedoFace = makeTex(256, 256, (g, W, H) => {
      g.fillStyle = '#0e141b'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#6ee7b7'; g.lineWidth = 8; g.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.78 + (i / 10) * Math.PI * 1.44;
        g.strokeStyle = i >= 8 ? '#ff5b4a' : '#e6fff5';
        g.lineWidth = i % 2 === 0 ? 6 : 3;
        g.beginPath(); g.moveTo(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86); g.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108); g.stroke();
      }
      g.fillStyle = '#3ef29c'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText('km/h', 128, 186);
      const na = Math.PI * 1.05;
      g.strokeStyle = '#ff6b35'; g.lineWidth = 7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(na) * 82, 128 + Math.sin(na) * 82); g.stroke();
      g.fillStyle = '#ffc826'; g.beginPath(); g.arc(128, 128, 12, 0, Math.PI * 2); g.fill();
    });
    const speedoMat = new THREE.MeshBasicMaterial({ map: speedoFace });
    addM(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 18), mat(0x161a20, 0.4, 0.7), 0, 1.52, 1.26, pivot, true).rotation.x = -Math.PI / 2.8;
    const autoDial = new THREE.Mesh(new THREE.CircleGeometry(0.10, 20), speedoMat);
    autoDial.position.set(0, 1.535, 1.228); autoDial.rotation.set(0.45, Math.PI, 0, 'YXZ'); pivot.add(autoDial);
    // Windshield glass + wiper + small top-tucked brass tassel (never covers arches!)
    addM(boxG(1.80, 0.96, 0.03), std({ color: col(0xb4dfee), transparent: true, opacity: 0.14, roughness: 0.06, metalness: 0.3 }), 0, 2.04, 1.44, pivot, true);
    box(0.032, 0.46, 0.032, 0x161618, 0.22, 1.76, 1.48, pivot, 0.4, 0.6, true).rotation.z = 0.28;
    cyl(0.008, 0.008, 0.14, 0xd8a82b, 0.42, 2.40, 1.36, pivot, 6, 0.3, 0.8, true);
    ball(0.042, 0xe63946, 0.42, 2.31, 1.36, pivot, 0.5, 0, true);
    // Seats: wide rear bench + side front jump bench (for 6 passengers!)
    box(1.78, 0.22, 0.62, 0x6b2822, 0, 1.18, -1.10, pivot, 0.8, 0, true);
    box(1.78, 0.48, 0.14, 0x6b2822, 0, 1.46, -1.44, pivot, 0.8, 0, true);
    box(1.88, 0.16, 0.20, 0x24262b, 0, 0.66, -1.88, pivot, 0.35, 0.8, true); // rear bumper
    // Headlamp + warm glow + taillights + amber indicators
    addM(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff5c8 }), 0, 1.24, 2.24, pivot, true);
    for (const sx of [-0.82, 0.82]) {
      addM(boxG(0.28, 0.15, 0.08), new THREE.MeshBasicMaterial({ color: 0xff2a1f }), sx, 1.00, -1.91, pivot, true);
      addM(boxG(0.16, 0.10, 0.07), new THREE.MeshBasicMaterial({ color: 0xffaa18 }), sx * 1.12, 1.00, -1.90, pivot, true);
    }
    const beamM = headConeMat.clone();
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 11), beamM);
    beam.rotation.x = -Math.PI / 2; beam.position.set(0, 0.05, 6.8); pivot.add(beam);
    headBeams.push(beamM);

    // Random commercial UP 32 plate + rear rhyme pushed cleanly clear of bumper!
    const plText = formatPlate(isPlayer ? customAuto.plate : randomLucknowPlate());
    const plate = signPlane(plText, '', 1.16, 0.28, '#ffc820', '#121212');
    plate.position.set(0, 0.81, -2.01); plate.rotation.y = Math.PI; pivot.add(plate);
    const rhyme = signPlane('बुरी नज़र वाले तेरा मुँह काला', '', 1.98, 0.44, '#0f3d26', '#ffe04d', '#092416', true);
    rhyme.position.set(0, 1.25, -2.01); rhyme.rotation.y = Math.PI; pivot.add(rhyme);

    // Driver seated inside
    const driver = makeHuman({ shirt: 0x9b8456, pants: 0x4b4432, glasses: true });
    driver.root.position.set(0, 0.42, 0.50); poseSeated(driver, 'autoDriver');
    pivot.add(driver.root);

    // 6 Passenger seat anchors inside the shared Lucknow auto!
    const seatOffsets = [
      [-0.64, 0.44, -0.96], [-0.21, 0.44, -0.96], [0.22, 0.44, -0.96], [0.65, 0.44, -0.96], // 4 across rear bench
      [-0.58, 0.42, 0.08], [0.58, 0.42, 0.08] // 2 side/front jump seats!
    ];
    wheels.push(makeWheel(0, 0.46, 1.92, pivot, false), makeWheel(-1.04, 0.46, -1.04, pivot, false), makeWheel(1.04, 0.46, -1.04, pivot, false));
    return { root, pivot, wheels, wheelR: 0.46, driver, seatOffsets, isBike: false, plateMesh: plate, rhymeMesh: rhyme, bodyMesh, trimMesh, canopyMesh, postMeshes, flapMesh, garlandGrp, mirchiGrp, fairyGrp, bumperGrp };
  }

  function buildBikeModel(paintColor, jacketColor, hasRider) {
    const root = new THREE.Group();
    const wp = new THREE.Group(); wp.position.set(0, 0.49, -0.88); root.add(wp);
    const pivot = new THREE.Group(); pivot.position.set(0, -0.49, 0.88); wp.add(pivot);
    const wR = makeWheel(0, 0.49, -0.88, pivot, true), wF = makeWheel(0, 0.49, 0.92, pivot, true);
    box(0.24, 0.56, 0.96, 0x22252b, 0, 0.72, 0.02, pivot, 0.45, 0.7, true);
    cyl(0.18, 0.18, 0.34, 0xb8bcc4, 0, 0.66, 0.12, pivot, 10, 0.3, 0.85, true).rotation.z = Math.PI / 2;
    for (const sx of [-0.22, 0.22]) {
      cyl(0.052, 0.044, 1.32, 0xd8dce4, sx, 0.42, -0.25, pivot, 9, 0.18, 0.92, true).rotation.x = Math.PI / 2 - 0.06;
      cyl(0.032, 0.032, 0.84, 0xc8ccd4, sx * 0.65, 0.86, 0.76, pivot, 7, 0.2, 0.9, true).rotation.x = -0.34;
    }
    const tank = addM(new THREE.SphereGeometry(0.28, 14, 10), mat(paintColor, 0.18, 0.68), 0, 1.07, 0.28, pivot, true);
    tank.scale.set(0.88, 0.74, 1.64);
    // Longer triple-ride seat + staggered 2 pillion friend anchors clearly visible together!
    box(0.32, 0.13, 1.56, 0x2b2220, 0, 0.96, -0.68, pivot, 0.82, 0, true);
    box(0.24, 0.08, 0.44, paintColor, 0, 0.90, -1.42, pivot, 0.25, 0.55, true);
    // Handlebars + sky-tinted bezel mirrors + real gauge speedometer (clearly framed in Driver POV!)
    cyl(0.030, 0.030, 0.92, 0x1a1c20, 0, 1.34, 0.64, pivot, 8, 0.35, 0.7, true).rotation.z = Math.PI / 2;
    const mirrorGlass = std({ color: col(0x8ec5e8), roughness: 0.06, metalness: 0.88 });
    for (const sx of [-0.42, 0.42]) {
      cyl(0.014, 0.014, 0.26, 0x22252b, sx, 1.46, 0.62, pivot, 6, 0.3, 0.8, true);
      const mRing = addM(new THREE.CylinderGeometry(0.095, 0.095, 0.025, 16), mat(0x1b1e24, 0.35, 0.7), sx, 1.58, 0.62, pivot, true);
      mRing.rotation.x = Math.PI / 2;
      const mGlass = new THREE.Mesh(new THREE.CircleGeometry(0.082, 16), mirrorGlass);
      mGlass.position.set(sx, 1.58, 0.605); mGlass.rotation.y = Math.PI; pivot.add(mGlass);
    }
    const bSpeedo = makeTex(256, 256, (g, W, H) => {
      g.fillStyle = '#0e141b'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#6ee7b7'; g.lineWidth = 8; g.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.78 + (i / 10) * Math.PI * 1.44;
        g.strokeStyle = i >= 8 ? '#ff5b4a' : '#e6fff5'; g.lineWidth = i % 2 === 0 ? 6 : 3;
        g.beginPath(); g.moveTo(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86); g.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108); g.stroke();
      }
      g.fillStyle = '#3ef29c'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText('km/h', 128, 186);
      const na = Math.PI * 1.02;
      g.strokeStyle = '#ff6b35'; g.lineWidth = 7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(na) * 82, 128 + Math.sin(na) * 82); g.stroke();
      g.fillStyle = '#ffc826'; g.beginPath(); g.arc(128, 128, 12, 0, Math.PI * 2); g.fill();
    });
    addM(new THREE.CylinderGeometry(0.105, 0.105, 0.04, 18), mat(0x161a20, 0.35, 0.7), 0, 1.40, 0.68, pivot, true).rotation.x = -Math.PI / 2.8;
    const bDial = new THREE.Mesh(new THREE.CircleGeometry(0.095, 20), new THREE.MeshBasicMaterial({ map: bSpeedo }));
    bDial.position.set(0, 1.415, 0.650); bDial.rotation.set(0.45, Math.PI, 0, 'YXZ'); pivot.add(bDial);
    addM(new THREE.SphereGeometry(0.14, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff8d8 }), 0, 1.10, 0.78, pivot, true);
    addM(boxG(0.22, 0.08, 0.06), new THREE.MeshBasicMaterial({ color: 0xff2820 }), 0, 0.94, -1.62, pivot, true);
    const bPlate = signPlane(formatPlate(randomLucknowPlate()), '', 0.48, 0.16, '#f6f6f0', '#121212');
    bPlate.position.set(0, 0.77, -1.65); bPlate.rotation.y = Math.PI; pivot.add(bPlate);
    const bBeamM = headConeMat.clone();
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 10), bBeamM);
    beam.rotation.x = -Math.PI / 2; beam.position.set(0, 0.05, 5.8); pivot.add(beam);
    headBeams.push(bBeamM);

    let rider = null;
    if (hasRider !== false) {
      rider = makeHuman({ shirt: jacketColor, pants: 0x263242, helmet: 0x1e222a });
      rider.root.position.set(0, 0.22, 0.12);
      poseSeated(rider, 'bikeRider');
      pivot.add(rider.root);
    }
    // 2 clearly staggered Pillion friend seats on rear seat (triple riding Indian style!)
    const pillionOffsets = [[0.14, 0.26, -0.52], [-0.14, 0.30, -1.08]];
    return { root, pivot, wheeliePivot: wp, wheels: [wF, wR], wheelR: 0.49, rider, pillionOffsets, isBike: true };
  }

  const playerAuto = buildAutoModel(true);
  const playerBike = buildBikeModel(0xc62333, 0x1c2028, true);
  playerBike.root.visible = false;
  S.add(playerAuto.root, playerBike.root);

  let selectedVeh = 'auto';
  const curModel = () => selectedVeh === 'bike' ? playerBike : playerAuto;

  /* ---- Boarded Passenger / Friend Visual Meshes inside Vehicle ---- */
  const boardedAutoMeshes = [];
  const boardedBikeMeshes = [];
  function syncBoardedVisuals() {
    while (boardedAutoMeshes.length) playerAuto.pivot.remove(boardedAutoMeshes.pop());
    while (boardedBikeMeshes.length) playerBike.pivot.remove(boardedBikeMeshes.pop());
    if (selectedVeh === 'auto') {
      passengers.slice(0, 6).forEach((p, idx) => {
        const h = makeHuman({ shirt: p.shirt, pants: p.pants, hair: p.hair, skin: p.skin });
        const [sx, sy, sz] = playerAuto.seatOffsets[idx];
        h.root.position.set(sx, sy, sz);
        poseSeated(h, 'autoPax');
        playerAuto.pivot.add(h.root);
        boardedAutoMeshes.push(h.root);
      });
    } else {
      passengers.slice(0, 2).forEach((p, idx) => {
        const h = makeHuman({ shirt: p.shirt, pants: p.pants, hair: p.hair, skin: p.skin });
        const [sx, sy, sz] = playerBike.pillionOffsets[idx];
        h.root.position.set(sx, sy, sz);
        poseSeated(h, 'pillion');
        playerBike.pivot.add(h.root);
        boardedBikeMeshes.push(h.root);
      });
    }
  }

  /* =====================================================================
   * 6. LIVING ENDLESS LEFT-HAND TRAFFIC (CW outer + CCW inner, NO ghosting!)
   * ===================================================================== */
  /* ---- Authentic Indian Cars (Sedan/SUV) & UPSRTC City Buses ---- */
  function makeCar(c, bus) {
    const g = new THREE.Group();
    const plText = formatPlate(randomLucknowPlate());
    if (bus) {
      // Low-floor Lucknow City / UPSRTC Bus with destination board, framed windows, door & mirrors!
      profile([[-4.1, 0.52], [4.0, 0.52], [4.12, 1.25], [4.04, 2.95, 3.55, 3.18], [-3.85, 3.18], [-4.12, 2.98, -4.14, 2.65]], 2.34, c, g, 0.34, 0.25, true);
      box(2.40, 0.26, 8.12, 0xf3ebda, 0, 1.15, -0.05, g, 0.5, 0.1, true); // city stripe
      box(2.38, 0.96, 6.7, 0x17242e, 0, 2.24, -0.15, g, 0.1, 0.65, true); // continuous panoramic windows
      // Window divider pillars
      for (const pz of [-2.4, -0.9, 0.6, 2.1]) box(2.42, 0.98, 0.12, c, 0, 2.24, pz, g, 0.35, 0.2, true);
      // Front panoramic windshield + wiper + folding side door
      box(2.14, 1.22, 0.10, 0x1d3140, 0, 2.16, 4.06, g, 0.08, 0.72, true);
      box(0.05, 0.72, 0.05, 0x111111, 0.35, 1.92, 4.14, g, 0.3, 0.7, true).rotation.z = 0.28;
      box(0.08, 1.95, 1.05, 0x22262b, 1.20, 1.56, 2.65, g, 0.35, 0.4, true); // passenger door
      // Glowing LED route destination board above windshield
      const destSign = signPlane('चारबाग़ — गोमती नगर', 'LUCKNOW CITY BUS', 1.88, 0.34, '#11161d', '#ffc826');
      destSign.position.set(0, 2.94, 4.12); g.add(destSign);
      // Chrome side mirrors, bumpers, engine grille & UP32 plate
      for (const sx of [-1.26, 1.26]) {
        box(0.18, 0.34, 0.10, 0x1d2026, sx, 2.02, 4.22, g, 0.3, 0.7, true);
        addM(boxG(0.32, 0.16, 0.08), new THREE.MeshBasicMaterial({ color: 0xfff5c0 }), sx * 0.68, 1.02, 4.13, g, true);
        addM(boxG(0.28, 0.24, 0.08), new THREE.MeshBasicMaterial({ color: 0xff2820 }), sx * 0.72, 1.12, -4.15, g, true);
      }
      box(2.38, 0.22, 0.22, 0x26292e, 0, 0.68, 4.12, g, 0.4, 0.7, true);
      box(2.38, 0.22, 0.22, 0x26292e, 0, 0.68, -4.14, g, 0.4, 0.7, true);
      const bp = signPlane(plText, '', 0.92, 0.22, '#ffc820', '#121212');
      bp.position.set(0, 0.72, -4.26); bp.rotation.y = Math.PI; g.add(bp);
      for (const [wx, wz] of [[-1.18, 2.55], [1.18, 2.55], [-1.18, -2.55], [1.18, -2.55]]) makeWheel(wx, 0.48, wz, g, false);
    } else {
      // Sculpted Indian Sedan / SUV with sloped glass, grille, side mirrors, alloy feel & UP32 plate!
      const isSuv = c === 0x265c96 || c === 0x454d58;
      if (isSuv) {
        profile([[-2.12, 0.50], [2.10, 0.50], [2.18, 1.06], [1.18, 1.24], [0.76, 1.98], [-1.85, 2.02], [-2.12, 1.32]], 1.96, c, g, 0.24, 0.52, true);
        box(2.04, 0.50, 2.45, 0x162430, 0, 1.62, -0.45, g, 0.08, 0.75, true);
        for (const rx of [-0.78, 0.78]) box(0.08, 0.08, 2.35, 0xcad0d8, rx, 2.07, -0.52, g, 0.25, 0.85, true); // roof rails
      } else {
        profile([[-2.04, 0.46], [2.04, 0.46], [2.14, 0.88, 1.90, 1.12], [1.04, 1.22], [0.54, 1.76], [-0.92, 1.80], [-1.42, 1.24], [-2.04, 1.12]], 1.90, c, g, 0.22, 0.52, true);
        box(1.96, 0.42, 1.65, 0x162430, 0, 1.46, -0.22, g, 0.08, 0.75, true);
      }
      // Front chrome grille + bumpers + side mirrors + headlamps + tail cluster + UP32 plates
      box(1.12, 0.22, 0.08, 0xd4dae2, 0, 0.82, 2.15, g, 0.22, 0.9, true);
      box(1.94, 0.16, 0.18, 0x202429, 0, 0.58, 2.12, g, 0.4, 0.6, true);
      box(1.94, 0.16, 0.18, 0x202429, 0, 0.58, -2.08, g, 0.4, 0.6, true);
      for (const sx of [-1.06, 1.06]) {
        box(0.20, 0.11, 0.14, c, sx, 1.18, 0.82, g, 0.28, 0.4, true); // side wing mirrors
        addM(boxG(0.32, 0.12, 0.08), new THREE.MeshBasicMaterial({ color: 0xfff8cc }), sx * 0.66, 0.86, 2.13, g, true);
        addM(boxG(0.34, 0.12, 0.08), new THREE.MeshBasicMaterial({ color: 0xff2620 }), sx * 0.68, 0.94, -2.06, g, true);
      }
      const fp = signPlane(plText, '', 0.74, 0.17, '#f8f8f4', '#141414');
      fp.position.set(0, 0.60, 2.22); g.add(fp);
      const rp = signPlane(plText, '', 0.74, 0.17, '#f8f8f4', '#141414');
      rp.position.set(0, 0.62, -2.18); rp.rotation.y = Math.PI; g.add(rp);
      for (const [wx, wz] of [[-0.98, 1.24], [0.98, 1.24], [-0.98, -1.24], [0.98, -1.24]]) makeWheel(wx, 0.46, wz, g, false);
    }
    S.add(g); return g;
  }

  // Dir +1 = CW (left lane is +lx, +lz outside); Dir -1 = CCW (left lane is -lx, -lz inside!)
  const trafficSpecs = [
    { dir: 1, lane: 4.5, frac: 0.04, sp: 6.4, kind: 'auto', len: 4.2, r: 1.55 },
    { dir: 1, lane: 4.5, frac: 0.14, sp: 7.8, kind: 'car', c: 0xd9dee4, len: 4.5, r: 1.75 },
    { dir: 1, lane: 4.5, frac: 0.25, sp: 5.9, kind: 'bus', c: 0xb92c27, len: 8.2, r: 2.35 },
    { dir: 1, lane: 4.5, frac: 0.37, sp: 6.5, kind: 'auto', len: 4.2, r: 1.55 },
    { dir: 1, lane: 4.5, frac: 0.49, sp: 8.0, kind: 'car', c: 0x265c96, len: 4.5, r: 1.75 },
    { dir: 1, lane: 4.5, frac: 0.62, sp: 6.2, kind: 'auto', len: 4.2, r: 1.55 },
    { dir: 1, lane: 4.5, frac: 0.74, sp: 5.8, kind: 'bus', c: 0x166e7d, len: 8.2, r: 2.35 },
    { dir: 1, lane: 4.5, frac: 0.87, sp: 6.7, kind: 'auto', len: 4.2, r: 1.55 },
    // Fast CW inner bikes
    { dir: 1, lane: 2.0, frac: 0.09, sp: 10.5, kind: 'bike', c: 0x1e6091, j: 0x242830, len: 2.6, r: 1.0 },
    { dir: 1, lane: 2.0, frac: 0.31, sp: 11.2, kind: 'bike', c: 0xd4a017, j: 0x3b241c, len: 2.6, r: 1.0 },
    { dir: 1, lane: 2.0, frac: 0.56, sp: 10.8, kind: 'bike', c: 0x1f7a4c, j: 0x1f262e, len: 2.6, r: 1.0 },
    { dir: 1, lane: 2.0, frac: 0.81, sp: 11.0, kind: 'bike', c: 0x9b2c22, j: 0x1d232a, len: 2.6, r: 1.0 },
    // Oncoming CCW traffic (left-hand inside lanes!)
    { dir: -1, lane: 4.4, frac: 0.06, sp: 6.6, kind: 'auto', len: 4.2, r: 1.55 },
    { dir: -1, lane: 4.4, frac: 0.22, sp: 7.5, kind: 'car', c: 0xc24926, len: 4.5, r: 1.75 },
    { dir: -1, lane: 4.4, frac: 0.42, sp: 6.2, kind: 'auto', len: 4.2, r: 1.55 },
    { dir: -1, lane: 4.4, frac: 0.60, sp: 6.0, kind: 'bus', c: 0xb92c27, len: 8.2, r: 2.35 },
    { dir: -1, lane: 4.4, frac: 0.78, sp: 7.8, kind: 'car', c: 0x454d58, len: 4.5, r: 1.75 },
    { dir: -1, lane: 2.0, frac: 0.16, sp: 10.4, kind: 'bike', c: 0x0f766e, j: 0x1c2028, len: 2.6, r: 1.0 },
    { dir: -1, lane: 2.0, frac: 0.52, sp: 10.6, kind: 'bike', c: 0xc82333, j: 0x22262e, len: 2.6, r: 1.0 }
  ];
  const traffic = trafficSpecs.map(sp => {
    let m;
    if (sp.kind === 'bus') m = makeCar(sp.c, true);
    else if (sp.kind === 'car') m = makeCar(sp.c, false);
    else if (sp.kind === 'auto') { m = buildAutoModel(false).root; S.add(m); }
    else { m = buildBikeModel(sp.c, sp.j, true).root; S.add(m); }
    return { ...sp, s: sp.frac * totalLen, curSp: sp.sp, nearCd: 0, m, parked: false };
  });

  /* ---- Articulated Footpath Pedestrians (natural walking legs + arms!) ---- */
  const peds = [];
  for (let k = 0; k < 34; k++) {
    const h = makeHuman({});
    const side = k % 2 ? 1 : -1;
    h.userData = { s: (k / 34) * totalLen, dir: k % 3 ? 1 : -1, sp: 1.15 + (k % 3) * 0.22, side, phase: k * 1.1 };
    S.add(h.root); peds.push(h);
  }

  /* ---- Waiting Passenger & Friend NPCs at Charbagh & Stops (waving arms!) ---- */
  const INDIAN_NAMES = ['रमेश', 'प्रिया', 'बब्लू', 'सोनू', 'अनिता', 'विकास', 'मोहसिन', 'गुड्डू', 'नेहा', 'संजय', 'रोहित', 'अमन', 'कविता', 'दीपक', 'पूजा', 'राहुल'];
  const waitingNPCs = [];
  for (let k = 0; k < 6; k++) {
    const h = makeHuman({});
    h.userData = { slot: k, phase: k * 0.9, name: INDIAN_NAMES[k] };
    S.add(h.root); waitingNPCs.push(h);
  }
  const walkingDropNPCs = [];

  /* ---- UP Traffic Police Constables & Crosswalk Pedestrians at Every Signal ---- */
  signals.forEach((sg, idx) => {
    const p = sg.p;
    // Striped kerbside police control stand on footpath corner
    const pX = p.x + p.lx * (ROAD.HALF + 1.55) - p.tx * 2.8;
    const pZ = p.z + p.lz * (ROAD.HALF + 1.55) - p.tz * 2.8;
    const pod = box(1.15, 0.14, 1.15, 0xffffff, pX, ROAD.KERB_H + 0.07, pZ, null, 0.7, 0, true);
    pod.rotation.y = Math.atan2(p.tx, p.tz);
    const podTrim = box(1.18, 0.05, 1.18, 0x1a3058, pX, ROAD.KERB_H + 0.03, pZ, null, 0.7, 0, true);
    podTrim.rotation.y = Math.atan2(p.tx, p.tz);
    const pol = makeHuman({ shirt: 0xf4f6f8, pants: 0x1d2d4a, policeCap: true, safetyVest: true, skin: SKIN_TONES[idx % SKIN_TONES.length] });
    // White traffic baton in right hand
    cyl(0.022, 0.026, 0.42, 0xffffff, 0, -0.34, 0.10, pol.armR.el, 7, 0.4, 0, true).rotation.x = Math.PI / 2;
    pol.root.position.set(pX, ROAD.KERB_H + 0.14, pZ);
    pol.root.rotation.y = Math.atan2(-p.tx, -p.tz); // facing oncoming CW traffic!
    S.add(pol.root);
    sg.police = pol;
    // 2 Crosswalk pedestrians who wait on footpath during GREEN/AMBER and cross during RED!
    for (let k = 0; k < 2; k++) {
      const ch = makeHuman({});
      const startSide = k === 0 ? 1 : -1;
      ch.userData = { side: startSide, prog: 0, crossing: false, phase: k * 1.4 };
      ch.root.position.set(p.x + p.lx * startSide * (ROAD.HALF + 1.4), ROAD.KERB_H, p.z + p.lz * startSide * (ROAD.HALF + 1.4));
      S.add(ch.root);
      sg.crossPeds.push(ch);
    }
  });

  /* ---- Authentic Indian Zebu / Desi Cows (hump, dewlap, horns, ears, hooves, dappled coat, swinging tail!) ---- */
  function makeCowCoat(baseHex, patchHex) {
    return std({
      map: makeTex(128, 128, (g, w, h) => {
        g.fillStyle = baseHex; g.fillRect(0, 0, w, h);
        g.fillStyle = patchHex;
        for (let i = 0; i < 6; i++) {
          g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 14 + rnd() * 20, 10 + rnd() * 14, rnd() * Math.PI, 0, Math.PI * 2); g.fill();
        }
        grain(g, w, h, 300, 0.04);
      }), roughness: 0.90
    });
  }
  const cowCoats = [makeCowCoat('#efe6d5', '#8a6244'), makeCowCoat('#a9744d', '#6e452a'), makeCowCoat('#f4efe6', '#d4c3aa')];
  const cows = [0.06, 0.24, 0.44, 0.63, 0.82].map((frac, i) => {
    const p = sampleCenter(frac * totalLen);
    const g = new THREE.Group(), coatM = cowCoats[i % cowCoats.length];
    const bodyCol = i % 3 === 1 ? 0xa4714a : 0xede3d2;
    // Barrel torso + authentic Indian shoulder hump + chest/dewlap!
    const torso = addM(new THREE.SphereGeometry(0.56, 12, 10), coatM, 0, 1.18, 0, g, true);
    torso.scale.set(0.84, 0.88, 1.72);
    const hump = addM(new THREE.SphereGeometry(0.32, 10, 8), coatM, 0, 1.62, 0.48, g, true);
    hump.scale.set(0.72, 0.92, 0.95);
    const neck = cyl(0.24, 0.30, 0.72, bodyCol, 0, 1.38, 0.88, g, 10, 0.88, 0, true);
    neck.rotation.x = 0.62;
    box(0.08, 0.36, 0.36, bodyCol, 0, 1.12, 0.96, g, 0.88, 0, true); // hanging dewlap
    // Head pivot (nods gently!) + snout + wet nose + nostrils + floppy ears + curved horns!
    const headG = new THREE.Group(); headG.position.set(0, 1.56, 1.16); g.add(headG);
    const skull = addM(new THREE.SphereGeometry(0.26, 10, 8), coatM, 0, 0, 0, headG, true); skull.scale.set(0.86, 0.82, 1.25);
    box(0.26, 0.20, 0.32, 0xc99382, 0, -0.10, 0.30, headG, 0.62, 0, true); // snout
    for (const nx of [-0.06, 0.06]) ball(0.025, 0x261a16, nx, -0.06, 0.46, headG, 0.4, 0, true); // nostrils
    for (const ex of [-0.24, 0.24]) {
      const ear = addM(new THREE.SphereGeometry(0.11, 8, 6), mat(bodyCol, 0.88), ex * 1.15, -0.02, -0.02, headG, true);
      ear.scale.set(1.3, 0.45, 0.55); ear.rotation.z = ex < 0 ? 0.5 : -0.5;
      const horn = cyl(0.015, 0.042, 0.28, 0xdcd2bc, ex * 0.55, 0.22, -0.06, headG, 7, 0.55, 0, true);
      horn.rotation.z = ex < 0 ? 0.52 : -0.52; horn.rotation.x = -0.35;
      ball(0.032, 0x161210, ex * 0.72, 0.06, 0.14, headG, 0.2, 0, true); // eyes
    }
    // 4 tapered legs + dark hooves
    for (const lx of [-0.28, 0.28]) for (const lz of [-0.62, 0.60]) {
      cyl(0.095, 0.068, 0.90, bodyCol, lx, 0.48, lz, g, 8, 0.88, 0, true);
      cyl(0.072, 0.078, 0.10, 0x2a221d, lx, 0.05, lz, g, 8, 0.8, 0, true);
    }
    // Articulated swishing tail + black tuft
    const tailG = new THREE.Group(); tailG.position.set(0, 1.38, -0.92); g.add(tailG);
    cyl(0.028, 0.018, 0.68, bodyCol, 0, -0.34, -0.04, tailG, 6, 0.88, 0, true).rotation.x = -0.14;
    ball(0.06, 0x2a2018, 0, -0.68, -0.08, tailG, 0.9, 0, true);
    g.position.set(p.x + p.lx * (ROAD.HALF - 1.9), 0, p.z + p.lz * (ROAD.HALF - 1.9));
    g.rotation.y = Math.atan2(p.lx, p.lz);
    g.userData = { home: g.position.clone(), go: null, headG, tailG, phase: i * 1.3 };
    S.add(g); return g;
  });

  /* ---- Glowing Meetha Paan Boost Pickups (near kerbside lane) ---- */
  const paans = [0.06, 0.19, 0.32, 0.46, 0.60, 0.74, 0.88].map(frac => {
    const p = sampleCenter(frac * totalLen);
    const g = new THREE.Group();
    const leaf = addM(new THREE.ConeGeometry(0.60, 1.1, 4), mat(0x2fa849, 0.4), 0, 0, 0, g, true); leaf.rotation.x = Math.PI;
    addM(new THREE.SphereGeometry(0.16, 9, 7), new THREE.MeshBasicMaterial({ color: 0xff3b2f }), 0, 0.65, 0, g, true);
    g.position.set(p.x + p.lx * (ROAD.HALF - 2.1), 1.35, p.z + p.lz * (ROAD.HALF - 2.1));
    S.add(g); return g;
  });

  // Curbside glowing drop-zone bay marker (snug on left kerb, NOT middle of road!)
  const ring = addM(new THREE.RingGeometry(1.75, 2.25, 36), new THREE.MeshBasicMaterial({ color: 0x32eb8a, transparent: true, opacity: 0.92, side: THREE.DoubleSide }), 0, 0.10, 0, null, true);
  ring.rotation.x = -Math.PI / 2;
  const navArrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.88, 4), new THREE.MeshBasicMaterial({ color: 0xffd02a, transparent: true, opacity: 0.88 }));
  navArrow.geometry.rotateX(Math.PI / 2); S.add(navArrow);

  /* ---- Multi-Vehicle Argument Actors (Autowala, Biker, Car/Bus Drivers!) ---- */
  const arguerA = makeHuman({ shirt: 0x9b8456, pants: 0x4b4432, glasses: true });
  const arguerB = makeHuman({ shirt: 0x8f7a4e, pants: 0x3e3a2d });
  const argueHelmetA = addM(new THREE.SphereGeometry(0.195, 10, 8), mat(0x1e222a, 0.2, 0.6), 0, 0.03, -0.01, arguerA.head, true);
  const argueHelmetB = addM(new THREE.SphereGeometry(0.195, 10, 8), mat(0x8b1e24, 0.2, 0.6), 0, 0.03, -0.01, arguerB.head, true);
  argueHelmetA.visible = argueHelmetB.visible = false;
  arguerA.root.visible = arguerB.root.visible = false;
  const demoOtherAuto = buildAutoModel(false);
  const demoOtherBike = buildBikeModel(0x1d4ed8, 0x1c2028, false);
  demoOtherAuto.root.visible = demoOtherBike.root.visible = false;
  S.add(arguerA.root, arguerB.root, demoOtherAuto.root, demoOtherBike.root);

  const ARGUE_BANK = {
    auto_auto: [
      [
        { who: 'A', txt: 'अरे आँखें बेच आए क्या?! सीधा ऑटो ठोक दिया!' },
        { who: 'B', txt: 'अरे भाई ब्रेक नहीं लगे, आगे गाय माता आ गई थीं!' },
        { who: 'A', txt: 'मेरा नया बम्पर और मीटर दोनों हिल गए मियाँ!' },
        { who: 'B', txt: 'अच्छा गुस्सा थूक दो उस्ताद, आगे निकलो अब!' }
      ],
      [
        { who: 'B', txt: 'अबे साइड देखकर चलाओ नवाब साहब!' },
        { who: 'A', txt: 'हॉर्न सुनाई नहीं दिया क्या? पूरा फ़िल्मी बजाया था!' },
        { who: 'B', txt: 'ये लखनऊ है भइया, पहले आप चलता है!' },
        { who: 'A', txt: 'चलो ठीक है मियाँ, अगली बार संभाल के!' }
      ]
    ],
    auto_bike: [
      [
        { who: 'A', txt: 'ओ बाइकर भाई! लहरिया कट मार के कहाँ उड़ रहे हो?!' },
        { who: 'B', txt: 'अरे भइया आपने बिना इंडिकेटर दिए दाहिने मोड़ दिया!' },
        { who: 'A', txt: 'सवारी बैठी है ऑटो में, ज़रा धीरे चलाया करो!' },
        { who: 'B', txt: 'सॉरी उस्ताद, अगली बार पूरा डिस्टेंस रखूँगा!' }
      ]
    ],
    bike_any: [
      [
        { who: 'A', txt: 'अरे देखकर चलाओ भाई! बाइक सीधा उड़ा दोगे क्या?' },
        { who: 'B', txt: 'भाई इतनी तेज़ ओवरटेक कौन करता है भीड़ में?' },
        { who: 'A', txt: 'मिरर चेक किया करो यार, बाल-बाल बचे आज!' },
        { who: 'B', txt: 'चलो ठीक है भइया, हेलमेट पहना है अच्छा किया — निकलो!' }
      ]
    ],
    auto_car: [
      [
        { who: 'A', txt: 'अरे बड़ी गाड़ी वाले मियाँ! थोड़ा साइड तो देते!' },
        { who: 'B', txt: 'भाई ऑटो वाले कहीं भी अचानक ब्रेक मार देते हो!' },
        { who: 'A', txt: 'सवारी रोक रही थी, क्या हवा में उड़ जाऊँ?' },
        { who: 'B', txt: 'अरे चलो जाने दो, दोनों को काम पे पहुँचना है!' }
      ]
    ]
  };
  let argueLabelA = 'आप (Autowala)', argueLabelB = 'सामने वाला Autowala';
  let argueT = 0, argueDur = 7.6, argueScript = ARGUE_BANK.auto_auto[0], argueTurn = -1, argueAutoRef = null, argueCool = 0;

  /* =====================================================================
   * 7. AUDIO: MULTI-SONG STEREO + CUSTOM MP3 + BOLLYWOOD AIR-HORNS (NO AI VOICE!)
   * ===================================================================== */
  const musicEl = $('musicEl');
  let ac = null, eng = null, engFilter = null, engG = null, engLfo = null, engLfoG = null, synthBus = null;
  let songIdx = 0, muted = false, synthTimer = 0, beat = 0;
  let songVolScale = 1.0;
  let voiceActiveUntil = 0, talkAnimUntil = 0, talkSpeaker = '', trafficHornCool = 0, chatterCool = 9.0, lastHornByPlayer = 0;
  // Much lower background song volume so talks, horns, whistle & engine always shine!
  const targetMusicVol = () => {
    const base = (!muted && (sayT > 0 || argueT > 0 || (ac && ac.currentTime < Math.max(hornActiveUntil, voiceActiveUntil)))) ? 0.025 : 0.07;
    return Math.max(0, Math.min(0.22, base * songVolScale));
  };
  const TRACKS = [
    { id: 'bhojpuri', name: 'लॉलीपॉप लागेलू', sub: 'Default MP3', type: 'file', src: 'music.mp3' },
    { id: 'sorry', name: 'सॉरी सॉरी', sub: '2:32 · Choose', type: 'file', src: 'songs/sorry-sorry.mp3', optional: true },
    { id: 'sadiya', name: 'सड़िया सरकावा राजा जी', sub: '3:02 · Choose', type: 'file', src: 'songs/sadiya-sarkawa.mp3', optional: true },
    { id: 'odani', name: 'घिर गइल ओढ़नी गन्ना के खेत में', sub: '3:54 · Choose', type: 'file', src: 'songs/ghir-gail-odani.mp3', optional: true },
    { id: 'samiyana', name: 'चली समियाना में गोली', sub: '6:49 · Choose', type: 'file', src: 'songs/chali-samiyana.mp3', optional: true },
    { id: 'goriyan', name: 'गोरिया चाँद के', sub: '6:06 · Choose', type: 'file', src: 'songs/goriyan-chand-ke.mp3', optional: true },
    { id: 'tadka', name: 'लखनऊ तड़का', sub: 'Desi Dhol · 126 BPM', type: 'synth', bpm: 126, riff: [0, 3, 5, 7, 5, 3, 0, -2, 0, 5, 7, 10, 7, 5, 3, 0] },
    { id: 'gomti', name: 'गोमती नाइट ड्राइव', sub: 'Sunset Lo-Fi · 94 BPM', type: 'synth', bpm: 94, riff: [0, 0, 3, 5, 7, 5, 3, 2, 0, 0, -2, 0, 3, 2, 0, 0] },
    { id: 'dhamaaka', name: 'हज़रतगंज धमाका', sub: 'Highway DJ · 132 BPM', type: 'synth', bpm: 132, riff: [0, 0, 7, 7, 10, 7, 5, 3, 0, 0, 12, 10, 7, 5, 3, 5] },
    { id: 'off', name: 'स्टीरियो ऑफ़', sub: 'Stereo Off', type: 'off' }
  ];

  const offIdx = TRACKS.findIndex(t => t.type === 'off');
  musicEl.addEventListener('error', () => {
    const cur = TRACKS[songIdx];
    if (cur && cur.type === 'file') toast('Song load error: ' + cur.name);
  });
  // NEVER repeat or shuffle — once finished, turn stereo OFF until driver chooses next song!
  musicEl.addEventListener('ended', () => {
    songIdx = offIdx >= 0 ? offIdx : TRACKS.length - 1;
    musicEl.pause();
    musicEl.currentTime = 0;
    renderSongList();
    toast('♪ Song ended — choose next song');
  });

  function renderSongList() {
    const listEl = $('songList');
    if (listEl.children.length !== TRACKS.length) {
      listEl.innerHTML = '';
      TRACKS.forEach((tr, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sm-item';
        const title = document.createElement('b');
        title.textContent = tr.name;
        const meta = document.createElement('span');
        b.appendChild(title); b.appendChild(meta);
        b.addEventListener('click', () => selectSong(i));
        listEl.appendChild(b);
      });
    }
    TRACKS.forEach((tr, i) => {
      const b = listEl.children[i];
      if (!b) return;
      b.classList.toggle('active', i === songIdx);
      b.lastChild.textContent = i === songIdx && tr.type !== 'off' ? 'Now · ' + tr.sub.replace(' · Choose', '') : tr.sub;
    });
    const cur = TRACKS[songIdx];
    $('songTag').textContent = cur.type === 'off' ? '♪ Off' : '♪ ' + cur.name;
    $('btnSong').classList.toggle('playing', cur.type !== 'off' && !paused && playing);
    $('btnSong').classList.toggle('muted', cur.type === 'off');
  }
  function selectSong(i) {
    if (i < 0 || i >= TRACKS.length) return;
    songIdx = i;
    const tr = TRACKS[songIdx];
    beat = 0; synthTimer = 0;
    if (tr.type !== 'off') initAudio(true); // ensure AudioContext without double-calling musicEl.play()
    if (tr.type === 'file') {
      const curSrc = musicEl.getAttribute('src');
      if (curSrc !== tr.src) {
        musicEl.src = tr.src;
        musicEl.load();
      }
      musicEl.volume = targetMusicVol();
      // Songs play INDEPENDENTLY of SFX Mute/Unmute!
      if (playing && !paused) musicEl.play().catch(() => {});
    } else {
      musicEl.pause();
    }
    renderSongList();
    // Auto-close song panel immediately on selection!
    $('songMenu').hidden = true;
    toast(tr.type === 'off' ? '♪ Song Off' : ('♪ ' + tr.name));
  }
  $('smOffBtn').onclick = () => { selectSong(offIdx >= 0 ? offIdx : TRACKS.length - 1); };
  $('smVol').addEventListener('input', e => {
    songVolScale = Number(e.target.value) / 100;
    musicEl.volume = targetMusicVol();
  });
  $('songUpload').addEventListener('change', e => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    let firstIdx = TRACKS.length;
    files.forEach(f => {
      const url = URL.createObjectURL(f);
      TRACKS.push({ id: 'u_' + Date.now() + Math.random(), name: f.name.replace(/\.[^.]+$/, '').slice(0, 22), sub: 'Your MP3', type: 'file', src: url });
    });
    selectSong(firstIdx);
  });
  $('btnSong').onclick = () => { $('songMenu').hidden = !$('songMenu').hidden; renderSongList(); };
  $('smClose').onclick = () => { $('songMenu').hidden = true; };

  function initAudio(skipMusicPlay) {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        eng = ac.createOscillator(); eng.type = 'sawtooth';
        engFilter = ac.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 340;
        engG = ac.createGain(); engG.gain.value = 0;
        // Subtle 2-stroke auto / motorcycle idle putt-putt modulation so even idle engine is audible!
        engLfo = ac.createOscillator(); engLfo.type = 'sine'; engLfo.frequency.value = 9.5;
        engLfoG = ac.createGain(); engLfoG.gain.value = 0.012;
        engLfo.connect(engLfoG).connect(engG.gain); engLfo.start();
        eng.connect(engFilter).connect(engG).connect(ac.destination); eng.start();
        synthBus = ac.createGain(); synthBus.gain.value = 0.08;
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400;
        synthBus.connect(lp).connect(ac.destination);
      } else ac.resume();
    } catch (e) {}
    if (!skipMusicPlay) {
      const tr = TRACKS[songIdx];
      if (tr.type === 'file') {
        if (!musicEl.getAttribute('src')) musicEl.src = tr.src;
        musicEl.volume = targetMusicVol();
        if (!paused) musicEl.play().catch(() => {});
      }
      renderSongList();
    }
  }

  function stepSynthSong() {
    const tr = TRACKS[songIdx];
    // Songs play independently of SFX Mute/Unmute!
    if (!ac || !synthBus || paused || !playing || tr.type !== 'synth') {
      if (synthBus) synthBus.gain.value = 0;
      synthTimer = 0; return;
    }
    synthBus.gain.value = (!muted && (sayT > 0 || argueT > 0 || ac.currentTime < Math.max(hornActiveUntil, voiceActiveUntil))) ? 0.025 * songVolScale : 0.08 * songVolScale;
    // Stop synth song cleanly after 1 full cycle (~256 steps) — never loop/repeat!
    if (beat >= 256) {
      songIdx = offIdx >= 0 ? offIdx : TRACKS.length - 1;
      beat = 0; synthTimer = 0;
      renderSongList();
      toast('♪ Song ended — choose next song');
      return;
    }
    const stepT = 60 / tr.bpm / 4;
    if (synthTimer < ac.currentTime) synthTimer = ac.currentTime + 0.04;
    const note = (t, f, dur, type, vol, to) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(synthBus); o.start(t); o.stop(t + dur + 0.02);
    };
    while (synthTimer < ac.currentTime + 0.18) {
      const b = beat % 16, semi = tr.riff[Math.floor(beat / 2) % tr.riff.length];
      if ([0, 3, 8, 11].includes(b)) note(synthTimer, 138, 0.16, 'sine', 0.19, 52); // dhol kick
      if ([4, 12, 14].includes(b)) note(synthTimer, 290, 0.09, 'triangle', 0.11, 180); // tabla/dholak snap
      if (b % 2 === 0) note(synthTimer, 6500, 0.02, 'square', 0.01);
      if (b % 4 === 2) note(synthTimer, 110, 0.18, 'sawtooth', 0.055);
      if (beat % 2 === 0) note(synthTimer, 330 * Math.pow(2, semi / 12), stepT * 1.8, tr.id === 'gomti' ? 'triangle' : 'square', tr.id === 'gomti' ? 0.04 : 0.028);
      synthTimer += stepT; beat++;
    }
  }

  function tone(freqs, dur, type, vol) {
    if (muted || !ac) return;
    const t = ac.currentTime;
    freqs.forEach((f, idx) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t + idx * 0.03);
      g.gain.setValueAtTime(vol || 0.04, t + idx * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.03 + dur);
      o.connect(g).connect(ac.destination);
      o.start(t + idx * 0.03); o.stop(t + idx * 0.03 + dur + 0.02);
    });
  }

  /* ---- Long Musical Bollywood-Style Air Horn (3 joyful original filmi melodies!) ---- */
  const HORN_MELODIES = [
    // Classic upbeat highway brass hook (~2.6 s)
    [[523,0.16],[659,0.16],[784,0.22],[659,0.14],[784,0.18],[880,0.28],[784,0.20],[659,0.18],[587,0.18],[523,0.45]],
    // Festive desi folk/naagin-feel reed melody (~2.7 s)
    [[440,0.16],[494,0.14],[523,0.16],[587,0.24],[523,0.14],[494,0.14],[440,0.24],[587,0.16],[659,0.26],[587,0.16],[523,0.42]],
    // Express bouncy Bollywood horn cadence (~2.5 s)
    [[392,0.14],[523,0.18],[659,0.18],[784,0.26],[659,0.14],[784,0.22],[1046,0.34],[784,0.20],[659,0.40]]
  ];
  let hornIdx = 0, hornActiveUntil = 0;
  function playBollywoodHorn() {
    honkFlag = true;
    if (muted) return;
    initAudio();
    if (!ac) return;
    const now = ac.currentTime;
    if (now < hornActiveUntil) return;
    const pick = customAuto.hornMode === 'cycle' ? (hornIdx++ % HORN_MELODIES.length) : (parseInt(customAuto.hornMode, 10) || 0);
    const notes = HORN_MELODIES[pick % HORN_MELODIES.length];
    let t = now + 0.02;
    const filt = ac.createBiquadFilter();
    filt.type = 'bandpass'; filt.frequency.value = 1150; filt.Q.value = 1.4;
    const master = ac.createGain(); master.gain.value = 0.14;
    filt.connect(master).connect(ac.destination);
    for (const [freq, dur] of notes) {
      // Twin detuned sawtooth reeds for authentic Indian musical air-horn warmth!
      for (const det of [-6, 6]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(det, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.75, t + 0.022);
        g.gain.setValueAtTime(0.68, t + dur * 0.72);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(filt);
        o.start(t); o.stop(t + dur + 0.02);
      }
      t += dur + 0.025;
    }
    hornActiveUntil = t;
    lastHornByPlayer = now;
    toast('🎺 फिल्मी हॉर्न!');
  }

  /* ---- Contextual Ambient Horns from Nearby Vehicles (distance-attenuated, zero spam!) ---- */
  function playTrafficHorn(kind, distM) {
    if (muted || !ac || !playing || paused) return;
    const now = ac.currentTime;
    if (trafficHornCool > 0 || now < hornActiveUntil || now < voiceActiveUntil || now - lastHornByPlayer < 1.2) return;
    const atten = Math.max(0.08, Math.min(1, 1 - distM / 30));
    if (atten <= 0.1) return;
    trafficHornCool = 2.6 + Math.random() * 1.8;
    const filt = ac.createBiquadFilter(); filt.type = 'bandpass';
    filt.frequency.value = kind === 'bus' ? 520 : kind === 'car' ? 920 : kind === 'auto' ? 1320 : 1650;
    filt.Q.value = 1.6;
    const gM = ac.createGain(); gM.gain.value = (kind === 'bus' ? 0.12 : 0.085) * atten;
    filt.connect(gM).connect(ac.destination);
    const pulses = kind === 'bus' ? [[210, 0.36], [210, 0.22]] : kind === 'car' ? [[420, 0.18], [520, 0.18]] : kind === 'auto' ? [[590, 0.13], [590, 0.13]] : [[760, 0.10]];
    let t = now + 0.01;
    for (const [f, d] of pulses) {
      for (const det of [-5, 5]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = kind === 'bike' ? 'square' : 'sawtooth';
        o.frequency.setValueAtTime(f, t); o.detune.setValueAtTime(det, t);
        g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.7, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + d);
        o.connect(g).connect(filt); o.start(t); o.stop(t + d + 0.02);
      }
      t += d + 0.06;
    }
  }

  /* ---- Authentic UP Traffic Police Double Whistle ---- */
  function playWhistle() {
    if (muted || !ac) return;
    const now = ac.currentTime;
    const gM = ac.createGain(); gM.gain.value = 0.085;
    gM.connect(ac.destination);
    for (const [off, dur] of [[0, 0.24], [0.30, 0.32]]) {
      const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(2680, now + off);
      lfo.type = 'sine'; lfo.frequency.value = 28; lg.gain.value = 140;
      lfo.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.001, now + off); g.gain.linearRampToValueAtTime(1.0, now + off + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + dur);
      o.connect(g).connect(gM);
      o.start(now + off); lfo.start(now + off); o.stop(now + off + dur + 0.02); lfo.stop(now + off + dur + 0.02);
    }
    voiceActiveUntil = Math.max(voiceActiveUntil, now + 0.72);
  }

  /* ---- Expressive Single-Channel Vocal-Prosody Synthesizer (NON-robotic, zero speechSynthesis!) ---- */
  const SPEAKER_PROFILES = {
    A:       { f0: 148, f1: 520, f2: 1220, rate: 0.115, gain: 0.15 }, // Player autowala (warm baritone)
    B:       { f0: 196, f1: 640, f2: 1580, rate: 0.105, gain: 0.15 }, // Other autowala (animated tenor)
    pax:     { f0: 218, f1: 680, f2: 1650, rate: 0.112, gain: 0.115 }, // Passenger
    friend:  { f0: 182, f1: 590, f2: 1420, rate: 0.108, gain: 0.115 }, // Bike friend
    police:  { f0: 132, f1: 480, f2: 1120, rate: 0.125, gain: 0.13 }  // Traffic police
  };
  function speakVoice(text, speaker, durSec, priority) {
    if (muted || !ac) return;
    const now = ac.currentTime;
    // Strict single-channel rule: ambient chatter never interrupts active speech!
    if (!priority && now < voiceActiveUntil) return;
    const prof = SPEAKER_PROFILES[speaker] || SPEAKER_PROFILES.pax;
    const words = Math.min(8, Math.max(3, (text || '').trim().split(/\s+/).length));
    const isQ = (text || '').includes('?'), isBang = (text || '').includes('!');
    const vMult = priority === 'angry' ? 1.18 : 1.0;
    const bp1 = ac.createBiquadFilter(); bp1.type = 'bandpass'; bp1.Q.value = 3.2;
    const bp2 = ac.createBiquadFilter(); bp2.type = 'bandpass'; bp2.Q.value = 4.2;
    const master = ac.createGain(); master.gain.value = prof.gain * vMult;
    bp1.connect(master); bp2.connect(master); master.connect(ac.destination);
    let t = now + 0.03;
    const totalSyl = Math.min(Math.floor((durSec || 1.5) / prof.rate), words * 2 + 1);
    for (let i = 0; i < totalSyl; i++) {
      const sylDur = prof.rate * (0.72 + ((i * 37) % 10) * 0.04);
      const frac = i / Math.max(1, totalSyl - 1);
      const contour = isQ ? (1 + frac * 0.24) : isBang ? (1.16 - frac * 0.18) : (1.04 - frac * 0.12);
      const f0 = prof.f0 * contour * (priority === 'angry' ? 1.12 : 1.0) * (0.94 + Math.sin(i * 1.9) * 0.07);
      const o = ac.createOscillator(), eg = ac.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t);
      o.frequency.linearRampToValueAtTime(f0 * (isQ && i === totalSyl - 1 ? 1.18 : 0.92), t + sylDur);
      bp1.frequency.setValueAtTime(prof.f1 * (0.85 + (i % 3) * 0.2), t);
      bp2.frequency.setValueAtTime(prof.f2 * (0.82 + ((i + 1) % 4) * 0.14), t);
      eg.gain.setValueAtTime(0.001, t);
      eg.gain.linearRampToValueAtTime(0.95, t + 0.018);
      eg.gain.exponentialRampToValueAtTime(0.001, t + sylDur * 0.92);
      o.connect(eg); eg.connect(bp1); eg.connect(bp2);
      o.start(t); o.stop(t + sylDur + 0.02);
      t += sylDur + (i % 3 === 2 ? 0.055 : 0.022);
    }
    voiceActiveUntil = Math.max(voiceActiveUntil, t + 0.05);
  }

  let sayT = 0, toastT = 0, bannerT = 0, dropCardT = 0, shakeT = 0, honkFlag = false;
  function showDropCard(title, sub) {
    const dc = $('dropCard');
    dc.textContent = '';
    const b = document.createElement('div'); b.textContent = title;
    const sm = document.createElement('small'); sm.textContent = sub;
    dc.appendChild(b); dc.appendChild(sm);
    dc.hidden = false; dropCardT = 3.4;
  }
  function say(txt, dur, speaker, priority) {
    if (priority !== 'high' && sayT > 0.35 && argueT > 0) return;
    $('say').textContent = txt; $('say').hidden = false; sayT = dur || 2.8;
    if (speaker) {
      talkSpeaker = speaker; talkAnimUntil = performance.now() / 1000 + Math.min(2.2, dur || 1.6);
      speakVoice(txt, speaker, Math.min(1.6, dur || 1.4), priority);
    }
  }
  function toast(txt) { $('toast').textContent = txt; $('toast').hidden = false; toastT = 1.55; }
  function banner(txt) { $('banner').textContent = txt; $('banner').hidden = false; bannerT = 2.3; }

  /* =====================================================================
   * 8. GAME STATE: MULTI-PASSENGER AUTO (6), TRIPLE-RIDE BIKE (2 FRIENDS)
   * ===================================================================== */
  const CAM_MODES = ['Driver POV', 'Chase Cam', 'High Arcade'];
  let camMode = 0; // Default = TRUE Driver's POV as explicitly requested!
  const keys = {};
  const kmap = { ArrowUp: 'g', KeyW: 'g', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'n', KeyH: 'h' };

  let playing = false, paused = false;
  let x = 0, z = 0, h = 0, v = 0, steerSm = 0, dist = 0;
  let cash = 0, droppedTotal = 0, hits = 0, nearMisses = 0, penalties = 0, missedCount = 0, combo = 1, maxCombo = 1, comboT = 0;
  let boostEnergy = 65, boostT = 0, cool = 0;
  let passengers = []; // [{name, destIdx, destName, fare, shirt, pants, hair, skin, missed}]
  let nextStopIdx = 0, prevStopFwd = null;
  let pendingPickup = false;

  function makePassengerBatch(count, allowedStops) {
    const names = [...INDIAN_NAMES].sort(() => Math.random() - 0.5);
    const allStops = STOPS.map((_, i) => i).slice(1);
    const destPool = allowedStops || allStops;
    const pickedDests = [...destPool].sort(() => Math.random() - 0.5).slice(0, count);
    pickedDests.sort((a, b) => a - b);
    return pickedDests.map((di, i) => ({
      name: names[i % names.length],
      destIdx: di,
      destName: STOPS[di].name,
      missed: false,
      fare: 90 + Math.round(Math.random() * 65),
      shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)],
      pants: PANTS[Math.floor(Math.random() * PANTS.length)],
      hair: 0x1b1310,
      skin: SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)]
    }));
  }

  function updateNextStop() {
    if (passengers.length === 0) { nextStopIdx = 0; prevStopFwd = null; return; }
    const curS = roadQuery(x, z).s;
    let best = passengers[0].destIdx, bestFwd = Infinity;
    for (const p of passengers) {
      let fwd = STOPS[p.destIdx].s - curS;
      if (fwd < -18) fwd += totalLen;
      if (fwd < bestFwd) { bestFwd = fwd; best = p.destIdx; }
    }
    if (best !== nextStopIdx) prevStopFwd = null;
    nextStopIdx = best;
  }

  function renderManifest() {
    const cap = selectedVeh === 'bike' ? 2 : 6;
    if (raceMode !== 'solo' && selectedVeh === 'bike') {
      $('paxCount').textContent = '🏁 LAP 1';
      $('goal').textContent = 'फिनिश: चारबाग़';
      $('racePos').hidden = false;
    } else {
      $('racePos').hidden = true;
      $('paxCount').textContent = selectedVeh === 'bike'
        ? ('दोस्त ' + passengers.length + '/2')
        : ('सवारियाँ ' + passengers.length + '/' + cap);
      if (!passengers.length) {
        $('goal').textContent = 'पिकअप: चारबाग़';
      } else {
        const nextSt = STOPS[nextStopIdx];
        const isMissed = passengers.some(p => p.destIdx === nextStopIdx && p.missed);
        $('goal').textContent = (isMissed ? '↩ वापस: ' : 'स्टॉप: ') + nextSt.name;
      }
    }
    // Left-panel passenger list is intentionally hidden — drop info shows ONLY at the moment of drop!
    $('manifest').hidden = true;
  }

  function applyAutoCustom() {
    const th = PAINT_THEMES[customAuto.paint] || PAINT_THEMES.classic;
    playerAuto.bodyMesh.material = mat(th.body, 0.32, 0.2);
    const cMat = mat(th.canopy, 0.40, 0.08);
    playerAuto.trimMesh.material = mat(th.canopy, 0.34, 0.1);
    playerAuto.canopyMesh.material = cMat;
    playerAuto.flapMesh.material = cMat;
    playerAuto.postMeshes.forEach(pm => { pm.material = cMat; });
    updateSignPlane(playerAuto.plateMesh, formatPlate(customAuto.plate), '', '#ffc820', '#121212');
    updateSignPlane(playerAuto.rhymeMesh, customAuto.rhyme, '', th.rhymeBg, th.rhymeFg, '#092416', customAuto.rhyme.includes('बुरी नज़र'));
    playerAuto.garlandGrp.visible = !!customAuto.garland;
    playerAuto.mirchiGrp.visible = !!customAuto.mirchi;
    playerAuto.fairyGrp.visible = !!customAuto.fairy;
    playerAuto.bumperGrp.visible = !!customAuto.bumper;
    $('btnGarage').hidden = !(garageUnlocked && selectedVeh === 'auto' && playing);
  }
  applyAutoCustom();

  /* ---- Day / Dusk / Night Mode Switcher ---- */
  function setTimeMode(mode) {
    timeMode = mode === 'day' || mode === 'night' ? mode : 'dusk';
    if (timeMode === 'day') {
      skyUniforms.uBot.value.set(0.84, 0.91, 0.99);
      skyUniforms.uMid.value.set(0.48, 0.72, 0.94);
      skyUniforms.uTop.value.set(0.18, 0.45, 0.85);
      skyUniforms.uSunCol.value.set(1.0, 0.95, 0.80);
      skyUniforms.uStars.value = 0.0;
      sunDir.set(0.35, 0.72, -0.55).normalize();
      sun.color.copy(col(0xfff5dc)); sun.intensity = 2.6;
      hemi.color.copy(col(0xdcf0ff)); hemi.groundColor.copy(col(0x8e7c64)); hemi.intensity = 1.25;
      rim.intensity = 0.25;
      S.fog.color.copy(col(0xc4dcf2)); S.fog.density = 0.00085;
      R.toneMappingExposure = 1.08;
      headBeams.forEach(m => { m.opacity = 0.0; });
      lampBulbs.forEach(m => m.color.setHex(0x888888));
      lampPools.forEach(m => { m.opacity = 0.0; });
      mallGlassMats.forEach(m => { m.emissiveIntensity = 0.02; });
      metroWinMat.emissive = col(0x000000); metroWinMat.emissiveIntensity = 0;
      $('btnTime').textContent = '☀';
    } else if (timeMode === 'night') {
      skyUniforms.uBot.value.set(0.08, 0.11, 0.22);
      skyUniforms.uMid.value.set(0.04, 0.06, 0.16);
      skyUniforms.uTop.value.set(0.01, 0.02, 0.08);
      skyUniforms.uSunCol.value.set(0.75, 0.82, 1.0);
      skyUniforms.uStars.value = 1.0;
      sunDir.set(-0.35, 0.45, -0.82).normalize();
      sun.color.copy(col(0x9fb8ff)); sun.intensity = 0.65;
      hemi.color.copy(col(0x3a528a)); hemi.groundColor.copy(col(0x2a1d18)); hemi.intensity = 0.46;
      rim.intensity = 0.35;
      S.fog.color.copy(col(0x0f1526)); S.fog.density = 0.0017;
      R.toneMappingExposure = 1.22;
      headBeams.forEach(m => { m.opacity = 0.95; });
      lampBulbs.forEach(m => m.color.setHex(0xffe9aa));
      lampPools.forEach(m => { m.opacity = 0.95; });
      mallGlassMats.forEach(m => { m.emissiveIntensity = 0.72; });
      metroWinMat.emissive = col(0xffda88); metroWinMat.emissiveIntensity = 0.85;
      $('btnTime').textContent = '🌙';
    } else {
      skyUniforms.uBot.value.set(0.96, 0.57, 0.36);
      skyUniforms.uMid.value.set(0.68, 0.40, 0.50);
      skyUniforms.uTop.value.set(0.15, 0.23, 0.45);
      skyUniforms.uSunCol.value.set(1.0, 0.72, 0.38);
      skyUniforms.uStars.value = 0.0;
      sunDir.set(0.45, 0.18, -0.87).normalize();
      sun.color.copy(col(0xffc180)); sun.intensity = 2.3;
      hemi.color.copy(col(0xb2cbff)); hemi.groundColor.copy(col(0x8c5d42)); hemi.intensity = 0.96;
      rim.intensity = 0.42;
      S.fog.color.copy(col(0xe2a07c)); S.fog.density = 0.00135;
      R.toneMappingExposure = 1.08;
      headBeams.forEach(m => { m.opacity = 0.55; });
      lampBulbs.forEach(m => m.color.setHex(0xffe2a0));
      lampPools.forEach(m => { m.opacity = 0.55; });
      mallGlassMats.forEach(m => { m.emissiveIntensity = 0.22; });
      metroWinMat.emissive = col(0xffd078); metroWinMat.emissiveIntensity = 0.25;
      $('btnTime').textContent = '🌇';
    }
    document.querySelectorAll('.tp-btn').forEach(b => b.classList.toggle('selected', b.dataset.time === timeMode));
  }
  setTimeMode('dusk');
  document.querySelectorAll('.tp-btn').forEach(b => { b.onclick = () => setTimeMode(b.dataset.time); });
  $('btnTime').onclick = () => {
    const order = ['dusk', 'night', 'day'];
    const nxt = order[(order.indexOf(timeMode) + 1) % order.length];
    setTimeMode(nxt);
    toast(nxt === 'day' ? '☀ Day Mode' : nxt === 'night' ? '🌙 Night Mode' : '🌇 Dusk Mode');
  };

  /* ---- Garage / Customizer Modal Logic ---- */
  function openGarage() {
    $('plateLetters').value = customAuto.plate.letters;
    $('plateDigits').value = customAuto.plate.digits;
    $('rhymeSelect').value = customAuto.rhyme;
    $('chkGarland').checked = !!customAuto.garland;
    $('chkMirchi').checked = !!customAuto.mirchi;
    $('chkFairy').checked = !!customAuto.fairy;
    $('chkBumper').checked = !!customAuto.bumper;
    $('hornSelect').value = customAuto.hornMode || 'cycle';
    document.querySelectorAll('#paintRow .swatch').forEach(s => s.classList.toggle('selected', s.dataset.paint === customAuto.paint));
    $('end').hidden = true; $('customSheet').hidden = false;
    if (playing) { paused = true; releaseKeys(); }
  }
  function syncCustomFromForm() {
    const letters = ($('plateLetters').value || 'UP').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'LN';
    const digits = ($('plateDigits').value || '1001').replace(/\D/g, '').slice(0, 4).padStart(4, '0');
    customAuto.plate = { letters, digits };
    customAuto.rhyme = $('rhymeSelect').value;
    customAuto.garland = $('chkGarland').checked;
    customAuto.mirchi = $('chkMirchi').checked;
    customAuto.fairy = $('chkFairy').checked;
    customAuto.bumper = $('chkBumper').checked;
    customAuto.hornMode = $('hornSelect').value;
    applyAutoCustom();
  }
  ['plateLetters', 'plateDigits', 'rhymeSelect', 'chkGarland', 'chkMirchi', 'chkFairy', 'chkBumper', 'hornSelect'].forEach(id => {
    $(id).addEventListener('input', syncCustomFromForm);
    $(id).addEventListener('change', syncCustomFromForm);
  });
  document.querySelectorAll('#paintRow .swatch').forEach(sw => {
    sw.onclick = () => {
      customAuto.paint = sw.dataset.paint;
      document.querySelectorAll('#paintRow .swatch').forEach(s => s.classList.toggle('selected', s === sw));
      applyAutoCustom();
    };
  });
  $('btnRandPlate').onclick = () => {
    const rp = randomLucknowPlate();
    $('plateLetters').value = rp.letters; $('plateDigits').value = rp.digits;
    syncCustomFromForm();
  };
  $('customizeBtn').onclick = openGarage;
  $('btnGarage').onclick = openGarage;
  $('customSave').onclick = () => {
    syncCustomFromForm();
    writeGC(st => { st.customAuto = customAuto; });
    $('customSheet').hidden = true;
    toast('✓ ' + formatPlate(customAuto.plate) + ' saved!');
    if (!playing) begin(); else setPaused(false);
  };
  $('customClose').onclick = () => {
    $('customSheet').hidden = true;
    if (!playing) $('end').hidden = false; else setPaused(false);
  };

  function placeWaitingAtCharbagh() {
    const ch = STOPS[0];
    waitingNPCs.forEach((npc, i) => {
      npc.root.visible = (passengers.length === 0 && (selectedVeh === 'auto' ? i < 6 : i < 2));
      const p = sampleCenter((ch.s + (i - 2.5) * 1.65 + totalLen) % totalLen);
      // Waiting cleanly on the outer footpath beside the bus shelter!
      npc.root.position.set(p.x + p.lx * (ROAD.HALF + 1.65), ROAD.KERB_H, p.z + p.lz * (ROAD.HALF + 1.65));
      npc.root.rotation.y = Math.atan2(-p.lx, -p.lz);
    });
  }

  function boardPassengers(silent) {
    if (selectedVeh === 'bike') {
      if (passengers.length >= 2) return;
      const room = 2 - passengers.length;
      const pool = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      const add = makePassengerBatch(1, pool.filter(d => !passengers.some(q => q.destIdx === d)));
      passengers.push(...add);
      if (!silent) say('अरे ' + add[0].name + '! पीछे बैठ जा, ' + add[0].destName + ' तक चलते हैं!', 3.0, 'friend', 'high');
      toast('🏍 ' + add[0].name + ' पीछे बैठ गए (' + passengers.length + '/2)');
      tone([523, 659, 784], 0.25, 'sine', 0.05);
      if (room === 2 && !silent) pendingPickup = false;
    } else {
      passengers = makePassengerBatch(6);
      say('चलो भाई! 6 सवारियाँ बैठ गईं — पहला स्टॉप ' + STOPS[passengers[0].destIdx].name + '!', 3.2, 'pax', 'high');
      banner('6 सवारियाँ बैठीं! · चारबाग़ बस स्टॉप');
      tone([440, 554, 659, 880], 0.35, 'sine', 0.05);
    }
    syncBoardedVisuals();
    updateNextStop();
    placeWaitingAtCharbagh();
    renderManifest();
  }

  /* ---- Bike Race State (Solo / Race vs Bots / 4-Digit Multiplayer Room!) ---- */
  let raceMode = 'solo'; // 'solo' | 'bots' | 'mp'
  let raceState = 'idle'; // 'idle' | 'countdown' | 'racing' | 'finished'
  let raceStartAt = 0, raceTime = 0, racePenaltySec = 0, lastCdNum = 0;
  let playerS = 0, playerPrevS = 0, playerProgress = 0;
  let mpCode = '', mpIsHost = false, mpPlayerId = 'p' + Math.floor(100000 + Math.random() * 899999);
  let mpUseBC = false, mpSyncCd = 0, mpLobbyTimer = null;
  let bc = null;
  try { if (typeof BroadcastChannel !== 'undefined') bc = new BroadcastChannel('lucknowRideRace_v1'); } catch (e) {}

  function makeNameSprite(text, bgCol) {
    const t = makeTex(256, 64, (g, W, H) => {
      g.fillStyle = bgCol || 'rgba(18,14,12,0.86)';
      g.beginPath(); g.roundRect ? g.roundRect(6, 6, W - 12, H - 12, 16) : g.rect(6, 6, W - 12, H - 12); g.fill();
      g.strokeStyle = '#ffc820'; g.lineWidth = 4; g.stroke();
      g.fillStyle = '#fff5e4'; g.font = '800 30px "Segoe UI","Noto Sans Devanagari",sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2 + 1);
    }, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
    sp.scale.set(1.85, 0.44, 1);
    return sp;
  }

  const RIVAL_COLORS = [0x1d4ed8, 0x15803d, 0xd97706, 0x7e22ce, 0x0f766e];
  const BOT_NAMES = ['रोहित', 'बब्लू', 'सोनू', 'अमन'];
  const racers = []; // [{id, name, color, isBot, s, lat, h, v, spBase, mesh, sprite, progress, finished, finishTime, penaltySec}]
  function clearRacers() {
    while (racers.length) {
      const r = racers.pop();
      if (r.mesh) S.remove(r.mesh.root);
    }
  }
  function addRacerMesh(id, name, color, isBot, spBase, startLane) {
    const mdl = buildBikeModel(color, 0x1f242c, true);
    const sp = makeNameSprite(name, isBot ? 'rgba(22,34,58,0.88)' : 'rgba(16,66,42,0.92)');
    sp.position.set(0, 2.55, 0);
    mdl.root.add(sp);
    S.add(mdl.root);
    const r = { id, name, color, isBot, s: (STOPS[0].s - 18 + totalLen) % totalLen, lat: startLane, h: 0, v: 0, spBase, mesh: mdl, progress: 0, finished: false, finishTime: 0, penaltySec: 0 };
    const gpt = sampleCenter(r.s);
    mdl.root.position.set(gpt.x + gpt.lx * startLane, 0, gpt.z + gpt.lz * startLane);
    mdl.root.rotation.y = Math.atan2(gpt.tx, gpt.tz);
    racers.push(r);
    return r;
  }
  function spawnRaceBots(count) {
    for (let i = 0; i < count; i++) {
      const lane = [1.0, 2.5, 3.9][i % 3]; // clean lateral spacing from player at ~5.3!
      addRacerMesh('bot_' + i, BOT_NAMES[i % BOT_NAMES.length], RIVAL_COLORS[i % RIVAL_COLORS.length], true, 22.8 + i * 1.65, lane);
    }
  }
  const fmtTime = s => {
    const t = Math.max(0, s);
    const m = Math.floor(t / 60), sec = t % 60;
    return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
  };
  function rankRacers() {
    const myEff = (playerProgress >= totalLen ? -1 : 0);
    const all = [{ id: mpPlayerId, name: $('riderNameIn').value || 'You', progress: playerProgress, finished: raceState === 'finished', finishTime: raceTime + racePenaltySec, isMe: true }]
      .concat(racers.map(r => ({ id: r.id, name: r.name, progress: r.progress, finished: r.finished, finishTime: r.finishTime + (r.penaltySec || 0), isMe: false })));
    void myEff;
    all.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    return all;
  }

  /* REST + BroadcastChannel Multiplayer Room Helpers */
  async function apiPost(url, data) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
    return j;
  }
  function saveLocalRoom(room) { writeGC(st => { st.rooms = st.rooms || {}; st.rooms[room.code] = room; }); }
  function loadLocalRoom(code) { const r = readGC().rooms; return (r && r[code]) || null; }
  function renderLobbyPlayers(players) {
    const boxEl = $('roomPlayers'); boxEl.innerHTML = '';
    (players || []).forEach(p => {
      const row = document.createElement('div'); row.className = 'rp-row';
      const n = document.createElement('span'); n.textContent = '🏍 ' + p.name + (p.id === mpPlayerId ? ' (You)' : '');
      const tag = document.createElement('span'); tag.textContent = 'Ready'; tag.style.color = '#65f09e';
      row.appendChild(n); row.appendChild(tag); boxEl.appendChild(row);
    });
  }
  function showActiveRoom(code, isHost, players, isBC) {
    mpCode = code; mpIsHost = isHost; mpUseBC = !!isBC;
    $('mpModeBadge').textContent = isBC ? 'SAME-BROWSER TAB SYNC' : 'LIVE ROOM SERVER · UP 32';
    $('lobbyEntry').hidden = true; $('roomActiveBox').hidden = false;
    $('roomCodeOut').textContent = code;
    $('btnStartRoom').hidden = !isHost;
    $('waitHostMsg').hidden = isHost;
    renderLobbyPlayers(players);
    if (mpLobbyTimer) clearInterval(mpLobbyTimer);
    mpLobbyTimer = setInterval(async () => {
      if ($('raceLobby').hidden) { clearInterval(mpLobbyTimer); mpLobbyTimer = null; return; }
      if (mpUseBC) {
        const rm = loadLocalRoom(mpCode);
        if (rm) {
          renderLobbyPlayers(Object.values(rm.players || {}));
          if (rm.status === 'racing' && !mpIsHost) { clearInterval(mpLobbyTimer); mpLobbyTimer = null; launchMultiplayerRace(rm); }
        }
      } else {
        try {
          const r = await fetch('/api/room/status?code=' + encodeURIComponent(mpCode));
          const j = await r.json();
          if (j.ok) {
            renderLobbyPlayers(j.players);
            if (j.status === 'racing' && !mpIsHost) { clearInterval(mpLobbyTimer); mpLobbyTimer = null; launchMultiplayerRace(j); }
          }
        } catch (e) {}
      }
    }, 900);
  }
  function launchMultiplayerRace(roomData) {
    raceMode = 'mp'; selectedVeh = 'bike';
    $('raceLobby').hidden = true;
    clearRacers();
    begin();
    const others = (roomData.players || []).filter(p => p.id !== mpPlayerId);
    others.forEach((p, idx) => addRacerMesh(p.id, p.name, p.color || RIVAL_COLORS[idx % RIVAL_COLORS.length], false, 24, 2.2 + (idx % 3) * 1.4));
    if (mpIsHost && $('chkFillBots').checked && others.length < 3) spawnRaceBots(3 - others.length);
    raceState = 'countdown'; raceStartAt = performance.now() + 3200; lastCdNum = 4; raceTime = 0; racePenaltySec = 0; playerProgress = 0;
  }
  if (bc) {
    bc.onmessage = ev => {
      const m = ev.data || {};
      if (m.code !== mpCode || !mpUseBC) return;
      if (m.type === 'start' && !mpIsHost && !$('raceLobby').hidden) {
        const rm = loadLocalRoom(mpCode); if (rm) launchMultiplayerRace(rm);
      } else if (m.type === 'state' && m.player && m.player.id !== mpPlayerId) {
        let rc = racers.find(r => r.id === m.player.id);
        if (!rc) rc = addRacerMesh(m.player.id, m.player.name, m.player.color || 0x1d4ed8, false, 24, 3.2);
        Object.assign(rc, { s: m.player.s, lat: m.player.lat, h: m.player.h, v: m.player.v, progress: m.player.progress || 0, finished: m.player.finished, finishTime: m.player.finishTime, penaltySec: m.player.penaltySec || 0 });
      }
    };
  }
  $('btnCreateRoom').onclick = async () => {
    $('lobbyErr').hidden = true;
    const name = ($('riderNameIn').value || 'Nawab').trim().slice(0, 14);
    try {
      const j = await apiPost('/api/room/create', { id: mpPlayerId, name, color: 0xc62333 });
      showActiveRoom(j.code, true, Object.values(j.room.players), false);
    } catch (e) {
      // Seamless local BroadcastChannel fallback when served statically without server.py
      const code = String(1000 + Math.floor(Math.random() * 9000));
      const room = { code, hostId: mpPlayerId, status: 'waiting', players: { [mpPlayerId]: { id: mpPlayerId, name, color: 0xc62333, s: 0, lat: 3.6 } } };
      saveLocalRoom(room);
      showActiveRoom(code, true, Object.values(room.players), true);
    }
  };
  $('btnJoinRoom').onclick = async () => {
    $('lobbyErr').hidden = true;
    const code = ($('joinCodeIn').value || '').replace(/\D/g, '').slice(0, 4);
    const name = ($('riderNameIn').value || 'Rider').trim().slice(0, 14);
    if (code.length !== 4) { $('lobbyErr').textContent = 'Enter a 4-digit room code.'; $('lobbyErr').hidden = false; return; }
    try {
      const j = await apiPost('/api/room/join', { code, id: mpPlayerId, name, color: 0x1d4ed8 });
      showActiveRoom(j.code, false, j.players, false);
    } catch (e) {
      const rm = loadLocalRoom(code);
      if (rm) {
        rm.players[mpPlayerId] = { id: mpPlayerId, name, color: 0x1d4ed8, s: 0, lat: 3.6 };
        saveLocalRoom(rm);
        showActiveRoom(code, false, Object.values(rm.players), true);
      } else {
        $('lobbyErr').textContent = e.message || ('Room ' + code + ' not found'); $('lobbyErr').hidden = false;
      }
    }
  };
  $('btnCopyCode').onclick = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(mpCode).catch(() => {});
    toast('Copied Room Code: ' + mpCode);
  };
  $('btnStartRoom').onclick = async () => {
    if (mpLobbyTimer) { clearInterval(mpLobbyTimer); mpLobbyTimer = null; }
    if (mpUseBC) {
      const rm = loadLocalRoom(mpCode) || { code: mpCode, players: {} };
      rm.status = 'racing'; saveLocalRoom(rm);
      if (bc) bc.postMessage({ type: 'start', code: mpCode });
      launchMultiplayerRace(rm);
    } else {
      try {
        await apiPost('/api/room/start', { code: mpCode });
        const r = await fetch('/api/room/status?code=' + encodeURIComponent(mpCode));
        const j = await r.json();
        launchMultiplayerRace(j);
      } catch (e) { toast('Could not start room'); }
    }
  };
  $('lobbyClose').onclick = () => {
    if (mpLobbyTimer) { clearInterval(mpLobbyTimer); mpLobbyTimer = null; }
    $('raceLobby').hidden = true; $('start').hidden = false;
  };
  document.querySelectorAll('#bikeModes .bm-btn').forEach(btn => {
    btn.onclick = () => {
      raceMode = btn.dataset.mode;
      document.querySelectorAll('#bikeModes .bm-btn').forEach(b => b.classList.toggle('selected', b === btn));
      if (raceMode === 'mp') {
        $('start').hidden = true; $('lobbyEntry').hidden = false; $('roomActiveBox').hidden = true; $('lobbyErr').hidden = true; $('raceLobby').hidden = false;
      }
    };
  });

  function applyVehicleVisuals() {
    playerAuto.root.visible = (selectedVeh === 'auto');
    playerBike.root.visible = (selectedVeh === 'bike');
    $('pickAuto').classList.toggle('selected', selectedVeh === 'auto');
    $('pickBike').classList.toggle('selected', selectedVeh === 'bike');
    $('pickAuto').setAttribute('aria-pressed', selectedVeh === 'auto');
    $('pickBike').setAttribute('aria-pressed', selectedVeh === 'bike');
    $('bikeModes').hidden = (selectedVeh !== 'bike');
    if (selectedVeh === 'auto') raceMode = 'solo';
    // Hide ₹ charges on Bike! Hide distance on ALL vehicles!
    $('cash').hidden = (selectedVeh === 'bike');
    $('dist').hidden = true;
    $('btnGarage').hidden = !(garageUnlocked && selectedVeh === 'auto' && playing);
    syncBoardedVisuals();
    placeWaitingAtCharbagh();
    renderManifest();
  }
  $('pickAuto').onclick = () => { selectedVeh = 'auto'; applyVehicleVisuals(); };
  $('pickBike').onclick = () => { selectedVeh = 'bike'; applyVehicleVisuals(); };

  function reset() {
    const startP = sampleCenter((STOPS[0].s - 18 + totalLen) % totalLen);
    x = startP.x + startP.lx * (ROAD.HALF - 1.9);
    z = startP.z + startP.lz * (ROAD.HALF - 1.9);
    h = Math.atan2(startP.tx, startP.tz);
    playerS = roadQuery(x, z).s; playerPrevS = playerS; playerProgress = 0;
    v = 0; steerSm = 0; dist = 0;
    cash = 0; droppedTotal = 0; hits = 0; nearMisses = 0; penalties = 0; missedCount = 0; combo = 1; maxCombo = 1; comboT = 0;
    boostEnergy = 65; boostT = 0; cool = 0; sayT = 0; toastT = 0; bannerT = 0; dropCardT = 0; shakeT = 0;
    argueT = 0; argueCool = 0; raceState = 'idle'; raceTime = 0; racePenaltySec = 0; prevStopFwd = null;
    if (argueAutoRef) { argueAutoRef.parked = false; argueAutoRef = null; }
    arguerA.root.visible = arguerB.root.visible = false;
    demoOtherAuto.root.visible = demoOtherBike.root.visible = false;
    $('argueBox').hidden = true; $('say').hidden = $('banner').hidden = $('toast').hidden = $('combo').hidden = $('dropCard').hidden = $('raceCountdown').hidden = true;
    passengers = [];
    clearRacers();
    releaseKeys();
    paans.forEach(p => p.visible = true);
    cows.forEach(c => { c.userData.go = null; c.position.copy(c.userData.home); });
    traffic.forEach(t => { t.nearCd = 0; t.curSp = t.sp; t.parked = false; });
    applyVehicleVisuals();
    updateNextStop();
  }
  reset();

  function showHUD(on) {
    ['hud', 'topBar', 'radarWrap', 'scoreWrap', 'padL', 'padR'].forEach(id => $(id).hidden = !on);
  }
  $('start').hidden = false;
  /* ---- Admin-Only Ad Manager (hidden from public; open URL with ?admin=1 or #admin!) ---- */
  $('btnAds').hidden = !IS_ADMIN;
  let adPickBg = '#1c5a44', adPickAcc = '#103528';
  function populateAdSlots() {
    const sel = $('adSlotSel'); sel.innerHTML = '';
    adSlots.forEach(sl => {
      const op = document.createElement('option'); op.value = sl.id; op.textContent = sl.label; sel.appendChild(op);
    });
  }
  function loadAdSlotToForm() {
    const slot = adSlots.find(s => s.id === $('adSlotSel').value) || adSlots[0];
    if (!slot) return;
    $('adTitleIn').value = slot.cur.title;
    $('adSubIn').value = slot.cur.sub;
    adPickBg = slot.cur.bg; adPickAcc = slot.cur.acc;
    document.querySelectorAll('#adColorRow .swatch').forEach(sw => sw.classList.toggle('selected', sw.dataset.bg === adPickBg));
  }
  function openAdEditor() {
    if (!IS_ADMIN) return;
    if (!$('adSlotSel').options.length) populateAdSlots();
    loadAdSlotToForm();
    $('songMenu').hidden = true; $('adSheet').hidden = false;
    if (playing) { paused = true; releaseKeys(); }
  }
  $('btnAds').onclick = openAdEditor;
  $('adSlotSel').onchange = loadAdSlotToForm;
  document.querySelectorAll('#adColorRow .swatch').forEach(sw => {
    sw.onclick = () => {
      adPickBg = sw.dataset.bg; adPickAcc = sw.dataset.acc;
      document.querySelectorAll('#adColorRow .swatch').forEach(s => s.classList.toggle('selected', s === sw));
    };
  });
  $('adSaveBtn').onclick = () => {
    if (!IS_ADMIN) return;
    const slot = adSlots.find(s => s.id === $('adSlotSel').value);
    if (!slot) return;
    const data = {
      title: ($('adTitleIn').value || '').trim() || slot.def.title,
      sub: ($('adSubIn').value || '').trim() || slot.def.sub,
      bg: adPickBg, acc: adPickAcc
    };
    applyAdData(slot, data);
    savedAds[slot.id] = data;
    writeGC(st => { st.ads = savedAds; });
    toast('Admin preview saved · Export ads.json to publish');
    $('adSheet').hidden = true;
    if (playing) setPaused(false);
  };
  $('adExportBtn').onclick = () => {
    if (!IS_ADMIN) return;
    const out = {};
    adSlots.forEach(sl => { out[sl.id] = sl.cur; });
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ads.json';
    a.click();
    toast('⬇ Downloaded ads.json — commit to GitHub!');
  };
  $('adImgIn').addEventListener('change', e => {
    if (!IS_ADMIN) return;
    const f = e.target.files && e.target.files[0];
    const slot = adSlots.find(s => s.id === $('adSlotSel').value);
    if (!f || !slot) return;
    applyAdImage(slot, URL.createObjectURL(f));
    toast('Preview poster applied (local only)');
    $('adSheet').hidden = true;
    if (playing) setPaused(false);
  });
  $('adResetBtn').onclick = () => {
    if (!IS_ADMIN) return;
    const slot = adSlots.find(s => s.id === $('adSlotSel').value);
    if (!slot) return;
    applyAdData(slot, slot.def);
    delete savedAds[slot.id];
    writeGC(st => { st.ads = savedAds; });
    loadAdSlotToForm();
    toast('↺ Reset ' + slot.label);
  };
  $('adCloseBtn').onclick = () => { $('adSheet').hidden = true; if (playing) setPaused(false); };

  function begin() {
    if (selectedVeh === 'bike' && raceMode === 'mp' && !$('raceLobby').hidden) return;
    initAudio();
    reset();
    playing = true; paused = false;
    $('start').hidden = $('end').hidden = $('paused').hidden = $('songMenu').hidden = $('customSheet').hidden = $('adSheet').hidden = $('raceLobby').hidden = true;
    showHUD(true);
    $('cash').hidden = (selectedVeh === 'bike');
    $('dist').hidden = true;
    $('btnGarage').hidden = !(garageUnlocked && selectedVeh === 'auto');
    if (selectedVeh === 'auto') {
      boardPassengers(false);
    } else if (raceMode === 'bots') {
      spawnRaceBots(3);
      raceState = 'countdown'; raceStartAt = performance.now() + 3200; lastCdNum = 4; raceTime = 0; racePenaltySec = 0;
      say('रेस शुरू होने वाली है — तैयार हो जाओ भाई!', 2.6, 'friend', 'high');
    } else if (raceMode === 'solo') {
      boardPassengers(false);
      say('दोस्त ' + passengers[0].name + ' साथ बैठे! आगे दूसरा दोस्त भी F से बैठाएँ!', 3.6, 'friend', 'high');
    }
    if (TRACKS[songIdx].type === 'file') musicEl.play().catch(() => {});
    renderManifest();
    renderSongList();
  }
  $('go').onclick = begin;
  $('restartPause').onclick = begin;
  $('keepGoing').onclick = () => {
    $('end').hidden = true; playing = true; paused = false; showHUD(true);
    boardPassengers(false);
    renderSongList();
  };
  $('switchVeh').onclick = $('againSwitch').onclick = () => {
    selectedVeh = selectedVeh === 'auto' ? 'bike' : 'auto'; begin();
  };

  function setPaused(p) {
    if (!playing) return;
    paused = p; $('paused').hidden = !p; $('songMenu').hidden = true; $('adSheet').hidden = true; releaseKeys();
    if (p) { if (engG) engG.gain.value = 0; musicEl.pause(); }
    else if (TRACKS[songIdx].type === 'file') musicEl.play().catch(() => {});
    renderSongList();
  }
  $('btnPause').onclick = () => setPaused(true);
  $('resume').onclick = () => setPaused(false);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

  $('btnCam').onclick = () => {
    camMode = (camMode + 1) % CAM_MODES.length;
    $('camTag').textContent = CAM_MODES[camMode];
    toast(CAM_MODES[camMode]);
  };
  // Mute/Unmute controls ONLY voices, talks, horns, whistle & engine — songs stay 100% SEPARATE!
  $('btnMute').onclick = () => {
    muted = !muted; $('btnMute').classList.toggle('on', muted);
    if (muted && engG) engG.gain.value = 0;
    toast(muted ? '🔇 Voices, Horns & Engine Muted (Songs separate)' : '🔊 Voices, Horns & Engine On');
    renderSongList();
  };
  $('btnAction').onclick = () => {
    if (selectedVeh === 'bike' && passengers.length < 2) boardPassengers(false);
    else if (selectedVeh === 'auto' && passengers.length === 0) boardPassengers(false);
    $('btnAction').hidden = true;
  };

  /* ---- Input ---- */
  function triggerBoost() {
    if (!playing || paused || argueT > 0 || boostT > 0 || boostEnergy < 28) return;
    boostT = 2.6; boostEnergy = Math.max(0, boostEnergy - 34); shakeT = 0.22;
    tone([420, 620, 880], 0.24, 'triangle', 0.05);
    toast(selectedVeh === 'bike' ? '⚡ WHEELIE BOOST!' : '⚡ PAAN BOOST!');
  }
  function releaseKeys() {
    for (const k in keys) keys[k] = false;
    document.querySelectorAll('.pad .on').forEach(b => b.classList.remove('on'));
  }
  addEventListener('keydown', e => {
    if (e.code === 'Escape') { setPaused(!paused); return; }
    if (e.code === 'KeyT' && !e.repeat) { $('btnTime').click(); return; }
    if (e.code === 'KeyC' && !e.repeat) { $('btnCam').click(); return; }
    if (e.code === 'KeyR' && !e.repeat) { $('btnSong').click(); return; }
    if (e.code === 'KeyM' && !e.repeat) { $('btnMute').click(); return; }
    if (e.code === 'KeyV' && !e.repeat) { setDbg(!dbgOn); return; }
    if (e.code === 'KeyF' && !e.repeat && playing && !paused) { $('btnAction').click(); return; }
    const k = kmap[e.code]; if (!k) return;
    e.preventDefault();
    if (k === 'h' && !e.repeat) playBollywoodHorn();
    if (k === 'n' && !e.repeat) triggerBoost();
    keys[k] = true;
  });
  addEventListener('keyup', e => { const k = kmap[e.code]; if (k) keys[k] = false; });
  addEventListener('blur', releaseKeys);
  addEventListener('contextmenu', e => e.preventDefault());
  for (const [id, k] of [['bl', 'l'], ['br', 'r'], ['bg', 'g'], ['bb', 'b'], ['bh', 'h'], ['bn', 'n']]) {
    const b = $(id); const set = val => { keys[k] = val; b.classList.toggle('on', val); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (k === 'h') playBollywoodHorn(); if (k === 'n') triggerBoost(); set(true); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) b.addEventListener(ev, () => set(false));
  }

  /* ---- Universal Multi-Turn Road Argument (Auto/Bike vs Auto/Bike/Car/Bus!) ---- */
  function showArgueTurn(idx) {
    const line = argueScript[idx];
    if (!line) return;
    argueTurn = idx;
    const isA = line.who === 'A';
    if (isA) $('argueA').innerHTML = '<small>' + argueLabelA + '</small>' + line.txt;
    else $('argueB').innerHTML = '<small>' + argueLabelB + '</small>' + line.txt;
    $('argueA').classList.toggle('speaking', isA);
    $('argueB').classList.toggle('speaking', !isA);
    initAudio();
    speakVoice(line.txt, line.who, 1.55, 'angry');
  }
  function startRoadArgument(otherVeh) {
    if (argueT > 0 || argueCool > 0 || raceState === 'countdown') return;
    const pIsBike = selectedVeh === 'bike';
    const oKind = otherVeh ? otherVeh.kind : (pIsBike ? 'auto' : (Math.random() < 0.5 ? 'bike' : 'auto'));
    let bankKey = 'auto_auto';
    if (pIsBike) bankKey = 'bike_any';
    else if (oKind === 'bike') bankKey = 'auto_bike';
    else if (oKind === 'car' || oKind === 'bus') bankKey = 'auto_car';
    const list = ARGUE_BANK[bankKey] || ARGUE_BANK.auto_auto;
    argueScript = list[Math.floor(Math.random() * list.length)];
    argueLabelA = pIsBike ? 'आप (Biker)' : 'आप (Autowala)';
    argueLabelB = oKind === 'bike' ? 'सामने वाला Biker' : oKind === 'bus' ? 'City Bus Driver' : oKind === 'car' ? 'Car Driver' : 'सामने वाला Autowala';
    argueHelmetA.visible = pIsBike;
    argueHelmetB.visible = (oKind === 'bike');
    argueDur = argueScript.length * 1.9;
    argueT = argueDur; argueCool = 10.0; argueTurn = -1; v = 0; argueAutoRef = otherVeh;
    if (otherVeh) { otherVeh.parked = true; otherVeh.curSp = 0; }
    const q = roadQuery(x, z);
    const fx = Math.sin(h), fz = Math.cos(h);
    const baseX = x + fx * 3.0 - q.lx * 1.8, baseZ = z + fz * 3.0 - q.lz * 1.8;
    if (!otherVeh) {
      const prop = oKind === 'bike' ? demoOtherBike : demoOtherAuto;
      prop.root.position.set(x + fx * 8.0 - q.lx * 2.6, 0, z + fz * 8.0 - q.lz * 2.6);
      prop.root.rotation.y = Math.atan2(-fx, -fz);
      prop.root.visible = true;
    }
    arguerA.root.position.set(baseX - q.lx * 0.85, 0, baseZ - q.lz * 0.85);
    arguerB.root.position.set(baseX + q.lx * 1.05, 0, baseZ + q.lz * 1.05);
    arguerA.root.lookAt(arguerB.root.position);
    arguerB.root.lookAt(arguerA.root.position);
    arguerA.root.visible = arguerB.root.visible = true;
    if (pIsBike) playerBike.rider.root.visible = false;
    else playerAuto.driver.root.visible = false;
    $('argueA').innerHTML = '<small>' + argueLabelA + '</small>…';
    $('argueB').innerHTML = '<small>' + argueLabelB + '</small>…';
    $('argueBox').hidden = false;
    tone([160, 110, 140], 0.22, 'sawtooth', 0.05);
    showArgueTurn(0);
  }
  const startAutoArgument = startRoadArgument;
  function endAutoArgument() {
    argueT = 0; argueTurn = -1;
    if (argueAutoRef) { argueAutoRef.parked = false; argueAutoRef = null; }
    demoOtherAuto.root.visible = demoOtherBike.root.visible = false;
    arguerA.root.visible = arguerB.root.visible = false;
    playerAuto.driver.root.visible = true;
    playerBike.rider.root.visible = true;
    $('argueA').classList.remove('speaking');
    $('argueB').classList.remove('speaking');
    $('argueBox').hidden = true;
  }

  /* =====================================================================
   * 9. ENGINEERING RULE CHECK / DEBUG VIEW (V / DBG)
   * ===================================================================== */
  const dbgGrp = new THREE.Group(); dbgGrp.visible = false; S.add(dbgGrp);
  let dbgOn = false, dbgTop = false;
  (function buildDbgZones() {
    const fz = createGeo(), cz = createGeo(), pts = [];
    for (let i = 0; i < SAMPLES; i++) {
      const ni = (i + 1) % SAMPLES, p = centerLoop[i], q = centerLoop[ni];
      pts.push(new THREE.Vector3(p.x + p.lx * ROAD.HALF, 0.26, p.z + p.lz * ROAD.HALF));
      for (const side of [1, -1]) {
        fz.quadUp(
          fz.v(p.x + p.lx * side * ROAD.HALF, 0.23, p.z + p.lz * side * ROAD.HALF, 0, 0),
          fz.v(p.x + p.lx * side * (ROAD.HALF + ROAD.EDGE_W), 0.23, p.z + p.lz * side * (ROAD.HALF + ROAD.EDGE_W), 1, 0),
          fz.v(q.x + q.lx * side * ROAD.HALF, 0.23, q.z + q.lz * side * ROAD.HALF, 0, 1),
          fz.v(q.x + q.lx * side * (ROAD.HALF + ROAD.EDGE_W), 0.23, q.z + q.lz * side * (ROAD.HALF + ROAD.EDGE_W), 1, 1)
        );
        cz.quadUp(
          cz.v(p.x + p.lx * side * (ROAD.HALF + ROAD.EDGE_W), 0.22, p.z + p.lz * side * (ROAD.HALF + ROAD.EDGE_W), 0, 0),
          cz.v(p.x + p.lx * side * (ROAD.HALF + ROAD.CLEAR_DIST), 0.22, p.z + p.lz * side * (ROAD.HALF + ROAD.CLEAR_DIST), 1, 0),
          cz.v(q.x + q.lx * side * (ROAD.HALF + ROAD.EDGE_W), 0.22, q.z + q.lz * side * (ROAD.HALF + ROAD.EDGE_W), 0, 1),
          cz.v(q.x + q.lx * side * (ROAD.HALF + ROAD.CLEAR_DIST), 0.22, q.z + q.lz * side * (ROAD.HALF + ROAD.CLEAR_DIST), 1, 1)
        );
      }
    }
    dbgGrp.add(new THREE.Mesh(fz.build(), new THREE.MeshBasicMaterial({ color: 0x00d9ff, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide })));
    dbgGrp.add(new THREE.Mesh(cz.build(), new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide })));
  })();

  function runAudit() {
    let viol = 0; const bads = [];
    for (const it of ruleItems) {
      const st = objMinEdgeDist(it.obj);
      if (it.kind === 'arch-span') { if (st.minD < ROAD.CLEAR_DIST && st.minY < 6.0) { viol++; bads.push(it.label + ' low'); } }
      else if (st.minD < ROAD.CLEAR_DIST - 0.15) { viol++; bads.push(it.label + ' (' + st.minD.toFixed(1) + 'm)'); }
    }
    const html = (viol === 0
      ? '<div style="color:#65f09e;font-weight:800">✓ 0 violations (' + ruleItems.length + ' checked)</div>'
      : '<div style="color:#ff7b67;font-weight:800">✕ ' + viol + ' violation(s)</div>') +
      '<div style="font-size:10px;opacity:.85;margin-top:3px">Endless loop: ' + Math.round(totalLen) + ' m · Calls: ' + R.info.render.calls + '</div>' +
      bads.slice(0, 4).map(b => '<div style="font-size:10px;color:#ffd8a8">• ' + b + '</div>').join('');
    $('dbgInfo').innerHTML = html;
    return { checked: ruleItems.length, violations: bads, loopLenM: Math.round(totalLen), drawCalls: R.info.render.calls };
  }
  function setDbg(on) {
    dbgOn = on; dbgGrp.visible = on; $('btnDbg').classList.toggle('on', on); $('dbgPanel').hidden = !on;
    if (on) runAudit(); else { dbgTop = false; $('dbgView').textContent = 'Top view'; }
  }
  $('btnDbg').onclick = () => setDbg(!dbgOn);
  $('dbgView').onclick = () => { dbgTop = !dbgTop; $('dbgView').textContent = dbgTop ? 'Back to Cam' : 'Top view'; };
  $('dbgArgue').onclick = () => { setDbg(false); if (!playing) begin(); startRoadArgument(null); };

  /* =====================================================================
   * 10. SIMULATION LOOP (Traffic Spacing, Multi-Drops, Argument, Articulate)
   * ===================================================================== */
  function stepSignals(dt, tSec) {
    const qP = roadQuery(x, z);
    const pDir = (Math.sin(h) * qP.tx + Math.cos(h) * qP.tz) >= 0 ? 1 : -1;
    for (const sg of signals) {
      if (sg.warnCd > 0) sg.warnCd -= dt;
      const ph = (tSec + sg.offset) % SIG_CYCLE;
      sg.prevState = sg.state;
      sg.state = ph < SIG_G ? 'green' : (ph < SIG_G + SIG_Y ? 'yellow' : 'red');
      // Update 3-lens LED signal lamps clearly
      for (const hd of sg.heads) {
        hd.redM.color.setHex(sg.state === 'red' ? 0xff2820 : 0x351010);
        hd.yelM.color.setHex(sg.state === 'yellow' ? 0xffc61a : 0x34280b);
        hd.grnM.color.setHex(sg.state === 'green' ? 0x22f078 : 0x0b321b);
      }
      // Animate UP Traffic Police constable strictly synced to signal phase!
      if (sg.police) posePolice(sg.police, sg.state, tSec);
      // Crosswalk pedestrians walk ONLY during RED and wait safely on footpath during GREEN/AMBER!
      const p = sg.p;
      for (const cp of sg.crossPeds) {
        const u = cp.userData;
        if (sg.state === 'red') {
          u.prog = Math.min(1, u.prog + dt * 0.28);
          const lat = u.side * (ROAD.HALF + 1.4 - u.prog * (ROAD.HALF * 2 + 2.8));
          cp.root.position.set(p.x + p.lx * lat, u.prog > 0.1 && u.prog < 0.9 ? 0.02 : ROAD.KERB_H, p.z + p.lz * lat);
          cp.root.rotation.y = Math.atan2(-p.lx * u.side, -p.lz * u.side);
          poseWalk(cp, tSec * 5.6 + u.phase);
        } else {
          if (u.prog > 0.85) { u.side *= -1; u.prog = 0; }
          else u.prog = Math.max(0, u.prog - dt * 0.5);
          const lat = u.side * (ROAD.HALF + 1.4 - u.prog * (ROAD.HALF * 2 + 2.8));
          cp.root.position.set(p.x + p.lx * lat, ROAD.KERB_H, p.z + p.lz * lat);
          cp.root.rotation.y = Math.atan2(-p.lx * u.side, -p.lz * u.side);
          poseWalk(cp, 0);
        }
      }
      // Detect player jumping a RED traffic light -> real SCORE DEDUCTION / PENALTY!
      if (playing && !paused && argueT <= 0 && sg.state === 'red' && sg.warnCd <= 0 && Math.abs(v) > 3.8) {
        const dLine = Math.abs((qP.s - sg.s + totalLen * 1.5) % totalLen - totalLen * 0.5);
        if (dLine < 3.0 && Math.abs(qP.lat) < ROAD.HALF) {
          sg.warnCd = 8.0;
          penalties++;
          playWhistle();
          if (selectedVeh === 'auto') {
            cash = Math.max(0, cash - 100);
            toast('🚨 लाल बत्ती जंप! −₹100 चालान');
            say('ओ भाई! लाल बत्ती जंप की है — ₹100 चालान कटा!', 3.0, 'police', 'high');
          } else {
            racePenaltySec += 5;
            toast(raceMode !== 'solo' ? '🚨 लाल बत्ती जंप! +5s पेनल्टी' : '🚨 लाल बत्ती जंप! चालान +1');
            say('ओ बाइकर भाई! लाल बत्ती पर रुकिए — पेनल्टी लगी है!', 3.0, 'police', 'high');
          }
          void pDir;
        }
      }
    }
  }

  function stepTraffic(dt) {
    for (const dir of [1, -1]) {
      const list = traffic.filter(t => t.dir === dir).sort((a, b) => a.s - b.s);
      for (let i = 0; i < list.length; i++) {
        const cur = list[i];
        if (cur.parked) continue;
        const ahead = list[(i + 1) % list.length];
        let gap = dir === 1 ? (ahead.s - cur.s) : (cur.s - ahead.s);
        if (gap <= 0) gap += totalLen;
        const sameLane = Math.abs(ahead.lane - cur.lane) < 1.2;
        let target = (sameLane && gap < (cur.len + ahead.len) * 0.5 + 5.8) ? ahead.curSp * 0.5 : cur.sp;

        // Traffic OBEYS Traffic Lights strictly (stops cleanly behind white stop line!)
        let atSignal = false;
        for (const sg of signals) {
          const stopS = (sg.s - dir * 5.2 + totalLen) % totalLen;
          const fwdS = dir === 1 ? ((stopS - cur.s + totalLen) % totalLen) : ((cur.s - stopS + totalLen) % totalLen);
          if (sg.state === 'red' || (sg.state === 'yellow' && fwdS > 5.5)) {
            if (fwdS > 0.2 && fwdS < 26) {
              target = fwdS < 7.0 ? 0 : Math.min(target, fwdS * 0.42);
              atSignal = true;
            }
          } else if (sg.state === 'green' && sg.prevState === 'red' && fwdS < 18) {
            const dP = Math.hypot(cur.m.position.x - x, cur.m.position.z - z);
            if (dP < 24 && Math.random() < 0.35) playTrafficHorn(cur.kind, dP);
          }
        }

        // Politely yield behind stopped player inside same lane (plus occasional relevant horn!)
        const pNow = sampleCenter(cur.s);
        const cx = pNow.x + pNow.lx * cur.dir * cur.lane, cz = pNow.z + pNow.lz * cur.dir * cur.lane;
        const fx = pNow.tx * cur.dir, fz = pNow.tz * cur.dir;
        const dxP = x - cx, dzP = z - cz;
        const fwdP = dxP * fx + dzP * fz;
        const latP = Math.abs(-dxP * fz + dzP * fx);
        if (fwdP > 0 && fwdP < cur.len * 0.5 + 14.0 && latP < cur.r + 1.25) {
          target = fwdP < cur.len * 0.5 + 9.5 ? 0 : Math.min(target, 2.5);
          if (!atSignal && Math.abs(v) < 2.5 && fwdP < 12.0 && cur.nearCd <= 0) {
            playTrafficHorn(cur.kind, fwdP);
            cur.nearCd = 5.0;
          }
        }
        cur.curSp += (target - cur.curSp) * Math.min(1, dt * (target === 0 ? 7.8 : 3.5));
        cur.s = (cur.s + cur.dir * cur.curSp * dt + totalLen) % totalLen;
        const pt = sampleCenter(cur.s);
        cur.m.position.set(pt.x + pt.lx * cur.dir * cur.lane, 0, pt.z + pt.lz * cur.dir * cur.lane);
        cur.m.rotation.y = Math.atan2(pt.tx * cur.dir, pt.tz * cur.dir);
        if (cur.nearCd > 0) cur.nearCd -= dt;
      }
    }
  }

  /* ---- Strictly Situational Passenger / Friend Talk Engine (NO fake traffic complaints!) ---- */
  function pickSituationalLine() {
    const nearVehs = traffic.filter(t => Math.hypot(t.m.position.x - x, t.m.position.z - z) < 38).length;
    const nearCow = cows.some(c => Math.hypot(c.position.x - x, c.position.z - z) < 24);
    const st = STOPS[nextStopIdx];
    const dNext = Math.hypot(st.x - x, st.z - z);
    const nearMall = STOPS.some(m => m.kind === 'mall' && Math.hypot(m.x - x, m.z - z) < 110);
    const songOn = TRACKS[songIdx].type !== 'off';
    const isBike = selectedVeh === 'bike';
    if (nearCow) return 'अरे भाई आगे गाय माता हैं, हॉर्न बजाओ!';
    if (nearVehs >= 3) return 'भाई थोड़ा आराम से, आगे ट्रैफ़िक काफ़ी है।';
    if (passengers.length > 0 && dNext < 170) return isBike ? ('यार ' + st.name + ' आने वाला है!') : ('भइया, आगे ' + st.name + ' स्टॉप पर रोकना।');
    if (nearMall) return isBike ? 'अरे वाह यार मॉल चमक रहा है!' : 'वाह भइया, मॉल कितनी रौनक में है!';
    if (songOn) return isBike ? 'गाना मस्त चल रहा है भाई!' : 'भइया गाना बढ़िया बज रहा है!';
    if (timeMode === 'night') return 'रात में लखनऊ बड़ा ख़ूबसूरत लग रहा है।';
    if (nearVehs === 0 && Math.abs(v) > 10) return 'रास्ता बिल्कुल साफ़ है, आराम से भगाओ!';
    return '';
  }

  function step(dt) {
    const tSec = performance.now() / 1000;
    cool -= dt; argueCool -= dt; boostT -= dt; shakeT -= dt; trafficHornCool -= dt; chatterCool -= dt;
    if (sayT > 0 && (sayT -= dt) <= 0) $('say').hidden = true;
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
    if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').hidden = true;
    if (dropCardT > 0 && (dropCardT -= dt) <= 0) $('dropCard').hidden = true;
    if (comboT > 0 && (comboT -= dt) <= 0) { combo = 1; $('combo').hidden = true; }

    // Subtle seated talking animation (head nod / gentle hand gesture while speaking!)
    if (tSec < talkAnimUntil && argueT <= 0) {
      const grp = selectedVeh === 'bike' ? boardedBikeMeshes : boardedAutoMeshes;
      const headWob = Math.sin(tSec * 14) * 0.14;
      grp.forEach((m, i) => { if (i === 0) m.rotation.y = headWob; });
    } else {
      boardedAutoMeshes.forEach(m => m.rotation.y = 0);
      boardedBikeMeshes.forEach(m => m.rotation.y = 0);
    }

    // Elevated Lucknow Metro train gliding continuously across the expanded viaduct
    metroTrain.position.z -= 32 * dt; if (metroTrain.position.z < -980) metroTrain.position.z = 920;

    // Articulated walking pedestrians along both footpaths!
    for (const ped of peds) {
      const u = ped.userData;
      u.s = (u.s + u.dir * u.sp * dt + totalLen) % totalLen;
      const p = sampleCenter(u.s);
      const off = ROAD.HALF + ROAD.KERB_W + ROAD.FP_W * 0.5;
      ped.root.position.set(p.x + p.lx * u.side * off, ROAD.KERB_H, p.z + p.lz * u.side * off);
      ped.root.rotation.y = Math.atan2(p.tx * u.dir, p.tz * u.dir);
      poseWalk(ped, tSec * 5.2 + u.phase);
    }
    // Waving waiting passengers at Charbagh bus stop
    waitingNPCs.forEach((npc, i) => { if (npc.root.visible) poseWave(npc, tSec + i * 0.7); });
    // Dropped passengers walking away onto footpath toward bus shelter / mall
    for (let i = walkingDropNPCs.length - 1; i >= 0; i--) {
      const wd = walkingDropNPCs[i];
      wd.life -= dt;
      wd.h.root.position.x += wd.vx * dt; wd.h.root.position.z += wd.vz * dt;
      poseWalk(wd.h, tSec * 6.0 + i);
      if (wd.life <= 0) { S.remove(wd.h.root); walkingDropNPCs.splice(i, 1); }
    }

    // Multi-turn spoken & animated autowala argument!
    if (argueT > 0) {
      argueT -= dt;
      const elapsed = argueDur - argueT;
      const wantTurn = Math.min(argueScript.length - 1, Math.floor(elapsed / 1.9));
      if (wantTurn !== argueTurn) showArgueTurn(wantTurn);
      const aSpeaking = argueScript[argueTurn] && argueScript[argueTurn].who === 'A';
      poseArgue(arguerA, tSec, 0, aSpeaking);
      poseArgue(arguerB, tSec, 2.2, !aSpeaking);
      if (argueT <= 0 || (elapsed > 2.2 && (keys.g || keys.n))) endAutoArgument();
    }

    if (honkFlag) {
      honkFlag = false;
      for (const c of cows) {
        if (Math.hypot(c.position.x - x, c.position.z - z) < 20 && !c.userData.go) {
          const q = roadQuery(c.position.x, c.position.z);
          c.userData.go = { x: q.px + q.lx * (ROAD.HALF + 2.0), z: q.pz + q.lz * (ROAD.HALF + 2.0) };
        }
      }
    }
    for (const c of cows) {
      if (c.userData.headG) c.userData.headG.rotation.x = 0.08 + Math.sin(tSec * 1.4 + c.userData.phase) * 0.09;
      if (c.userData.tailG) c.userData.tailG.rotation.z = Math.sin(tSec * 3.8 + c.userData.phase) * 0.28;
      if (c.userData.go) { c.position.x += (c.userData.go.x - c.position.x) * dt * 1.4; c.position.z += (c.userData.go.z - c.position.z) * dt * 1.4; }
    }

    stepSignals(dt, tSec);
    stepTraffic(dt);
    stepSynthSong();
    if (playing && !paused && TRACKS[songIdx].type === 'file') {
      const targetV = targetMusicVol();
      musicEl.volume += (targetV - musicEl.volume) * 0.14;
    }

    // Bike Race Countdown, AI Bots & Multiplayer Sync!
    if (playing && !paused && selectedVeh === 'bike' && raceMode !== 'solo') {
      if (raceState === 'countdown') {
        const left = (raceStartAt - performance.now()) / 1000;
        const num = Math.ceil(left);
        if (left > 0) {
          $('raceCountdown').hidden = false;
          $('raceCountdown').textContent = String(num);
          if (num !== lastCdNum) { lastCdNum = num; tone([440 + (3 - num) * 140], 0.18, 'triangle', 0.07); }
          return;
        }
        raceState = 'racing'; $('raceCountdown').textContent = 'GO!';
        tone([880, 1175], 0.32, 'triangle', 0.09);
        setTimeout(() => { $('raceCountdown').hidden = true; }, 750);
      } else if (raceState === 'racing') {
        raceTime += dt;
        // Move bot racers around the full 4.8 km loop obeying road smoothly
        for (const r of racers) {
          if (r.isBot && !r.finished) {
            const targetSp = r.spBase + Math.sin(tSec * 0.7 + r.lat) * 2.5;
            r.v += (targetSp - r.v) * Math.min(1, dt * 1.8);
            r.s = (r.s + r.v * dt) % totalLen;
            r.progress += r.v * dt;
            if (r.progress >= totalLen) { r.finished = true; r.finishTime = raceTime; }
          }
          const pt = sampleCenter(r.s);
          r.mesh.root.position.set(pt.x + pt.lx * r.lat, 0, pt.z + pt.lz * r.lat);
          r.mesh.root.rotation.y = Math.atan2(pt.tx, pt.tz);
          r.mesh.wheels.forEach(w => w.rotation.x += (r.v * dt) / r.mesh.wheelR);
        }
        // Multiplayer live sync (every ~120 ms)
        if (raceMode === 'mp' && (mpSyncCd -= dt) <= 0) {
          mpSyncCd = 0.12;
          const qMe = roadQuery(x, z);
          const myPayload = { id: mpPlayerId, name: ($('riderNameIn').value || 'Nawab').slice(0, 14), color: 0xc62333, s: qMe.s, lat: qMe.lat, h, v, progress: playerProgress, finished: false, finishTime: 0, penaltySec: racePenaltySec };
          if (mpUseBC) {
            if (bc) bc.postMessage({ type: 'state', code: mpCode, player: myPayload });
          } else {
            apiPost('/api/room/state', Object.assign({ code: mpCode }, myPayload)).then(res => {
              (res.players || []).forEach(p => {
                if (p.id === mpPlayerId) return;
                let rc = racers.find(r => r.id === p.id);
                if (!rc) rc = addRacerMesh(p.id, p.name, p.color || 0x1d4ed8, false, 24, 3.2);
                rc.s = p.s; rc.lat = p.lat; rc.h = p.h; rc.v = p.v;
                rc.finished = p.finished; rc.finishTime = p.finishTime; rc.penaltySec = p.penaltySec || 0;
              });
            }).catch(() => {});
          }
        }
        const ranking = rankRacers();
        const myPos = ranking.findIndex(r => r.isMe) + 1;
        $('racePos').textContent = myPos + '/' + ranking.length + ' · ' + fmtTime(raceTime + racePenaltySec);
      }
    }

    // Strictly situational passenger/friend chatter (only speaks when matching event exists!)
    if (playing && !paused && argueT <= 0 && raceMode === 'solo' && passengers.length > 0 && chatterCool <= 0 && Math.abs(v) > 5 && sayT <= 0 && (!ac || ac.currentTime >= Math.max(hornActiveUntil, voiceActiveUntil))) {
      chatterCool = 14 + Math.random() * 10;
      const line = pickSituationalLine();
      if (line) say(line, 2.7, selectedVeh === 'bike' ? 'friend' : 'pax');
    }

    if (!playing || argueT > 0) return;

    // Player physics
    const bike = selectedVeh === 'bike';
    const maxSpd = (bike ? 28 : 21) * (boostT > 0 ? 1.3 : 1);
    const accel = (bike ? 17.5 : 12.2) * (boostT > 0 ? 1.4 : 1);
    const hitRad = bike ? 0.7 : 1.15;

    if (keys.g) v += accel * dt; else if (keys.b) v -= 22 * dt; else v *= Math.pow(0.45, dt);
    v = Math.max(-6, Math.min(maxSpd, v));
    const ts = (keys.l ? 1 : 0) - (keys.r ? 1 : 0);
    steerSm += (ts - steerSm) * Math.min(1, dt * 10);
    h += steerSm * (bike ? 2.45 : 1.92) * dt * Math.max(-1, Math.min(1, v / (bike ? 7 : 5.5)));
    x += Math.sin(h) * v * dt; z += Math.cos(h) * v * dt; dist += v * dt;

    // Seamless kerb containment on BOTH sides of the endless loop!
    const rq = roadQuery(x, z);
    const maxLat = ROAD.HALF - hitRad;
    if (Math.abs(rq.lat) > maxLat) {
      const sgn = Math.sign(rq.lat);
      x = rq.px + rq.lx * sgn * maxLat; z = rq.pz + rq.lz * sgn * maxLat;
      v *= Math.pow(0.35, dt);
    }

    // Track lap progress for Bike Race (full 4.8 km loop!)
    let ds = rq.s - playerPrevS;
    if (ds < -totalLen * 0.5) ds += totalLen;
    if (ds > totalLen * 0.5) ds -= totalLen;
    playerPrevS = rq.s; playerS = rq.s;
    if (raceState === 'racing') {
      playerProgress += Math.max(0, ds);
      if (playerProgress >= totalLen) {
        raceState = 'finished'; playing = false; releaseKeys(); showHUD(false);
        const ranking = rankRacers();
        const myRank = ranking.findIndex(r => r.isMe) + 1;
        $('endVeh').textContent = (raceMode === 'mp' ? ('ROOM ' + mpCode + ' · ') : 'VS BOTS · ') + 'RANK #' + myRank;
        $('total').hidden = true;
        $('endTitle').firstChild.textContent = myRank === 1 ? '🏆 1st Place! ' : ('🏁 Rank #' + myRank + ' ');
        $('customizeBtn').hidden = true;
        $('sum').textContent = 'Time: ' + fmtTime(raceTime + racePenaltySec) + (racePenaltySec > 0 ? (' (includes +' + racePenaltySec + 's signal penalty)') : ' (Clean run!)') + ' · ' + hits + ' takkar';
        $('share').href = 'https://wa.me/?text=' + encodeURIComponent('Lucknow Ride Bike Race में Rank #' + myRank + '/' + ranking.length + ' (' + fmtTime(raceTime + racePenaltySec) + ')!');
        $('end').hidden = false;
        return;
      }
    }

    // Traffic collisions -> Road Argument with ANY vehicle (Auto↔Bike/Auto/Car, Bike↔Auto/Bike/Car!) + Near-Miss Combo!
    for (const t of traffic) {
      const tx = t.m.position.x, tz = t.m.position.z;
      const d = Math.hypot(x - tx, z - tz);
      const minD = t.r + hitRad;
      if (d < minD && d > 0) {
        const hitSpd = Math.abs(v);
        x = tx + (x - tx) / d * minD; z = tz + (z - tz) / d * minD;
        v *= -0.2;
        if (raceState !== 'racing' && hitSpd > 3.2 && argueCool <= 0) {
          startRoadArgument(t);
          hits++;
          return;
        }
        if (cool <= 0 && hitSpd > 2.5) {
          tone([95, 70], 0.22, 'sawtooth', 0.06); cool = 1.4; hits++; combo = 1; comboT = 0; shakeT = 0.25;
          say('अरे संभाल के भइया!', 2.0, bike ? 'friend' : 'B', 'high');
        }
      } else if (d < minD + (bike ? 1.55 : 1.75) && Math.abs(v) > 10 && t.nearCd <= 0) {
        t.nearCd = 2.6; nearMisses++; combo = Math.min(5, combo + 1); comboT = 4.2;
        if (combo > maxCombo) maxCombo = combo;
        const bonus = (bike ? 30 : 25) * combo;
        if (!bike) cash += bonus;
        boostEnergy = Math.min(100, boostEnergy + 20);
        tone([580 + combo * 90, 820 + combo * 100], 0.16, 'sine', 0.045);
        playTrafficHorn(t.kind, d);
        toast(bike ? ('नज़दीकी कट!' + (combo > 1 ? ' ×' + combo : '')) : ('नज़दीकी कट! +₹' + bonus + (combo > 1 ? ' ×' + combo : '')));
        $('combo').textContent = 'COMBO ×' + combo; $('combo').hidden = combo < 2;
      }
    }
    for (const c of cows) {
      const d = Math.hypot(x - c.position.x, z - c.position.z);
      if (d < 1.35 + hitRad && d > 0) {
        x = c.position.x + (x - c.position.x) / d * (1.35 + hitRad); z = c.position.z + (z - c.position.z) / d * (1.35 + hitRad);
        v *= -0.25;
        if (cool <= 0) { cool = 1.6; hits++; say('गाय माता को रास्ता दीजिए — हॉर्न बजाइए!', 2.2, 'pax', 'high'); }
      }
    }
    // Paan boost pickups
    for (const p of paans) {
      if (p.visible && Math.hypot(x - p.position.x, z - p.position.z) < 2.3) {
        p.visible = false; boostEnergy = 100; boostT = 4.5; shakeT = 0.2;
        tone([660, 880, 1100], 0.35, 'sine', 0.055);
        toast('मीठा पान! FULL BOOST');
      }
    }

    // Show interactive Invite Friend / Pickup prompt (only in Solo mode!)
    const canInvite = (raceMode === 'solo') && ((bike && passengers.length < 2) || (!bike && passengers.length === 0 && Math.hypot(x - STOPS[0].ringX, z - STOPS[0].ringZ) < 12 && rq.lat > ROAD.HALF - 4.5));
    $('btnAction').hidden = !canInvite;
    if (canInvite) {
      $('btnAction').textContent = bike ? ('F · दोस्त बैठाओ (' + passengers.length + '/2)') : 'F · 6 सवारियाँ बैठाओ';
    }

    // STRICT Kerbside Bus-Stop / Mall Drop-Off + Missed-Stop Comeback Check!
    if (raceMode !== 'solo' && bike) { ring.visible = false; return; }
    ring.visible = true;
    const st = STOPS[nextStopIdx];
    ring.position.set(st.ringX, 0.08, st.ringZ);
    const dStop = Math.hypot(x - st.ringX, z - st.ringZ);
    // Compute signed forward distance along loop to next stop to detect flying past it!
    let curFwd = st.s - rq.s;
    if (curFwd > totalLen * 0.5) curFwd -= totalLen;
    if (curFwd < -totalLen * 0.5) curFwd += totalLen;
    if (passengers.length > 0 && prevStopFwd !== null && prevStopFwd > 2 && prevStopFwd < 40 && curFwd < -12) {
      const missedPax = passengers.filter(p => p.destIdx === nextStopIdx);
      if (missedPax.length && !missedPax[0].missed) {
        missedPax.forEach(p => p.missed = true);
        missedCount += missedPax.length;
        say('अरे भइया! ' + missedPax[0].name + ' का स्टॉप ' + st.name + ' निकल गया — वापस घूमकर आना पड़ेगा!', 3.6, bike ? 'friend' : 'pax', 'high');
        toast('↩ Missed ' + st.name + '! Go back!');
        renderManifest();
      }
    }
    prevStopFwd = curFwd;

    if (dStop < 5.2 && rq.lat > ROAD.HALF - 4.4 && Math.abs(v) < 7.5) {
      if (passengers.length === 0) {
        boardPassengers(false);
        paans.forEach(p => p.visible = true);
      } else {
        const dropping = passengers.filter(p => p.destIdx === nextStopIdx);
        if (dropping.length) {
          passengers = passengers.filter(p => p.destIdx !== nextStopIdx);
          const earn = dropping.reduce((acc, p) => acc + p.fare, 0);
          if (!bike) cash += earn;
          droppedTotal += dropping.length;
          dropping.forEach((p, idx) => {
            const wh = makeHuman({ shirt: p.shirt, pants: p.pants, skin: p.skin });
            wh.root.position.set(st.x + st.lx * (ROAD.HALF + 1.2 + idx * 0.45), ROAD.KERB_H, st.z + st.lz * (ROAD.HALF + 1.2));
            wh.root.rotation.y = Math.atan2(st.lx, st.lz);
            S.add(wh.root);
            walkingDropNPCs.push({ h: wh, vx: st.lx * 1.4, vz: st.lz * 1.4, life: 4.5 });
          });
          syncBoardedVisuals();
          updateNextStop();
          renderManifest();
          const dropNames = dropping.map(d => d.name).join(', ');
          // Show passenger name + stop location ONLY at the moment of drop!
          showDropCard('👤 ' + dropNames + ' उतर गए', '📍 ' + st.name + ' · ' + st.eng + (bike ? '' : '  (+₹' + earn + ')'));
          say(st.name + (bike ? ' पहुँच गए — बाय दोस्त!' : ' पर ड्रॉप पूरा — शुक्रिया भइया!'), 3.0, bike ? 'friend' : 'pax', 'high');
          tone([523, 659, 784, 1046], 0.36, 'sine', 0.055);
          if (passengers.length === 0) {
            playing = false; releaseKeys(); showHUD(false);
            if (!bike) garageUnlocked = true;
            $('endVeh').textContent = bike ? 'BIKE · UP 32' : ('AUTO · ' + formatPlate(customAuto.plate));
            $('total').hidden = bike;
            $('endTitle').firstChild.textContent = bike ? 'राइड पूरी! ' : 'ट्रिप पूरी! ';
            if (!bike) $('total').textContent = '₹' + cash;
            $('customizeBtn').hidden = bike;
            $('sum').textContent = bike
              ? (droppedTotal + ' दोस्त छोड़े · ' + penalties + ' signal penalty · ' + hits + ' takkar')
              : (droppedTotal + ' dropped · ' + penalties + ' challan · ' + missedCount + ' missed · Garage Unlocked!');
            $('share').href = 'https://wa.me/?text=' + encodeURIComponent(
              bike
                ? ('मैंने Lucknow Ride Bike पर ' + droppedTotal + ' दोस्तों को पूरे लखनऊ में छोड़ा!')
                : ('मैंने Lucknow Ride Auto (' + formatPlate(customAuto.plate) + ') में ₹' + cash + ' कमाए! ' + droppedTotal + ' सवारियाँ पूरे लखनऊ में छोड़ीं!')
            );
            $('end').hidden = false;
          }
        }
      }
    }
  }

  /* ---- Radar (Endless Closed Loop + Drop Beacons + Traffic Blips) ---- */
  const mg = $('map').getContext('2d');
  function drawRadar() {
    mg.clearRect(0, 0, 216, 216);
    mg.save(); mg.beginPath(); mg.arc(108, 108, 106, 0, Math.PI * 2); mg.clip();
    mg.translate(108, 108); mg.rotate(h - Math.PI);
    const K = 0.13, MX = px => (px - x) * K, MY = pz => (pz - z) * K;
    mg.strokeStyle = '#dfd6c5'; mg.lineWidth = 7.5; mg.lineJoin = 'round';
    mg.beginPath();
    centerLoop.forEach((p, i) => { if (i % 5 === 0) mg[i ? 'lineTo' : 'moveTo'](MX(p.x), MY(p.z)); });
    mg.closePath(); mg.stroke();
    // Rival racers on radar during Bike Race!
    for (const r of racers) {
      mg.fillStyle = r.isBot ? '#fb923c' : '#22d3ee';
      mg.beginPath(); mg.arc(MX(r.mesh.root.position.x), MY(r.mesh.root.position.z), 4.8, 0, Math.PI * 2); mg.fill();
      mg.strokeStyle = '#111'; mg.lineWidth = 1.2; mg.stroke();
    }
    // Traffic dots
    for (const t of traffic) {
      mg.fillStyle = t.kind === 'bike' ? '#38bdf8' : '#ef4444';
      mg.beginPath(); mg.arc(MX(t.m.position.x), MY(t.m.position.z), 2.8, 0, Math.PI * 2); mg.fill();
    }
    // Live Traffic Signal indicators (red / amber / green)
    for (const sg of signals) {
      mg.fillStyle = sg.state === 'red' ? '#ff3b30' : sg.state === 'yellow' ? '#ffc61a' : '#22f078';
      mg.beginPath(); mg.arc(MX(sg.p.x), MY(sg.p.z), 4.6, 0, Math.PI * 2); mg.fill();
      mg.strokeStyle = '#111'; mg.lineWidth = 1.4; mg.stroke();
    }
    // Active drop stop markers (red/amber pulsing if missed so driver knows to return!)
    if (raceMode === 'solo') {
      for (const p of passengers) {
        const st = STOPS[p.destIdx];
        mg.fillStyle = p.missed ? '#ff5b4a' : (p.destIdx === nextStopIdx ? '#2bc472' : '#ffc826');
        mg.beginPath(); mg.arc(MX(st.x), MY(st.z), (p.destIdx === nextStopIdx || p.missed) ? 6.5 : 4.2, 0, Math.PI * 2); mg.fill();
      }
      if (!passengers.length) {
        mg.fillStyle = '#2bc472';
        mg.beginPath(); mg.arc(MX(STOPS[0].x), MY(STOPS[0].z), 6.5, 0, Math.PI * 2); mg.fill();
      }
    } else {
      mg.fillStyle = '#ffffff';
      mg.beginPath(); mg.arc(MX(STOPS[0].x), MY(STOPS[0].z), 6.5, 0, Math.PI * 2); mg.fill();
    }
    mg.restore();
    mg.fillStyle = selectedVeh === 'bike' ? '#ff4757' : '#ffc826';
    mg.strokeStyle = '#111'; mg.lineWidth = 2.5;
    mg.beginPath(); mg.moveTo(108, 96); mg.lineTo(116, 118); mg.lineTo(108, 113); mg.lineTo(100, 118); mg.closePath(); mg.fill(); mg.stroke();
  }

  /* ---- Render Frame: TRUE Driver POV (default!), Chase Cam & High Arcade ---- */
  const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3(), curLook = new THREE.Vector3(0, 1.5, 0);
  let tick = 0, heroT = 0;

  function frame(dt) {
    const bike = selectedVeh === 'bike';
    const mdl = curModel();
    const lean = steerSm * Math.min(1, Math.abs(v) / (bike ? 9 : 11));
    mdl.root.position.set(x, bike ? 0 : Math.abs(Math.sin(dist * 1.7)) * 0.032, z);
    mdl.root.rotation.set(0, h, 0, 'YXZ');
    mdl.pivot.rotation.z = bike ? -lean * 0.42 : lean * 0.065;
    if (bike) {
      const wt = (boostT > 0 && v > 8) ? -0.22 : (keys.g && v > 2 ? -0.04 : 0);
      mdl.wheeliePivot.rotation.x += (wt - mdl.wheeliePivot.rotation.x) * Math.min(1, dt * 8);
    }
    mdl.wheels.forEach(w => w.rotation.x = dist / mdl.wheelR);

    const st = STOPS[nextStopIdx];
    navArrow.visible = playing && camMode !== 0 && argueT <= 0;
    navArrow.position.set(x, bike ? 2.7 : 3.7, z);
    navArrow.rotation.set(0.24, Math.atan2(st.ringX - x, st.ringZ - z), 0, 'YXZ');
    ring.scale.setScalar(1 + Math.sin(performance.now() / 240) * 0.05);
    paans.forEach(p => { p.rotation.y += dt * 2.1; p.position.y = 1.35 + Math.sin(performance.now() / 320) * 0.14; });

    // Hide player head/torso slightly in Driver POV so camera sees cleanly out the windshield!
    if (bike) {
      mdl.rider.root.visible = (camMode !== 0 || !playing || argueT > 0);
    } else {
      mdl.driver.root.visible = (camMode !== 0 || !playing) && argueT <= 0;
    }

    const fx = Math.sin(h), fz = Math.cos(h);
    if (!playing && !dbgTop) {
      heroT += dt * 0.32;
      const orbA = h + Math.PI + Math.sin(heroT) * 0.65;
      const rad = bike ? 5.6 : 7.8;
      wantPos.set(x + Math.sin(orbA) * rad, bike ? 2.2 : 2.8, z + Math.cos(orbA) * rad);
      cam.position.lerp(wantPos, 1 - Math.pow(0.05, dt));
      curLook.set(x + fx * 3, 1.45, z + fz * 3);
      cam.lookAt(curLook);
    } else if (dbgTop) {
      wantPos.set(x, 125, z + 55); cam.position.lerp(wantPos, 1 - Math.pow(0.03, dt));
      cam.lookAt(x, 0, z);
    } else if (argueT > 0) {
      // Dramatic clear front-quarter shot showing BOTH articulated autowalas unobstructed (never behind the player auto!)
      const q = roadQuery(x, z);
      const midX = (arguerA.root.position.x + arguerB.root.position.x) / 2;
      const midZ = (arguerA.root.position.z + arguerB.root.position.z) / 2;
      wantPos.set(midX + q.tx * 5.8 + q.lx * 4.2, 2.15, midZ + q.tz * 5.8 + q.lz * 4.2);
      cam.position.lerp(wantPos, 1 - Math.pow(0.015, dt));
      curLook.set(midX, 1.35, midZ);
      cam.lookAt(curLook);
    } else if (camMode === 0) {
      // TRUE DRIVER'S POV (angled slightly down so handlebars + glowing speedometer + windshield ALL show!)
      const eyeFwd = bike ? -0.18 : 0.28;
      const eyeY = bike ? 1.72 : 1.82;
      const sway = steerSm * 0.08;
      const bounce = bike ? 0 : Math.abs(Math.sin(dist * 1.7)) * 0.024;
      cam.position.set(x + fx * eyeFwd + fz * sway, eyeY + bounce, z + fz * eyeFwd - fx * sway);
      wantLook.set(x + fx * 18 + fz * steerSm * 1.8, eyeY - 1.55, z + fz * 18 - fx * steerSm * 1.8);
      cam.lookAt(wantLook);
    } else if (camMode === 1) {
      // GTA-style Chase Cam (Auto straight rear showing rhyme + 6 passengers; Bike slight 3/4 so ALL 3 riders show!)
      const back = (bike ? 5.6 : 7.8) + (boostT > 0 ? 0.9 : 0);
      const hy = bike ? 2.3 : 3.05;
      const sideOff = bike ? 1.45 : 0; // 3/4 rear angle on Bike reveals rider + 2 pillion friends!
      wantPos.set(x - fx * back + fz * sideOff, hy, z - fz * back - fx * sideOff);
      const cq = roadQuery(wantPos.x, wantPos.z);
      if (cq.edgeDist > ROAD.CLEAR_DIST - 1.0) {
        const shrink = Math.max(0.45, 1 - (cq.edgeDist - (ROAD.CLEAR_DIST - 1.0)) / back);
        wantPos.x = x - fx * back * shrink; wantPos.z = z - fz * back * shrink; wantPos.y += (1 - shrink) * 2.0;
      }
      cam.position.lerp(wantPos, 1 - Math.pow(0.0008, dt));
      curLook.lerp(new THREE.Vector3(x + fx * 10, 1.45, z + fz * 10), 1 - Math.pow(0.003, dt));
      cam.lookAt(curLook);
    } else {
      // High Arcade Cam
      wantPos.set(x - fx * 12.2, 7.6, z - fz * 12.2);
      cam.position.lerp(wantPos, 1 - Math.pow(0.0008, dt));
      curLook.lerp(new THREE.Vector3(x + fx * 11, 1.0, z + fz * 11), 1 - Math.pow(0.003, dt));
      cam.lookAt(curLook);
    }

    const fovT = (camMode === 0 ? 68 : 60) + Math.max(0, v) * (boostT > 0 ? 0.45 : 0.25);
    if (Math.abs(cam.fov - fovT) > 0.1) { cam.fov += (fovT - cam.fov) * 0.1; cam.updateProjectionMatrix(); }

    $('speedLines').classList.toggle('active', playing && (boostT > 0 || v > (bike ? 23 : 19)));
    sun.position.set(x + 42, 46, z - 44); sun.target.position.set(x, 0, z); sky.position.copy(cam.position);
    if (engG && !muted && playing && !paused && argueT <= 0) {
      eng.frequency.value = bike ? (66 + Math.abs(v) * 6.8) : (42 + Math.abs(v) * 5.2);
      if (engLfo) engLfo.frequency.value = bike ? (10 + Math.abs(v) * 0.7) : (8.5 + Math.abs(v) * 0.65);
      // Audible even at lowest idle speed above lowered songs!
      engG.gain.value = bike ? (0.044 + Math.min(0.032, Math.abs(v) * 0.0014)) : (0.050 + Math.min(0.034, Math.abs(v) * 0.0016));
    } else if (engG) engG.gain.value = 0;

    if (!(tick++ % 5) && playing) {
      $('spd').textContent = Math.round(Math.abs(v) * 3.6) + ' km/h';
      if (!bike) $('cash').textContent = '₹' + cash;
      $('boostFill').style.width = Math.round(boostEnergy) + '%';
      drawRadar();
    }
    R.render(S, cam);
  }

  function resize() { R.setSize(window.innerWidth, window.innerHeight, false); cam.aspect = window.innerWidth / window.innerHeight; cam.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  renderSongList();

  window.__lucknowRide = {
    audit: runAudit,
    setCam: m => { camMode = m % 3; $('camTag').textContent = CAM_MODES[camMode]; },
    setTimeMode,
    openGarage: () => { garageUnlocked = true; openGarage(); },
    triggerArgue: () => startAutoArgument(null),
    playHorn: playBollywoodHorn,
    setVehicle: k => { selectedVeh = k === 'bike' ? 'bike' : 'auto'; applyVehicleVisuals(); },
    start: begin,
    stats: () => ({
      loopLenM: Math.round(totalLen), pax: passengers.length, veh: selectedVeh,
      cam: CAM_MODES[camMode], timeMode, plate: formatPlate(customAuto.plate),
      garageUnlocked, signals: signals.map(s => ({ id: s.id, state: s.state })),
      drawCalls: R.info.render.calls, songs: TRACKS.length, activeSong: TRACKS[songIdx].name
    })
  };

  let last = performance.now(), slow = 0, frames = 0, tier = 0;
  (function loop(now) {
    const raw = ((now || last) - last) / 1000;
    const dt = Math.min(0.05, Math.max(0, raw));
    last = now || last;
    if (!paused) { step(dt); frame(dt); }
    if (playing && !paused && raw < 0.5) {
      frames++; if (raw > 1 / 28) slow++;
      if (frames >= 120) {
        if (slow > 60 && tier < 2) { tier++; if (tier === 1) { R.setPixelRatio(1); resize(); } else sun.castShadow = false; }
        frames = slow = 0;
      }
    }
    requestAnimationFrame(loop);
  })();
})();
