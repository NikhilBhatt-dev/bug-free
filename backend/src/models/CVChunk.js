const mongoose = require("mongoose");
const { JOB_CATEGORIES } = require("../config/constants");
const { GEMINI_EMBEDDING_DIMENSIONS } = require("../config/gemini");

const cvChunkSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    cvId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CV",
      required: true,
    },
    category: { type: String, required: true, enum: JOB_CATEGORIES },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    text: { type: String, required: true, trim: true, minlength: 1 },
    embedding: {
      type: [Number],
      required: true,
      validate: {
        validator(values) {
          if (
            !Array.isArray(values) ||
            values.length !== GEMINI_EMBEDDING_DIMENSIONS
          ) {
            return false;
          }
          for (const value of values) {
            if (typeof value !== "number" || !Number.isFinite(value)) {
              return false;
            }
          }
          return true;
        },
        message: `Embedding must contain ${GEMINI_EMBEDDING_DIMENSIONS} finite numbers`,
      },
    },
    textHash: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    sourceVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    modelName: { type: String, required: true, trim: true, minlength: 1 },
  },
  { timestamps: true },
);

cvChunkSchema.index({ userId: 1, cvId: 1, chunkIndex: 1 }, { unique: true });
cvChunkSchema.index({ userId: 1, category: 1 });

module.exports = mongoose.model("CVChunk", cvChunkSchema, "cv_chunks");
