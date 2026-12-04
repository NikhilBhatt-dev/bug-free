const {
  GEMINI_EMBEDDING_BATCH_SIZE,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_TIMEOUT_MS,
  GEMINI_EMBEDDING_URL,
  getGeminiApiKey,
} = require("../config/gemini");
const { ApiError } = require("../utils/apiError");

function validateChunks(chunks) {
  if (!Array.isArray(chunks)) {
    throw new ApiError(
      400,
      "Text chunks must be an array",
      "INVALID_EMBEDDING_INPUT",
    );
  }
  for (const chunk of chunks) {
    if (typeof chunk !== "string" || chunk.trim().length === 0) {
      throw new ApiError(
        400,
        "Text chunks must contain non-empty strings",
        "INVALID_EMBEDDING_INPUT",
      );
    }
  }
}

function parseEmbeddings(data, expectedCount) {
  if (
    !Array.isArray(data?.embeddings) ||
    data.embeddings.length !== expectedCount
  ) {
    throw new ApiError(
      502,
      "Gemini returned an invalid embedding response",
      "GEMINI_RESPONSE_INVALID",
    );
  }

  return data.embeddings.map((embedding) => {
    const values = embedding?.values;
    const numericValues = Array.isArray(values) ? Array.from(values) : null;
    if (
      !numericValues ||
      numericValues.length !== GEMINI_EMBEDDING_DIMENSIONS ||
      !numericValues.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      throw new ApiError(
        502,
        "Gemini returned an invalid embedding response",
        "GEMINI_RESPONSE_INVALID",
      );
    }
    return numericValues;
  });
}

async function requestEmbeddings(chunks, apiKey, taskType) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    GEMINI_EMBEDDING_TIMEOUT_MS,
  );

  try {
    const response = await fetch(GEMINI_EMBEDDING_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        requests: chunks.map((text) => ({
          model: `models/${GEMINI_EMBEDDING_MODEL}`,
          content: { parts: [{ text }] },
          taskType,
        })),
      }),
      signal: controller.signal,
    });

    if (!response?.ok) {
      throw new ApiError(
        502,
        "Gemini embedding request failed",
        "GEMINI_API_REQUEST_FAILED",
      );
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new ApiError(
        502,
        "Gemini returned an invalid embedding response",
        "GEMINI_RESPONSE_INVALID",
      );
    }
    return parseEmbeddings(data, chunks.length);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (
      controller.signal.aborted ||
      error?.name === "AbortError" ||
      error?.name === "TimeoutError"
    ) {
      throw new ApiError(
        504,
        "Gemini embedding request timed out",
        "GEMINI_REQUEST_TIMEOUT",
      );
    }
    throw new ApiError(
      502,
      "Gemini embedding request failed",
      "GEMINI_API_REQUEST_FAILED",
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function generateEmbeddings(chunks, taskType = "RETRIEVAL_DOCUMENT") {
  validateChunks(chunks);
  if (!["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"].includes(taskType)) {
    throw new ApiError(
      400,
      "Embedding task type is invalid",
      "INVALID_EMBEDDING_TASK_TYPE",
    );
  }
  if (chunks.length === 0) return [];

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new ApiError(
      503,
      "Gemini embeddings are not configured",
      "GEMINI_NOT_CONFIGURED",
    );
  }

  const embeddings = [];
  for (
    let index = 0;
    index < chunks.length;
    index += GEMINI_EMBEDDING_BATCH_SIZE
  ) {
    const batch = chunks.slice(index, index + GEMINI_EMBEDDING_BATCH_SIZE);
    embeddings.push(...(await requestEmbeddings(batch, apiKey, taskType)));
  }
  return embeddings;
}

async function generateQueryEmbedding(query) {
  if (typeof query !== "string" || query.trim().length === 0) {
    throw new ApiError(
      400,
      "Embedding text must be a non-empty string",
      "INVALID_EMBEDDING_INPUT",
    );
  }
  const [embedding] = await generateEmbeddings([query], "RETRIEVAL_QUERY");
  return embedding;
}

module.exports = { generateEmbeddings, generateQueryEmbedding };
