const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
const GEMINI_EMBEDDING_DIMENSIONS = 3072;
const GEMINI_EMBEDDING_TIMEOUT_MS = 15000;
const GEMINI_EMBEDDING_BATCH_SIZE = 100;
const GEMINI_EMBEDDING_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:batchEmbedContents`;
const DEFAULT_GEMINI_GENERATION_MODEL = "gemini-2.5-flash";

function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY?.trim();
}

function getGeminiGenerationModel() {
  return (
    process.env.GEMINI_GENERATION_MODEL?.trim() ||
    DEFAULT_GEMINI_GENERATION_MODEL
  );
}

function getGeminiGenerationUrl() {
  return `https://generativelanguage.googleapis.com/v1beta/models/${getGeminiGenerationModel()}:generateContent`;
}

module.exports = {
  GEMINI_EMBEDDING_BATCH_SIZE,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_TIMEOUT_MS,
  GEMINI_EMBEDDING_URL,
  getGeminiApiKey,
  getGeminiGenerationModel,
  getGeminiGenerationUrl,
};
