export function digitFeatures(ink: Uint8Array, width: number, height: number) {
  let left = width,
    right = 0,
    top = height,
    bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (ink[y * width + x] < 100) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const features = new Uint8Array(24);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 12; x++) {
      let total = 0;
      for (const dy of [0.25, 0.75]) {
        for (const dx of [0.25, 0.75]) {
          const sx = Math.floor(left + ((right - left + 1) * (x + dx)) / 12);
          const sy = Math.floor(top + ((bottom - top + 1) * (y + dy)) / 16);
          total += ink[sy * width + sx] ?? 0;
        }
      }
      const bit = y * 12 + x;
      if (total >= 380) features[bit >> 3] |= 1 << (bit % 8);
    }
  }
  return features;
}
