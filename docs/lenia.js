"use strict";

(() => {
  // A separable radix-2 FFT for periodic convolution on the demo board.
  class FourierGrid {
    constructor(side) {
      if (!Number.isInteger(side) || side < 2 || (side & (side - 1))) {
        throw new RangeError("The board width must be a power of two.");
      }
      this.side = side;
      const bits = Math.log2(side);
      this.reversed = Uint32Array.from({ length: side }, (_, i) => {
        let reversed = 0;
        for (let bit = 0; bit < bits; bit++) {
          reversed = (reversed << 1) | (i & 1);
          i >>>= 1;
        }
        return reversed;
      });
      this.cos = Float64Array.from({ length: side / 2 }, (_, i) => Math.cos(2 * Math.PI * i / side));
      this.sin = Float64Array.from({ length: side / 2 }, (_, i) => Math.sin(2 * Math.PI * i / side));
    }

    transformLine(real, imag, start, stride, inverse) {
      const { side, reversed, cos, sin } = this;
      for (let i = 0; i < side; i++) {
        const j = reversed[i];
        if (j <= i) continue;
        const a = start + stride * i;
        const b = start + stride * j;
        let saved = real[a];
        real[a] = real[b];
        real[b] = saved;
        saved = imag[a];
        imag[a] = imag[b];
        imag[b] = saved;
      }
      for (let length = 2; length <= side; length *= 2) {
        const half = length / 2;
        const angleStep = side / length;
        for (let base = 0; base < side; base += length) {
          for (let k = 0; k < half; k++) {
            const a = start + stride * (base + k);
            const b = a + stride * half;
            const cosAngle = cos[k * angleStep];
            const sinAngle = inverse ? sin[k * angleStep] : -sin[k * angleStep];
            const re = cosAngle * real[b] - sinAngle * imag[b];
            const im = sinAngle * real[b] + cosAngle * imag[b];
            real[b] = real[a] - re;
            imag[b] = imag[a] - im;
            real[a] += re;
            imag[a] += im;
          }
        }
      }
    }

    transform(real, imag, inverse = false) {
      for (let i = 0; i < this.side; i++) this.transformLine(real, imag, i * this.side, 1, inverse);
      for (let i = 0; i < this.side; i++) this.transformLine(real, imag, i, this.side, inverse);
    }
  }

  class World {
    constructor(side, rule) {
      if (side <= 2 * rule.radius) throw new RangeError("The board must be wider than twice the kernel radius.");
      this.fft = new FourierGrid(side);
      this.side = side;
      this.state = new Float64Array(side * side);
      this.real = new Float64Array(this.state.length);
      this.imag = new Float64Array(this.state.length);
      this.kernelReal = new Float64Array(this.state.length);
      this.kernelImag = new Float64Array(this.state.length);
      this.updates = 0;
      this.elapsed = 0;
      this.configure(rule);
    }

    configure(rule) {
      const { side } = this;
      if (side <= 2 * rule.radius) throw new RangeError("The radius is too large for this board.");
      const old = this.rule;
      const sameKernel = old && old.radius === rule.radius && old.kernel === rule.kernel &&
        old.peaks.length === rule.peaks.length && old.peaks.every((value, index) => value === rule.peaks[index]);
      this.rule = { ...rule, peaks: [...rule.peaks] };
      if (sameKernel) return;
      this.kernelReal.fill(0);
      this.kernelImag.fill(0);
      let mass = 0;
      for (let row = 0; row < side; row++) {
        for (let col = 0; col < side; col++) {
          const radius = Math.hypot(Math.min(row, side - row), Math.min(col, side - col)) / rule.radius;
          if (radius >= 1) continue;
          const band = radius * rule.peaks.length;
          const ring = Math.floor(band);
          const local = band - ring;
          const profile = 4 * local * (1 - local);
          const core = rule.kernel === "gaussian"
            ? Math.exp(-0.5 * ((local - 0.5) / 0.15) ** 2)
            : rule.kernel === "bump"
              ? (profile > 0 ? Math.exp(4 - 4 / profile) : 0)
              : profile ** 4;
          const weight = rule.peaks[ring] * core;
          this.kernelReal[row * side + col] = weight;
          mass += weight;
        }
      }
      if (!(mass > 0)) throw new RangeError("The kernel needs positive weight.");
      for (let i = 0; i < this.kernelReal.length; i++) this.kernelReal[i] /= mass;
      this.fft.transform(this.kernelReal, this.kernelImag);
    }

    plant(row, col, seed) {
      const [height, width] = seed.shape;
      for (let i = 0; i < height; i++) {
        for (let j = 0; j < width; j++) {
          const y = (row + i - Math.floor(height / 2) + this.side) % this.side;
          const x = (col + j - Math.floor(width / 2) + this.side) % this.side;
          const offset = y * this.side + x;
          this.state[offset] = Math.max(this.state[offset], seed.cells[i * width + j]);
        }
      }
    }

    step() {
      const { state, real, imag, kernelReal, kernelImag, rule, fft } = this;
      real.set(state);
      imag.fill(0);
      fft.transform(real, imag);
      for (let i = 0; i < real.length; i++) {
        const re = real[i] * kernelReal[i] - imag[i] * kernelImag[i];
        imag[i] = real[i] * kernelImag[i] + imag[i] * kernelReal[i];
        real[i] = re;
      }
      fft.transform(real, imag, true);
      for (let i = 0; i < real.length; i++) {
        const z = (real[i] / state.length - rule.mu) / rule.sigma;
        const growth = rule.growth === "gaussian"
          ? 2 * Math.exp(-0.5 * z * z) - 1
          : 2 * Math.max(0, 1 - z * z / 9) ** 4 - 1;
        state[i] = Math.min(1, Math.max(0, state[i] + growth * rule.dt));
      }
      this.updates++;
      this.elapsed += rule.dt;
    }

    clear() {
      this.state.fill(0);
      this.updates = 0;
      this.elapsed = 0;
    }
  }

  globalThis.LeniaWorld = World;
})();
