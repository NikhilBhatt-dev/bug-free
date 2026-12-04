const { PDFParse } = require("pdf-parse");
const {
  extractPdfText,
  MAX_PDF_PAGES,
} = require("../src/services/pdf-text.service");
const { MAX_PDF_SIZE_BYTES } = require("../src/utils/pdf");

function createPdf(text = "") {
  const content = text ? `BT /F1 12 Tf 72 720 Td (${text}) Tj ET\n` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`,
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];

  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(document, "latin1"));
    document += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(document, "latin1");
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document, "latin1");
}

describe("PDF text extraction service", () => {
  beforeEach(() => {
    jest
      .spyOn(PDFParse.prototype, "getText")
      .mockResolvedValue({ text: "Hello    JobPilot", total: 1 });
    jest.spyOn(PDFParse.prototype, "destroy").mockResolvedValue();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("extracts readable text and normalizes whitespace", async () => {
    await expect(
      extractPdfText(createPdf("Hello    JobPilot")),
    ).resolves.toContain("Hello JobPilot");
  });

  it("rejects an empty buffer", async () => {
    await expect(extractPdfText(Buffer.alloc(0))).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_CV_FILE",
    });
  });

  it("rejects a buffer without a PDF signature", async () => {
    await expect(
      extractPdfText(Buffer.from("not a PDF")),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_CV_FILE",
    });
  });

  it("rejects a valid PDF without extractable text", async () => {
    PDFParse.prototype.getText.mockResolvedValue({ text: " \n\t ", total: 1 });

    await expect(extractPdfText(createPdf(""))).rejects.toMatchObject({
      statusCode: 422,
      code: "PDF_TEXT_NOT_FOUND",
    });
  });

  it("rejects PDFs that exceed the page limit", async () => {
    PDFParse.prototype.getText.mockResolvedValue({
      text: "Hello",
      total: MAX_PDF_PAGES + 1,
    });

    await expect(extractPdfText(createPdf("Hello"))).rejects.toMatchObject({
      statusCode: 413,
      code: "PDF_PAGE_LIMIT_EXCEEDED",
    });
  });

  it("sanitizes parser errors without exposing their details", async () => {
    PDFParse.prototype.getText.mockRejectedValue(
      new Error("private CV content"),
    );

    await expect(extractPdfText(createPdf("Hello"))).rejects.toMatchObject({
      statusCode: 422,
      code: "PDF_EXTRACTION_FAILED",
      message: "The PDF could not be read",
    });
  });

  it("rejects PDFs larger than the existing upload limit before parsing", async () => {
    const getText = jest.spyOn(PDFParse.prototype, "getText");
    const oversizedPdf = Buffer.alloc(MAX_PDF_SIZE_BYTES + 1);
    oversizedPdf.write("%PDF-");

    await expect(extractPdfText(oversizedPdf)).rejects.toMatchObject({
      statusCode: 413,
      code: "CV_FILE_TOO_LARGE",
    });
    expect(getText).not.toHaveBeenCalled();
  });
});
