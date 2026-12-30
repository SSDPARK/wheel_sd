import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { shared } from './shading.js';
import { makeFloor } from './floor.js';
import { inflate, unpack, unpackLight, build } from './model.js';

const $ = id => document.getElementById(id), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = x => (x = clamp(x)) * x * (3 - 2 * x), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(pointer: coarse)').matches || /Mobi|Android/i.test(navigator.userAgent);

const INFO = {
  PS4S_Tire_v01: ['Michelin Pilot Sport 4S, 255/35 ZR18', 'The dust, vent marks and paint lines on the rubber are texture, not modelled.'],
  ARC8_Wheel_v01: ['APEX ARC-8, 18 x 9 inch, ET30', 'Flow formed wheel in anthracite. The back of each spoke is thinned to clear the caliper.'],
  ARC8_CenterCap: ['APEX logo cap', 'Snaps into the center bore after the wheel bolts are in.'],
  ARC8_WheelBolt: ['Five bolts', 'They clamp the wheel, brake bell and hub together.'],
  AP330_Bell_v01: ['Custom bell for a 330 mm disc', 'Hard anodised aluminum. It carries the disc and bolts to the hub.'],
  AP330_Nut: ['Twelve nuts', 'They lock the bell bolts from the outside face of the bell.'],
  AP330_Bolt: ['Twelve bolts', 'Each one passes through a floating bobbin.'],
  CP2494_504MP: ['AP Racing CP2494-504MP', 'Twelve bobbins let the disc grow with heat without bending the bell.'],
  CP3580_v03: ['AP Racing CP3580, 330 mm', 'Ventilated, grooved disc. It glows faintly when the wheel brakes from speed.'],
  CP9200_Caliper_v01: ['AP Racing CP9200', 'Forged front caliper with four pistons.'],
  CP3215D50_Pads_v01: ['AP Racing CP3215D50', 'One pad on each side of the disc.'],
  E46M3_Hub_v02: ['BMW E46 M3 front hub with bearing', 'Everything that turns is mounted on it.'],
};
const ORDER = ['CP9200_Caliper_v01', 'CP3215D50_Pads_v01', 'CP3580_v03', 'AP330_Bell_v01', 'CP2494_504MP', 'AP330_Bolt', 'AP330_Nut', 'E46M3_Hub_v02', 'ARC8_Wheel_v01', 'ARC8_CenterCap', 'ARC8_WheelBolt', 'PS4S_Tire_v01'];

// ------------------------------------------------------------------ loading
const SIZES = { 'wheel.json': 4816, 'tire_dirt.webp': 745, 'tire_height.png': 238, 'tire_paint.png': 77, 'wear.webp': 684, 'tone.json': 116, 'lod.json': 423 };   // KB, for the progress bar
const total = Object.values(SIZES).reduce((a, b) => a + b) * 1000; let got = 0;
async function bytes(name) {
  const r = await fetch('data/' + name); if (!r.ok) throw new Error(name + ' ' + r.status);
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got += value.length; if ($('loadBar')) $('loadBar').style.width = clamp(got / total) * 100 + '%'; }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

async function packed(name) {                          // base64 rows, 120000 characters each
  const rows = JSON.parse(new TextDecoder().decode(await bytes(name))), parts = rows.map(r => { const t = atob(r), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; });
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

const canvas = $('view');
const stop = (cause, detail) => { window.wheelFallback(cause, detail); throw new Error('no live 3D: ' + cause); };
let renderer, halted = false;
{
  let why = ''; canvas.addEventListener('webglcontextcreationerror', e => { why = e.statusMessage; });
  const ask = o => canvas.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, ...o });
  const gl = ask({ powerPreference: 'high-performance' }) || ask({});   // some laptops refuse the first
  if (!gl) stop(document.createElement('canvas').getContext('webgl') ? 'driver' : 'gpu', why);
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) stop('driver', 'no float targets');
  renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
  renderer.debug.onShaderError = (g, program, a, b) => { const text = [g.getProgramInfoLog(program), g.getShaderInfoLog(a), g.getShaderInfoLog(b)].filter(Boolean).join(' ') || 'no reason given'; console.error(text); setTimeout(() => { if (!g.isContextLost()) { halted = true; window.wheelFallback('driver', text); } }, 1500); };   // a graphics reset looks like this too, and may recover
  let gone; canvas.addEventListener('webglcontextlost', () => { gone = setTimeout(() => { halted = true; window.wheelFallback('driver', 'graphics reset'); }, 5000); }); canvas.addEventListener('webglcontextrestored', () => clearTimeout(gone));
}

// Laptop and phone graphics start in the light mode at once; the measuring further down lifts it again if there is room.
const GPU = (() => { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); })();
const weak = /Intel(?!.*Arc)|Radeon(\(TM\))?( Vega)?( \d+M?)? Graphics|Radeon(\(TM\))? Vega \d+ |Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(GPU);

async function image(name, repeat = false, most = 16) {
  const b = await createImageBitmap(new Blob([await bytes(name)]), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new THREE.Texture(b); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = Math.min(phone || weak ? 4 : 16, most, renderer.capabilities.getMaxAnisotropy()); t.wrapS = THREE.RepeatWrapping; if (repeat) t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

start().catch(e => { console.error(e); if (!halted) { halted = true; window.wheelFallback(/^\S+ \d+$|fetch|network/i.test(e.message) ? 'load' : 'driver', e.message); } });

async function start() {
  const [bin, dirt, height, paint, wear, lut, light] = await Promise.all([packed('wheel.json'), image('tire_dirt.webp'), image('tire_height.png'), image('tire_paint.png'), image('wear.webp', true, 4), packed('tone.json').then(inflate).then(b => new Uint8Array(b)), packed('lod.json').then(unpackLight)]);
  $('loadText').textContent = 'Building the scene'; await new Promise(r => setTimeout(r, 30));
  Object.assign(shared.dirtMap, { value: dirt }); shared.heightMap.value = height; shared.paintMap.value = paint; shared.wearMap.value = wear;
  const js = await unpack(bin), FILM = js.get(js.film), ENERGY = js.get(js.energy), NL = js.lights.length;
  const at = (arr, w, f, k) => { const x = clamp(f - js.from, 0, js.to - js.from), i = Math.min(Math.floor(x), js.to - js.from - 1), t = x - i; return lerp(arr[i * w + k], arr[(i + 1) * w + k], t); };

  // ---------------------------------------------------------------- scene and the seven area lights of the Blender studio
  RectAreaLightUniformsLib.init();
  const scene = new THREE.Scene(); renderer.setClearColor(0, 1);
  const camera = new THREE.PerspectiveCamera(19, 1, .05, 40); camera.up.set(0, 0, 1);
  const spreads = js.lights.map(l => l.spread > 3 ? 0 : l.spread / 2);
  const model = build(js, scene, spreads), { units } = model; model.useLight(light);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const nShadow = Math.min(phone ? 3 : 7, NL);
  const names = js.lights.map(l => l.name), pri = ['EXP_Key', 'Rim_Back', 'EXP_Front', 'Key_Top', 'Side_Right', 'EXP_Rim', 'Side_Left'].map(n => names.indexOf(n));
  const spreadSorted = pri.map(i => spreads[i]); spreads.splice(0, spreads.length, ...spreadSorted);
  const lights = pri.map((i, slot) => {
    const l = js.lights[i], m = new THREE.Matrix4().set(...l.m), r = new THREE.RectAreaLight(0xffffff, 1, l.w, l.h);
    r.color.setRGB(...l.color); m.decompose(r.position, r.quaternion, new THREE.Vector3()); scene.add(r);
    const o = { r, i, area: l.w * l.h, x: new THREE.Vector3().setFromMatrixColumn(m, 0).normalize().multiplyScalar(l.w), y: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize().multiplyScalar(l.h), home: r.position.clone() };
    if (slot < nShadow) {
      const s = o.s = new THREE.SpotLight(0x000000, 0, 0, .6, 0, 0); s.position.copy(r.position); s.target.position.set(-.15, -.25, .28); s.castShadow = true;
      s.shadow.mapSize.setScalar(phone || weak ? 1024 : 2048); s.shadow.camera.near = .25; s.shadow.camera.far = 7; s.shadow.bias = -.0004; s.shadow.normalBias = .0016; s.shadow.radius = phone ? 3 : weak ? 2 : 4; s.shadow.autoUpdate = false; s.shadow.needsUpdate = true;
      scene.add(s, s.target);
    }
    return o;
  });
  const ground = makeFloor(renderer, scene, model, new THREE.Vector3(...js.origin), new THREE.Vector3(...js.axis), phone || weak ? 280 : 440);

  // ---------------------------------------------------------------- picture: many jittered passes are averaged, then Blender's AgX look is applied
  const rgba = new Uint8Array(48 ** 3 * 4); for (let i = 0; i < 48 ** 3; i++) { rgba.set(lut.subarray(i * 3, i * 3 + 3), i * 4); rgba[i * 4 + 3] = 255; }
  const lutTex = new THREE.Data3DTexture(rgba, 48, 48, 48); lutTex.minFilter = lutTex.magFilter = THREE.LinearFilter; lutTex.needsUpdate = true;
  const most = (g => Math.max(0, ...(g.getInternalformatParameter(g.RENDERBUFFER, g.RGBA16F, g.SAMPLES) || [])))(renderer.getContext());   // some older graphics smooth fewer edges, or none, at this colour depth
  const target = scene3d => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: scene3d ? Math.min(4, most) : 0, depthBuffer: scene3d });
  const full = { s: target(true), a: target(false) }, low = { s: target(true), a: target(false) }; let rt = full;   // low is only for movement on slow computers; a still picture always uses full
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  quad.frustumCulled = false; const quadScene = new THREE.Scene(), quadCam = new THREE.Camera(); quadScene.add(quad);
  const vs = 'varying vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4( position.xy, 0., 1. ); }';
  const addMat = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform float a, soft; void main(){ vec3 c = texture2D( t, u ).rgb; if ( soft > .5 ) c /= max( 1. - max( c.r, max( c.g, c.b ) ), .01 ); gl_FragColor = vec4( min( c, vec3( 60. ) ), a ); }', uniforms: { t: { value: null }, a: { value: 1 }, soft: shared.uSoft }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const outMat = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: `precision highp sampler3D; varying vec2 u; uniform sampler2D t; uniform sampler3D lut; uniform float up;
    float r(vec2 p){ return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
    vec3 look( vec3 c ){ c = clamp( ( log2( max( c, 0. ) + exp2( -12.5 ) ) + 12.5 ) / 17.5, 0., 1. ); return texture( lut, ( c * 47. + .5 ) / 48. ).rgb; }
    vec3 px( ivec2 p ){ return look( texelFetch( t, clamp( p, ivec2( 0 ), textureSize( t, 0 ) - 1 ), 0 ).rgb ); }
    vec3 enlarge(){ vec2 q = u * vec2( textureSize( t, 0 ) ) - .5, f = fract( q ); ivec2 i = ivec2( floor( q ) );   // Catmull-Rom on the finished colours: smooth edges, no stair steps
      vec4 X = vec4( f.x * ( -.5 + f.x * ( 1. - .5 * f.x ) ), 1. + f.x * f.x * ( -2.5 + 1.5 * f.x ), f.x * ( .5 + f.x * ( 2. - 1.5 * f.x ) ), f.x * f.x * ( -.5 + .5 * f.x ) );
      vec4 Y = vec4( f.y * ( -.5 + f.y * ( 1. - .5 * f.y ) ), 1. + f.y * f.y * ( -2.5 + 1.5 * f.y ), f.y * ( .5 + f.y * ( 2. - 1.5 * f.y ) ), f.y * f.y * ( -.5 + .5 * f.y ) );
      vec3 c = vec3( 0. ); for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) c += X[ x ] * Y[ y ] * px( i + ivec2( x - 1, y - 1 ) ); return clamp( c, 0., 1. ); }
    void main(){ gl_FragColor = vec4( ( up > .5 ? enlarge() : look( texture2D( t, u ).rgb ) ) + ( r( gl_FragCoord.xy ) + r( gl_FragCoord.xy + 7. ) - 1. ) / 255., 1. ); }`, uniforms: { t: { value: null }, up: { value: 0 }, lut: { value: lutTex } }, depthTest: false, depthWrite: false });
  const blit = (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(quadScene, quadCam); };
  let W = 1, H = 1, scale = 1, pr = 1;                   // scale = resolution while moving, never below about one dot per CSS pixel
  const least = () => Math.min(1, .85 / pr), fit = (t, k) => { const w = Math.floor(W * pr * k), h = Math.floor(H * pr * k); t.s.setSize(w, h); t.a.setSize(w, h); };
  function resize() {
    pr = Math.min(devicePixelRatio || 1, phone ? 1.75 : 2); W = innerWidth; H = innerHeight; scale = Math.max(scale, least());
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false); fit(full, 1); if (scale < 1) fit(low, scale); touch();
  }
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  // ---------------------------------------------------------------- state
  const F_IN = 337, F_OUT = 553, st = { fe: F_IN, drive: 0, speed: 0, heat: 0, look: 'color', names: true, lines: false, sel: null };
  const fr = { x: 15, y: -15, z: -15 }; let count = 0, dirty = true; const touch = () => { dirty = true; };
  const jobs = new Map(), job = (k, secs, fn, end) => jobs.set(k, { t: 0, secs, fn, end });
  const amount = () => (st.fe - F_IN) / (F_OUT - F_IN);
  const BRK = new Set(['BRK_SPIN', 'BRK_SPIN_CAP', 'BRK_TURNTABLE']);
  const val = (t, f) => { const x = clamp(f - t.from, 0, t.d.length - 1), i = Math.min(Math.floor(x), t.d.length - 2); return lerp(t.d[i], t.d[i + 1], x - i); };
  const rest = new Map(model.tracks.filter(t => BRK.has(t.name)).map(t => [t, val(t, 1)]));
  const away = (name, d) => { const o = model.byName[name].userData; return clamp(Math.hypot(o.loc[0] - o.r0[0], o.loc[1] - o.r0[1], o.loc[2] - o.r0[2]) / d); };
  const WATCH = { tire: 'EXP_PS4S_Tire_v01_MOVE', wheel: 'EXP_ARC8_Wheel_v01_MOVE', bell: 'EXP_AP330_Bell_v01_MOVE', cal: 'EXP_CP9200_Caliper_v01_MOVE' };
  for (const n of Object.values(WATCH)) model.byName[n].userData.r0 = [...model.byName[n].userData.loc];

  const spread = F => clamp((F - F_IN) / 200) * (F < 760 ? 1 : 1 - clamp((F - 973) / 170));
  function pose(back) {                                 // back = seconds before now, for motion blur
    const F = st.fe;
    for (const t of model.tracks) {
      if (BRK.has(t.name)) t.o[t.axis] = rest.get(t) + (t.name === 'BRK_SPIN' ? (st.drive - st.speed * back) * 2 * Math.PI : 0);
      else t.o[t.axis] = val(t, F);
    }
    model.update();
    const a = { tire: away(WATCH.tire, .25), wheel: away(WATCH.wheel, .25), bell: away(WATCH.bell, .08), cal: away(WATCH.cal, .1) };
    for (const u of Object.values(units)) u.u.uAsm.value = 1 - (/PS4S/.test(u.key) ? Math.max(a.tire - a.wheel * .2, 0) : /ARC8/.test(u.key) ? a.wheel : /CP9200|CP3215/.test(u.key) ? a.cal : a.bell);
    shared.uFront.value.set(fr.x, fr.y, fr.z);
    const q = shared.uFront.value; shared.uSweep.value = [q.x, q.y, q.z].some(v => Math.abs(v) < 10) ? 1 : 0;
    const wire = q.y > -10 && q.z < 10, over = shared.uLines.value > 0; for (const l of model.lineObjs) l.visible = wire || over;
    shared.uHeat.value = st.heat;
    const wide = spread(F);
    for (const l of lights) if (l.s) { l.s.target.position.set(...js.origin).addScaledVector(axis, lerp(.02, .42, wide)); l.s.target.updateMatrixWorld(); }
    for (const l of lights) l.r.intensity = at(ENERGY, NL, F, l.i) / (Math.PI * l.area);
    return F;
  }
  let lift = 0, liftTo = 0;                             // the picture is moved up by this much to clear the buttons; the wheel stays the centre of every turn
  const VF16 = 2 * Math.atan(18 / 60 * 9 / 16);

  // ---------------------------------------------------------------- free camera
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: .07, enablePan: false, minDistance: .35, maxDistance: 9, maxPolarAngle: Math.PI / 2 - .012, rotateSpeed: .7, zoomSpeed: .8, autoRotateSpeed: -.55 });
  controls.addEventListener('change', touch);
  const axis = new THREE.Vector3(...js.axis), side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1)).normalize();
  const dir = (az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return axis.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, -Math.sin(a)).multiplyScalar(Math.cos(e)).add(new THREE.Vector3(0, 0, Math.sin(e))).normalize(); };
  function framing(apart) {                             // where the camera stands for the whole wheel, whole or apart
    const asp = W / H, tall = asp < 1, c = apart ? new THREE.Vector3(...js.origin).addScaledVector(axis, .43).addScaledVector(side, -.03) : new THREE.Vector3(...js.origin).addScaledVector(axis, .02);
    const d = apart ? dir(tall ? -36 : -62, tall ? 24 : 12) : dir(-29, 8), tv = Math.tan(VF16 / 2), th = tv * asp, r = .33;
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), d).normalize(), halfX = apart ? Math.abs(axis.dot(right)) * (tall ? .74 : .62) + r * .75 : r * 1.05, halfY = apart && tall ? .5 : r * 1.12;
    const low = ($('bar').offsetHeight || 60) + 30 + (tall && apart ? 56 : 0), high = 58, room = Math.max(.35, (H - low - high) / H);
    const dist = Math.max(halfX / th / (tall && !apart ? .97 : .92), halfY / tv / (room * .98)); liftTo = (low - high) / H + (apart && !tall ? .045 : 0);
    return { c, p: c.clone().addScaledVector(d, dist) };
  }
  let fly = null;
  function flyTo(to, secs = 1.6) {
    controls.autoRotate = false; const c0 = controls.target.clone(), s0 = new THREE.Spherical().setFromVector3(toY(camera.position.clone().sub(c0))), s1 = new THREE.Spherical().setFromVector3(toY(to.p.clone().sub(to.c)));
    let dth = s1.theta - s0.theta; dth -= Math.round(dth / 2 / Math.PI) * 2 * Math.PI; fly = { t: 0, secs, c0, c1: to.c, s0, s1, dth };
  }
  const toY = v => v.set(v.x, v.z, -v.y), toZ = v => v.set(v.x, -v.z, v.y);
  function flight(dt) {
    if (Math.abs(lift - liftTo) > 1e-4) { lift = Math.abs(lift - liftTo) < .002 ? liftTo : lerp(lift, liftTo, 1 - Math.exp(-dt * 5)); touch(); }
    if (!fly) return; fly.t = Math.min(1, fly.t + dt / (calm ? .01 : fly.secs)); const k = fly.t * fly.t * fly.t * (fly.t * (6 * fly.t - 15) + 10), { s0, s1 } = fly;
    const s = fly.free ? new THREE.Spherical().setFromVector3(toY(camera.position.clone().sub(controls.target))) : new THREE.Spherical(1, lerp(s0.phi, s1.phi, k), s0.theta + fly.dth * k);   // free = the person turns the wheel meanwhile: keep their angle, still arrive at the right distance
    s.radius = Math.exp(lerp(Math.log(s0.radius), Math.log(s1.radius), k)); controls.target.lerpVectors(fly.c0, fly.c1, k);
    camera.position.copy(controls.target).add(toZ(new THREE.Vector3().setFromSpherical(s))); camera.lookAt(controls.target); touch(); if (fly.t >= 1) fly = null;
  }

  // ---------------------------------------------------------------- sound: effects from the film, plus a wheel rush made on the fly
  const snd = { on: true, ctx: null, buf: null, node: null, gain: null, rush: null };
  function wake() {
    if (snd.ctx) { snd.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; snd.ctx = new C(); snd.gain = snd.ctx.createGain(); snd.gain.gain.value = snd.on ? 1 : 0; snd.gain.connect(snd.ctx.destination);
    snd.ready = (snd.file ??= bytes('sound.mp3')).then(b => snd.ctx.decodeAudioData(b.buffer)).then(b => { snd.buf = b; }).catch(() => {});
    const n = snd.ctx.sampleRate * 2, b = snd.ctx.createBuffer(1, n, snd.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = snd.ctx.createBufferSource(), f = snd.ctx.createBiquadFilter(), g = snd.ctx.createGain(); s.buffer = b; s.loop = true; f.type = 'lowpass'; f.frequency.value = 200; g.gain.value = 0; s.connect(f).connect(g).connect(snd.gain); s.start(); snd.rush = { f, g };
  }
  function hush() { if (snd.node) { const { s, g } = snd.node, t = snd.ctx.currentTime; g.gain.setTargetAtTime(0, t, .03); s.stop(t + .2); snd.node = null; } }
  function clip(from, len) {
    if (!snd.buf) { const t0 = performance.now(), me = snd.wish = {}; snd.ready?.then(() => { const late = (performance.now() - t0) / 1000; if (snd.buf && snd.wish === me && late < 1.5 && len - late > .5) clip(from + late, len - late); }); return; } snd.wish = null; hush(); const s = snd.ctx.createBufferSource(), g = snd.ctx.createGain(), t = snd.ctx.currentTime; s.buffer = snd.buf; s.connect(g).connect(snd.gain);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + .04); if (len) { g.gain.setValueAtTime(1, t + len - .25); g.gain.linearRampToValueAtTime(0, t + len); } s.start(t, Math.max(0, from), len || undefined); snd.node = { s, g };
  }

  function sceneFrame(t) { const x = clamp(t * 30, 0, FILM.length - 1), i = Math.min(Math.floor(x), FILM.length - 2); return lerp(FILM[i], FILM[i + 1], x - i); }   // the film's timing

  // ---------------------------------------------------------------- actions
  const apartNow = () => jobs.get('explode') ? jobs.get('explode').to : amount() > .5;
  function explode(on) {
    if (on && st.speed) brake(true); if (!on) select(null);
    const u0 = st.fe, from = on ? 13.2 : 33.267, len = on ? 6.07 : 3.8;
    const f = on ? x => sceneFrame(from + x * len) : x => F_OUT - (sceneFrame(from + x * len) - 973) / .78889;
    let x0 = 0; if (on ? u0 > F_IN + 1 : u0 < F_OUT - 1) { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; (on ? f(m) < u0 : f(m) > u0) ? a = m : b = m; } x0 = a; }
    if (snd.ctx) clip(from + x0 * len - .1, len * (1 - x0) + .7);
    const d0 = st.drive, home = Math.round(st.drive);
    job('explode', Math.max(.2, len * (1 - x0)), k => { st.fe = clamp(f(x0 + (1 - x0) * k), F_IN, F_OUT); if (!on) st.drive = lerp(d0, home, smooth(k)); }, () => { st.fe = on ? F_OUT : F_IN; if (!on) st.drive = 0; chips(); });
    jobs.get('explode').to = on; flyTo(framing(on), on ? 5 : 3.4); buttons();
  }
  const reach = d => { let a = 9, b = -9; for (const u of Object.values(units)) { const p = u.host.localToWorld(u.anchor.clone()), r = u.radius * 1.05, m = p.dot(d); a = Math.min(a, m - r); b = Math.max(b, m + r); } return [a - .15, b + .12]; };
  const DIRS = { x: new THREE.Vector3(.44735, -.66323, .6), y: new THREE.Vector3(.43837, .89879, 0), z: new THREE.Vector3(0, 0, 1) };
  function setLook(k, now) {
    const was = st.look; st.look = k; const s = calm || now ? .01 : 2.4, clay = k === 'clay', wire = k === 'wire';
    const sweep = (c, a, b, end) => { const [lo, hi] = reach(DIRS[c]), up = b > a; job('front' + c, s, x => { fr[c] = up ? lerp(lo, hi, x) : lerp(hi, lo, x); }, () => { fr[c] = b; end?.(); }); };
    if (now) { jobs.delete('frontx'); jobs.delete('fronty'); jobs.delete('frontz'); fr.x = clay ? -15 : 15; fr.y = wire ? 15 : -15; fr.z = -15; }
    else if (was !== k) {
      for (const c of 'xyz') if (jobs.has('front' + c)) { const j = jobs.get('front' + c); jobs.delete('front' + c); j.end(); }
      if (clay !== (was === 'clay')) sweep('x', clay ? 15 : -15, clay ? -15 : 15);
      if (wire) { fr.z = -15; sweep('y', -15, 15); } else if (was === 'wire') sweep('z', -15, 15, () => { fr.y = -15; fr.z = -15; });
    }
    for (const b of document.querySelectorAll('[data-look]')) b.setAttribute('aria-pressed', b.dataset.look === k); touch();
  }
  function drive() {
    if (st.speed > .3 && !jobs.has('brake')) return brake();
    if (amount() > .001 || jobs.has('explode')) { explode(false); const j = jobs.get('explode'), e = j.end; j.end = () => { e(); accel(); }; return; }
    accel();
  }
  function accel() { jobs.delete('brake'); jobs.delete('cool'); select(null); const v0 = st.speed; job('accel', 4.2, x => { st.speed = lerp(v0, 6, smooth(x)); }); buttons(); }
  function brake(quick) {
    jobs.delete('accel'); const v = st.speed, d0 = st.drive, aim = v * (quick ? .8 : 2.6) / 2.25, turns = Math.max(.02, Math.ceil(d0 + aim) - d0), secs = turns * 2.25 / v, hot = quick ? 0 : clamp(v / 6);
    if (snd.ctx && !quick && v > 3) clip(47.25, secs + .5);
    job('brake', secs, x => { st.drive = d0 + turns * (1 - (1 - x) ** 2.25); st.speed = v * (1 - x) ** 1.25; st.heat = Math.max(st.heat, hot * smooth(x)); },
      () => { st.speed = 0; st.drive = 0; const h = st.heat; if (h) job('cool', 3.8, x => { st.heat = h * (1 - smooth(x)); }, () => { st.heat = 0; }); buttons(); }); buttons();
  }
  function select(k) {
    if (st.sel === k && k) k = null; const had = st.sel; st.sel = k; $('part').hidden = !k;
    for (const b of document.querySelectorAll('[data-unit]')) b.classList.toggle('sel', b.dataset.unit === k);
    for (const u of Object.values(units)) { const a = u.u.uLit.value, b = !k || u.key === k || (k === 'AP330_Bolt' && /Washer_Head/.test(u.key)) || (k === 'AP330_Nut' && /Washer_Nut/.test(u.key)) ? 1 : .16; if (a !== b) job('lit' + u.key, .5, x => { u.u.uLit.value = lerp(a, b, smooth(x)); }); }
    if (k) {
      $('partName').textContent = label(units[k]); $('partSpec').textContent = INFO[k][0]; $('partText').textContent = INFO[k][1];
      if (amount() > .98) { const u = units[k], c = u.host.localToWorld(u.anchor.clone()); if (u.count > 1) c.copy(new THREE.Vector3(...js.origin)).addScaledVector(axis, c.sub(new THREE.Vector3(...js.origin)).dot(axis));
        const r = u.count > 1 ? .13 : Math.min(u.radius, .34), asp = W / H, d = camera.position.clone().sub(controls.target).normalize(); flyTo({ c, p: c.clone().addScaledVector(d, r * 1.25 / Math.tan(VF16 / 2) / Math.min(1, asp * .95)) }, 1.4); }
    } else if (had && amount() > .98 && !jobs.has('explode')) flyTo(framing(true), 1.4);
    touch();
  }
  const label = u => u.label + (u.count > 1 ? ` ×${u.count}` : '');
  function buttons() { $('explode').textContent = apartNow() ? 'Put together' : 'Take apart'; $('drive').textContent = st.speed > .3 && !jobs.has('brake') || jobs.has('accel') ? 'Brake' : 'Spin'; $('drive').disabled = jobs.has('brake'); }
  const small = () => W < 760, chips = () => { $('chips').hidden = !(small() && st.names && apartNow()); };
  const paint_ = (el, x) => el.style.setProperty('--p', x * 100 + '%');

  $('explode').onclick = () => { wake(); explode(!apartNow()); chips(); };
  $('amount').oninput = e => { wake(); jobs.delete('explode'); hush(); if (st.speed) brake(true); st.fe = lerp(F_IN, F_OUT, e.target.value / 1000); if (amount() < .5) select(null); touch(); buttons(); chips(); };
  $('amount').onchange = () => { if (!st.sel) flyTo(framing(amount() > .35), 1.4); };
  document.querySelectorAll('[data-look]').forEach(b => { b.onclick = () => { wake(); setLook(b.dataset.look); hint(b.dataset.look); }; });
  $('names').onclick = () => { st.names = !st.names; $('names').setAttribute('aria-pressed', st.names); chips(); touch(); };
  let tried = false;                                    // the border of Lines glows three times, until the button has been used once
  function hint(look) { const b = $('lines'); b.classList.remove('hint-clay', 'hint-color'); if (tried || look === 'wire') return; void b.offsetWidth; b.classList.add('hint-' + look); }
  $('lines').addEventListener('animationend', () => $('lines').classList.remove('hint-clay', 'hint-color'));
  $('lines').onclick = () => { tried = true; hint(); st.lines = !st.lines; $('lines').setAttribute('aria-pressed', st.lines); const a = shared.uLines.value, b = +st.lines; job('lines', calm ? .01 : .35, x => { shared.uLines.value = lerp(a, b, x); }); };
  $('drive').onclick = () => { wake(); controls.autoRotate = false; drive(); };
  $('sound').onclick = () => { wake(); snd.on = !snd.on; $('sound').setAttribute('aria-pressed', snd.on); snd.gain?.gain.setTargetAtTime(snd.on ? 1 : 0, snd.ctx.currentTime, .03); };
  $('partClose').onclick = () => select(null);
  addEventListener('keydown', e => { if (e.target.closest?.('input,button') && e.code === 'Space') return; if (e.code === 'Escape') select(null); if (e.code === 'Space') { e.preventDefault(); wake(); explode(!apartNow()); } if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) { info = info ? null : document.body.appendChild(Object.assign(document.createElement('pre'), { id: 'info' })); document.querySelectorAll('#info').forEach(x => x === info || x.remove()); tell(); } });

  const ray = new THREE.Raycaster(); let down = null;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, e.timeStamp]; controls.autoRotate = false; if (fly && e.isPrimary) fly.free = true; else fly = null; });
  canvas.addEventListener('wheel', () => { controls.autoRotate = false; fly = null; }, { passive: true });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || e.timeStamp - down[2] > 600) return;
    ray.setFromCamera(new THREE.Vector2(e.clientX / W * 2 - 1, 1 - e.clientY / H * 2), camera);
    const hit = ray.intersectObjects(model.solids, false)[0]; let k = hit?.object.userData.unit ?? null; if (/Washer_Head/.test(k)) k = 'AP330_Bolt'; if (/Washer_Nut/.test(k)) k = 'AP330_Nut'; if (k !== st.sel) select(k);
  });

  // ---------------------------------------------------------------- name labels: lanes above and below, never overlapping
  const NS = 'http://www.w3.org/2000/svg', tags = ORDER.map(k => {
    const b = document.createElement('button'); b.textContent = label(units[k]); b.dataset.unit = k; b.tabIndex = -1; b.onclick = () => select(k); $('labels').append(b);
    const l = document.createElementNS(NS, 'line'), c = document.createElementNS(NS, 'circle'); c.setAttribute('r', 2.2); c.setAttribute('fill', '#d8d7d4'); c.setAttribute('stroke', 'none'); $('leads').append(l, c);
    const chip = document.createElement('button'); chip.textContent = label(units[k]); chip.dataset.unit = k; chip.onclick = () => select(k); $('chips').append(chip);
    return { k, b, l, c, w: 0, lane: -1 };
  });
  const v = new THREE.Vector3();
  function drawLabels() {
    const show = st.names && amount() > .985 && !st.sel && !small(); $('labels').classList.toggle('show', show); if (!show) return;
    const lanes = [H * .105, H * .175, H * .815, H * .745].map((y, i) => i < 2 ? Math.max(y, 58 + i * 40) : Math.min(y, H - 118 - (i - 2) * 40 - (W <= 900 ? 100 : 0))), end = lanes.map(() => []);
    for (const t of tags) { const u = units[t.k]; t.w ||= t.b.offsetWidth; t.ends = [1, -1].map(s => { let best = null; for (const h of u.hosts) { h.localToWorld(v.copy(u.anchor)); v.z += s * u.half * (u.count > 1 ? .3 : .86); v.project(camera); const p = { x: (v.x * .5 + .5) * W, y: (.5 - v.y * .5) * H }; if (!best || s * (best.y - p.y) > .5) best = p; } return best; }); t.x = (t.ends[0].x + t.ends[1].x) / 2; }
    const free = (L, x, w) => end[L].every(([a, b]) => x + w / 2 + 8 < a || x - w / 2 - 8 > b);
    for (const t of [...tags].sort((a, b) => a.x - b.x)) {
      const order_ = t.lane >= 0 ? [t.lane, 0, 1, 2, 3] : [1, 2, 0, 3], x = clamp(t.x, t.w / 2 + 10, W - t.w / 2 - 10); let L = order_.find(q => free(q, x, t.w) && !(q === 1 && t.ends[0].y < lanes[1] + 26)), px = x;
      if (L === undefined) { L = t.lane >= 0 ? t.lane : 0; px = Math.max(...end[L].map(e => e[1])) + 10 + t.w / 2; }
      t.lane = L; end[L].push([px - t.w / 2, px + t.w / 2]); const y = lanes[L], tip = t.ends[L < 2 ? 0 : 1];
      t.b.style.transform = `translate(${(px - t.w / 2).toFixed(1)}px,${(y - 15).toFixed(1)}px)`;
      for (const [k, q] of [['x1', px], ['y1', L < 2 ? y + 15 : y - 15], ['x2', tip.x], ['y2', tip.y]]) t.l.setAttribute(k, q.toFixed(1)); t.c.setAttribute('cx', tip.x.toFixed(1)); t.c.setAttribute('cy', tip.y.toFixed(1));
    }
  }

  // ---------------------------------------------------------------- drawing
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }); let lite = false, first = true, info = null;
  let sub = 0, turnL = 0, K = phone || weak ? 1 : 3, limit = phone || weak ? 3 : 10, times = [], cool = 0, wait = 20;
  let lean = weak, idle = weak ? 0 : 1, settle = weak, still_ = 0, run = 0, trial = null, stuck = false, centred = false, posed = 0, owed = 0, stillFor = 0;   // lean = slow computer: shadows get simpler before the picture gets smaller
  function pass(i, blur, still) {
    sub++; const n = i + 1, stable = K <= 4 && (!still || !i);   // the same pattern in every picture: nothing flickers while moving
    shared.uPass.value = i % 64; shared.uSoft.value = stable ? 1 : 0; const j = halton(n, 2) - .5, k = halton(n, 3) - .5, w = rt.s.width, h = rt.s.height, simple = lean && !still; shared.uLean.value = simple ? 1 : 0;
    const F = pose(blur);
    camera.fov = VF16 * 180 / Math.PI; camera.aspect = W / H; camera.clearViewOffset(); camera.updateProjectionMatrix();
    const e = camera.projectionMatrix.elements; e[8] += 2 * j / w; e[9] += 2 * k / h - lift; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); camera.updateMatrixWorld(); ground.size(w, h);
    const casts = lights.filter(l => l.s), all = casts.length, now = F + st.drive * 1e3; if (now !== posed) { posed = now; owed = all; }
    const upd = stable ? (still || !centred ? all : Math.min(owed, simple ? 2 : 3)) : still ? 3 : Math.min(all, 2); centred = stable; owed = Math.max(0, owed - upd);
    if (!still && !stable && !i) turnL = 0;             // few passes: shadows from the light's centre; many passes: the same spread of positions each time
    for (let q = 0; q < upd; q++) { const m = still ? sub * 7 + q : turnL + 1, l = casts[turnL++ % all], z = stable ? 0 : still ? .96 : .96 * clamp((K - 4) / 5); l.s.position.copy(l.home).addScaledVector(l.x, (halton(m, 2) - .5) * z).addScaledVector(l.y, (halton(m, 3) - .5) * z); l.s.shadow.needsUpdate = true; }
    renderer.shadowMap.needsUpdate = upd > 0; renderer.setRenderTarget(rt.s);
    if (simple !== lite) { lite = simple; for (const m of model.solids) m.userData.light(lite); }
    if (!i) { const l = e[8]; e[8] = 0; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); const q = shared.uFront.value; ground.update(camera, F, spread(F), q.y > -10 && q.z < 10, lite); e[8] = l; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); renderer.setRenderTarget(rt.s); }
    if (first) {                                         // depth only, so that every dot is lit once instead of once per layer
      const shown = model.lineObjs[0].visible; if (shown) for (const l of model.lineObjs) l.visible = false;
      scene.overrideMaterial = depthOnly; renderer.render(scene, camera); scene.overrideMaterial = null; renderer.autoClear = false;
      if (shown) for (const l of model.lineObjs) l.visible = true;
    }
    renderer.render(scene, camera); renderer.autoClear = true;
    addMat.uniforms.t.value = rt.s.texture; addMat.uniforms.a.value = 1 / (i + 1 + (still && K <= 4 && i ? 3 : 0)); renderer.autoClear = false; blit(addMat, rt.a); renderer.autoClear = true; return F;
  }
  function render(dt, moving) {
    const n = moving ? K : phone || lean ? 1 : 2, shutter = .6 * Math.min(dt, 1 / 24); rt = moving && scale < 1 ? low : full; if (moving || (K <= 4 && !still_)) count = 0;   // a stopped picture starts from the moving one's look and refines from there
    for (let i = 0; i < n; i++) { pass(count, moving ? shutter * (1 - (i + .5) / n) : 0, !moving); count++; }
    outMat.uniforms.t.value = rt.a.texture; outMat.uniforms.up.value = rt === low ? 1 : 0; blit(outMat, null); drawLabels();
  }

  // ---------------------------------------------------------------- loop
  let last = performance.now(), upTo = phone ? 48 : 160;
  function step(now) {
    const raw = Math.max(0, (now - last) / 1000); last = now; if (halted) return; tick(Math.min(raw, .1), raw); requestAnimationFrame(step);
  }
  function tune(m) {                                     // m = seconds per picture while moving
    cool = Math.max(0, cool - 1); if (m > .024) {
      if (K > 1) { K = Math.max(1, Math.min(K - 1, Math.round(K * .018 / m))); limit = Math.min(limit, K + 1); cool = wait; if (K === 1 && m > .05) lean = true; }
      else if (!lean) { lean = true; cool = wait; }
      else if (trial && m > trial.m * .93) { scale = trial.scale; if (scale < 1) fit(low, scale); trial = null; stuck = true; }   // a smaller picture did not help, so take the sharper one back
      else if (m > .034 && scale > least() && !stuck) { trial = { m, scale }; scale = Math.max(least(), scale * clamp(Math.sqrt(.024 / m), .7, .9)); fit(low, scale); cool = wait; wait = Math.min(320, wait * 2); }
      else trial = null;
    } else {
      trial = null;
      if (m < .0185) {
        if (scale < 1) { if (!cool) { scale = scale > .87 ? 1 : scale / .87; if (scale < 1) fit(low, scale); cool = wait; } }
        else if (lean) { if (!cool) { lean = false; cool = wait; wait = Math.min(320, wait * 2); } }
        else if (K < limit) K++; else if (!cool && limit < 10) { limit++; cool = 20; }
      }
    }
    if (lean || (!phone && K < 3)) settle = true;        // no idle drift here: the picture stops and becomes sharp
  }
  let ms = 0;
  function tell(m) { if (m) ms = m; if (info) info.textContent = `${GPU}\nmoving: ${ms ? Math.round(1 / ms) + ' pictures a second' : 'drag the wheel to measure'}\nscreen ${canvas.width} x ${canvas.height}, while moving ${Math.round(scale * 100)}%${lean ? ', light mode' : `, ${K} passes`}`; }
  function tick(dt, raw = dt) {
    if (settle && idle) { idle = Math.max(0, idle - dt / .6); controls.autoRotateSpeed = -.55 * idle; if (!idle) controls.autoRotate = false; }
    let moving = dirty; dirty = false;
      if (jobs.size) moving = true;
      for (const [k, j] of [...jobs]) { j.t += dt / j.secs; j.fn(clamp(j.t)); if (j.t >= 1 && jobs.get(k) === j) { jobs.delete(k); j.end?.(); buttons(); } }
      if (st.speed && !jobs.has('brake')) { st.drive += st.speed * dt; moving = true; }
      if (idle && amount() > .98 && !calm && !jobs.has('explode')) { st.drive += .0156 * idle * dt; moving = true; }
      flight(dt); controls.enableDamping = !lean; controls.dampingFactor = 1 - Math.pow(.93, dt * 60); if (!fly || fly.free) controls.update(dt); if (dirty) { moving = true; dirty = false; }
      $('amount').value = amount() * 1000; paint_($('amount'), amount());
    if (snd.rush) { const s = st.speed / 6; snd.rush.g.gain.setTargetAtTime(s * .05, snd.ctx.currentTime, .05); snd.rush.f.frequency.setTargetAtTime(120 + 520 * s, snd.ctx.currentTime, .05); }
    if (moving) { render(dt, true); still_ = 0; run++; }
    else if (lean ? (still_ || (run = 0, stillFor += raw) > .08) && (count < 32 || stillFor < 6) && count < upTo : count < upTo) { render(dt, false); still_ = 1; stillFor += raw; run = 0; }
    if (moving) stillFor = 0;
    if (moving && raw > 0 && run > 2) {                  // the first pictures after a rest are not typical
      times.push(raw); const sum = times.reduce((a, b) => a + b);
      if (times.length >= 24 || (times.length >= 6 && sum > .7)) { times.sort((a, b) => a - b); const m = times[times.length >> 1]; times = []; tune(m); tell(m); }
    }
  }
  addEventListener('resize', () => { resize(); tags.forEach(t => { t.w = 0; t.lane = -1; }); chips(); if (!st.sel) flyTo(framing(apartNow()), .01); });
  document.addEventListener('visibilitychange', () => { times = []; run = 0; });
  $('bar').hidden = false; buttons(); resize(); { const f = framing(false); camera.position.copy(f.p); controls.target.copy(f.c); lift = liftTo; controls.update(); } controls.autoRotate = !calm && !weak;
  $('loadText').textContent = 'Preparing the materials';
  { camera.aspect = W / H; camera.updateProjectionMatrix(); pose(0); renderer.setRenderTarget(full.s); const t0 = performance.now(); await renderer.compileAsync(scene, camera).catch(() => {}); renderer.setRenderTarget(null); window.wheelPrepared = performance.now() - t0; }
  window.wheelStarted = true; if (halted) return;
  $('load').remove(); setTimeout(() => { if (st.look === 'color') hint('color'); }, 1200); snd.file = bytes('sound.mp3'); snd.file.catch(() => { snd.file = null; }); last = performance.now();
  
  window.wheel = { set first(v) { first = v; }, st, explode, setLook, select, drive, tick, controls, camera, units, renderer, setK: k => { K = limit = k; }, tune, get K() { return K; }, get q() { return { K, lean, scale: +scale.toFixed(3), rt: rt === low ? 'low' : 'full', size: [rt.s.width, rt.s.height], canvas: [canvas.width, canvas.height], idle, count, stuck, auto: controls.autoRotate }; }, get count() { return count; } };
  if (!window.__manual) requestAnimationFrame(step);
}
