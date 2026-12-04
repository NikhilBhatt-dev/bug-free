const crypto = require("crypto");
const { CV, CVChunk } = require("../src/models");
const cvChunkService = require("../src/services/cv-chunk.service");
const { GEMINI_EMBEDDING_DIMENSIONS } = require("../src/config/gemini");

jest.mock("../src/models", () => ({
  CV: {
    findOne: jest.fn(),
  },
  CVChunk: {
    bulkWrite: jest.fn(),
    deleteMany: jest.fn(),
    countDocuments: jest.fn(),
    updateMany: jest.fn(),
  },
}));

const userId = "6b084ad86629da63beb44419";
const cvId = "6b084ad86629da63beb44420";
const cv = {
  _id: cvId,
  category: "Full-stack developer",
  version: 3,
};

function createEmbedding(value = 0.1) {
  return Array(GEMINI_EMBEDDING_DIMENSIONS).fill(value);
}

describe("CV chunk storage service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    CV.findOne.mockResolvedValue(cv);
    CVChunk.bulkWrite.mockResolvedValue({ modifiedCount: 0 });
    CVChunk.deleteMany.mockResolvedValue({ deletedCount: 0 });
    CVChunk.countDocuments.mockReturnValue({
      session: jest.fn().mockResolvedValue(2),
    });
    CVChunk.updateMany.mockResolvedValue({ modifiedCount: 2 });
  });

  it("stores chunks and embeddings in order with source metadata and hashes", async () => {
    const chunks = ["first chunk", "second chunk"];
    const embeddings = [createEmbedding(0.1), createEmbedding(0.2)];

    await expect(
      cvChunkService.saveCvChunks(userId, cvId, chunks, embeddings),
    ).resolves.toEqual({ cvId, chunkCount: 2 });

    expect(CV.findOne).toHaveBeenCalledWith({ _id: cvId, userId });
    const operations = CVChunk.bulkWrite.mock.calls[0][0];
    expect(
      operations.map(({ replaceOne }) => ({
        filter: replaceOne.filter,
        replacement: replaceOne.replacement,
        upsert: replaceOne.upsert,
      })),
    ).toEqual([
      {
        filter: { userId, cvId, chunkIndex: 0 },
        replacement: {
          userId,
          cvId,
          category: cv.category,
          chunkIndex: 0,
          text: chunks[0],
          embedding: embeddings[0],
          textHash: crypto
            .createHash("sha256")
            .update(chunks[0], "utf8")
            .digest("hex"),
          sourceVersion: cv.version,
          modelName: "gemini-embedding-001",
        },
        upsert: true,
      },
      {
        filter: { userId, cvId, chunkIndex: 1 },
        replacement: {
          userId,
          cvId,
          category: cv.category,
          chunkIndex: 1,
          text: chunks[1],
          embedding: embeddings[1],
          textHash: crypto
            .createHash("sha256")
            .update(chunks[1], "utf8")
            .digest("hex"),
          sourceVersion: cv.version,
          modelName: "gemini-embedding-001",
        },
        upsert: true,
      },
    ]);
    expect(CVChunk.bulkWrite).toHaveBeenCalledWith(operations, {
      ordered: true,
    });
    expect(CVChunk.deleteMany).toHaveBeenCalledWith({
      userId,
      cvId,
      chunkIndex: { $gte: 2 },
    });
  });

  it("uses the owner and CV identifiers on all storage and cleanup filters", async () => {
    await cvChunkService.saveCvChunks(
      userId,
      cvId,
      ["owned chunk"],
      [createEmbedding()],
    );
    await cvChunkService.deleteCvChunks(userId, cvId);

    expect(CV.findOne).toHaveBeenCalledWith({ _id: cvId, userId });
    expect(CVChunk.bulkWrite.mock.calls[0][0][0].replaceOne.filter).toEqual({
      userId,
      cvId,
      chunkIndex: 0,
    });
    expect(CVChunk.deleteMany).toHaveBeenLastCalledWith({ userId, cvId });
  });

  it("rejects access to a CV not owned by the requesting user", async () => {
    CV.findOne.mockResolvedValue(null);

    await expect(
      cvChunkService.saveCvChunks(
        userId,
        cvId,
        ["other user's chunk"],
        [createEmbedding()],
      ),
    ).rejects.toMatchObject({ statusCode: 404, code: "CV_NOT_FOUND" });

    expect(CVChunk.bulkWrite).not.toHaveBeenCalled();
    expect(CVChunk.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects invalid ownership identifiers without querying or deleting", async () => {
    await expect(
      cvChunkService.saveCvChunks(undefined, cvId, [], []),
    ).rejects.toMatchObject({ code: "CV_CHUNK_OWNERSHIP_INVALID" });
    await expect(
      cvChunkService.deleteCvChunks(userId, undefined),
    ).rejects.toMatchObject({ code: "CV_CHUNK_OWNERSHIP_INVALID" });

    expect(CV.findOne).not.toHaveBeenCalled();
    expect(CVChunk.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects mismatched chunk and embedding counts before writing", async () => {
    await expect(
      cvChunkService.saveCvChunks(userId, cvId, ["chunk"], []),
    ).rejects.toMatchObject({ code: "CV_CHUNK_EMBEDDINGS_MISMATCH" });

    expect(CV.findOne).not.toHaveBeenCalled();
    expect(CVChunk.bulkWrite).not.toHaveBeenCalled();
  });

  it("rejects empty chunks and invalid embeddings before writing", async () => {
    await expect(
      cvChunkService.saveCvChunks(userId, cvId, [" "], [createEmbedding()]),
    ).rejects.toMatchObject({ code: "CV_CHUNKS_INVALID" });

    const invalidEmbedding = createEmbedding();
    invalidEmbedding[0] = Number.NaN;
    await expect(
      cvChunkService.saveCvChunks(userId, cvId, ["chunk"], [invalidEmbedding]),
    ).rejects.toMatchObject({ code: "CV_EMBEDDING_INVALID" });

    expect(CVChunk.bulkWrite).not.toHaveBeenCalled();
  });

  it("replaces existing indexes through idempotent upserts", async () => {
    await cvChunkService.saveCvChunks(
      userId,
      cvId,
      ["same index"],
      [createEmbedding()],
    );
    await cvChunkService.saveCvChunks(
      userId,
      cvId,
      ["same index"],
      [createEmbedding(0.2)],
    );

    expect(CVChunk.bulkWrite).toHaveBeenCalledTimes(2);
    expect(CVChunk.bulkWrite.mock.calls[0][0][0].replaceOne.filter).toEqual(
      CVChunk.bulkWrite.mock.calls[1][0][0].replaceOne.filter,
    );
    expect(CVChunk.bulkWrite.mock.calls[1][0][0].replaceOne.upsert).toBe(true);
  });

  it("clears all chunks for an owned CV when given empty replacement data", async () => {
    await expect(
      cvChunkService.saveCvChunks(userId, cvId, [], []),
    ).resolves.toEqual({ cvId, chunkCount: 0 });

    expect(CVChunk.bulkWrite).not.toHaveBeenCalled();
    expect(CVChunk.deleteMany).toHaveBeenCalledWith({
      userId,
      cvId,
      chunkIndex: { $gte: 0 },
    });
  });

  it("stages chunks under a separate CV id before replacement", async () => {
    const stagingCvId = "6b084ad86629da63beb44422";
    await expect(
      cvChunkService.stageCvChunks(
        userId,
        stagingCvId,
        cv.category,
        4,
        ["staged chunk"],
        [createEmbedding(0.4)],
        cvId,
      ),
    ).resolves.toEqual({ cvId: stagingCvId, chunkCount: 1 });

    expect(CV.findOne).toHaveBeenCalledWith({ _id: cvId, userId });
    expect(
      CVChunk.bulkWrite.mock.calls[0][0][0].replaceOne.replacement,
    ).toEqual(
      expect.objectContaining({
        userId,
        cvId: stagingCvId,
        category: cv.category,
        chunkIndex: 0,
        text: "staged chunk",
        sourceVersion: 4,
      }),
    );
    expect(CVChunk.deleteMany).toHaveBeenCalledWith({
      userId,
      cvId: stagingCvId,
      chunkIndex: { $gte: 1 },
    });
  });

  it("rejects staging for a CV not owned by the user", async () => {
    CV.findOne.mockResolvedValue(null);

    await expect(
      cvChunkService.stageCvChunks(
        userId,
        "6b084ad86629da63beb44422",
        cv.category,
        4,
        ["staged chunk"],
        [createEmbedding()],
        cvId,
      ),
    ).rejects.toMatchObject({ statusCode: 404, code: "CV_NOT_FOUND" });

    expect(CVChunk.bulkWrite).not.toHaveBeenCalled();
  });

  it("promotes exactly the expected staged chunks within a transaction", async () => {
    const stagingCvId = "6b084ad86629da63beb44422";
    const session = {};

    await expect(
      cvChunkService.promoteStagedCvChunks(
        userId,
        stagingCvId,
        cvId,
        2,
        session,
      ),
    ).resolves.toEqual({ cvId, chunkCount: 2 });

    expect(CVChunk.countDocuments).toHaveBeenCalledWith({
      userId,
      cvId: stagingCvId,
    });
    expect(
      CVChunk.countDocuments.mock.results[0].value.session,
    ).toHaveBeenCalledWith(session);
    expect(CVChunk.deleteMany).toHaveBeenCalledWith(
      { userId, cvId },
      { session },
    );
    expect(CVChunk.updateMany).toHaveBeenCalledWith(
      { userId, cvId: stagingCvId },
      { $set: { cvId } },
      { session },
    );
  });
});
