/**
 * Pure TypeScript synchronous RFC 8032 Ed25519 signature verifier.
 * Runs completely offline across Node.js, modern browsers, and Android WebView >= API 26
 * without depending on WebCrypto Ed25519 support or external packages.
 */

const P = (1n << 255n) - 19n;
const L = (1n << 252n) + 27742317777372353535851937790883648493n;

function mod(a: bigint, m: bigint = P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function powMod(base: bigint, exp: bigint, m: bigint = P): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b, m);
    e >>= 1n;
    b = mod(b * b, m);
  }
  return result;
}

function invMod(a: bigint): bigint {
  return powMod(a, P - 2n, P);
}

const D = mod(-121665n * invMod(121666n));
const I = powMod(2n, (P - 1n) / 4n);
const BY = mod(4n * invMod(5n));

function recoverX(y: bigint, x0: number): bigint | null {
  if (y >= P) return null;
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(D * y2 + 1n);
  const v3 = mod(v * v * v);
  const v7 = mod(v3 * v3 * v);
  let x = mod(u * v3 * powMod(mod(u * v7), (P - 5n) / 8n));
  const check = mod(v * x * x);
  if (check !== u) {
    if (mod(check + u) === 0n) {
      x = mod(x * I);
    } else {
      return null;
    }
  }
  if (mod(v * x * x) !== u) return null;
  if (x === 0n && x0 === 1) return null;
  if (Number(x & 1n) !== x0) x = P - x;
  return x;
}

const BX = recoverX(BY, 0)!;

interface ExtPoint {
  X: bigint;
  Y: bigint;
  Z: bigint;
  T: bigint;
}

const ZERO_POINT: ExtPoint = { X: 0n, Y: 1n, Z: 1n, T: 0n };
const BASE_POINT: ExtPoint = { X: BX, Y: BY, Z: 1n, T: mod(BX * BY) };

function pointAdd(p: ExtPoint, q: ExtPoint): ExtPoint {
  const A = mod((p.Y - p.X) * (q.Y - q.X));
  const B = mod((p.Y + p.X) * (q.Y + q.X));
  const C = mod(2n * p.T * q.T * D);
  const DD = mod(2n * p.Z * q.Z);
  const E = mod(B - A);
  const F = mod(DD - C);
  const G = mod(DD + C);
  const H = mod(B + A);
  return {
    X: mod(E * F),
    Y: mod(G * H),
    T: mod(E * H),
    Z: mod(F * G),
  };
}

function pointMul(s: bigint, point: ExtPoint): ExtPoint {
  let r = ZERO_POINT;
  let q = point;
  let k = s;
  while (k > 0n) {
    if (k & 1n) r = pointAdd(r, q);
    q = pointAdd(q, q);
    k >>= 1n;
  }
  return r;
}

function pointEqual(p: ExtPoint, q: ExtPoint): boolean {
  const xEq = mod(p.X * q.Z - q.X * p.Z) === 0n;
  const yEq = mod(p.Y * q.Z - q.Y * p.Z) === 0n;
  return xEq && yEq;
}

function fromLittleEndian(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    out = (out << 8n) + BigInt(bytes[i]!);
  }
  return out;
}

function decodePoint(bytes: Uint8Array): ExtPoint | null {
  if (bytes.length !== 32) return null;
  const copy = new Uint8Array(bytes);
  const x0 = (copy[31]! >> 7) & 1;
  copy[31] = copy[31]! & 0x7f;
  const y = fromLittleEndian(copy);
  const x = recoverX(y, x0);
  if (x === null) return null;
  return { X: x, Y: y, Z: 1n, T: mod(x * y) };
}

/* Pure-JS RFC 6234 SHA-512 */
const SHA512_K = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
];

const MASK64 = 0xffffffffffffffffn;
function rotr64(x: bigint, n: number): bigint {
  return ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK64;
}

export function sha512(input: Uint8Array): Uint8Array {
  const len = input.length;
  const rem = (len + 17) % 128;
  const padLen = len + 17 + (rem === 0 ? 0 : 128 - rem);
  const padded = new Uint8Array(padLen);
  padded.set(input);
  padded[len] = 0x80;
  const bitLen = BigInt(len) * 8n;
  for (let i = 0; i < 8; i++) {
    padded[padLen - 1 - i] = Number((bitLen >> BigInt(i * 8)) & 0xffn);
  }

  const h = [
    0x6a09e667f3bcc908n,
    0xbb67ae8584caa73bn,
    0x3c6ef372fe94f82bn,
    0xa54ff53a5f1d36f1n,
    0x510e527fade682d1n,
    0x9b05688c2b3e6c1fn,
    0x1f83d9abfb41bd6bn,
    0x5be0cd19137e2179n,
  ];

  const w = new Array<bigint>(80).fill(0n);
  for (let off = 0; off < padded.length; off += 128) {
    for (let i = 0; i < 16; i++) {
      let val = 0n;
      const base = off + i * 8;
      for (let j = 0; j < 8; j++) {
        val = (val << 8n) | BigInt(padded[base + j]!);
      }
      w[i] = val;
    }
    for (let i = 16; i < 80; i++) {
      const s0 = rotr64(w[i - 15]!, 1) ^ rotr64(w[i - 15]!, 8) ^ (w[i - 15]! >> 7n);
      const s1 = rotr64(w[i - 2]!, 19) ^ rotr64(w[i - 2]!, 61) ^ (w[i - 2]! >> 6n);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) & MASK64;
    }

    let [a, b, c, d, e, f, g, hh] = h as [
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
    ];
    for (let i = 0; i < 80; i++) {
      const S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA512_K[i]! + w[i]!) & MASK64;
      const S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) & MASK64;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) & MASK64;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & MASK64;
    }

    h[0] = (h[0]! + a) & MASK64;
    h[1] = (h[1]! + b) & MASK64;
    h[2] = (h[2]! + c) & MASK64;
    h[3] = (h[3]! + d) & MASK64;
    h[4] = (h[4]! + e) & MASK64;
    h[5] = (h[5]! + f) & MASK64;
    h[6] = (h[6]! + g) & MASK64;
    h[7] = (h[7]! + hh) & MASK64;
  }

  const out = new Uint8Array(64);
  for (let i = 0; i < 8; i++) {
    const word = h[i]!;
    for (let j = 0; j < 8; j++) {
      out[i * 8 + (7 - j)] = Number((word >> BigInt(j * 8)) & 0xffn);
    }
  }
  return out;
}

export function verifyEd25519(
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  const A = decodePoint(publicKey);
  if (!A) return false;
  const Rbytes = signature.subarray(0, 32);
  const R = decodePoint(Rbytes);
  if (!R) return false;
  const S = fromLittleEndian(signature.subarray(32, 64));
  if (S >= L) return false;

  const digestInput = new Uint8Array(64 + message.length);
  digestInput.set(Rbytes, 0);
  digestInput.set(publicKey, 32);
  digestInput.set(message, 64);
  const k = mod(fromLittleEndian(sha512(digestInput)), L);

  const lhs = pointMul(S, BASE_POINT);
  const rhs = pointAdd(R, pointMul(k, A));
  return pointEqual(lhs, rhs);
}
