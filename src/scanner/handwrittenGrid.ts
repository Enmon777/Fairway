import { digitFeatures } from "./digitFeatures";
import sampleUrl from "./digits.bin?url";
import type { GridCell, GridRow, OcrDocument } from "./scanningTypes";

const bitCounts = Uint8Array.from(
  { length: 256 },
  (_, value) => value.toString(2).replaceAll("0", "").length,
);

// This format has a wide name column, Out and Initial before hole 10,
// and In, Total, Handicap and Net after hole 18.
const edges = [
  0, 0.174, 0.207, 0.24, 0.273, 0.306, 0.339, 0.373, 0.407, 0.441, 0.475, 0.519,
  0.552, 0.585, 0.619, 0.651, 0.683, 0.715, 0.747, 0.779, 0.811, 0.843, 0.887,
  0.93, 0.965, 1,
];
const scoreColumns = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20,
];
type ReadName = (image: HTMLCanvasElement) => Promise<GridCell[]>;

export async function readHandwrittenGrid(
  image: Blob,
  readName: ReadName,
): Promise<OcrDocument | null> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  const green = (x: number, y: number) => {
    const i = 4 * (Math.round(y) * width + Math.round(x));
    return data[i + 1] > data[i] + 18 && data[i + 1] > data[i + 2] - 3;
  };
  const gray = (x: number, y: number) => {
    const i = 4 * (Math.round(y) * width + Math.round(x));
    return (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
  };
  const runs = (
    length: number,
    predicate: (position: number) => boolean,
    gap: number,
  ) => {
    const found: { start: number; end: number }[] = [];
    for (let i = 0; i < length; i++) {
      if (!predicate(i)) continue;
      const last = found.at(-1);
      if (last && i - last.end <= gap) last.end = i;
      else found.push({ start: i, end: i });
    }
    return found;
  };
  const samples = [0.25, 0.32, 0.4, 0.48, 0.56, 0.64, 0.72].flatMap(
    (fraction) => {
      const x = Math.round(width * fraction);
      const stripes = runs(
        height,
        (y) => green(x, y),
        Math.max(2, height * 0.008),
      ).filter(
        ({ start, end }) =>
          end - start > height * 0.017 && end - start < height * 0.09,
      );
      const pair = stripes
        .flatMap((heading) => stripes.map((par) => ({ heading, par })))
        .find(({ heading, par }) => {
          const separation = (par.start - heading.end) / (par.end - par.start);
          return (
            separation > 7 &&
            separation < 13 &&
            par.start > height * 0.4 &&
            par.end < height * 0.94 &&
            par.end - par.start > (heading.end - heading.start) * 0.82
          );
        });
      return pair ? [{ x, ...pair }] : [];
    },
  );
  if (samples.length < 3) return null;
  const first = samples[0];
  const last = samples.at(-1)!;
  const parSlope = (last.par.start - first.par.start) / (last.x - first.x);
  const headingSlope =
    (last.heading.start - first.heading.start) / (last.x - first.x);
  const parY = (x: number) => first.par.start + (x - first.x) * parSlope;
  const headingY = (x: number) =>
    first.heading.start + (x - first.x) * headingSlope;
  if (
    samples.some(({ x, par }) => Math.abs(parY(x) - par.start) > height * 0.012)
  )
    return null;
  const stripeHeight = samples
    .map(({ par }) => par.end - par.start)
    .sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  const stripeWidth = (yAt: (x: number) => number) =>
    runs(
      width,
      (x) => green(x, yAt(x) + stripeHeight * 0.44),
      Math.max(4, width * 0.032),
    ).find(
      ({ start, end }) =>
        start < first.x && end > last.x && end - start > width * 0.45,
    );
  const atPar = stripeWidth(parY);
  const atHeading = stripeWidth(headingY);
  if (!atPar || !atHeading) return null;
  const span = atPar.end - atPar.start;
  const inset = span * 0.017;
  const middle = (atPar.start + atPar.end) / 2;
  const bandSeparation = parY(middle) - headingY(middle);
  const leftAt = (offset: number) =>
    atPar.start +
    inset +
    ((atHeading.start - atPar.start) * offset) / bandSeparation;
  const rightAt = (offset: number) =>
    atPar.end - inset + ((atHeading.end - atPar.end) * offset) / bandSeparation;
  const xAt = (column: number, offset: number) =>
    leftAt(offset) + edges[column] * (rightAt(offset) - leftAt(offset));

  // Fit each horizontal boundary independently. The row lines fan out
  // slightly in a photograph taken at an angle.
  const boundaries = Array.from({ length: 5 }, (_, index) => {
    const estimate = (4 - index) * stripeHeight * 1.19;
    const locate = (from: number, to: number) => {
      let best = { offset: estimate, contrast: -Infinity };
      for (
        let offset = Math.round(estimate - stripeHeight * 0.3);
        offset <= estimate + stripeHeight * 0.3;
        offset++
      ) {
        let contrast = 0;
        for (let fraction = from; fraction <= to; fraction += 0.009) {
          const x = atPar.start + span * fraction;
          const y = parY(x) - offset;
          contrast += (gray(x, y - 3) + gray(x, y + 3)) / 2 - gray(x, y);
        }
        if (contrast > best.contrast) best = { offset, contrast };
      }
      return best.offset;
    };
    if (index === 4) return () => 0;
    const left = locate(0.12, 0.4);
    const right = locate(0.6, 0.88);
    return (x: number) =>
      left + ((right - left) * ((x - atPar.start) / span - 0.26)) / 0.48;
  });

  const columnLines = boundaries.slice(0, -1).map((boundary, row) =>
    edges.map((_, column) => {
      const offset = (boundary(middle) + boundaries[row + 1](middle)) / 2;
      const estimate = xAt(column, offset);
      if (column === 0 || column === edges.length - 1) return estimate;
      const search = Math.round(span * 0.011);
      let best = { x: estimate, strength: 0 };
      for (let shift = -search; shift <= search; shift++) {
        const x = estimate + shift;
        const top = parY(x) - boundary(x);
        const bottom = parY(x) - boundaries[row + 1](x);
        let strength = 0;
        for (let y = Math.ceil(top + 5); y < bottom - 5; y += 2) {
          const slope =
            (xAt(column, offset + 10) - xAt(column, offset - 10)) / 20;
          const along = x + ((top + bottom) / 2 - y) * slope;
          const contrast =
            (gray(along - 2, y) + gray(along + 2, y)) / 2 - gray(along, y);
          if (contrast > 14) strength += 1;
        }
        strength -= Math.abs(shift) * 0.18;
        if (strength > best.strength) best = { x, strength };
      }
      return best.x;
    }),
  );

  function cell(row: number, column: number) {
    const left = columnLines[row][column];
    const right = columnLines[row][column + 1];
    const pad = Math.max(3, (right - left) * (column === 0 ? 0.048 : 0.12));
    const result = document.createElement("canvas");
    result.width = Math.max(1, Math.round(right - left - 2 * pad));
    result.height = Math.max(
      1,
      Math.round(boundaries[row](middle) - boundaries[row + 1](middle) - 6),
    );
    const ctx = result.getContext("2d")!;
    const pixels = ctx.createImageData(result.width, result.height);
    const ink = new Uint8Array(result.width * result.height);
    for (let y = 0; y < result.height; y++) {
      for (let x = 0; x < result.width; x++) {
        const sourceX = left + pad + x;
        const sourceY = parY(sourceX) - boundaries[row](sourceX) + 3 + y;
        const value = gray(sourceX, sourceY);
        const i = y * result.width + x;
        ink[i] = Math.min(255, Math.max(0, (186 - value) * 5));
        const output = column === 0 ? value : 255 - ink[i];
        pixels.data.set([output, output, output, 255], i * 4);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return { image: result, ink };
  }

  const response = await fetch(sampleUrl);
  if (!response.ok) return null;
  const examples = new Uint8Array(await response.arrayBuffer());
  const rows: GridRow[] = [];
  for (let row = 0; row < 4; row++) {
    const nameCell = cell(row, 0);
    const scores = [];
    for (const column of scoreColumns) {
      const { image, ink } = cell(row, column);
      scores.push(readScore(image, ink, examples));
    }
    if (!scores.some(Boolean)) continue;
    const candidates = await readName(nameCell.image);
    // A wide gap often separates a first name from the handwritten initial.
    const gaps = runs(
      nameCell.image.width,
      (x) => {
        let count = 0;
        for (let y = 0; y < nameCell.image.height; y++)
          count += Number(nameCell.ink[y * nameCell.image.width + x] >= 100);
        return count < 2;
      },
      1,
    );
    const gap = gaps
      .filter(
        ({ start, end }) =>
          start > nameCell.image.width * 0.3 &&
          end < nameCell.image.width * 0.85 &&
          end - start > nameCell.image.width * 0.06,
      )
      .sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (gap) {
      const firstName = document.createElement("canvas");
      firstName.width = gap.start;
      firstName.height = nameCell.image.height;
      firstName.getContext("2d")!.drawImage(nameCell.image, 0, 0);
      candidates.push(...(await readName(firstName)));
    }
    const names = [
      ...new Set(
        candidates
          .map(({ text }) => text.replace(/[^\p{L}\p{M} .'-]+/gu, "").trim())
          .filter((text) => /\p{L}{3}/u.test(text)),
      ),
    ];
    const totals = [];
    for (const column of [10, 21, 22]) {
      const { image, ink } = cell(row, column);
      totals.push(readScore(image, ink, examples, true));
    }
    rows.push({
      name: names[0] ?? "",
      nameAlternatives: names.slice(1),
      scores,
      totals,
    });
  }
  if (!rows.length) return null;
  return {
    text: rows
      .map(({ name, scores }) =>
        [name, ...scores.map((score) => score?.text ?? "")].join(" "),
      )
      .join("\n"),
    words: [],
    grid: rows,
  };
}

function hasInk(ink: Uint8Array, height: number) {
  return (
    ink.reduce((count, pixel) => count + Number(pixel >= 100), 0) >=
    height * 1.15
  );
}

function readScore(
  image: HTMLCanvasElement,
  ink: Uint8Array,
  examples: Uint8Array,
  subtotal = false,
): GridCell | null {
  const { width, height } = image;
  if (!hasInk(ink, height)) return null;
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
  if (bottom - top < height * 0.22 || right - left < 2) return null;
  if (subtotal || right - left > (bottom - top) * 0.84) {
    const segments: { left: number; right: number }[] = [];
    for (let x = left; x <= right; x++) {
      let count = 0;
      for (let y = top; y <= bottom; y++)
        count += Number(ink[y * width + x] >= 100);
      if (count < 2) continue;
      const last = segments.at(-1);
      if (last && x - last.right <= 2) last.right = x;
      else segments.push({ left: x, right: x });
    }
    const digits = segments.filter(
      (segment) => segment.right - segment.left >= 2,
    );
    if (digits.length >= 2 && digits.length <= (subtotal ? 3 : 2)) {
      const recognized = digits.map((segment) => {
        const part = new Uint8Array(ink.length);
        for (let y = top; y <= bottom; y++) {
          const start = y * width + segment.left;
          part.set(ink.subarray(start, y * width + segment.right + 1), start);
        }
        return recognizeDigit(part, width, height, examples);
      });
      const text = recognized.map((digit) => digit?.text ?? "").join("");
      if (
        text.length === digits.length &&
        (subtotal || /^(?:[12][0-9]|30)$/.test(text))
      )
        return {
          text,
          confidence: Math.min(...recognized.map((digit) => digit!.confidence)),
        };
    }
    if (subtotal) return null;
  }
  const digit = recognizeDigit(ink, width, height, examples);
  return digit?.text === "0" ? null : digit;
}

function recognizeDigit(
  ink: Uint8Array,
  width: number,
  height: number,
  examples: Uint8Array,
): GridCell | null {
  const features = digitFeatures(ink, width, height);
  const nearest = Array.from({ length: 10 }, () => [192, 192, 192]);
  for (let offset = 0; offset < examples.length; offset += 24) {
    const group = nearest[Math.floor(offset / (24 * 1600))];
    let distance = 0;
    for (let i = 0; i < features.length; i++)
      distance += bitCounts[features[i] ^ examples[offset + i]];
    if (distance >= group[2]) continue;
    group[2] = distance;
    group.sort((a, b) => a - b);
  }
  const choices = nearest
    .map((distances, digit) => ({
      digit,
      distance: (distances[0] + distances[1] + distances[2]) / 3,
    }))
    .sort((a, b) => a.distance - b.distance);
  const [best, next] = choices;
  if (best.distance > 78) return null;
  const margin = next.distance - best.distance;
  return {
    text: String(best.digit),
    confidence: Math.min(95, 60 + margin * 2),
    alternate: next.digit !== 0 && margin <= 4 ? String(next.digit) : undefined,
  };
}
