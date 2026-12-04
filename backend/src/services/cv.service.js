const mongoose = require("mongoose");
const { CV, CVChunk } = require("../models");
const { cloudinary, isCloudinaryConfigured } = require("../config/cloudinary");
const { ApiError } = require("../utils/apiError");
const { assertPdfSignature } = require("../utils/pdf");
const { extractPdfText } = require("./pdf-text.service");
const { chunkText } = require("../utils/text-chunking");
const { generateEmbeddings } = require("./gemini-embedding.service");
const cvChunkService = require("./cv-chunk.service");

function assertCloudinaryConfigured() {
  if (!isCloudinaryConfigured()) {
    throw new ApiError(
      503,
      "CV storage is not configured",
      "CV_STORAGE_NOT_CONFIGURED",
    );
  }
}

function getCloudinaryFailureDetails(error, reasonOverride) {
  const status = Number(
    error?.http_code ||
      error?.statusCode ||
      error?.status ||
      error?.error?.http_code,
  );
  let reason = reasonOverride || "provider_error";

  if (!reasonOverride) {
    if (status === 401) reason = "authentication_rejected";
    else if (status === 403) reason = "permission_denied";
    else if (status === 400) reason = "upload_rejected";
    else if (status === 429) reason = "rate_limited";
    else if (status >= 500) reason = "provider_unavailable";
    else if (
      ["ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"].includes(
        error?.code,
      )
    ) {
      reason = "network_error";
    }
  }

  return {
    reason,
    ...(Number.isInteger(status) && status >= 100 && status <= 599
      ? { httpStatus: status }
      : {}),
  };
}

function uploadPdf(file, userId) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error, reasonOverride) => {
      if (settled) return;
      settled = true;
      const details = getCloudinaryFailureDetails(error, reasonOverride);
      console.error("Cloudinary CV upload failed", details);
      reject(
        new ApiError(
          502,
          "CV upload could not be completed",
          "CV_UPLOAD_FAILED",
          { reason: details.reason },
        ),
      );
    };

    try {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: "raw",
          type: "private",
          folder: `jobpilot/${userId}/cvs`,
          filename_override: file.originalname,
          use_filename: false,
          unique_filename: true,
        },
        (error, result) => {
          if (error) {
            fail(error);
            return;
          }
          if (
            !result?.public_id ||
            !result?.secure_url ||
            !Number.isSafeInteger(Number(result.version)) ||
            Number(result.version) < 1
          ) {
            fail(null, "invalid_provider_response");
            return;
          }
          if (settled) return;
          settled = true;
          resolve(result);
        },
      );
      stream.on?.("error", fail);
      stream.end(file.buffer);
    } catch (error) {
      fail(error);
    }
  });
}

async function destroyCvAsset(publicId, logMessage) {
  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: "raw",
      type: "private",
    });
    if (["ok", "not found"].includes(result?.result)) return true;
    console.error(logMessage, { reason: "cleanup_not_confirmed" });
    return false;
  } catch (error) {
    console.error(logMessage, getCloudinaryFailureDetails(error));
    return false;
  }
}

async function cleanupTemporaryUpload(userId, stagingCvId, publicId) {
  let chunksCleaned = true;
  try {
    await cvChunkService.deleteCvChunks(userId, stagingCvId);
  } catch {
    chunksCleaned = false;
  }

  const assetCleaned = await destroyCvAsset(
    publicId,
    "Temporary CV asset cleanup failed",
  );
  if (!chunksCleaned) {
    console.error("Temporary CV chunks cleanup failed");
  }
  return chunksCleaned && assetCleaned;
}

async function verifyPromotedCv(userId, cvId, publicId, version, chunkCount) {
  try {
    const cv = await CV.findOne({
      _id: cvId,
      userId,
      cloudinaryPublicId: publicId,
      version,
    });
    if (!cv) return { state: "not_committed" };

    const storedChunkCount = await CVChunk.countDocuments({ userId, cvId });
    if (storedChunkCount === chunkCount) {
      return { state: "committed", cv };
    }
    return { state: "unknown" };
  } catch {
    return { state: "unknown" };
  }
}

async function promoteCvAndChunks({
  userId,
  category,
  current,
  cvId,
  stagingCvId,
  values,
  chunkCount,
}) {
  let session;
  try {
    session = await mongoose.startSession();
    let promotedCv;
    await session.withTransaction(async () => {
      if (current) {
        promotedCv = await CV.findOneAndUpdate(
          {
            _id: current._id,
            userId,
            version: current.version,
            cloudinaryPublicId: current.cloudinaryPublicId,
          },
          { $set: values },
          { new: true, runValidators: true, session },
        );
        if (!promotedCv) {
          throw new ApiError(
            409,
            "The CV changed during upload. Please try again.",
            "CV_REPLACEMENT_CONFLICT",
          );
        }
      } else {
        [promotedCv] = await CV.create(
          [{ _id: cvId, userId, category, ...values }],
          { session },
        );
      }

      await cvChunkService.promoteStagedCvChunks(
        userId,
        stagingCvId,
        cvId,
        chunkCount,
        session,
      );
    });
    return promotedCv;
  } catch (error) {
    const verification = await verifyPromotedCv(
      userId,
      cvId,
      values.cloudinaryPublicId,
      values.version,
      chunkCount,
    );
    if (verification.state === "committed") return verification.cv;
    if (verification.state === "unknown") {
      throw new ApiError(
        503,
        "CV indexing status could not be confirmed. Refresh the CV list before retrying.",
        "CV_INDEX_STATUS_UNKNOWN",
      );
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

async function uploadCv(userId, category, file) {
  assertCloudinaryConfigured();
  if (!file)
    throw new ApiError(400, "A PDF CV file is required", "CV_FILE_REQUIRED");
  assertPdfSignature(file.buffer);

  const current = await CV.findOne({ userId, category });
  const text = await extractPdfText(file.buffer);
  const chunks = chunkText(text);
  if (chunks.length === 0) {
    throw new ApiError(
      422,
      "No readable text could be extracted from the PDF",
      "PDF_TEXT_NOT_FOUND",
    );
  }
  const embeddings = await generateEmbeddings(chunks);
  const result = await uploadPdf(file, userId);
  const cvId = current?._id || new mongoose.Types.ObjectId();
  const stagingCvId = new mongoose.Types.ObjectId();
  const values = {
    originalFileName: file.originalname,
    mimeType: file.mimetype,
    fileSizeBytes: file.size,
    cloudinaryPublicId: result.public_id,
    secureUrl: result.secure_url,
    version: Number(result.version),
  };

  try {
    await cvChunkService.stageCvChunks(
      userId,
      stagingCvId,
      category,
      values.version,
      chunks,
      embeddings,
      current?._id,
    );
    const cv = await promoteCvAndChunks({
      userId,
      category,
      current,
      cvId,
      stagingCvId,
      values,
      chunkCount: chunks.length,
    });

    if (current) {
      await destroyCvAsset(
        current.cloudinaryPublicId,
        "Superseded CV asset cleanup failed",
      );
    }
    return cv;
  } catch (error) {
    if (error.code === "CV_INDEX_STATUS_UNKNOWN") throw error;

    const cleaned = await cleanupTemporaryUpload(
      userId,
      stagingCvId,
      result.public_id,
    );
    if (!cleaned) {
      throw new ApiError(
        500,
        "CV indexing failed and temporary cleanup is pending",
        "CV_INDEX_CLEANUP_FAILED",
      );
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      503,
      "CV could not be indexed. The previous CV remains available.",
      "CV_INDEXING_FAILED",
    );
  }
}

async function listCvs(userId) {
  return CV.find({ userId }).sort({ category: 1 }).lean();
}

async function getCv(userId, cvId) {
  const cv = await CV.findOne({ _id: cvId, userId });
  if (!cv) throw new ApiError(404, "CV not found", "CV_NOT_FOUND");
  return cv;
}

async function getPrivateDownloadUrl(userId, cvId) {
  assertCloudinaryConfigured();
  const cv = await getCv(userId, cvId);
  return cloudinary.utils.private_download_url(cv.cloudinaryPublicId, "pdf", {
    resource_type: "raw",
    type: "private",
    attachment: false,
  });
}

async function deleteCv(userId, cvId) {
  assertCloudinaryConfigured();
  const cv = await getCv(userId, cvId);
  let session;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const result = await CV.deleteOne(
        {
          _id: cv._id,
          userId,
          version: cv.version,
          cloudinaryPublicId: cv.cloudinaryPublicId,
        },
        { session },
      );
      if (result.deletedCount !== 1) {
        throw new ApiError(
          409,
          "The CV changed during deletion. Please try again.",
          "CV_DELETE_CONFLICT",
        );
      }
      await cvChunkService.deleteCvChunks(userId, cv._id, { session });
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, "CV could not be deleted", "CV_DELETE_FAILED");
  } finally {
    if (session) await session.endSession();
  }

  await destroyCvAsset(
    cv.cloudinaryPublicId,
    "Deleted CV asset cleanup failed",
  );
}

module.exports = { deleteCv, getCv, getPrivateDownloadUrl, listCvs, uploadCv };
