import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
test("handwritten scorecard photo fills the draft", async ({ page }, info) => {
  const photoPath = process.env.GOLF_TEST_SCORECARD_PHOTO;
  test.skip(
    info.project.name !== "desktop" || !photoPath,
    "Requires the reference photo.",
  );
  if (!photoPath) return;
  const photo = readFileSync(photoPath).toString("base64");
  test.setTimeout(90000);
  await page.goto("/");
  const result = await page.evaluate(async (photo) => {
    const engine = "/src/scanner/ocrService.ts";
    const parser = "/src/scanner/scorecardParser.ts";
    const preprocess = "/src/scanner/imagePreprocessor.ts";
    const { browserOcr } = await import(engine);
    const { parseScorecard } = await import(parser);
    const { preprocessImage, fullImage } = await import(preprocess);
    const image = await preprocessImage(
      await (await fetch("data:image/jpeg;base64," + photo)).blob(),
      0,
      fullImage,
      false,
    );
    const recognized = await browserOcr.recognize(image, () => {});
    return {
      parsed: parseScorecard(recognized, "event", "round", 18, [
        { id: "one", full_name: "Bohn Davis" },
        { id: "two", full_name: "Harry Parker" },
        { id: "three", full_name: "John Smith" },
        { id: "four", full_name: "James Stewart" },
      ]),
    };
  }, photo);
  expect(
    result.parsed.players.map(({ matchedPlayerId }) => matchedPlayerId),
  ).toEqual(["one", "two", "three", "four"]);
  expect(
    result.parsed.players.map(({ scores }) =>
      scores.map(({ strokes }) => strokes),
    ),
  ).toEqual([
    [5, 6, 4, 5, 3, 4, 4, 6, 6, ...Array(9).fill(null)],
    [4, 5, 5, 5, 6, 3, 4, 5, 5, ...Array(9).fill(null)],
    [4, 4, 5, 5, 4, 4, 4, 6, 4, ...Array(9).fill(null)],
    [5, 5, 4, 2, 5, 2, 4, 6, 4, ...Array(9).fill(null)],
  ]);
});
