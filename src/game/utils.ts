import * as THREE from "three";

/** 生成 Minecraft 风格的像素噪点贴图（NearestFilter，绝不模糊） */
export function pixelTexture(
  base: string,
  opts: {
    size?: number;
    noise?: number;
    repeat?: number;
    draw?: (ctx: CanvasRenderingContext2D, size: number) => void;
  } = {}
) {
  const size = opts.size ?? 16;
  const noise = opts.noise ?? 0.09;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = (Math.random() - 0.5) * noise;
      ctx.fillStyle = `rgba(${d > 0 ? 255 : 0},${d > 0 ? 255 : 0},${d > 0 ? 255 : 0},${Math.abs(d).toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  opts.draw?.(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapNearestFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat, opts.repeat);
  return t;
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** 帧率无关的指数插值 */
export const damp = (a: number, b: number, lambda: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-lambda * dt));

export type Key = [time: number, value: number];

/** 线性/平滑关键帧求值 */
export function track(keys: Key[], t: number, smoothing = true): number {
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      let k = (t - t0) / Math.max(1e-6, t1 - t0);
      if (smoothing) k = smooth(k);
      return lerp(v0, v1, k);
    }
  }
  return last[1];
}
