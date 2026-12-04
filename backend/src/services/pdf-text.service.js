const { PDFParse } = require("pdf-parse");
const { ApiError } = require("../utils/apiError");
const { assertPdfSignature, MAX_PDF_SIZE_BYTES } = require("../utils/pdf");

const MAX_PDF_PAGES = 100;

function normalizeText(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdfText(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ApiError(
      400,
      "A non-empty PDF buffer is required",
      "INVALID_CV_FILE",
    );
  }
  if (buffer.length > MAX_PDF_SIZE_BYTES) {
    throw new ApiError(
      413,
      "PDF files must be 5 MB or smaller",
      "CV_FILE_TOO_LARGE",
    );
  }

  assertPdfSignature(buffer);

  let parser;
  let text;
  let extractionError;
  try {
    parser = new PDFParse({
      data: buffer,
      isEvalSupported: false,
      stopAtErrors: true,
      verbosity: 0,
    });
    const result = await parser.getText({
      first: MAX_PDF_PAGES,
      pageJoiner: "\n",
    });
    if (result.total > MAX_PDF_PAGES) {
      extractionError = new ApiError(
        413,
        `PDF files must have ${MAX_PDF_PAGES} pages or fewer`,
        "PDF_PAGE_LIMIT_EXCEEDED",
      );
    } else {
      text = normalizeText(result.text || "");
      if (!text) {
        extractionError = new ApiError(
          422,
          "No readable text could be extracted from the PDF",
          "PDF_TEXT_NOT_FOUND",
        );
      }
    }
  } catch (error) {
    extractionError = error;
  }

  if (parser) {
    try {
      await parser.destroy();
    } catch (error) {
      if (!extractionError) extractionError = error;
    }
  }

  if (extractionError instanceof ApiError) throw extractionError;
  if (extractionError) {
    throw new ApiError(
      422,
      "The PDF could not be read",
      "PDF_EXTRACTION_FAILED",
    );
  }
  return text;
}

module.exports = { extractPdfText, MAX_PDF_PAGES };
