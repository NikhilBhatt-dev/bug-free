const crypto = require("crypto");
const mongoose = require("mongoose");
const { JOB_CATEGORIES } = require("../config/constants");
const { CV, CVChunk } = require("../models");
const {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} = require("../config/gemini");
const { ApiError } = require("../utils/apiError");

function validateOwnershipIds(userId, cvId) {
  if (
    !mongoose.Types.ObjectId.isValid(userId) ||
    !mongoose.Types.ObjectId.isValid(cvId)
  ) {
    throw new ApiError(
      400,
      "A valid user and CV are required",
      "CV_CHUNK_OWNERSHIP_INVALID",
    );
  }
}

function assertChunkInput(chunks, embeddings) {
  if (!Array.isArray(chunks) || !Array.isArray(embeddings)) {
    throw new ApiError(
      400,
      "CV chunks and embeddings must be arrays",
      "CV_CHUNKS_INVALID",
    );
  }
  if (chunks.length !== embeddings.length) {
    throw new ApiError(
      400,
      "Each CV chunk must have one matching embedding",
      "CV_CHUNK_EMBEDDINGS_MISMATCH",
    );
  }

  for (let index = 0; index < chunks.length; index += 1) {
    const text = chunks[index];
    const embedding = embeddings[index];
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new ApiError(
        400,
        "CV chunks must contain non-empty text",
        "CV_CHUNKS_INVALID",
      );
    }
    if (
      !Array.isArray(embedding) ||
      embedding.length !== GEMINI_EMBEDDING_DIMENSIONS
    ) {
      throw new ApiError(
        400,
        `Each embedding must contain ${GEMINI_EMBEDDING_DIMENSIONS} numbers`,
        "CV_EMBEDDING_INVALID",
      );
    }
    for (const value of embedding) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ApiError(
          400,
          "Embeddings must contain only finite numbers",
          "CV_EMBEDDING_INVALID",
        );
      }
    }
  }
}

function createTextHash(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function createOperations(
  userId,
  cvId,
  category,
  sourceVersion,
  chunks,
  embeddings,
) {
  return chunks.map((text, chunkIndex) => ({
    replaceOne: {
      filter: { userId, cvId, chunkIndex },
      replacement: {
        userId,
        cvId,
        category,
        chunkIndex,
        text,
        embedding: [...embeddings[chunkIndex]],
        textHash: createTextHash(text),
        sourceVersion,
        modelName: GEMINI_EMBEDDING_MODEL,
      },
      upsert: true,
    },
  }));
}

async function writeCvChunks(
  userId,
  cvId,
  category,
  sourceVersion,
  chunks,
  embeddings,
) {
  const operations = createOperations(
    userId,
    cvId,
    category,
    sourceVersion,
    chunks,
    embeddings,
  );
  if (operations.length) {
    await CVChunk.bulkWrite(operations, { ordered: true });
  }
  await CVChunk.deleteMany({
    userId,
    cvId,
    chunkIndex: { $gte: chunks.length },
  });
  return { cvId, chunkCount: chunks.length };
}

async function saveCvChunks(userId, cvId, chunks, embeddings) {
  validateOwnershipIds(userId, cvId);
  assertChunkInput(chunks, embeddings);

  const cv = await CV.findOne({ _id: cvId, userId });
  if (!cv) throw new ApiError(404, "CV not found", "CV_NOT_FOUND");

  return writeCvChunks(
    userId,
    cv._id,
    cv.category,
    cv.version,
    chunks,
    embeddings,
  );
}

async function stageCvChunks(
  userId,
  stagingCvId,
  category,
  sourceVersion,
  chunks,
  embeddings,
  ownerCvId,
) {
  validateOwnershipIds(userId, stagingCvId);
  assertChunkInput(chunks, embeddings);
  if (!JOB_CATEGORIES.includes(category)) {
    throw new ApiError(400, "CV category is invalid", "CV_CATEGORY_INVALID");
  }
  if (!Number.isSafeInteger(sourceVersion) || sourceVersion < 1) {
    throw new ApiError(400, "CV version is invalid", "CV_VERSION_INVALID");
  }
  if (ownerCvId) {
    validateOwnershipIds(userId, ownerCvId);
    const ownerCv = await CV.findOne({ _id: ownerCvId, userId });
    if (!ownerCv || ownerCv.category !== category) {
      throw new ApiError(404, "CV not found", "CV_NOT_FOUND");
    }
  }

  return writeCvChunks(
    userId,
    stagingCvId,
    category,
    sourceVersion,
    chunks,
    embeddings,
  );
}

async function promoteStagedCvChunks(
  userId,
  stagingCvId,
  cvId,
  expectedChunkCount,
  session,
) {
  validateOwnershipIds(userId, stagingCvId);
  validateOwnershipIds(userId, cvId);
  if (
    !session ||
    !Number.isSafeInteger(expectedChunkCount) ||
    expectedChunkCount < 1
  ) {
    throw new ApiError(
      400,
      "Staged CV chunks cannot be promoted",
      "CV_CHUNK_PROMOTION_INVALID",
    );
  }

  const stagedCount = await CVChunk.countDocuments({
    userId,
    cvId: stagingCvId,
  }).session(session);
  if (stagedCount !== expectedChunkCount) {
    throw new ApiError(
      500,
      "CV indexing could not be completed",
      "CV_CHUNK_STORAGE_FAILED",
    );
  }

  await CVChunk.deleteMany({ userId, cvId }, { session });
  const result = await CVChunk.updateMany(
    { userId, cvId: stagingCvId },
    { $set: { cvId } },
    { session },
  );
  if (result.modifiedCount !== expectedChunkCount) {
    throw new ApiError(
      500,
      "CV indexing could not be completed",
      "CV_CHUNK_STORAGE_FAILED",
    );
  }
  return { cvId, chunkCount: expectedChunkCount };
}

async function deleteCvChunks(userId, cvId, options = {}) {
  validateOwnershipIds(userId, cvId);
  return options.session
    ? CVChunk.deleteMany({ userId, cvId }, { session: options.session })
    : CVChunk.deleteMany({ userId, cvId });
}

module.exports = {
  deleteCvChunks,
  promoteStagedCvChunks,
  saveCvChunks,
  stageCvChunks,
};
