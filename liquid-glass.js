/**
 * sabi — 2-Stage Wabi-Sabi Optical Liquid Glass Welcome Engine
 *
 * Matches the full 5-frame storyboard choreography:
 * - Stage 1 (Welcome):
 *   - Clean alabaster / obsidian canvas with crisp centered serif wordmark (`sabi`).
 *   - Long-distance telephoto dolly-stretch + 3D rolling dimpled Kyoto moss dome
 *     at the bottom, with a translucent spherical Liquid Glass Orb rolling across
 *     its curved surface, refracting & magnifying the dimpled relief beneath it.
 *   - "Swipe up to focus" / "Swipe up to enter" nested inside the dome.
 * - Stage 2 (Detail / Specimen Exploration):
 *   - Swiping up (or tapping the bottom prompt) lowers the dimpled dome into a
 *     sculptural horizon base behind the "Look closer" CTA pill.
 *   - The Liquid Glass Orb glides up into an interactive magnifying lens over a
 *     blooming collage of tactile Wabi-Sabi botanical specimens and blur-revealed
 *     editorial copy ("See the surface finer detail / down to every dimple").
 */

(() => {
  'use strict';

  const canvas = document.getElementById('liquid-canvas');
  const appScreen = document.getElementById('app-screen');
  const loupeRing = document.getElementById('loupe-ring');
  const swipeHint = document.getElementById('swipe-hint');
  const swipeLabel = document.getElementById('swipe-label');
  const detailStage = document.getElementById('detail-stage');
  const detailCta = document.getElementById('detail-cta');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, powerPreference: 'high-performance' });

  if (!gl) return;

  /* ========================================================================
     1. Offscreen High-DPI Wordmark Texture (refracted in real time by WebGL)
     ======================================================================== */
  const textCanvas = document.createElement('canvas');
  const textCtx = textCanvas.getContext('2d');
  const textTexture = gl.createTexture();

  function updateWordmarkTexture(width, height, isVoid) {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (textCanvas.width !== w || textCanvas.height !== h) {
      textCanvas.width = w;
      textCanvas.height = h;
    }

    const ctx = textCtx;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.415;
    const minDim = Math.min(w, h);

    // Whisper-soft frosted geometric prism aura behind wordmark in Moss mode
    if (!isVoid) {
      ctx.save();
      ctx.translate(cx, cy + minDim * 0.01);
      const triR = minDim * 0.22;
      ctx.beginPath();
      const pts = [
        { x: -triR * 0.65, y: -triR * 0.75 },
        { x: triR * 0.85, y: 0 },
        { x: -triR * 0.65, y: triR * 0.75 }
      ];
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.quadraticCurveTo(pts[1].x, pts[1].y - triR * 0.08, pts[1].x, pts[1].y);
      ctx.quadraticCurveTo(pts[1].x, pts[1].y + triR * 0.08, pts[2].x, pts[2].y);
      ctx.quadraticCurveTo(pts[0].x - triR * 0.14, 0, pts[0].x, pts[0].y);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-triR, -triR, triR, triR);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.76)');
      grad.addColorStop(1, 'rgba(235, 240, 236, 0.32)');
      ctx.shadowColor = 'rgba(25, 36, 28, 0.06)';
      ctx.shadowBlur = minDim * 0.07;
      ctx.shadowOffsetY = minDim * 0.02;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    const fontSize = Math.round(minDim * 0.165);
    ctx.save();
    ctx.font = isVoid
      ? `500 ${Math.round(fontSize * 0.92)}px "Inter", -apple-system, sans-serif`
      : `400 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isVoid ? 'rgba(242, 245, 248, 0.92)' : 'rgba(42, 46, 43, 0.86)';
    ctx.fillText('sabi', cx, cy);
    ctx.restore();

    gl.bindTexture(gl.TEXTURE_2D, textTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textCanvas);
  }

  /* ========================================================================
     2. WebGL Shaders — Seamless 3D Rolling Dimpled Moss Dome + Liquid Glass Orb
     ======================================================================== */
  const VERT_SRC = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;

    varying vec2 v_uv;

    uniform vec2 u_res;
    uniform float u_time;
    uniform vec2 u_orbPos;
    uniform vec2 u_orbVel;
    uniform float u_orbRadius;
    uniform float u_mode;       // 0.0 = Moss Dew, 1.0 = Sumi Void
    uniform float u_stage;      // 0.0 = Welcome, 1.0 = Detail / Specimens
    uniform float u_intro;      // 0.0 -> 1.0 welcome entrance ease
    uniform float u_rollAngle;  // Cumulative 3D roll angle
    uniform float u_spinAngle;  // Z-axis dolly-in twist
    uniform vec2 u_stretch;     // Telephoto dolly stretch (x, y)
    uniform float u_camZoom;    // Dolly-in scale
    uniform sampler2D u_textTex;

    float hash21(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.53);
      return fract(p.x * p.y);
    }

    vec2 hash22(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = m * p * 2.03 + vec2(1.3, 4.7);
        a *= 0.5;
      }
      return v;
    }

    // Tactile organic dimple / moss cell heightfield
    float mossDimples(vec2 p) {
      vec2 n = floor(p);
      vec2 f = fract(p);
      float minDist = 1.0;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 o = hash22(n + g);
          vec2 r = g + o - f;
          minDist = min(minDist, dot(r, r));
        }
      }
      return 1.0 - clamp(sqrt(minDist) * 1.18, 0.0, 1.0);
    }

    // Seamless 3D tri-planar sampler (zero UV seams during 3D rolling)
    float mossTriplanar(vec3 n, float scale) {
      vec3 w = pow(abs(n), vec3(3.0));
      w /= (w.x + w.y + w.z + 1e-5);
      float tx = mossDimples(n.yz * scale + vec2(1.3, 2.7));
      float ty = mossDimples(n.xz * scale + vec2(4.1, 0.8));
      float tz = mossDimples(n.xy * scale + vec2(2.5, 5.3));
      return tx * w.x + ty * w.y + tz * w.z;
    }

    vec3 rotX(vec3 v, float a) {
      float c = cos(a), s = sin(a);
      return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
    }
    vec3 rotY(vec3 v, float a) {
      float c = cos(a), s = sin(a);
      return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
    }
    vec3 rotZ(vec3 v, float a) {
      float c = cos(a), s = sin(a);
      return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
    }

    // --- Light Mode: Alabaster + Wordmark + Rolling Dimpled Moss Dome ---
    vec3 sampleMossScene(vec2 uv, float t) {
      vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
      vec2 p = (uv - 0.5) * aspect;

      // Pure luminous off-white alabaster/washi background
      vec3 bg = mix(vec3(0.928, 0.952, 0.942), vec3(0.974, 0.980, 0.976), smoothstep(0.14, 0.85, uv.y));
      // Soft sage-mint glow along side edges in Detail stage (matching Frames 3 & 4)
      float edgeMist = smoothstep(0.22, 0.52, abs(p.x)) * u_stage;
      bg = mix(bg, vec3(0.86, 0.95, 0.90), edgeMist * 0.45);
      bg += (hash21(uv * u_res * 0.7) - 0.5) * 0.006;

      // Stage 1 wordmark (fades & glides upward as Stage 2 specimens bloom)
      float wordAlpha = smoothstep(0.15, 0.92, u_intro) * (1.0 - smoothstep(0.0, 0.65, u_stage));
      if (wordAlpha > 0.002) {
        float textZoom = mix(1.16, 1.0, u_intro);
        vec2 txtUV = (uv - vec2(0.5, 0.585)) * textZoom + vec2(0.5, 0.585)
                   - vec2(0.0, (1.0 - u_intro) * 0.028 + u_stage * 0.08);
        vec4 txt = texture2D(u_textTex, clamp(txtUV, 0.0, 1.0));
        bg = mix(bg, txt.rgb, txt.a * wordAlpha);
      }

      // Main bottom dimpled moss dome: lowers gracefully in Stage 2 to cradle "Look closer" CTA
      float stoneScale = mix(0.36, 1.0, u_camZoom);
      float domeY = mix(mix(-0.84, -0.52, u_camZoom), -0.74, u_stage);
      float domeR = mix(0.45, 0.48, u_stage) * stoneScale;
      vec2 c1 = vec2(0.0, domeY);
      vec2 d1 = (p - c1) / u_stretch;
      float dist1 = length(d1);

      // Soft ambient halo above the dome
      if (dist1 < domeR + 0.07) {
        float halo = smoothstep(domeR + 0.07, domeR - 0.01, dist1);
        bg = mix(bg, vec3(0.84, 0.92, 0.87), halo * 0.35 * u_camZoom);
      }

      if (dist1 < domeR) {
        float h1 = sqrt(max(0.0, 1.0 - (dist1 / domeR) * (dist1 / domeR)));
        vec3 baseN = normalize(vec3(d1 / domeR, h1));

        // 3D rolling rotation (fast sweeping roll in intro, serene continuous roll after)
        vec3 rolled = rotZ(rotY(rotX(baseN, u_rollAngle), u_rollAngle * 0.35), u_spinAngle * 0.5);

        float tuft1 = mossTriplanar(rolled, 22.0);
        float tuft2 = mossTriplanar(rolled, 44.0);
        float organic = fbm(rolled.xy * 4.2 + rolled.z * 2.0);
        float bump = tuft1 * 0.64 + tuft2 * 0.24 + organic * 0.12;

        float eps = 0.013;
        float bx = mossTriplanar(normalize(rolled + vec3(eps, 0.0, 0.0)), 22.0) - tuft1;
        float by = mossTriplanar(normalize(rolled + vec3(0.0, eps, 0.0)), 22.0) - tuft1;
        vec3 mossN = normalize(baseN + vec3(-bx, -by, 0.0) * 3.0);

        vec3 keyLight = normalize(vec3(0.54, 0.65, 0.55));
        vec3 rimLight = normalize(vec3(-0.35, 0.82, 0.45));
        float diff = max(dot(mossN, keyLight), 0.0);
        float rim = pow(1.0 - max(baseN.z, 0.0), 2.5) * max(dot(baseN, rimLight) * 0.5 + 0.5, 0.0);

        vec3 halfVec = normalize(keyLight + vec3(0.0, 0.0, 1.0));
        float dewSpec = pow(max(dot(mossN, halfVec), 0.0), 24.0) * smoothstep(0.42, 0.92, tuft1);

        // Rich Kyoto moss & sunlit botanical dimple tones (matching Opus 5.6 frames)
        vec3 deepMoss = vec3(0.075, 0.155, 0.112);
        vec3 midMoss  = vec3(0.215, 0.365, 0.245);
        vec3 goldTip  = vec3(0.755, 0.785, 0.490);

        vec3 mossCol = mix(deepMoss, midMoss, smoothstep(0.06, 0.68, diff * 0.85 + bump * 0.36));
        mossCol = mix(mossCol, goldTip, smoothstep(0.50, 0.95, diff * 0.78 + bump * 0.42) * 0.82);
        mossCol += vec3(0.92, 0.96, 0.78) * dewSpec * 0.58;
        mossCol += vec3(0.66, 0.88, 0.80) * rim * 0.42;

        float edgeMask = smoothstep(domeR, domeR - 0.012, dist1);
        bg = mix(bg, mossCol, edgeMask);
      }

      return bg;
    }

    // --- Dark Mode: Sumi Obsidian Void + Curved Horizon Glass Dome (Grok 5 / Astra) ---
    vec3 sampleVoidScene(vec2 uv, float t) {
      vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
      vec2 p = (uv - 0.5) * aspect;

      vec3 bg = vec3(0.016, 0.018, 0.020);

      // Subtle starlight grain
      float speck = step(0.9978, hash21(floor(uv * u_res * 0.35)));
      bg += vec3(0.7, 0.78, 0.86) * speck * 0.22 * (0.5 + 0.5 * sin(t * 1.3 + uv.x * 18.0));

      // Stage 1 crisp white wordmark
      float wordAlpha = smoothstep(0.15, 0.92, u_intro) * (1.0 - smoothstep(0.0, 0.65, u_stage));
      if (wordAlpha > 0.002) {
        float textZoom = mix(1.14, 1.0, u_intro);
        vec2 txtUV = (uv - vec2(0.5, 0.585)) * textZoom + vec2(0.5, 0.585)
                   - vec2(0.0, (1.0 - u_intro) * 0.026 + u_stage * 0.08);
        vec4 txt = texture2D(u_textTex, clamp(txtUV, 0.0, 1.0));
        bg = mix(bg, txt.rgb, txt.a * wordAlpha);
      }

      // Bottom curved dark glass horizon dome (matching Grok 5 & Astra frames)
      float domeY = mix(mix(-0.84, -0.52, u_camZoom), -0.72, u_stage);
      float domeR = 0.45 * mix(0.38, 1.0, u_camZoom);
      vec2 dp = p - vec2(0.0, domeY);
      float dd = length(dp);
      if (dd < domeR + 0.09) {
        float rimGlow = exp(-abs(dd - domeR) * 28.0) * smoothstep(-0.1, 0.35, dp.y / domeR);
        bg += vec3(0.75, 0.82, 0.88) * rimGlow * 0.55;
      }
      if (dd < domeR) {
        float hz = sqrt(max(0.0, 1.0 - (dd / domeR) * (dd / domeR)));
        float fres = pow(1.0 - hz, 3.0);
        vec3 domeCol = vec3(0.045, 0.055, 0.068) + vec3(0.58, 0.66, 0.74) * fres * 0.42;
        bg = mix(bg, domeCol, smoothstep(domeR, domeR - 0.01, dd));

        // Adorable blinking vertical eyes (`| |`) inside the dark dome (Frame 2 & 5)
        if (u_stage < 0.5) {
          float blinkCycle = mod(t, 4.2);
          float blink = 1.0 - smoothstep(3.88, 3.96, blinkCycle) * (1.0 - smoothstep(4.02, 4.12, blinkCycle));
          float eyeHalfH = max(0.001, 0.0155 * blink);
          vec2 gaze = (u_orbPos - vec2(0.5, 0.25)) * 0.06;
          vec2 eyeCenter = vec2(0.0, domeY + 0.27) + gaze;

          vec2 pL = p - (eyeCenter + vec2(-0.019, 0.0));
          pL.y -= clamp(pL.y, -eyeHalfH, eyeHalfH);
          float eL = smoothstep(0.0025, -0.001, length(pL) - 0.0062);

          vec2 pR = p - (eyeCenter + vec2(0.019, 0.0));
          pR.y -= clamp(pR.y, -eyeHalfH, eyeHalfH);
          float eR = smoothstep(0.0025, -0.001, length(pR) - 0.0062);

          bg += vec3(0.95, 0.97, 1.0) * (eL + eR) * (1.0 - u_stage * 2.0) * 0.92 * u_camZoom;
        }
      }

      return bg;
    }

    vec3 sampleScene(vec2 uv, float t) {
      if (u_mode < 0.01) return sampleMossScene(uv, t);
      if (u_mode > 0.99) return sampleVoidScene(uv, t);
      return mix(sampleMossScene(uv, t), sampleVoidScene(uv, t), u_mode);
    }

    float orbSDF(vec2 p, float R, float t, vec2 vel) {
      float ang = atan(p.y, p.x);
      float speed = clamp(length(vel) * 18.0, 0.0, 0.14);
      vec2 vDir = speed > 0.001 ? normalize(vel) : vec2(1.0, 0.0);
      float stretch = dot(normalize(p + 1e-5), vDir);
      float wobble = (0.010 + speed * 0.20) * (
        0.6 * sin(ang * 3.0 + t * 1.4) +
        0.4 * cos(ang * 2.0 - t * 1.1)
      );
      return length(p) - R * (1.0 + wobble + stretch * stretch * speed * 0.35);
    }

    void main() {
      vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
      vec2 uv = v_uv;
      float t = u_time;

      vec3 col = sampleScene(uv, t);

      // Evaluate Rolling Optical Liquid Glass Orb
      vec2 pOrbRaw = (uv - u_orbPos) * aspect;
      float cSpin = cos(u_spinAngle), sSpin = sin(u_spinAngle);
      vec2 pOrb = (mat2(cSpin, -sSpin, sSpin, cSpin) * pOrbRaw) / u_stretch;
      float R = u_orbRadius;
      float d = orbSDF(pOrb, R, t, u_orbVel);

      // Soft refractive halo outside the orb
      if (d > -0.01 && d < 0.085) {
        float outerGlow = exp(-max(d, 0.0) * 36.0);
        if (u_mode < 0.5) {
          col *= (1.0 - outerGlow * 0.08);
          col += vec3(0.76, 0.92, 0.88) * outerGlow * 0.07;
        } else {
          col += vec3(0.58, 0.70, 0.82) * outerGlow * 0.18;
        }
      }

      // Inside the Optical Liquid Glass Sphere
      float mask = smoothstep(0.004, -0.004, d);
      if (mask > 0.001) {
        vec2 nXY = pOrb / max(R, 0.001);
        float r2 = clamp(dot(nXY, nXY), 0.0, 0.996);
        float nZ = sqrt(1.0 - r2);
        vec3 N = normalize(vec3(nXY, nZ));

        // Snell's-law barrel magnification + prismatic rim refraction
        float edgeBend = pow(r2, 1.35);
        float magBase = 0.085 * (0.35 + 1.18 * edgeBend);
        float caSpread = 0.015 * edgeBend;

        vec2 uvR = uv - nXY * (magBase + caSpread) / aspect;
        vec2 uvG = uv - nXY * (magBase) / aspect;
        vec2 uvB = uv - nXY * (magBase - caSpread) / aspect;

        vec3 refracted;
        refracted.r = sampleScene(uvR, t).r;
        refracted.g = sampleScene(uvG, t).g;
        refracted.b = sampleScene(uvB, t).b;

        // Physical Fresnel rim & dual curved studio softbox highlights
        float fresnel = pow(1.0 - nZ, 3.1);
        float crispRim = smoothstep(0.014, 0.0, abs(d + 0.003));

        vec3 lightTop = normalize(vec3(-0.22, 0.78, 0.58));
        vec3 lightBot = normalize(vec3(0.34, -0.74, 0.44));
        float specTop = pow(max(dot(N, lightTop), 0.0), 26.0);
        float specArc = smoothstep(0.55, 0.96, dot(N, normalize(vec3(0.0, 0.86, 0.50)))) * pow(1.0 - nZ, 1.5);
        float specBot = pow(max(dot(N, lightBot), 0.0), 14.0) * 0.35;

        vec3 rimTintLight = mix(vec3(0.64, 0.94, 0.90), vec3(0.99, 0.96, 0.84), smoothstep(-0.6, 0.7, nXY.x));
        vec3 rimTintDark  = mix(vec3(0.76, 0.86, 0.96), vec3(0.96, 0.98, 1.00), smoothstep(-0.6, 0.7, nXY.y));
        vec3 rimTint = mix(rimTintLight, rimTintDark, u_mode);

        vec3 glassCol = refracted;
        glassCol = mix(glassCol, glassCol * 1.05 + vec3(0.018, 0.036, 0.032), (1.0 - u_mode) * 0.42);
        glassCol += rimTint * fresnel * mix(0.88, 0.68, u_mode);
        glassCol += vec3(1.0) * (specTop * 0.74 + specArc * 0.52 + specBot * 0.35);
        glassCol += rimTint * crispRim * mix(0.74, 0.58, u_mode);

        // In Stage 2, the orb becomes a lighter, crisper magnifying loupe
        float orbOpacity = mix(1.0, 0.86, u_stage);
        col = mix(col, glassCol, mask * orbOpacity);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(s));
    }
    return s;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const U = {
    res: gl.getUniformLocation(prog, 'u_res'),
    time: gl.getUniformLocation(prog, 'u_time'),
    orbPos: gl.getUniformLocation(prog, 'u_orbPos'),
    orbVel: gl.getUniformLocation(prog, 'u_orbVel'),
    orbRadius: gl.getUniformLocation(prog, 'u_orbRadius'),
    mode: gl.getUniformLocation(prog, 'u_mode'),
    stage: gl.getUniformLocation(prog, 'u_stage'),
    intro: gl.getUniformLocation(prog, 'u_intro'),
    rollAngle: gl.getUniformLocation(prog, 'u_rollAngle'),
    spinAngle: gl.getUniformLocation(prog, 'u_spinAngle'),
    stretch: gl.getUniformLocation(prog, 'u_stretch'),
    camZoom: gl.getUniformLocation(prog, 'u_camZoom'),
    textTex: gl.getUniformLocation(prog, 'u_textTex')
  };

  /* ========================================================================
     3. Zero-Gravity Space Toss, Float & Elastic Collision Physics Engine
     ======================================================================== */
  const zNodes = Array.from(document.querySelectorAll('.z-body'));
  const bodies = zNodes.map((el) => ({
    el,
    r: parseFloat(el.dataset.radius || '28'),
    mass: parseFloat(el.dataset.mass || '1'),
    x: 180,
    y: 480,
    vx: 0,
    vy: 0,
    angle: 0,
    vAngle: 0,
    scale: 0.25,
    targetScale: 1.0,
    opacity: 0
  }));

  function launchZeroGSpecimens() {
    const rect = appScreen.getBoundingClientRect();
    const W = rect.width || 358;
    const H = rect.height || 640;
    const originX = W * 0.5;
    const originY = H * 0.66;

    bodies.forEach((b, i) => {
      // Fan-out burst from the moss dome like objects tossed into zero-gravity space
      const spread = (i / Math.max(1, bodies.length - 1) - 0.5) * 1.45;
      const angle = -Math.PI * 0.5 + spread + (Math.random() - 0.5) * 0.24;
      const speed = 5.6 + Math.random() * 4.4;

      b.x = originX + (Math.random() - 0.5) * 44;
      b.y = originY + (Math.random() - 0.5) * 24;
      b.vx = Math.cos(angle) * speed;
      b.vy = Math.sin(angle) * speed;
      b.angle = (Math.random() - 0.5) * 26;
      b.vAngle = (Math.random() - 0.5) * 1.9;
      b.scale = 0.24;
      b.opacity = 0;
    });
  }

  function stepZeroGPhysics(dtNorm) {
    if (state.stageVal < 0.02) return;

    const rect = appScreen.getBoundingClientRect();
    const W = rect.width || 358;
    const H = rect.height || 640;

    // Safe zero-gravity cabin bounds above the Stage 2 headline
    const minX = 18;
    const maxX = W - 18;
    const minY = 64;
    const maxY = H * 0.56;

    // WebGL optical lens center in CSS pixels (acts as a gentle zero-G repulsor & magnifier!)
    const lensPxX = state.orbPos.x * W;
    const lensPxY = (1.0 - state.orbPos.y) * H;
    const lensR = 38;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];

      // Space micro-drag: slows the initial toss smoothly into eternal calm floating drift
      const speed = Math.hypot(b.vx, b.vy);
      const drag = speed > 1.05 ? 0.962 : 0.996;
      b.vx *= drag;
      b.vy *= drag;
      b.vAngle *= 0.985;

      // Tiny organic zero-G micro-current so specimens never freeze completely
      if (speed < 0.32) {
        const ang = (performance.now() * 0.0005 + i * 2.1);
        b.vx += Math.cos(ang) * 0.018;
        b.vy += Math.sin(ang * 1.15) * 0.018;
      }

      // Gentle magnetic nudge from the interactive Liquid Glass Loupe
      const dxL = b.x - lensPxX;
      const dyL = b.y - lensPxY;
      const distL = Math.hypot(dxL, dyL);
      const minLensDist = b.r + lensR;
      if (distL > 0.01 && distL < minLensDist) {
        const overlap = (minLensDist - distL) / minLensDist;
        const nx = dxL / distL;
        const ny = dyL / distL;
        b.vx += nx * overlap * 0.65;
        b.vy += ny * overlap * 0.65;
        b.vAngle += (nx * state.orbVel.y - ny * state.orbVel.x) * 18.0;
      }

      b.x += b.vx * dtNorm;
      b.y += b.vy * dtNorm;
      b.angle += b.vAngle * dtNorm;

      // Soft elastic bounce off cabin walls
      if (b.x - b.r < minX) {
        b.x = minX + b.r;
        b.vx = Math.abs(b.vx) * 0.82;
        b.vAngle += 0.35;
      } else if (b.x + b.r > maxX) {
        b.x = maxX - b.r;
        b.vx = -Math.abs(b.vx) * 0.82;
        b.vAngle -= 0.35;
      }

      if (b.y - b.r < minY) {
        b.y = minY + b.r;
        b.vy = Math.abs(b.vy) * 0.82;
        b.vAngle -= 0.25;
      } else if (b.y + b.r > maxY) {
        b.y = maxY - b.r;
        b.vy = -Math.abs(b.vy) * 0.78;
        b.vAngle += 0.25;
      }

      // Subtle optical magnification when floating near the loupe lens
      const nearLens = Math.max(0, 1.0 - distL / 115);
      const targetS = 1.0 + nearLens * 0.14;
      b.scale += (targetS - b.scale) * 0.11;
      b.opacity += (state.stageVal - b.opacity) * 0.14;
    }

    // True circle-circle elastic collisions between floating specimens!
    const restitution = 0.82;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r + 3;

        if (dist > 0.001 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const totalMass = a.mass + b.mass;

          // Separate overlapping bodies proportionally to mass
          a.x -= nx * overlap * (b.mass / totalMass);
          a.y -= ny * overlap * (b.mass / totalMass);
          b.x += nx * overlap * (a.mass / totalMass);
          b.y += ny * overlap * (a.mass / totalMass);

          // Relative velocity along collision normal
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;

          if (velAlongNormal < 0) {
            const impulse = (-(1 + restitution) * velAlongNormal) / (1 / a.mass + 1 / b.mass);
            const ix = impulse * nx;
            const iy = impulse * ny;
            a.vx -= ix / a.mass;
            a.vy -= iy / a.mass;
            b.vx += ix / b.mass;
            b.vy += iy / b.mass;

            // Transfer gentle tangential spin on bump
            const spinKick = (rvx * -ny + rvy * nx) * 0.28;
            a.vAngle = Math.max(-2.4, Math.min(2.4, a.vAngle - spinKick));
            b.vAngle = Math.max(-2.4, Math.min(2.4, b.vAngle + spinKick));
          }
        }
      }
    }

    // Apply GPU-accelerated transforms
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      b.el.style.opacity = b.opacity.toFixed(3);
      b.el.style.transform =
        `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) ` +
        `translate(-50%, -50%) rotate(${b.angle.toFixed(1)}deg) scale(${b.scale.toFixed(3)})`;
    }
  }

  /* ========================================================================
     4. 2-Stage Choreography, Rolling Orb Physics & Render Loop
     ======================================================================== */
  const state = {
    theme: 'moss',
    stageName: 'welcome', // 'welcome' | 'detail'
    stageVal: 0.0,
    targetStageVal: 0.0,
    modeVal: 0.0,
    targetModeVal: 0.0,
    orbPos: { x: 0.34, y: -0.32 },
    targetPos: { x: 0.56, y: 0.16 },
    orbVel: { x: 0.012, y: 0.022 },
    orbRadius: 0.07,
    targetRadius: 0.22,
    dragging: false,
    dragStartY: 0,
    startTime: performance.now(),
    introStart: performance.now(),
    rollExtra: 0,
    lastTexW: 0,
    lastTexH: 0,
    lastTexMode: ''
  };

  function setStage(nextStage) {
    state.stageName = nextStage;
    state.targetStageVal = nextStage === 'detail' ? 1.0 : 0.0;
    document.body.setAttribute('data-stage', nextStage);
    detailStage.setAttribute('aria-hidden', nextStage === 'detail' ? 'false' : 'true');

    if (nextStage === 'detail') {
      state.targetPos = { x: 0.48, y: 0.50 };
      state.targetRadius = 0.115;
      launchZeroGSpecimens();
    } else {
      state.targetPos = { x: 0.55, y: 0.165 };
      state.targetRadius = 0.215;
    }
  }

  function triggerWelcomeIntro() {
    setStage('welcome');
    state.dragging = false;
    appScreen.classList.remove('is-ready');

    // Long-distance dolly-in swoop from bottom-left
    state.orbPos = { x: 0.26, y: -0.34 };
    state.orbVel = { x: 0.014, y: 0.024 };
    state.targetPos = { x: 0.55, y: 0.165 };
    state.orbRadius = 0.06;
    state.targetRadius = 0.215;
    state.introStart = performance.now();

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        appScreen.classList.add('is-ready');
      });
    });
  }

  function resize() {
    const rect = appScreen.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.floor(rect.width * dpr));
    const h = Math.max(2, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    if (state.lastTexW !== w || state.lastTexH !== h || state.lastTexMode !== state.theme) {
      updateWordmarkTexture(w, h, state.theme === 'void');
      state.lastTexW = w;
      state.lastTexH = h;
      state.lastTexMode = state.theme;
    }
  }

  let lastFrameTime = performance.now();

  function render() {
    resize();
    const now = performance.now();
    const dtNorm = Math.min(2.2, (now - lastFrameTime) / 16.67);
    lastFrameTime = now;

    const t = (now - state.startTime) * 0.001;
    const introAge = (now - state.introStart) * 0.001;

    // 2.35s cinematic long-distance dolly-stretch + 3D roll curve
    const introProgress = Math.min(1.0, Math.max(0.0, introAge / 2.35));
    const introEase = 1.0 - Math.pow(1.0 - introProgress, 4.0);
    const camZoom = 1.0 - Math.pow(1.0 - Math.min(1.0, introAge / 2.05), 3.6);

    const stretchBell = Math.sin(Math.min(1.0, introAge / 1.8) * Math.PI) * Math.pow(1.0 - introProgress, 1.4);
    const stretchX = 1.0 - stretchBell * 0.24;
    const stretchY = 1.0 + stretchBell * 0.36;

    const introRoll = (1.0 - Math.pow(1.0 - introProgress, 3.2)) * 4.6;
    const ambientRoll = introAge * 0.18;
    state.rollExtra += (state.orbVel.y * 5.0 - state.orbVel.x * 2.8);
    const totalRoll = introRoll + ambientRoll + state.rollExtra;
    const spinAngle = Math.pow(1.0 - introProgress, 3.0) * 2.25;

    state.modeVal += (state.targetModeVal - state.modeVal) * 0.07;
    state.stageVal += (state.targetStageVal - state.stageVal) * 0.075;

    // Orb target path: in Stage 1, gently rolls across the top curve of the moss dome (matching Frame 1 -> 2 -> 5!)
    let tx = state.targetPos.x;
    let ty = state.targetPos.y;
    if (!state.dragging) {
      if (state.stageName === 'welcome') {
        const arcAngle = Math.sin(t * 0.55) * 0.35;
        tx = 0.5 + Math.sin(arcAngle) * 0.24 * introEase;
        ty = 0.175 - (1.0 - Math.cos(arcAngle)) * 0.10 + Math.cos(t * 0.8) * 0.012 * introEase;
      } else {
        tx = state.targetPos.x + Math.sin(t * 0.7) * 0.018;
        ty = state.targetPos.y + Math.cos(t * 0.55) * 0.014;
      }
    }

    const k = state.dragging ? 0.20 : 0.055;
    const damp = state.dragging ? 0.72 : 0.84;
    state.orbVel.x = (state.orbVel.x + (tx - state.orbPos.x) * k) * damp;
    state.orbVel.y = (state.orbVel.y + (ty - state.orbPos.y) * k) * damp;
    state.orbPos.x += state.orbVel.x;
    state.orbPos.y += state.orbVel.y;
    state.orbRadius += (state.targetRadius - state.orbRadius) * 0.075;

    // Sync Stage 2 Loupe Ring DOM element with the WebGL optical lens position
    if (loupeRing) {
      loupeRing.style.left = `${(state.orbPos.x * 100).toFixed(2)}%`;
      loupeRing.style.top = `${((1.0 - state.orbPos.y) * 100).toFixed(2)}%`;
    }

    // Step zero-gravity space floating & collision physics in Stage 2
    stepZeroGPhysics(dtNorm);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textTexture);
    gl.uniform1i(U.textTex, 0);

    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.time, t);
    gl.uniform2f(U.orbPos, state.orbPos.x, state.orbPos.y);
    gl.uniform2f(U.orbVel, state.orbVel.x, state.orbVel.y);
    gl.uniform1f(U.orbRadius, state.orbRadius);
    gl.uniform1f(U.mode, state.modeVal);
    gl.uniform1f(U.stage, state.stageVal);
    gl.uniform1f(U.intro, introEase);
    gl.uniform1f(U.rollAngle, totalRoll);
    gl.uniform1f(U.spinAngle, spinAngle);
    gl.uniform2f(U.stretch, stretchX, stretchY);
    gl.uniform1f(U.camZoom, camZoom);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    requestAnimationFrame(render);
  }

  /* ========================================================================
     4. Pointer Drag, Swipe Up & UI Interactions
     ======================================================================== */
  function toUV(clientX, clientY) {
    const r = appScreen.getBoundingClientRect();
    return {
      x: Math.max(0.06, Math.min(0.94, (clientX - r.left) / r.width)),
      y: Math.max(0.06, Math.min(0.92, 1.0 - (clientY - r.top) / r.height))
    };
  }

  appScreen.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    state.dragging = true;
    const uv = toUV(e.clientX, e.clientY);
    state.dragStartY = uv.y;
    state.targetPos = uv;
    appScreen.setPointerCapture(e.pointerId);

    // In Stage 2, tapping sends a gentle zero-gravity impulse ripple through nearby floating specimens!
    if (state.stageName === 'detail') {
      const rect = appScreen.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      bodies.forEach((b) => {
        const dx = b.x - px;
        const dy = b.y - py;
        const d = Math.max(24, Math.hypot(dx, dy));
        if (d < 160) {
          const push = (1.0 - d / 160) * 4.2;
          b.vx += (dx / d) * push;
          b.vy += (dy / d) * push;
          b.vAngle += (Math.random() - 0.5) * 1.4;
        }
      });
    }
  });

  appScreen.addEventListener('pointermove', (e) => {
    const uv = toUV(e.clientX, e.clientY);
    if (state.dragging) {
      state.targetPos = uv;
    } else if (state.stageName === 'detail') {
      // Smoothly glide the magnifying glass loupe over specimens on hover
      state.targetPos = {
        x: Math.max(0.16, Math.min(0.84, uv.x)),
        y: Math.max(0.42, Math.min(0.86, uv.y))
      };
    }
  });

  function endDrag(e) {
    if (!state.dragging) return;
    const uv = toUV(e.clientX, e.clientY);
    const swipeDelta = uv.y - state.dragStartY;
    state.dragging = false;

    if (state.stageName === 'welcome' && swipeDelta > 0.16) {
      setStage('detail');
    } else if (state.stageName === 'detail' && swipeDelta < -0.22) {
      setStage('welcome');
    }
  }

  appScreen.addEventListener('pointerup', endDrag);
  appScreen.addEventListener('pointercancel', endDrag);

  // Clicking "Swipe up to focus" also transitions smoothly to Stage 2
  swipeHint?.addEventListener('click', () => setStage('detail'));

  // Clicking "Look closer" cycles cleanly back to Stage 1 with fresh entrance
  detailCta?.addEventListener('click', () => triggerWelcomeIntro());

  // Theme Switcher
  document.querySelectorAll('[data-theme-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-theme-select');
      state.theme = key;
      state.targetModeVal = key === 'void' ? 1.0 : 0.0;
      document.body.setAttribute('data-theme', key);
      document.querySelectorAll('[data-theme-select]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');

      if (swipeLabel) {
        swipeLabel.textContent = key === 'void' ? 'Swipe up to enter' : 'Swipe up to focus';
      }
      if (detailCta) {
        detailCta.textContent = key === 'void' ? 'Ask sabi' : 'Look closer';
      }
      if (window.SabiAndroid && typeof window.SabiAndroid.setWallpaperTheme === 'function') {
        window.SabiAndroid.setWallpaperTheme(key);
      }
      state.lastTexMode = '';
    });
  });

  // Replay intro button
  document.getElementById('replay-intro')?.addEventListener('click', triggerWelcomeIntro);

  // Native Android one-tap Live Wallpaper picker
  document.getElementById('set-wallpaper-btn')?.addEventListener('click', () => {
    if (window.SabiAndroid && typeof window.SabiAndroid.openLiveWallpaperPicker === 'function') {
      window.SabiAndroid.openLiveWallpaperPicker();
    }
  });

  // Detect native Android / HarmonyOS WebView shell (?app=1 or custom UA)
  const params = new URLSearchParams(window.location.search);
  if (params.get('app') === '1' || /SabiNativeApp/i.test(navigator.userAgent)) {
    document.body.classList.add('is-native-app');
    document.body.setAttribute('data-view', 'fullscreen');
  }

  // View toggle
  const viewBtn = document.getElementById('toggle-view');
  const viewLabel = document.getElementById('view-label');
  viewBtn?.addEventListener('click', () => {
    const isFull = document.body.getAttribute('data-view') === 'fullscreen';
    document.body.setAttribute('data-view', isFull ? 'device' : 'fullscreen');
    if (viewLabel) viewLabel.textContent = isFull ? '全屏预览' : '手机框预览';
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      state.lastTexMode = '';
    });
  }

  triggerWelcomeIntro();
  requestAnimationFrame(render);
})();
