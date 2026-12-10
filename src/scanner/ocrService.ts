import { readHandwrittenGrid } from "./handwrittenGrid";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import languagePath from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";
import type { OcrProvider } from "./scanningTypes";
export const browserOcr: OcrProvider = {
  async recognize(image, onProgress) {
    const { createWorker, PSM } = await import("tesseract.js");
    let rejectWorker: (reason: Error) => void = () => {};
    const workerError = new Promise<never>((_, reject) => {
      rejectWorker = reject;
    });
    const start = createWorker("eng", 1, {
      workerPath,
      corePath,
      langPath: languagePath.slice(0, languagePath.lastIndexOf("/")),
      workerBlobURL: false,
      errorHandler: (error) => rejectWorker(new Error(String(error))),
      logger: (event) => {
        if (event.status === "recognizing text") onProgress(event.progress);
      },
    });
    const timeout = window.setTimeout(
      () => rejectWorker(new Error("The OCR engine timed out.")),
      45000,
    );
    let worker: Awaited<typeof start> | undefined;
    try {
      worker = await Promise.race([start, workerError]);
      await Promise.race([
        worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
          user_defined_dpi: "300",
        }),
        workerError,
      ]);
      const grid = await Promise.race([
        readHandwrittenGrid(image, async (cell) => {
          const variants = [];
          for (const { scale, mode, filter } of [
            { scale: 1, mode: PSM.SINGLE_LINE, filter: "contrast(3)" },
            { scale: 1, mode: PSM.RAW_LINE, filter: "contrast(3)" },
            { scale: 2, mode: PSM.SINGLE_LINE, filter: "contrast(2)" },
            { scale: 2, mode: PSM.RAW_LINE, filter: "none" },
            { scale: 1, mode: PSM.SINGLE_WORD, filter: "none" },
          ]) {
            await worker!.setParameters({ tessedit_pageseg_mode: mode });
            const padded = document.createElement("canvas");
            padded.width = cell.width * scale + 40;
            padded.height = cell.height * scale + 40;
            const context = padded.getContext("2d")!;
            context.fillStyle = "white";
            context.fillRect(0, 0, padded.width, padded.height);
            context.filter = filter;
            context.drawImage(
              cell,
              20,
              20,
              cell.width * scale,
              cell.height * scale,
            );
            const { data } = await worker!.recognize(padded);
            variants.push({
              text: data.text.trim(),
              confidence: data.confidence,
            });
          }
          return variants.sort((a, b) => b.confidence - a.confidence);
        }),
        workerError,
      ]);
      if (grid) return grid;
      await Promise.race([
        worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
          tessedit_char_whitelist: "",
        }),
        workerError,
      ]);
      const bitmap = await createImageBitmap(image);
      const enhanced = document.createElement("canvas");
      enhanced.width = bitmap.width;
      enhanced.height = bitmap.height;
      const context = enhanced.getContext("2d")!;
      context.filter = "grayscale(1) contrast(1.4)";
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = await Promise.race([
        worker.recognize(
          enhanced,
          { rotateAuto: true },
          { blocks: true, text: true },
        ),
        workerError,
      ]);
      const words = (data.blocks ?? [])
        .flatMap((block) =>
          block.paragraphs.flatMap((paragraph) =>
            paragraph.lines.flatMap((line) => line.words),
          ),
        )
        .map((word) => ({
          text: word.text,
          confidence: word.confidence,
          left: word.bbox.x0,
          right: word.bbox.x1,
          top: word.bbox.y0,
          bottom: word.bbox.y1,
        }));
      return { text: data.text, words };
    } finally {
      window.clearTimeout(timeout);
      if (worker) await worker.terminate();
      else
        void start.then((lateWorker) => lateWorker.terminate()).catch(() => {});
    }
  },
};
