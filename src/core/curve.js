// Curves, gradients and easing that mirror Godot's Curve / Gradient / ease().

/** Godot's `ease(x, curve)` as used by AnimationPlayer key transitions. */
export function ease(x, c) {
  if (x < 0) x = 0;
  else if (x > 1) x = 1;
  if (c > 0) {
    return c < 1 ? 1 - Math.pow(1 - x, 1 / c) : Math.pow(x, c);
  } else if (c < 0) {
    return x < 0.5
      ? Math.pow(x * 2, -c) * 0.5
      : (1 - Math.pow(1 - (x - 0.5) * 2, -c)) * 0.5 + 0.5;
  }
  return 0;
}

/**
 * Godot-style Curve: points are [x, y, leftTangent, rightTangent] and segments
 * are cubic beziers built from the tangents (same maths as Curve.sample()).
 */
export class Curve {
  constructor(points) {
    this.p = points.map((p) => [p[0], p[1], p[2] || 0, p[3] || 0]);
  }
  sample(x) {
    const p = this.p;
    const n = p.length;
    if (n === 0) return 0;
    if (n === 1 || x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (i < n - 2 && x > p[i + 1][0]) i++;
    const a = p[i];
    const b = p[i + 1];
    const d = b[0] - a[0];
    if (d <= 1e-6) return b[1];
    const t = (x - a[0]) / d;
    const y1 = a[1] + (d / 3) * a[3];
    const y2 = b[1] - (d / 3) * b[2];
    const mt = 1 - t;
    return mt * mt * mt * a[1] + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * b[1];
  }
}

/** Shorthand: curve([0, 1], [1, 0, -1.8]) */
export const curve = (...points) => new Curve(points);

/** Straight-line segments through the given [x, y] points. */
export function linear(...pts) {
  const out = pts.map((p) => [p[0], p[1], 0, 0]);
  for (let i = 0; i < out.length - 1; i++) {
    const s = (out[i + 1][1] - out[i][1]) / Math.max(out[i + 1][0] - out[i][0], 1e-6);
    out[i][3] = s;
    out[i + 1][2] = s;
  }
  return new Curve(out);
}

/** Colour ramp. Stops are [offset, [r, g, b]] holding raw (un-linearised) values, like Godot's particle COLOR. */
export class Gradient {
  constructor(stops) {
    this.stops = stops;
  }
  sample(t, out) {
    const s = this.stops;
    const n = s.length;
    if (t <= s[0][0]) return copy3(out, s[0][1]);
    if (t >= s[n - 1][0]) return copy3(out, s[n - 1][1]);
    let i = 0;
    while (i < n - 2 && t > s[i + 1][0]) i++;
    const a = s[i];
    const b = s[i + 1];
    const k = (t - a[0]) / Math.max(b[0] - a[0], 1e-6);
    out[0] = a[1][0] + (b[1][0] - a[1][0]) * k;
    out[1] = a[1][1] + (b[1][1] - a[1][1]) * k;
    out[2] = a[1][2] + (b[1][2] - a[1][2]) * k;
    return out;
  }
}

function copy3(out, c) {
  out[0] = c[0];
  out[1] = c[1];
  out[2] = c[2];
  return out;
}

export const gradient = (...stops) => new Gradient(stops);
