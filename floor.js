// The floor: one soft pool of light under the wheel, a contact shadow and a faint, blurred reflection. The studio lights do not touch it.
import * as THREE from 'three';
import { shared } from './shading.js';

const VS = 'varying vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4( position.xy, 0., 1. ); }';
const SPAN = 1.25, SHADE = 320;                          // half width of the shadow picture in metres, its size in dots

export function makeFloor(renderer, scene, model, origin, axis, tall) {
  const px = tall, half = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: false, ...o });
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  quad.frustumCulled = false; const flat = new THREE.Scene(), flatCam = new THREE.Camera(); flat.add(quad);
  const draw = (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(flat, flatCam); };
  const post = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 u; ' + fragmentShader, uniforms, depthTest: false, depthWrite: false });

  // contact shadow: the parts seen from below, near ones dark and sharp, high ones faint and wide
  const below = new THREE.OrthographicCamera(-SPAN, SPAN, SPAN, -SPAN, .01, 1.2); below.up.set(0, 1, 0);
  const near = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  near.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wp = vec4( position, 1. );
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      vH = ( modelMatrix * wp ).z;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <opaque_fragment>', 'gl_FragColor = vec4( exp( - max( vH, 0. ) / .035 ), exp( - max( vH, 0. ) / .32 ), 0., 1. );').replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
  };
  const sa = half(SHADE, SHADE), sb = half(SHADE, SHADE, { depthBuffer: false });
  const soften = post(`uniform sampler2D t; uniform vec2 d; void main(){ vec2 s = vec2( 0. ); float w = 0.;
    for ( int i = -10; i <= 10; i ++ ) { float x = float( i ) / 10., g = exp( - 3. * x * x ); w += g; s += g * vec2( texture2D( t, u + d * x * .016 ).r, texture2D( t, u + d * x * .095 ).g ); } gl_FragColor = vec4( s / w, 0., 1. ); }`, { t: { value: null }, d: { value: new THREE.Vector2() } });

  // reflection: the lighter model seen from under the floor, faded with height, then blurred more the higher the part is
  const cam = new THREE.PerspectiveCamera(); cam.matrixAutoUpdate = cam.matrixWorldAutoUpdate = false;
  const flip = new THREE.Matrix4().makeScale(1, 1, -1), turn = new THREE.Matrix4().makeScale(-1, 1, 1);
  const ra = half(4, 4, { depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }), rb = half(4, 4, { depthBuffer: false });
  const blur = post(`uniform sampler2D t, z; uniform mat4 inv; uniform vec2 dot_; 
    vec4 at( vec2 p ){ float q = texture2D( z, p ).r; if ( q >= 1. ) return vec4( 0. ); vec4 w = inv * vec4( vec3( p, q ) * 2. - 1., 1. ); float h = max( w.z / w.w, 0. );
      return vec4( min( texture2D( t, p ).rgb, vec3( 1.5 ) ) * exp( - h / .13 ), h + .001 ); }
    void main(){ float h = 0., n = 0.;
      for ( int i = 0; i < 9; i ++ ) { vec4 c = at( u + vec2( float( i % 3 ) - 1., float( i / 3 ) - 1. ) * dot_ * .045 ); if ( c.a > 0. ) { h += c.a; n ++; } }
      if ( n < .5 ) { gl_FragColor = vec4( 0. ); return; }
      float r = .012 + min( h / n, .3 ) * .22; vec3 s = vec3( 0. ); float w = 0.;
      for ( int i = 0; i < 40; i ++ ) { float k = sqrt( ( float( i ) + .5 ) / 40. ), a = float( i ) * 2.39996, g = exp( - 2.2 * k * k ); s += g * at( u + vec2( cos( a ), sin( a ) * 1.7 ) * k * r * dot_ ).rgb; w += g; }
      gl_FragColor = vec4( s / w, 1. ); }`, { t: { value: ra.texture }, z: { value: ra.depthTexture }, inv: { value: new THREE.Matrix4() }, dot_: { value: new THREE.Vector2() } });

  const rc = half(4, 4, { depthBuffer: false }), calmer = post(`uniform sampler2D t; uniform vec2 d; uniform float k; void main(){ vec3 s = vec3( 0. ); float w = 0.;
    for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) { vec2 o = vec2( x, y ); float g = exp( - dot( o, o ) * .3 ); w += g; s += g * texture2D( t, u + o * d ).rgb; } gl_FragColor = vec4( s / w * k, 1. ); }`, { t: { value: rb.texture }, d: { value: new THREE.Vector2() }, k: { value: 1 } });   // no trace of the sample pattern

  const u = { uSoft: shared.uSoft, shade: { value: sa.texture }, mirror: { value: rc.texture }, size: { value: new THREE.Vector2(1, 1) }, mid: { value: new THREE.Vector2() }, a: { value: new THREE.Vector2(origin.x, origin.y) }, b: { value: new THREE.Vector2(origin.x, origin.y) }, eye: { value: new THREE.Vector3() } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShaderMaterial({ uniforms: u,
    vertexShader: 'varying vec3 w; void main(){ w = ( modelMatrix * vec4( position, 1. ) ).xyz; gl_Position = projectionMatrix * viewMatrix * vec4( w, 1. ); }',
    fragmentShader: `varying vec3 w; uniform sampler2D shade, mirror; uniform vec2 size, mid, a, b; uniform vec3 eye; uniform float uSoft;
      void main(){ vec2 ab = b - a; float k = clamp( dot( w.xy - a, ab ) / max( dot( ab, ab ), 1e-6 ), 0., 1. ), d = length( w.xy - a - ab * k );
        float pool = exp( - d * d / .62 ) * smoothstep( 2.4, .9, d );
        vec2 q = ( w.xy - mid ) / ${(2 * SPAN).toFixed(2)} + .5, e = smoothstep( vec2( 0. ), vec2( .06 ), q ) * smoothstep( vec2( 1. ), vec2( .94 ), q ), s = texture2D( shade, vec2( 1. - q.x, q.y ) ).rg * e.x * e.y;
        float dark = ( 1. - min( s.r * 1.25, .97 ) ) * ( 1. - min( s.g * 1.05, .86 ) );
        float f = 1. - max( normalize( eye - w ).z, 0. ); f = .30 + .45 * f * f * f;
        vec2 p = gl_FragCoord.xy / size; vec3 m = texture2D( mirror, vec2( 1. - p.x, p.y ) ).rgb * 1.7; m /= 1. + 2.2 * max( m.r, max( m.g, m.b ) );   // dark rubber shows, bright metal stays calm
        vec3 c = vec3( 1., .99, .975 ) * .034 * pool * dark + m * f * smoothstep( 2.4, .9, d );
        if ( uSoft > .5 ) c /= 1. + max( c.r, max( c.g, c.b ) ); gl_FragColor = vec4( c, 1. ); }` }));
  scene.add(mesh);

  let shaded = null;
  const hidden = fn => { const shown = model.lineObjs.map(l => l.visible); mesh.visible = false; for (const m of model.solids) m.userData.light(true); fn(shown); model.lineObjs.forEach((l, i) => { l.visible = shown[i]; }); mesh.visible = true; };
  return {
    mesh,
    // before the main picture. F = where the parts are, wide = how far apart (0 to 1), wire = the wireframe look is on
    update(camera, F, wide, wire, lite) {
      hidden(shown => {
        const lean = shared.uLean.value, soft = shared.uSoft.value, pass = shared.uPass.value; shared.uLean.value = 1; shared.uSoft.value = 0; shared.uPass.value = 0;
        if (!wire) for (const l of model.lineObjs) l.visible = false;
        const h = Math.round(px), w = Math.max(1, Math.round(h * camera.aspect)); if (ra.width !== w || ra.height !== h) { ra.setSize(w, h); rb.setSize(w, h); rc.setSize(w, h); }
        cam.projectionMatrix.copy(camera.projectionMatrix); cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
        cam.matrixWorld.copy(flip).multiply(camera.matrixWorld).multiply(turn); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
        renderer.setRenderTarget(ra); renderer.render(scene, cam);
        blur.uniforms.inv.value.copy(cam.matrixWorld).multiply(cam.projectionMatrixInverse);
        const m = camera.projectionMatrix.elements, dist = Math.max(.3, camera.position.distanceTo(origin)); blur.uniforms.dot_.value.set(m[0] / dist / 2, m[5] / dist / 2);   // one metre at the wheel, as a share of the picture
        draw(blur, rb); calmer.uniforms.d.value.copy(blur.uniforms.dot_.value).multiplyScalar(.007); calmer.uniforms.k.value = wire ? .4 : 1; draw(calmer, rc);
        if (shaded !== F) {
          shaded = F; for (const l of model.lineObjs) l.visible = false;
          const c = origin.clone().addScaledVector(axis, .43 * wide); u.mid.value.set(c.x, c.y); u.b.value.set(origin.x + axis.x * .86 * wide, origin.y + axis.y * .86 * wide);
          below.position.set(c.x, c.y, -.02); below.lookAt(c.x, c.y, 1); below.updateMatrixWorld();
          scene.overrideMaterial = near; renderer.setRenderTarget(sa); renderer.render(scene, below); scene.overrideMaterial = null;
          soften.uniforms.t.value = sa.texture; soften.uniforms.d.value.set(1, 0); draw(soften, sb); soften.uniforms.t.value = sb.texture; soften.uniforms.d.value.set(0, 1); draw(soften, sa);
        }
        shared.uLean.value = lean; shared.uSoft.value = soft; shared.uPass.value = pass;
      });
      for (const m of model.solids) m.userData.light(lite); u.eye.value.copy(camera.position);
    },
    size(w, h) { u.size.value.set(w, h); },
  };
}
