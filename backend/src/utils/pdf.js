const { ApiError } = require("./apiError");

const MAX_PDF_SIZE_BYTES = 5 * 1024 * 1024;

function assertPdfSignature(buffer) {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.subarray(0, 5).toString() !== "%PDF-"
  ) {
    throw new ApiError(
      400,
      "The uploaded file is not a valid PDF",
      "INVALID_CV_FILE",
    );
  }
}

module.exports = { assertPdfSignature, MAX_PDF_SIZE_BYTES };
