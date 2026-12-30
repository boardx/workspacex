// PP-OCRv5 mobile. This CPU probe reads a bounded sample of horizontal lines.
// The DB detection map is at input resolution. Recover connected text regions
// and expand their shrunken bounds before handing crops to the recognizer.
export function textRegions(scores, width, height) {
  if (scores.length !== width * height) throw new Error("VISION_FAILED");
  const seen = new Uint8Array(scores.length);
  const queue = new Int32Array(scores.length);
  const regions = [];
  for (let i = 0; i < scores.length && regions.length < 32; i++) {
    if (seen[i] || scores[i] < 0.3) continue;
    let left = width, top = height, right = 0, bottom = 0, total = 0;
    let end = 1;
    queue[0] = i;
    seen[i] = 1;
    for (let n = 0; n < end; n++) {
      const index = queue[n];
      const x = index % width;
      const y = Math.floor(index / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      total += scores[index];
      for (const next of [index - width, index + width, index - 1, index + 1]) {
        if (next < 0 || next >= scores.length || Math.abs(next % width - x) > 1 ||
            seen[next] || scores[next] < 0.3) continue;
        seen[next] = 1;
        queue[end++] = next;
      }
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (w < 3 || h < 3 || total / end < 0.6) continue;
    const pad = Math.ceil(1.5 * w * h / (2 * (w + h)));
    const x = Math.max(0, left - pad);
    const y = Math.max(0, top - pad);
    regions.push({ x, y, w: Math.min(width, right + pad + 1) - x, h: Math.min(height, bottom + pad + 1) - y });
  }
  return regions.sort((a, b) => Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2 ? a.x - b.x : a.y - b.y).slice(0, 12);
}

// CTC greedy decoding. Index zero is blank. A blank between identical labels
// separates two characters, while consecutive identical labels collapse.
export function decodeLine({ data, dims }, dictionary) {
  const [batch, steps, classes] = dims;
  if (batch !== 1 || classes !== dictionary.length || data.length !== steps * classes) {
    throw new Error("VISION_FAILED");
  }
  let last = 0, count = 0, score = 0, text = "";
  for (let i = 0; i < data.length; i += classes) {
    let best = 0;
    for (let j = 1; j < classes; j++) {
      if (data[i + j] > data[i + best]) best = j;
    }
    if (best && best !== last) {
      text += dictionary[best];
      score += data[i + best];
      count++;
    }
    last = best;
  }
  return count && score / count >= 0.5 ? text.trim() : "";
}

export async function recognize(image, context, weights, withModel) {
  const scale = Math.min(1, 960 / Math.max(image.width, image.height));
  const size = n => 32 * Math.max(1, Math.round(n * scale / 32));
  const width = size(image.width), height = size(image.height);
  const detector = context(width, height);
  detector.fillStyle = "white";
  detector.fillRect(0, 0, width, height);
  detector.drawImage(image, 0, 0, width, height);
  const map = await withModel("det", run => run(detector.canvas));
  const boxes = textRegions(map.data, width, height);
  if (!boxes.length) throw new Error("VISION_NO_TEXT");

  const dictionary = ["", ...(await weights("dict")).replace(/\r?\n$/, "").split(/\r?\n/), " "];
  const lines = [];
  await withModel("rec", async run => {
    for (const { x, y, w, h } of boxes) {
      const target = Math.max(1, Math.min(960, Math.round(w * 48 / h)));
      const line = context(Math.max(160, 16 * Math.ceil(target / 16)), 48);
      line.fillStyle = "rgb(128 128 128)";
      line.fillRect(0, 0, line.canvas.width, 48);
      line.drawImage(detector.canvas, x, y, w, h, 0, 0, target, 48);
      const text = decodeLine(await run(line.canvas), dictionary);
      if (text) lines.push(text);
    }
  });
  if (!lines.length) throw new Error("VISION_NO_TEXT");
  return lines.join("\n");
}
