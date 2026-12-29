// Materials: ports of the Blender shaders used in the film (dust, scratches, tyre rubber, clay, wireframe, hot disc).
import * as THREE from 'three';

export const shared = {
  uZero: { value: 0 },
  uFront: { value: new THREE.Vector3(5, 5, 5) },   // clay edge, wire-on edge, wire-off edge
  uSweep: { value: 1 },                            // 0 while no transition is visible (skips the noise)
  uHeat: { value: 0 },
  uAmb: { value: 1 },
  uLean: { value: 0 },                             // 1 while moving on a slow computer: fewer shadow samples
  uSoft: { value: 0 },                             // 1 = highlights are squeezed before edges are smoothed (and stretched back after), so bright edges have no steps
  uPass: { value: 0 },                             // changes the shadow blur pattern from pass to pass
  wearMap: { value: null }, dirtMap: { value: null }, heightMap: { value: null }, paintMap: { value: null },
};

// base colour, metal, roughness, options. w = [dust, scratch, rough, tint, bright]
const T0 = [.30, .285, .265], B0 = [.55, .54, .52];
export const TABLE = {
  ARC8_Anthracite: { c: [.1, .0955, .0905], m: 1, r: .32, coat: .55, cr: .05, w: [.045, .5, .07, T0, B0] },
  ARC8_BareAluminium: { c: [.8, .8, .79], m: 1, r: .22, w: [.05, .5, .07, T0, B0] },
  ARC8_BoltSteel: { c: [.42, .41, .4], m: 1, r: .28, w: [.07, .5, .10, T0, B0] },
  ARC8_CapBlack: { c: [.004, .004, .005], m: 0, r: .1, coat: 1, cr: .05, w: [.03, .25, .06, T0, B0] },
  ARC8_LogoSilver: { c: [.78, .78, .78], m: 1, r: .25, w: [.08, .4, .12, T0, B0] },
  ARC8_ValveBlack: { c: [.02, .02, .022], m: 0, r: .35, w: [.10, .2, .14, T0, B0] },
  CP9200_PaintRed: { c: [.4, .008, .006], m: 0, r: .34, coat: .7, cr: .06, w: [.04, .35, .09, [.25, .20, .18], [.62, .25, .22]] },
  CP9200_PrintWhite: { c: [.82, .82, .8], m: 0, r: .42, w: [.10, .5, .10, [.33, .30, .28], [.45, .10, .09]] },
  CP9200_Machined: { c: [.66, .66, .67], m: 1, r: .30, w: [.09, .5, .12, T0, B0] },
  CP9200_Stainless: { c: [.62, .61, .59], m: 1, r: .24, w: [.09, .5, .12, T0, B0] },
  CP9200_Zinc: { c: [.6, .59, .56], m: 1, r: .28, w: [.09, .5, .12, T0, B0] },
  CP9200_PortThread: { c: [.55, .55, .56], m: 1, r: .35, w: [.09, .5, .12, T0, B0] },
  CP9200_BoltSteel: { c: [.17, .165, .16], m: 1, r: .36, w: [.10, .5, .12, T0, B0] },
  CP9200_Rubber: { c: [.018, .018, .019], m: 0, r: .55, w: [.10, .1, .10, T0, B0] },
  CP9200_PadPlate: { c: [.035, .036, .038], m: 0, r: .48, w: [.08, .2, .10, T0, B0] },
  CP9200_Friction: { c: [.092, .087, .083], m: 0, r: .82, grain: .5 },
  AP330_BoltSteel: { c: [.2, .195, .19], m: 1, r: .36 },
  AP330_BoltThread: { c: [.2, .195, .19], m: 1, r: .36, thread: [6927, .0002] },
  AP330_HardAnodised: { c: [.08, .081, .083], m: .75, r: .40, aniso: .08 },
  AP330_ZincPlate: { c: [.55, .54, .51], m: 1, r: .28 },
  CP2494_504MP_Steel: { c: [.42, .41, .395], m: 1, r: .30 },
  CP3580_Cast: { c: [.095, .088, .082], m: .55, r: .68, grain: .4 },
  CP3580_Machined: { c: [.5, .495, .485], m: 1, r: .27, aniso: .16, disc: 1 },
  E46M3_Ground: { c: [.55, .545, .53], m: 1, r: .24, aniso: .08 },
  E46M3_Machined: { c: [.56, .555, .545], m: 1, r: .25, aniso: .16 },
  E46M3_Pin: { c: [.45, .445, .435], m: 1, r: .30 },
  E46M3_Pressed: { c: [.6, .595, .58], m: 1, r: .25 },
  E46M3_RoughTurned: { c: [.52, .515, .505], m: 1, r: .30, aniso: .14, thread: [6981, .000004] },
  E46M3_Rubber: { c: [.012, .012, .013], m: 0, r: .55 },
  E46M3_Shield: { c: [.42, .415, .405], m: 1, r: .42 },
  E46M3_Thread: { c: [.42, .415, .405], m: 1, r: .30, thread: [4189, .00035] },
  PS4S_Rubber_v02: { c: [.0068, .0067, .0067], m: 0, r: .4, tire: 1 },
  PS4S_RubberLetter_v02: { c: [.015, .0149, .0149], m: 0, r: .4, tire: 2 },
  PS4S_Velvet_v02: { c: [.0016, .0016, .0017], m: 0, r: .7, tire: 3, spec: .5 },
  Studio_DarkFloor: { c: [.002, .002, .002], m: 0, r: .45, floor: 1 },
};

const NOISE = /* glsl */`
uniform int uZero;
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vnoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
// Loops that end at "+ uZero" (always 0) stay loops: Windows would otherwise write them all out, and opening the page took many seconds.
vec2 masks(vec3 p){                                   // x = clay, y = wireframe. Two layers of soft noise and one fine one roughen the edges.
  float s=0.;
  for(int i=0;i<7+uZero;i++){int o=i%3;float q=i<3?7.:60.,h=o==0?1.:o==1?2.03:4.1,a=o==0?.62:o==1?.31:.155,k=o==0?0.:o==1?7.:3.;
    if(i==6){q=420.;h=1.;k=0.;a=.12;}else if(i>2)a*=.35;
    s+=(vnoise(p*q*h+k)-.5)*a;}
  float clay=smoothstep(0.,.035,dot(p,vec3(.44735,-.66323,.6))+s*.22-uFront.x);
  float on=smoothstep(0.,.05,dot(p,vec3(.43837,.89879,0.))+s*.22-uFront.y);
  float off=smoothstep(0.,.035,p.z+s*.20-uFront.z);
  return vec2(clay,(1.-on)*off);
}
vec2 lookMask(vec3 p){return uSweep>.5?masks(p):vec2(step(uFront.x,-10.),step(10.,uFront.y)*step(uFront.z,-10.));}
`;

// Area lights. Same result as three.js' own RectAreaLight code, but what depends only on the surface is worked out once
// instead of once per light, and the lights run in a real loop. The spot lights only carry shadow maps for the area lights.
const src = THREE.ShaderChunk.lights_fragment_begin, SPOT = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', SUN = '#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', RECT = '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )', AFTER = '#if defined( RE_IndirectDiffuse )';
const LTC = /* glsl */`
mat3 ltcFrame( vec3 N, vec3 V, float rough, out vec2 f ) {
  vec2 q = LTC_Uv( N, V, rough ); vec4 a = texture2D( ltc_1, q ); f = texture2D( ltc_2, q ).xy;
  vec3 T1 = normalize( V - N * dot( V, N ) ), T2 = - cross( N, T1 );
  return mat3( vec3( a.x, 0., a.y ), vec3( 0., 1., 0. ), vec3( a.z, 0., a.w ) ) * transpose( mat3( T1, T2, N ) );
}
float ltcSum( mat3 m, vec3 a, vec3 b, vec3 c, vec3 d ) {
  a = normalize( m * a ); b = normalize( m * b ); c = normalize( m * c ); d = normalize( m * d );
  return LTC_ClippedSphereFormFactor( LTC_EdgeVectorFormFactor( a, b ) + LTC_EdgeVectorFormFactor( b, c ) + LTC_EdgeVectorFormFactor( c, d ) + LTC_EdgeVectorFormFactor( d, a ) );
}`;
const LIGHTS = src.slice(0, src.indexOf(SPOT)) + src.slice(src.indexOf(SUN), src.indexOf(RECT)) + /* glsl */`
  {
    vec3 lit[ NUM_RECT_AREA_LIGHTS ]; RectAreaLight rectAreaLight;
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
      {
        rectAreaLight = rectAreaLights[ i ]; vec3 c = rectAreaLight.color, d = geometryPosition - rectAreaLight.position, hw = rectAreaLight.halfWidth, hh = rectAreaLight.halfHeight;
        float ca = - dot( normalize( d ), normalize( cross( hw, hh ) ) );
        if ( ca <= 0. ) c = vec3( 0. ); else if ( rectSpread[ i ] > 0. ) { float th = tan( rectSpread[ i ] ); ca = max( ca, 1e-3 ); c *= max( th - sqrt( 1. - ca * ca ) / ca, 0. ) / ( th - rectSpread[ i ] ); }
        if ( uLean > .5 && dot( geometryNormal, - d ) + abs( dot( geometryNormal, hw ) ) + abs( dot( geometryNormal, hh ) ) < 0. ) c = vec3( 0. );
        #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
          if ( max( c.r, c.g ) > 1e-4 ) c *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLightShadows[ i ].shadowMapSize, 1., spotLightShadows[ i ].shadowBias, spotLightShadows[ i ].shadowRadius, vSpotLightCoord[ i ] ) : 1.;
        #else
          c *= ao;
        #endif
        lit[ i ] = c;
      }
    }
    #pragma unroll_loop_end
    vec2 f0; mat3 m0 = ltcFrame( geometryNormal, geometryViewDir, material.roughness, f0 ); vec3 s0 = vec3( 0. ), dif = vec3( 0. );
    vec3 bT = normalize( geometryViewDir - geometryNormal * dot( geometryViewDir, geometryNormal ) ); mat3 mD = transpose( mat3( bT, - cross( geometryNormal, bT ), geometryNormal ) );
    bool hasD = max( material.diffuseContribution.r, max( material.diffuseContribution.g, material.diffuseContribution.b ) ) > 1e-4;
    #ifdef ANISO
      vec2 f1, f2; mat3 m1 = ltcFrame( normalize( geometryNormal + brush ), geometryViewDir, material.roughness, f1 ), m2 = ltcFrame( normalize( geometryNormal - brush ), geometryViewDir, material.roughness, f2 ); vec3 s1 = vec3( 0. ), s2 = vec3( 0. );
    #endif
    #ifdef USE_CLEARCOAT
      vec2 fc; mat3 mc = ltcFrame( geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness, fc ); vec3 sc = vec3( 0. );
    #endif
    mat3 M[ 5 ]; vec3 A[ 5 ]; int lobes = 2; M[ 0 ] = m0; M[ 1 ] = mD;
    #ifdef ANISO
      M[ 2 ] = m1; M[ 3 ] = m2; lobes = 4;
    #endif
    #ifdef USE_CLEARCOAT
      M[ lobes ] = mc; lobes ++;
    #endif
    for ( int q = 0; q < 5; q ++ ) A[ q ] = vec3( 0. );
    for ( int k = 0; k < NUM_RECT_AREA_LIGHTS + uZero; k ++ ) {
      vec3 c = lit[ k ]; if ( max( c.r, c.g ) <= 1e-4 ) continue;
      vec3 o = rectAreaLights[ k ].position - geometryPosition, hw = rectAreaLights[ k ].halfWidth, hh = rectAreaLights[ k ].halfHeight;
      for ( int q = 0; q < lobes + uZero; q ++ ) {
        if ( q == 1 && ! hasD ) continue;
        A[ q ] += c * ltcSum( M[ q ], o + hw - hh, o - hw - hh, o - hw + hh, o + hw + hh );
      }
    }
    s0 = A[ 0 ]; dif = A[ 1 ];
    #ifdef ANISO
      s1 = A[ 2 ]; s2 = A[ 3 ];
    #endif
    #ifdef USE_CLEARCOAT
      sc = A[ lobes - 1 ];
    #endif
    #define FRES( f ) ( material.specularColorBlended * f.x + ( material.specularF90 - material.specularColorBlended ) * f.y )
    #ifdef ANISO
      reflectedLight.directSpecular += ( s0 * FRES( f0 ) + s1 * FRES( f1 ) + s2 * FRES( f2 ) ) * .3333;
    #else
      reflectedLight.directSpecular += s0 * FRES( f0 );
    #endif
    reflectedLight.directDiffuse += material.diffuseContribution * dif;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect += sc * ( material.clearcoatF0 * fc.x + ( material.clearcoatF90 - material.clearcoatF0 ) * fc.y );
    #endif
  }
` + src.slice(src.indexOf(AFTER));

// Blur pattern differs per pass, so averaged passes give smooth area shadows. The floor gets a wider blur.
const SHADOWS = (wide, n) => THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('interleavedGradientNoise( gl_FragCoord.xy )', 'interleavedGradientNoise( gl_FragCoord.xy + uPass * 5.588 )').replaceAll('vec2 radius = shadowRadius * texelSize;', `vec2 radius = shadowRadius * texelSize * ${wide.toFixed(1)};`)
  .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/, `shadow = 0.; int taps = uLean > .5 ? ${n > 6 ? 10 : 3} : ${n}; for ( int k = 0; k < taps; k ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( k, taps, phi ) * radius, shadowCoord.z ) ); shadow /= float( taps );`);

const v3 = a => `vec3(${a.map(x => x.toFixed(5)).join(',')})`;

export function makeMaterial(name, body, spreads) {
  const d = TABLE[name], opts = { color: 0xffffff, metalness: d.m, roughness: d.r, side: d.floor ? THREE.FrontSide : THREE.DoubleSide };
  if (d.coat) Object.assign(opts, { clearcoat: d.coat, clearcoatRoughness: d.cr });
  const mat = new THREE.MeshPhysicalMaterial(opts);
  mat.color.setRGB(...d.c);
  if (d.spec) mat.specularIntensity = d.spec;
  if (!d.floor) Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const own = { uW: { value: new THREE.Vector4(...(d.w ? [d.w[0], d.w[1], d.w[2], d.m > 0 ? 1 : 0] : [0, 0, 0, 0])) }, uTint: { value: new THREE.Vector3(...(d.w?.[3] ?? T0)) }, uBright: { value: new THREE.Vector3(...(d.w?.[4] ?? B0)) },
    uGrain: { value: d.grain ?? 0 }, uThread: { value: new THREE.Vector2(...(d.thread ?? [0, 0])) }, uAniso: { value: d.aniso ?? 0 }, uTire: { value: d.tire ?? 0 }, uDisc: { value: d.disc ?? 0 } };
  const family = d.floor ? 'floor' : d.tire ? 'tire' : (d.w ? 'worn' : 'plain') + (d.coat ? '-coat' : '') + (d.aniso ? '-brushed' : '');
  mat.customProgramCacheKey = () => family; mat.name = family;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared, body, own, { rectSpread: { value: spreads } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aAO; attribute float aGroove; attribute vec2 aUV;
        varying vec3 vObj, vObjN, vWorld; varying vec2 vAO, vTuv; varying float vGroove;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObj = position; vObjN = normal; vAO = aAO; vGroove = aGroove; vTuv = aUV;
        vec4 wp = vec4( position, 1. );
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vWorld = ( modelMatrix * wp ).xyz;`);
    let f = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${d.aniso ? '#define ANISO' : ''}
        varying vec3 vObj, vObjN, vWorld; varying vec2 vAO, vTuv; varying float vGroove;
        uniform vec3 uFront; uniform float uSweep, uHeat, uAmb, uAsm, uLit; uniform vec3 uAxO, uAxD;
        uniform sampler2D wearMap; uniform vec4 uW; uniform vec3 uTint, uBright; uniform float uGrain, uAniso, uTire, uDisc; uniform vec2 uThread;
        ${d.tire ? 'uniform sampler2D dirtMap, heightMap, paintMap;' : ''}
        uniform float rectSpread[ ${spreads.length} ];
        ${NOISE}
        vec3 triW; vec3 tri(float s){return texture2D(wearMap,vObj.yz*s).rgb*triW.x+texture2D(wearMap,vObj.zx*s+.37).rgb*triW.y+texture2D(wearMap,vObj.xy*s+.71).rgb*triW.z;}
        vec3 ambient(vec3 dir){float up=dot(dir,vec3(0.,0.,1.));return mix(vec3(.024),vec3(.050),smoothstep(-1.,1.,up))*uAmb;}
        vec3 bumped(vec3 n,float h){vec3 a=dFdx(-vViewPosition),b=dFdy(-vViewPosition),r1=cross(b,n),r2=cross(n,a);float det=dot(a,r1);
          if(abs(det)<1e-14)return n;vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(det)*n-g);}`)
      .replace('#include <shadowmap_pars_fragment>', 'uniform float uPass, uLean, uSoft;\n' + SHADOWS(d.floor ? 9 : 1.5, d.floor ? 16 : 4))
      .replace('#include <color_fragment>', `#include <color_fragment>
        triW = pow( abs( normalize( vObjN ) ), vec3( 4. ) ); triW /= triW.x + triW.y + triW.z;
        float ao = mix( vAO.x, vAO.y, uAsm ), rAdd = 0., cAdd = 0., mMul = 1., bumpH = 0.; ao = ao * ao;
        vec2 look = lookMask( vWorld );
        ${body_(d)}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp( roughness + rAdd, .06, 1. );
        roughnessFactor = mix( mix( roughnessFactor, .62, look.x ), 1., look.y );
        ${d.floor ? '' : 'diffuseColor.rgb = mix( mix( diffuseColor.rgb, vec3( .19, .187, .182 ), look.x ), vec3( .03 ), look.y );'}`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * mMul * ( 1. - look.x ) * ( 1. - look.y );')
      .replace('#include <normal_fragment_maps>', `normal = normalize( mix( bumped( normal, bumpH ), normal, max( look.x, look.y ) ) );
        ${d.aniso ? `vec3 rad = vObj - uAxO; rad -= uAxD * dot( rad, uAxD );
        vec3 brush = normalize( ( viewMatrix * vec4( normalize( vWorldRad( rad ) ), 0. ) ).xyz + 1e-6 );
        brush = ( brush - normal * dot( brush, normal ) ) * uAniso * ( 1. - look.x ) * ( 1. - look.y );` : ''}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= ( 1. - look.x ) * ( 1. - look.y );
          material.clearcoatRoughness = clamp( material.clearcoatRoughness + cAdd, .05, 1. );
        #endif`)
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + LTC)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        {
          vec3 nW = inverseTransformDirection( geometryNormal, viewMatrix ), rW = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
          iblIrradiance += PI * ambient( nW ) * ao * ${d.floor ? '0.' : '1.'};
          radiance += ambient( rW ) * ao * ${d.floor ? '0.' : '1.'};
          #ifdef USE_CLEARCOAT
            clearcoatRadiance += ambient( rW ) * ao;
          #endif
        }`)
      .replace('#include <opaque_fragment>', `
        ${d.aniso ? `if ( uDisc > .5 ) { float r = length( vObj.xy ), ring = smoothstep( .114, .146, r ) * ( 1. - smoothstep( .150, .167, r ) * .85 );
          outgoingLight += vec3( 1., .045, .006 ) * ring * pow( uHeat, 1.6 ) * ( .75 + .5 * vnoise( vObj * 48. ) ) * .10 * ( 1. - look.x ) * ( 1. - look.y ); }` : ''}
        ${d.floor ? 'outgoingLight *= smoothstep( 6.9, 4.6, length( vWorld.xy ) );' : 'outgoingLight *= uLit;'}
        if ( uSoft > .5 ) outgoingLight /= 1. + max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
        #include <opaque_fragment>`);
    if (d.aniso) f = f.replace('vec3 triW;', 'uniform mat3 uBodyRot; vec3 vWorldRad(vec3 r){return uBodyRot*r;} vec3 triW;');
    sh.fragmentShader = f;
  };
  return mat;
}

function body_(d) {
  if (d.floor) return 'ao = 1.; look = vec2( 0. );';
  if (d.tire) return `
    vec3 dirt = texture2D( dirtMap, vTuv ).rgb; vec4 paint = texture2D( paintMap, vTuv ); float hgt = texture2D( heightMap, vTuv ).r;
    vec3 fine = tri( 9. ), mid = tri( 2.7 ); float crisp = fine.r, grit = dirt.r * ( crisp * 1.25 + .35 );
    if ( uTire < 1.5 ) {                                 // tread and sidewall
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .3, .292, .28 ), clamp( grit * .11 * ( ( 1. - vGroove ) * .8 + .2 ), 0., 1. ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .022, .0218, .0215 ), vGroove * .5 );
      diffuseColor.rgb = mix( diffuseColor.rgb, pow( paint.rgb, vec3( 2.2 ) ), paint.a * ( 1. - vGroove ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .55, .53, .5 ), dirt.b * .85 );
      rAdd = dirt.b * .3 - .1 * vGroove + crisp * .09 + grit * .24 + dirt.g * .36 + .26 - roughness;
    } else {                                             // 2 = letters, 3 = velvet
      bool letter = uTire < 2.5;
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .3, .292, .28 ), clamp( grit * ( letter ? .12 : .04 ), 0., 1. ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .55, .53, .5 ), dirt.b * ( letter ? .8 : .7 ) );
      rAdd = dirt.b * .3 + crisp * .09 + grit * .24 + dirt.g * .32 + ( letter ? .26 : .6 ) - roughness;
    }
    float near = 1. - smoothstep( .0006, .0022, fwidth( vObj.x ) + fwidth( vObj.y ) + fwidth( vObj.z ) );
    bumpH = ( hgt * .42 + grit * .006 + ( crisp * .035 + mid.r * .05 ) * near ) * .001;`;
  if (d.w) return `                                      // uW = dust, scratches, roughness, metal
    vec3 fine = tri( 8.3 ), wide = tri( 2.1 );
    float cloud = smoothstep( .36, .70, wide.b ), nook = smoothstep( .62, .22, vAO.x ), film = ( cloud * .45 + .55 ) * ( fine.r * .8 + .2 );
    float dirtA = clamp( film * uW.x + nook * ( fine.r * uW.x * 1.6 + uW.x * 1.2 ), 0., 1. ), lines = fine.g, smudge = smoothstep( .30, .74, fine.b );
    diffuseColor.rgb = mix( diffuseColor.rgb, uTint, dirtA );
    diffuseColor.rgb = mix( diffuseColor.rgb, uBright, lines * uW.y * .4 );
    rAdd = ( smudge - .30 ) * uW.z + dirtA * .9 + lines * uW.y * .22; cAdd = smudge * uW.z * .55 + dirtA * .55 + lines * uW.y * .28;
    mMul = 1. - dirtA * uW.w;`;
  return `
    vec3 fine = tri( 7. ), wide = tri( 2.3 ); rAdd = ( wide.b - .5 ) * .14;
    diffuseColor.rgb *= 1. + ( fine.r - .4 ) * uGrain; if ( uGrain > 0. ) bumpH = fine.r * .00012 * ( 1. - smoothstep( .0006, .0022, fwidth( vObj.x ) + fwidth( vObj.y ) + fwidth( vObj.z ) ) );
    float ax = dot( vObj - uAxO, uAxD ) * uThread.x; bumpH += sin( ax ) * uThread.y * .5 * ( 1. - smoothstep( .6, 2., fwidth( ax ) ) );`;
}

export function lineMaterial(strength) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uStrength: { value: strength } }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4( position, 1. ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; uniform vec3 uFront; uniform float uSweep, uStrength, uSoft; ${NOISE}
      void main(){ float k = lookMask( vW ).y; if ( k < .02 ) discard; gl_FragColor = vec4( vec3( uSoft > .5 ? .72 / 1.72 : .72 ), k * uStrength ); }`,
  });
}
