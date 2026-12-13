"use client";

import { useEffect, useRef, useState } from "react";

/*
 * The hero's moving particle ring (reference: a looping video of a dotted rosette that breathes and turns; rebuilt here as a
 * WebGL point field, no video and no copied asset). Each ring stands for one of the largest spenders of the latest day: its
 * point count follows the square root of the dollars it could pull (`weights`, 0..1). Points are drawn additively in
 * Robinhood Chain green on black.
 *
 * Performance and access: the canvas is created only on the client, renders at most at device pixel ratio 1.75, pauses when
 * the hero is off screen or the tab is hidden, and draws one still frame under prefers-reduced-motion. The pause button stops
 * it for good (the reference has the same control). Without JS the CSS still image behind it is the picture.
 */

const VERT = `
attribute vec3 p;
uniform float t;
uniform vec2 res;
uniform float scale;
uniform float cx;
uniform vec4 radii;
uniform float radius4;
varying float vA;
void main() {
  float a = p.x;
  float ring = floor(p.y + 0.5);
  float seed = p.z;
  float base = ring < 0.5 ? radii.x : ring < 1.5 ? radii.y : ring < 2.5 ? radii.z : ring < 3.5 ? radii.w : radius4;
  float lobes = 6.0 + ring;
  float wob = 0.13 * sin(lobes * a + t * 0.55 + ring * 1.7) + 0.045 * sin(3.0 * a - t * 0.37 + ring);
  float breathe = 1.0 + 0.035 * sin(t * 0.8 + ring * 0.9);
  float thick = (fract(seed * 43.758) - 0.5) * (0.06 + 0.02 * ring);
  float r = base * (1.0 + wob) * breathe + thick;
  float spin = t * (0.05 + 0.018 * ring) * (mod(ring, 2.0) < 0.5 ? 1.0 : -1.0);
  float ang = a + spin;
  vec3 q = vec3(cos(ang) * r, sin(ang) * r, 0.0);
  q.z = sin(ang * 2.0 + t * 0.4 + ring) * 0.14 * r + (fract(seed * 7.13) - 0.5) * 0.05;
  float tilt = 0.32 + 0.06 * sin(t * 0.21);
  float yz = q.y * cos(tilt) - q.z * sin(tilt);
  float zz = q.y * sin(tilt) + q.z * cos(tilt);
  float persp = 1.0 / (1.6 - zz);
  vec2 pos = vec2(q.x, yz) * persp * scale;
  pos.x += cx;
  gl_Position = vec4(pos.x / res.x * 2.0, pos.y / res.y * 2.0, 0.0, 1.0);
  gl_PointSize = (1.2 + 1.9 * fract(seed * 91.7)) * persp * (res.y / 860.0) * 1.35;
  vA = (0.35 + 0.65 * fract(seed * 17.3)) * clamp(persp * 1.1, 0.4, 1.0);
}
`;

const FRAG = `
precision mediump float;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float m = smoothstep(0.5, 0.15, length(d));
  gl_FragColor = vec4(0.8 * m * vA, 1.0 * m * vA, 0.0, m * vA);
}
`;

export function HeroRing({ weights, className = "hero-canvas", align = "center", still = false }: { weights: number[]; className?: string; align?: "center" | "right"; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const key = weights.map((w) => w.toFixed(3)).join(",");

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) {
      setFailed(true);
      return;
    }
    const ws = key.split(",").map(Number).filter((w) => w > 0);
    const rings = ws.length ? ws.slice(0, 5) : [1];
    const small = window.innerWidth < 760;
    const total = small ? 5200 : 9500;
    const share = rings.map((w) => Math.sqrt(w));
    const sum = share.reduce((a, b) => a + b, 0);
    const data: number[] = [];
    rings.forEach((_, ring) => {
      const n = Math.max(500, Math.round((share[ring] / sum) * total));
      for (let i = 0; i < n; i++) data.push(Math.random() * Math.PI * 2, ring, Math.random());
    });
    const count = data.length / 3;

    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFailed(true);
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    const uT = gl.getUniformLocation(prog, "t");
    const uRes = gl.getUniformLocation(prog, "res");
    const uScale = gl.getUniformLocation(prog, "scale");
    const uCx = gl.getUniformLocation(prog, "cx");
    const uRadii = gl.getUniformLocation(prog, "radii");
    const uR4 = gl.getUniformLocation(prog, "radius4");
    const radii = [0.34, 0.5, 0.66, 0.82, 0.97];
    gl.uniform4f(uRadii, radii[0], radii[1], radii[2], radii[3]);
    gl.uniform1f(uR4, radii[4]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, w / 2, h / 2);
      const s = Math.min(w, h) * (w < 760 ? 0.5 : 0.42);
      gl.uniform1f(uScale, s);
      gl.uniform1f(uCx, align === "right" && w >= 1024 ? w * 0.18 : 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const reduce = still || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let visible = true;
    let raf = 0;
    let t = 12;
    let last = performance.now();
    const draw = () => {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uT, t);
      gl.drawArrays(gl.POINTS, 0, count);
    };
    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!pausedRef.current) t += dt;
      draw();
      if (visible && !reduce && !document.hidden && !pausedRef.current) raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf && visible && !reduce && !document.hidden && !pausedRef.current) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    draw();
    canvas.dataset.ready = "1";
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      kick();
    });
    io.observe(canvas);
    const onVis = () => kick();
    document.addEventListener("visibilitychange", onVis);
    const poll = setInterval(kick, 400);
    kick();
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(poll);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [key, align, still]);

  return (
    <>
      {!failed ? <canvas ref={ref} className={className} aria-hidden="true" data-testid="hero-ring" /> : null}
      {still ? null : (
      <button
        type="button"
        className="pausebtn absolute bottom-6 right-[var(--gutter)] z-10"
        aria-label={paused ? "Play the animation" : "Pause the animation"}
        aria-pressed={paused}
        onClick={() => setPaused((v) => !v)}
        data-testid="ring-pause"
      >
        {paused ? (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            <path d="M3 1.5l7 4.5-7 4.5z" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            <rect x="2.5" y="1.5" width="2.4" height="9" />
            <rect x="7.1" y="1.5" width="2.4" height="9" />
          </svg>
        )}
      </button>
      )}
    </>
  );
}
