const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_CHUNK_OVERLAP = 200;

function normalizeText(text) {
  return text.replace(/\s+/g, " ").trim();
}

function chunkText(text, options = {}) {
  if (typeof text !== "string") {
    throw new TypeError("Text to chunk must be a string");
  }
  if (
    options === null ||
    typeof options !== "object" ||
    Array.isArray(options)
  ) {
    throw new TypeError("Chunking options must be an object");
  }

  const { chunkSize = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_CHUNK_OVERLAP } =
    options;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError("chunkSize must be a positive safe integer");
  }
  if (!Number.isSafeInteger(overlap) || overlap < 0) {
    throw new RangeError("overlap must be a non-negative safe integer");
  }
  if (overlap >= chunkSize) {
    throw new RangeError("overlap must be smaller than chunkSize");
  }

  const normalizedText = normalizeText(text);
  if (!normalizedText) return [];

  const characters = Array.from(normalizedText);
  const chunks = [];
  const step = chunkSize - overlap;
  for (let start = 0; start < characters.length; start += step) {
    chunks.push(characters.slice(start, start + chunkSize).join(""));
    if (start + chunkSize >= characters.length) break;
  }
  return chunks;
}

module.exports = {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
};
