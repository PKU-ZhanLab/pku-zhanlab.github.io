import * as T from "../vendor/three-0.160.0.min.js";

// Engrave the mesh in model coordinates, so the lines stay on the surface as it turns.
export function corticalSurface(geometry) {
  return new T.Mesh(geometry, new T.ShaderMaterial({
    vertexColors:true, polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
    vertexShader:`
      varying vec3 normalV, viewV, pigment;
      varying float level;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        viewV = -mv.xyz;
        normalV = normalMatrix * normal;
        pigment = color;
        level = dot(position, vec3(0.17, 0.8, 0.58)) * 52.;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader:`
      varying vec3 normalV, viewV, pigment;
      varying float level;

      void main() {
        vec3 n = normalize(normalV);
        vec3 v = normalize(viewV);
        float rim = pow(max(0.,1. - abs(dot(n, v))), 2.4);
        float key = max(0., dot(n, normalize(vec3(-.65, 1., .48))));
        float edge = pow(max(0., dot(n, normalize(vec3(.92, .25, .2)))), 3.);
        float light = .07 + .72 * key + .34 * edge;
        vec3 base = pigment * light;
        base += (.25 + pigment) * vec3(.12, .24, .36) * edge;
        base += vec3(.38, .65, .82) * rim * (.18 + pigment.g);
        float fw = max(.001, fwidth(level));
        float line = 1. - smoothstep(0., fw, abs(fract(level) - .5));
        base *= 1. - .55 * line * (1. - smoothstep(.26, .7, fw));
        float ink = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
        base *= .87 + .26 * ink;
        // Preserve the saturation of evoked signals even on an unlit fold.
        float activity = max(0., pigment.r - pigment.b);
        base += activity * vec3(.87, .18, .035);
        gl_FragColor = vec4(base, 1.);
        #include <colorspace_fragment>
      }`
  }));
}

// Reuse the mesh color buffer so each point lights up with the propagating wave.
export function surfaceNodes(surface, ratio) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", surface.attributes.position);
  geometry.setAttribute("color", surface.attributes.color);
  const material = new T.ShaderMaterial({
    vertexColors:true, transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    uniforms: {pixelRatio: {value:ratio}},
    vertexShader:`
      uniform float pixelRatio;
      varying vec3 tone;
      varying float strength;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        float fired = max(0., color.r - color.b);
        float seed = fract(dot(position, vec3(174.2, 234.5, 39.7)));
        strength = .14 + .6 * pow(seed, 9.) + fired;
        tone = mix(vec3(.52,.84,.98),vec3(1.,.49,.16),fired);
        gl_PointSize = pixelRatio * (1.4 + 1.35 * pow(seed, 10.) + 7. * fired);
        gl_Position = projectionMatrix * mv;
        gl_Position.z -= .00004 * gl_Position.w;
      }`,
    fragmentShader:`
      varying vec3 tone;
      varying float strength;
      void main() {
        float d = length(gl_PointCoord - vec2(.5)) * 2.;
        gl_FragColor = vec4(tone, strength * (1. - smoothstep(0., 1., d)));
      }`
  });
  return new T.Points(geometry,material);
}
