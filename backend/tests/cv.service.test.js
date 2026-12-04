const mongoose = require("mongoose");
const { ApiError } = require("../src/utils/apiError");

const mockDestroy = jest.fn();
const mockUploadStream = jest.fn();
const mockWithTransaction = jest.fn();
const mockEndSession = jest.fn();

jest.mock("../src/models", () => ({
  CV: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    deleteOne: jest.fn(),
  },
  CVChunk: {
    countDocuments: jest.fn(),
  },
}));

jest.mock("../src/config/cloudinary", () => ({
  isCloudinaryConfigured: jest.fn(() => true),
  cloudinary: {
    uploader: {
      upload_stream: (...args) => mockUploadStream(...args),
      destroy: (...args) => mockDestroy(...args),
    },
  },
}));

jest.mock("../src/services/pdf-text.service", () => ({
  extractPdfText: jest.fn(),
}));

jest.mock("../src/utils/text-chunking", () => ({
  chunkText: jest.fn(),
}));

jest.mock("../src/services/gemini-embedding.service", () => ({
  generateEmbeddings: jest.fn(),
}));

jest.mock("../src/services/cv-chunk.service", () => ({
  deleteCvChunks: jest.fn(),
  promoteStagedCvChunks: jest.fn(),
  stageCvChunks: jest.fn(),
}));

const { CV } = require("../src/models");
const cvChunkService = require("../src/services/cv-chunk.service");
const { extractPdfText } = require("../src/services/pdf-text.service");
const { chunkText } = require("../src/utils/text-chunking");
const {
  generateEmbeddings,
} = require("../src/services/gemini-embedding.service");
const { isCloudinaryConfigured } = require("../src/config/cloudinary");
const cvService = require("../src/services/cv.service");

const userId = "6b084ad86629da63beb44419";
const category = "Full-stack developer";
const currentCv = {
  _id: "6b084ad86629da63beb44421",
  userId,
  category,
  version: 1,
  cloudinaryPublicId: "old-cv",
};

function createFile(buffer = Buffer.from("%PDF-test")) {
  return {
    buffer,
    originalname: "resume.pdf",
    mimetype: "application/pdf",
    size: buffer.length,
  };
}

function mockSuccessfulUpload(publicId = "new-cv", version = 2) {
  mockUploadStream.mockImplementation((options, callback) => ({
    end: jest.fn(() =>
      callback(null, {
        public_id: publicId,
        secure_url: `https://example.com/${publicId}`,
        version,
      }),
    ),
  }));
}

describe("CV service automatic indexing lifecycle", () => {
  beforeAll(() => {
    jest.spyOn(mongoose, "startSession").mockResolvedValue({
      withTransaction: mockWithTransaction,
      endSession: mockEndSession,
    });
  });

  afterAll(() => {
    mongoose.startSession.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockWithTransaction.mockImplementation(async (operation) => operation());
    mockEndSession.mockResolvedValue();
    mockDestroy.mockResolvedValue({ result: "ok" });
    mockSuccessfulUpload();
    isCloudinaryConfigured.mockReturnValue(true);
    CV.findOne.mockResolvedValue(null);
    CV.findOneAndUpdate.mockResolvedValue({
      ...currentCv,
      cloudinaryPublicId: "new-cv",
      version: 2,
    });
    CV.create.mockImplementation(async ([cv]) => [cv]);
    CV.deleteOne.mockResolvedValue({ deletedCount: 1 });
    extractPdfText.mockResolvedValue("Extracted CV text");
    chunkText.mockReturnValue(["first chunk", "second chunk"]);
    generateEmbeddings.mockResolvedValue([[0.1], [0.2]]);
    cvChunkService.deleteCvChunks.mockResolvedValue({ deletedCount: 0 });
    cvChunkService.stageCvChunks.mockResolvedValue({ chunkCount: 2 });
    cvChunkService.promoteStagedCvChunks.mockResolvedValue({ chunkCount: 2 });
  });

  it("extracts, chunks, embeds, stages, and atomically promotes a new CV", async () => {
    const cv = await cvService.uploadCv(userId, category, createFile());

    expect(extractPdfText).toHaveBeenCalledWith(expect.any(Buffer));
    expect(chunkText).toHaveBeenCalledWith("Extracted CV text");
    expect(generateEmbeddings).toHaveBeenCalledWith([
      "first chunk",
      "second chunk",
    ]);
    expect(cvChunkService.stageCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
      category,
      2,
      ["first chunk", "second chunk"],
      [[0.1], [0.2]],
      undefined,
    );
    expect(CV.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          _id: expect.any(mongoose.Types.ObjectId),
          userId,
          category,
          cloudinaryPublicId: "new-cv",
          version: 2,
        }),
      ],
      { session: expect.any(Object) },
    );
    expect(cvChunkService.promoteStagedCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
      expect.any(mongoose.Types.ObjectId),
      2,
      expect.any(Object),
    );
    expect(mockWithTransaction).toHaveBeenCalledTimes(1);
    expect(cv.cloudinaryPublicId).toBe("new-cv");
    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it("keeps the previous CV and chunks when PDF extraction fails", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    extractPdfText.mockRejectedValue(
      new ApiError(422, "The PDF could not be read", "PDF_EXTRACTION_FAILED"),
    );

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({ code: "PDF_EXTRACTION_FAILED" });

    expect(generateEmbeddings).not.toHaveBeenCalled();
    expect(mockUploadStream).not.toHaveBeenCalled();
    expect(cvChunkService.stageCvChunks).not.toHaveBeenCalled();
    expect(cvChunkService.deleteCvChunks).not.toHaveBeenCalled();
    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it("rejects PDFs without extractable chunks before any upload", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    chunkText.mockReturnValue([]);

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({ statusCode: 422, code: "PDF_TEXT_NOT_FOUND" });

    expect(generateEmbeddings).not.toHaveBeenCalled();
    expect(mockUploadStream).not.toHaveBeenCalled();
    expect(currentCv.cloudinaryPublicId).toBe("old-cv");
  });

  it("preserves the current CV when Gemini embedding generation fails", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    generateEmbeddings.mockRejectedValue(
      new ApiError(
        502,
        "Gemini embedding request failed",
        "GEMINI_API_REQUEST_FAILED",
      ),
    );

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({ code: "GEMINI_API_REQUEST_FAILED" });

    expect(mockUploadStream).not.toHaveBeenCalled();
    expect(cvChunkService.stageCvChunks).not.toHaveBeenCalled();
    expect(currentCv.cloudinaryPublicId).toBe("old-cv");
  });

  it("cleans up the staged chunks and new asset when storage fails", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    cvChunkService.stageCvChunks.mockRejectedValue(
      new Error("storage error containing private chunk text"),
    );

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CV_INDEXING_FAILED",
      message: "CV could not be indexed. The previous CV remains available.",
    });

    expect(cvChunkService.deleteCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
    );
    expect(mockDestroy).toHaveBeenCalledWith("new-cv", {
      resource_type: "raw",
      type: "private",
    });
    expect(CV.findOneAndUpdate).not.toHaveBeenCalled();
    expect(currentCv.cloudinaryPublicId).toBe("old-cv");
  });

  it("does not replace the old CV when atomic promotion fails", async () => {
    CV.findOne.mockResolvedValueOnce(currentCv).mockResolvedValue(null);
    CV.findOneAndUpdate.mockRejectedValue(
      new Error("database error containing sensitive data"),
    );

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CV_INDEXING_FAILED",
    });

    expect(cvChunkService.promoteStagedCvChunks).not.toHaveBeenCalled();
    expect(cvChunkService.deleteCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
    );
    expect(mockDestroy).toHaveBeenCalledWith("new-cv", {
      resource_type: "raw",
      type: "private",
    });
    expect(mockDestroy).not.toHaveBeenCalledWith("old-cv", expect.any(Object));
  });

  it("replaces a CV only after the new chunks have been promoted", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    const cv = await cvService.uploadCv(userId, category, createFile());

    expect(cvChunkService.stageCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
      category,
      2,
      ["first chunk", "second chunk"],
      [[0.1], [0.2]],
      currentCv._id,
    );
    expect(CV.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: currentCv._id,
        userId,
        version: currentCv.version,
        cloudinaryPublicId: currentCv.cloudinaryPublicId,
      },
      { $set: expect.objectContaining({ cloudinaryPublicId: "new-cv" }) },
      expect.objectContaining({ session: expect.any(Object) }),
    );
    expect(cvChunkService.promoteStagedCvChunks).toHaveBeenCalledWith(
      userId,
      expect.any(mongoose.Types.ObjectId),
      currentCv._id,
      2,
      expect.any(Object),
    );
    expect(mockDestroy).toHaveBeenCalledWith("old-cv", {
      resource_type: "raw",
      type: "private",
    });
    expect(
      cvChunkService.promoteStagedCvChunks.mock.invocationCallOrder[0],
    ).toBeLessThan(mockDestroy.mock.invocationCallOrder[0]);
    expect(cv.cloudinaryPublicId).toBe("new-cv");
  });

  it("reports an unknown commit state without deleting possibly active resources", async () => {
    CV.findOne
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("database unavailable"));
    mockWithTransaction.mockRejectedValue(new Error("commit result unknown"));

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CV_INDEX_STATUS_UNKNOWN",
    });

    expect(cvChunkService.deleteCvChunks).not.toHaveBeenCalled();
    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it("deletes the owned CV and its chunks in one transaction", async () => {
    CV.findOne.mockResolvedValue(currentCv);

    await cvService.deleteCv(userId, currentCv._id);

    expect(mockWithTransaction).toHaveBeenCalledTimes(1);
    expect(CV.deleteOne).toHaveBeenCalledWith(
      {
        _id: currentCv._id,
        userId,
        version: currentCv.version,
        cloudinaryPublicId: currentCv.cloudinaryPublicId,
      },
      { session: expect.any(Object) },
    );
    expect(cvChunkService.deleteCvChunks).toHaveBeenCalledWith(
      userId,
      currentCv._id,
      { session: expect.any(Object) },
    );
    expect(mockDestroy).toHaveBeenCalledWith("old-cv", {
      resource_type: "raw",
      type: "private",
    });
  });

  it("does not delete CV chunks or assets for a CV owned by someone else", async () => {
    CV.findOne.mockResolvedValue(null);

    await expect(
      cvService.deleteCv(userId, currentCv._id),
    ).rejects.toMatchObject({ statusCode: 404, code: "CV_NOT_FOUND" });

    expect(CV.deleteOne).not.toHaveBeenCalled();
    expect(cvChunkService.deleteCvChunks).not.toHaveBeenCalled();
    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it("does not delete the Cloudinary asset when database deletion rolls back", async () => {
    CV.findOne.mockResolvedValue(currentCv);
    cvChunkService.deleteCvChunks.mockRejectedValue(
      new Error("database error"),
    );

    await expect(
      cvService.deleteCv(userId, currentCv._id),
    ).rejects.toMatchObject({ statusCode: 503, code: "CV_DELETE_FAILED" });

    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it("rejects invalid PDF signatures before extraction or upload", async () => {
    await expect(
      cvService.uploadCv(userId, category, createFile(Buffer.from("not pdf"))),
    ).rejects.toBeInstanceOf(ApiError);

    expect(extractPdfText).not.toHaveBeenCalled();
    expect(mockUploadStream).not.toHaveBeenCalled();
  });

  it("does not begin indexing when Cloudinary is not configured", async () => {
    isCloudinaryConfigured.mockReturnValue(false);

    await expect(
      cvService.uploadCv(userId, category, createFile()),
    ).rejects.toMatchObject({ code: "CV_STORAGE_NOT_CONFIGURED" });

    expect(extractPdfText).not.toHaveBeenCalled();
    expect(generateEmbeddings).not.toHaveBeenCalled();
  });
});
