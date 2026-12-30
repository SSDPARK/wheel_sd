// Reads data/wheel.json and builds the three.js scene graph.
import * as THREE from 'three';
import { makeMaterial, lineMaterial } from './shading.js';

// zlib data to an ArrayBuffer; legacy.js brings its own unpacker for browsers without one
export const inflate = async b => globalThis.wheelInflate ? globalThis.wheelInflate(b).buffer : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();

export async function unpack(bytes) {
  const buf = await inflate(bytes), n = new Uint32Array(buf, 0, 1)[0];
  const js = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base = 4 + n;
  js.get = i => {                                   // byte planes -> values -> undo differences
    const a = js.arrays[i], N = a.n * a.c, u = new Uint8Array(buf, base + a.o, N * a.b), v = new Uint32Array(N);
    for (let c = 0; c < a.c; c++) for (let b = 0; b < a.b; b++) {
      const o = (c * a.b + b) * a.n, sh = 8 * b;
      for (let k = 0; k < a.n; k++) v[k * a.c + c] |= u[o + k] << sh;
    }
    if (a.t === 'f32') return new Float32Array(v.buffer);
    const out = a.t === 'u32' ? v : a.t === 'u16' ? new Uint16Array(N) : a.t === 'i16' ? new Int16Array(N) : new Uint8Array(N);
    for (let c = 0; c < a.c; c++) { let p = 0; for (let k = c; k < N; k += a.c) { const z = v[k]; p = (p + ((z >>> 1) ^ -(z & 1))) | 0; out[k] = p; } }
    return out;
  };
  return js;
}

export async function unpackLight(bytes) {             // data/lod.json: fewer triangles, same points
  const buf = await inflate(bytes), n = new Uint32Array(buf, 0, 1)[0], len = new Uint32Array(buf, 4, n), total = len.reduce((a, b) => a + b, 0), u = new Uint8Array(buf, 4 + n * 4); let k = 0;
  return [...len].map(l => { const out = new Uint32Array(l); let p = 0; for (let i = 0; i < l; i++, k++) { const z = u[k] | u[k + total] << 8 | u[k + 2 * total] << 16; p += (z >>> 1) ^ -(z & 1); out[i] = p; } return out; });
}

function decodeMesh(js, m) {
  const q = js.get(m.pos), o = js.get(m.nor), n = m.n, P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) P[i * 3 + k] = m.lo[k] + q[i * 3 + k] / 65535 * m.size[k];
    let x = o[i * 2] / 1023, y = o[i * 2 + 1] / 1023; const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const a = x; x = (1 - Math.abs(y)) * (a >= 0 ? 1 : -1); y = (1 - Math.abs(a)) * (y >= 0 ? 1 : -1); }
    const l = Math.hypot(x, y, z); N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
  }
  const g = { n, P, N, ao: js.get(m.ao), idx: js.get(m.idx), groups: m.groups };
  for (const k of ['uv', 'groove', 'lines', 'faint']) if (m[k] !== undefined) g[k] = js.get(m[k]);
  return g;
}

const mat4 = a => new THREE.Matrix4().set(...a);

export function build(js, scene, spreads) {
  const nodes = js.nodes.map(n => {
    const o = new THREE.Object3D(); o.name = n.name; o.matrixAutoUpdate = false;
    if (n.mat) o.matrix.copy(mat4(n.mat)); else { o.userData = { pre: mat4(n.pre), loc: [...n.loc], rot: [...n.rot], scale: n.scale }; }
    return o;
  });
  js.nodes.forEach((n, i) => (n.parent < 0 ? scene : nodes[n.parent]).add(nodes[i]));
  const anim = nodes.filter(o => o.userData.pre), E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), M = new THREE.Matrix4();
  const pose = () => { for (const o of anim) { const u = o.userData; o.matrix.multiplyMatrices(u.pre, M.compose(V.fromArray(u.loc), Q.setFromEuler(E.set(u.rot[0], u.rot[1], u.rot[2], 'ZYX')), S.fromArray(u.scale))); } scene.updateMatrixWorld(true); };
  pose();
  const tracks = js.tracks.map(t => ({ o: nodes[t.node].userData[t.path], name: nodes[t.node].name, axis: t.axis, from: t.from, d: js.get(t.data) }));
  const geos = {}, meshOf = k => geos[k] ??= decodeMesh(js, js.meshes[k]);

  // Parts that move together are merged per material; repeated bolts, nuts and bobbins are instanced.
  const moving = i => { while (i >= 0 && !js.nodes[i].pre) i = js.nodes[i].parent; return i; };
  const bodies = new Map(), sets = new Map();
  js.nodes.forEach((n, i) => {
    if (!n.mesh) return;
    if (js.units[n.unit].count > 1) { const k = n.unit + '|' + n.mesh; (sets.get(k) ?? sets.set(k, []).get(k)).push(i); }
    else { const b = moving(i), k = n.unit + '|' + b; (bodies.get(k) ?? bodies.set(k, { b, unit: n.unit, list: [] }).get(k)).list.push(i); }
  });
  const units = {}, inst = [], lineObjs = [], solids = [];
  const strong = lineMaterial(.42), faint = lineMaterial(.13), axisD = new THREE.Vector3(...js.axis), axisO = new THREE.Vector3(...js.origin);
  const unitU = u => units[u] ??= { u: { uAsm: { value: 1 }, uLit: { value: 1 } }, objs: [], ...js.units[u], key: u };
  const geometry = (P, N, ao, gr, uv, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('aAO', new THREE.BufferAttribute(ao, 2, true)); g.setAttribute('aGroove', new THREE.BufferAttribute(gr, 1, true)); g.setAttribute('aUV', new THREE.BufferAttribute(uv, 2, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  };
  const zero = (g, k, w, T) => g[k] ?? new T(g.n * w);
  const addLines = (g, parent, unit) => [['lines', strong], ['faint', faint]].forEach(([k, m]) => {
    if (!g[k]) return;
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', g.attr); lg.setIndex(new THREE.BufferAttribute(g[k], 1));
    const l = new THREE.LineSegments(lg, m); l.frustumCulled = false; l.visible = false; l.raycast = () => {}; parent.add(l); lineObjs.push(l);
  });
  const uniforms = (unit, o, d, rot) => ({ ...unit.u, uAxO: { value: o }, uAxD: { value: d }, uBodyRot: { value: rot } });

  for (const { b, unit: un, list } of bodies.values()) {
    const unit = unitU(un), host = b >= 0 ? nodes[b] : scene, single = list.length === 1, frame = single ? nodes[list[0]] : host;
    const inv = frame.matrixWorld.clone().invert(), axO = axisO.clone().applyMatrix4(inv), axD = axisD.clone().transformDirection(inv);
    const byMat = new Map(); let linesP = [], linesI = [], lineBase = 0;
    for (const i of list) {
      const g = meshOf(js.nodes[i].mesh), rel = inv.clone().multiply(nodes[i].matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(rel), flip = rel.determinant() < 0;
      const P = single ? g.P : new Float32Array(g.P.length), N = single ? g.N : new Float32Array(g.N.length), v = new THREE.Vector3();
      if (!single) for (let k = 0; k < g.n; k++) { v.fromArray(g.P, k * 3).applyMatrix4(rel).toArray(P, k * 3); v.fromArray(g.N, k * 3).applyMatrix3(nm).normalize().toArray(N, k * 3); }
      for (const [mn, a, c] of g.groups) (byMat.get(mn) ?? byMat.set(mn, []).get(mn)).push({ g, P, N, a, c, flip });
      if (g.lines) { if (single) { g.attr = new THREE.BufferAttribute(P, 3); addLines(g, frame, unit); } else { linesP.push(P); linesI.push([g.lines, lineBase]); lineBase += g.n; } }
    }
    if (linesP.length) {
      const P = new Float32Array(lineBase * 3), I = new Uint32Array(linesI.reduce((s, [l]) => s + l.length, 0)); let o = 0, q = 0;
      for (const p of linesP) { P.set(p, o); o += p.length; }
      for (const [l, base] of linesI) for (let k = 0; k < l.length; k++) I[q++] = l[k] + base;
      addLines({ lines: I, attr: new THREE.BufferAttribute(P, 3) }, frame, unit);
    }
    for (const [mn, parts] of byMat) {
      let nv = 0, ni = 0; const maps = parts.map(p => { const map = new Int32Array(p.g.n).fill(-1); let c = 0; for (let k = p.a; k < p.a + p.c; k++) if (map[p.g.idx[k]] < 0) map[p.g.idx[k]] = nv + c++; nv += c; ni += p.c; return map; });
      const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), ao = new Uint8Array(nv * 2), gr = new Uint8Array(nv), uv = new Uint16Array(nv * 2), I = new Uint32Array(ni); let q = 0;
      parts.forEach((p, j) => {
        const map = maps[j], gv = zero(p.g, 'groove', 1, Uint8Array), uvv = zero(p.g, 'uv', 2, Uint16Array);
        for (let k = 0; k < p.g.n; k++) { const t = map[k]; if (t < 0) continue; for (let c = 0; c < 3; c++) { P[t * 3 + c] = p.P[k * 3 + c]; N[t * 3 + c] = p.N[k * 3 + c]; } for (let c = 0; c < 2; c++) { ao[t * 2 + c] = p.g.ao[k * 2 + c]; uv[t * 2 + c] = uvv[k * 2 + c]; } gr[t] = gv[k]; }
        for (let k = 0; k < p.c; k += 3) { const a = map[p.g.idx[p.a + k]], b2 = map[p.g.idx[p.a + k + 1]], c = map[p.g.idx[p.a + k + 2]]; I[q++] = a; I[q++] = p.flip ? c : b2; I[q++] = p.flip ? b2 : c; }
      });
      const rot = new THREE.Matrix3(), mesh = new THREE.Mesh(geometry(P, N, ao, gr, uv, I), makeMaterial(mn, uniforms(unit, axO, axD, rot), spreads));
      mesh.userData = { unit: un, rot }; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = !/Letter|Velvet|Logo|Print/.test(mn);
      frame.add(mesh); unit.objs.push(mesh); solids.push(mesh);
    }
  }
  for (const [k, list] of sets) {
    const [un, mk] = k.split('|'), unit = unitU(un), g = meshOf(mk);
    g.attr = new THREE.BufferAttribute(g.P, 3); list.forEach(i => addLines(g, nodes[i], unit));
    for (const [mn, a, c] of g.groups) {
      const geo = geometry(g.P, g.N, g.ao, zero(g, 'groove', 1, Uint8Array), zero(g, 'uv', 2, Uint16Array), g.idx.slice(a, a + c));
      const mesh = new THREE.InstancedMesh(geo, makeMaterial(mn, uniforms(unit, new THREE.Vector3(), new THREE.Vector3(0, 0, 1), new THREE.Matrix3()), spreads), list.length);
      mesh.userData = { unit: un }; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.raycast = function (r, h) { this.boundingSphere = null; this.boundingBox = null; THREE.InstancedMesh.prototype.raycast.call(this, r, h); };
      scene.add(mesh); inst.push({ mesh, list: list.map(i => nodes[i]) }); unit.objs.push(mesh); solids.push(mesh);
    }
  }
  // The lighter triangle lists: always used for shadows, and for the picture itself while a slow computer is moving.
  const useLight = lists => solids.forEach((m, i) => {
    const g = m.geometry, own = g.index, light = new THREE.BufferAttribute(lists[i], 1); let kept = own;
    m.userData.light = on => { g.index = on ? light : own; }; m.onBeforeShadow = () => { kept = g.index; g.index = light; }; m.onAfterShadow = () => { g.index = kept; };
  });
  const update = () => {
    pose();
    for (const { mesh, list } of inst) { list.forEach((o, i) => mesh.setMatrixAt(i, o.matrixWorld)); mesh.instanceMatrix.needsUpdate = true; }
    for (const m of solids) if (m.userData.rot) m.userData.rot.setFromMatrix4(m.matrixWorld);
  };
  // Where a label points: the centre of the unit, in the space of its first node.
  for (const u of Object.values(units)) {
    const list = js.nodes.map((n, i) => n.unit === u.key ? i : -1).filter(i => i >= 0), box = new THREE.Box3(), one = u.count > 1 ? [list[0]] : list;
    for (const i of one) { const m = js.meshes[js.nodes[i].mesh], b = new THREE.Box3(new THREE.Vector3(...m.lo), new THREE.Vector3(...m.lo).add(new THREE.Vector3(...m.size))); box.union(b.applyMatrix4(nodes[i].matrixWorld)); }
    const c = box.getCenter(new THREE.Vector3()), host = nodes[one[0]]; u.radius = box.getSize(new THREE.Vector3()).length() / 2;
    u.anchor = c.clone().applyMatrix4(host.matrixWorld.clone().invert()); u.host = host; u.half = (box.max.z - box.min.z) / 2; u.hosts = u.count > 1 ? list.map(i => nodes[i]) : [host];
  }
  return { nodes, tracks, units, solids, lineObjs, update, useLight, byName: Object.fromEntries(nodes.map(n => [n.name, n])) };
}
