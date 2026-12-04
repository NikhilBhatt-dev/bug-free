const mongoose = require("mongoose");
const { CVChunk } = require("../models");
const { JOB_CATEGORIES } = require("../config/constants");
const { GEMINI_EMBEDDING_DIMENSIONS } = require("../config/gemini");
const { ApiError } = require("../utils/apiError");

const VECTOR_SEARCH_INDEX_NAME = "cv_chunks_vector_index";
const VECTOR_SEARCH_TIMEOUT_MS = 15000;
const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 100;
const ALLOWED_PARAMETERS = new Set([
  "userId",
  "queryVector",
  "topK",
  "cvId",
  "category",
]);

function isObjectId(value) {
  return (
    value instanceof mongoose.Types.ObjectId ||
    (typeof value === "string" && /^[a-f\d]{24}$/i.test(value))
  );
}

function toObjectId(value, fieldName) {
  if (!isObjectId(value)) {
    throw new ApiError(
      400,
      `A valid ${fieldName} is required`,
      "VECTOR_SEARCH_PARAMETERS_INVALID",
    );
  }
  return value instanceof mongoose.Types.ObjectId
    ? value
    : new mongoose.Types.ObjectId(value);
}

function validateParameters(options) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new ApiError(
      400,
      "Vector search parameters are invalid",
      "VECTOR_SEARCH_PARAMETERS_INVALID",
    );
  }
  if (Object.keys(options).some((key) => !ALLOWED_PARAMETERS.has(key))) {
    throw new ApiError(
      400,
      "Vector search parameters are invalid",
      "VECTOR_SEARCH_PARAMETERS_INVALID",
    );
  }

  const userId = toObjectId(options.userId, "user ID");
  const { queryVector, topK = DEFAULT_TOP_K, category } = options;
  const cvId =
    options.cvId === undefined ? undefined : toObjectId(options.cvId, "CV ID");

  if (
    !Array.isArray(queryVector) ||
    queryVector.length !== GEMINI_EMBEDDING_DIMENSIONS ||
    !queryVector.every(
      (value) => typeof value === "number" && Number.isFinite(value),
    ) ||
    !queryVector.some((value) => value !== 0)
  ) {
    throw new ApiError(
      400,
      `Query vector must contain ${GEMINI_EMBEDDING_DIMENSIONS} finite, non-zero values`,
      "VECTOR_SEARCH_QUERY_INVALID",
    );
  }
  if (!Number.isSafeInteger(topK) || topK < 1 || topK > MAX_TOP_K) {
    throw new ApiError(
      400,
      `topK must be an integer between 1 and ${MAX_TOP_K}`,
      "VECTOR_SEARCH_PARAMETERS_INVALID",
    );
  }
  if (category !== undefined && !JOB_CATEGORIES.includes(category)) {
    throw new ApiError(
      400,
      "Category filter is invalid",
      "VECTOR_SEARCH_PARAMETERS_INVALID",
    );
  }

  return { userId, cvId, category, queryVector, topK };
}

function isIndexUnavailable(error) {
  const codeName = String(error?.codeName || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  return (
    codeName === "searchnotfound" ||
    codeName === "indexnotfound" ||
    /(?:search|vector)?\s*index.{0,80}(?:not found|does not exist|not ready|not queryable|unavailable)|not yet queryable/.test(
      message,
    )
  );
}

async function searchCvChunks(options) {
  const { userId, cvId, category, queryVector, topK } =
    validateParameters(options);
  const filter = { userId: { $eq: userId } };
  if (cvId) filter.cvId = { $eq: cvId };
  if (category) filter.category = { $eq: category };

  const pipeline = [
    {
      $vectorSearch: {
        index: VECTOR_SEARCH_INDEX_NAME,
        path: "embedding",
        queryVector,
        numCandidates: Math.max(topK * 10, 100),
        limit: topK,
        filter,
      },
    },
    {
      $project: {
        _id: 0,
        text: 1,
        cvId: 1,
        category: 1,
        score: { $meta: "vectorSearchScore" },
      },
    },
  ];

  try {
    return await CVChunk.aggregate(pipeline)
      .option({ maxTimeMS: VECTOR_SEARCH_TIMEOUT_MS })
      .exec();
  } catch (error) {
    if (isIndexUnavailable(error)) {
      throw new ApiError(
        503,
        "CV vector search index is unavailable",
        "VECTOR_SEARCH_INDEX_UNAVAILABLE",
      );
    }
    if (error?.code === 50 || error?.codeName === "MaxTimeMSExpired") {
      throw new ApiError(
        504,
        "CV vector search timed out",
        "VECTOR_SEARCH_TIMEOUT",
      );
    }
    throw new ApiError(502, "CV vector search failed", "VECTOR_SEARCH_FAILED");
  }
}

module.exports = { DEFAULT_TOP_K, searchCvChunks };
