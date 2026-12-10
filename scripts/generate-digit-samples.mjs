import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { digitFeatures } from "../src/scanner/digitFeatures.ts";

// MNIST by Yann LeCun, Corinna Cortes, and Christopher J.C. Burges.
// https://github.com/cvdfoundation/mnist
const [imagePath, labelPath] = process.argv.slice(2);
if (!imagePath || !labelPath) {
  throw new Error("Pass the MNIST training image and label gzip paths.");
}
const images = gunzipSync(readFileSync(imagePath));
const labels = gunzipSync(readFileSync(labelPath));
const samples = Array.from({ length: 10 }, () => []);
for (let i = 0; i < labels.length - 8; i++) {
  const group = samples[labels[8 + i]];
  if (group.length === 1600 * 24) continue;
  const bitmap = images.subarray(16 + i * 784, 16 + (i + 1) * 784);
  group.push(...digitFeatures(bitmap, 28, 28));
}
writeFileSync("src/scanner/digits.bin", Buffer.from(samples.flat()));
