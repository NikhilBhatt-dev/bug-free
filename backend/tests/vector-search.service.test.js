const mongoose = require("mongoose");
const { CVChunk } = require("../src/models");
const { GEMINI_EMBEDDING_DIMENSIONS } = require("../src/config/gemini");
const {
  DEFAULT_TOP_K,
  searchCvChunks,
} = require("../src/services/vector-search.service");

jest.mock("../src/models", () => ({
  CVChunk: {
    aggregate: jest.fn(),
  },
}));

const userId = "6b084ad86629da63beb44419";
const cvId = "6b084ad86629da63beb44420";

function createVector(value = 0.1) {
  return Array(GEMINI_EMBEDDING_DIMENSIONS).fill(value);
}

function mockAggregate(results) {
  const exec = jest.fn().mockResolvedValue(results);
  CVChunk.aggregate.mockReturnValue({
    option: jest.fn().mockReturnThis(),
    exec,
  });
  return exec;
}

function getVectorSearchStage() {
  return CVChunk.aggregate.mock.calls[0][0][0].$vectorSearch;
}

describe("CV chunk vector search service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns relevant chunks with CV reference, category, and similarity score", async () => {
    const results = [
      {
        text: "Relevant experience",
        cvId: new mongoose.Types.ObjectId(cvId),
        category: "Full-stack developer",
        score: 0.92,
      },
    ];
    mockAggregate(results);

    await expect(
      searchCvChunks({ userId, queryVector: createVector() }),
    ).resolves.toEqual(results);

    const pipeline = CVChunk.aggregate.mock.calls[0][0];
    expect(pipeline[0].$vectorSearch).toMatchObject({
      index: "cv_chunks_vector_index",
      path: "embedding",
      queryVector: createVector(),
      limit: DEFAULT_TOP_K,
    });
    expect(pipeline[0].$vectorSearch.numCandidates).toBe(100);
    expect(pipeline[1].$project).toEqual({
      _id: 0,
      text: 1,
      cvId: 1,
      category: 1,
      score: { $meta: "vectorSearchScore" },
    });
  });

  it("always scopes the vector index prefilter to the requesting user", async () => {
    mockAggregate([]);

    await searchCvChunks({ userId, queryVector: createVector() });

    const ownerFilter = getVectorSearchStage().filter.userId.$eq;
    expect(ownerFilter).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(ownerFilter.toString()).toBe(userId);
  });

  it("adds validated CV and category filters to the owner filter", async () => {
    mockAggregate([]);

    await searchCvChunks({
      userId,
      queryVector: createVector(),
      cvId,
      category: "Full-stack developer",
      topK: 7,
    });

    const vectorStage = getVectorSearchStage();
    expect(vectorStage.filter).toEqual({
      userId: { $eq: new mongoose.Types.ObjectId(userId) },
      cvId: { $eq: new mongoose.Types.ObjectId(cvId) },
      category: { $eq: "Full-stack developer" },
    });
    expect(vectorStage.limit).toBe(7);
    expect(vectorStage.numCandidates).toBe(100);
  });

  it("returns an empty result list when no chunks match", async () => {
    mockAggregate([]);

    await expect(
      searchCvChunks({ userId, queryVector: createVector() }),
    ).resolves.toEqual([]);
  });

  it("rejects invalid vectors, identifiers, filters, topK, and arbitrary input", async () => {
    const invalidOptions = [
      { userId, queryVector: [] },
      {
        userId,
        queryVector: [Number.NaN, ...createVector().slice(1)],
      },
      { userId, queryVector: Array(GEMINI_EMBEDDING_DIMENSIONS).fill(0) },
      { userId: "not-an-object-id", queryVector: createVector() },
      { userId, cvId: "not-an-object-id", queryVector: createVector() },
      { userId, category: "untrusted category", queryVector: createVector() },
      { userId, topK: 0, queryVector: createVector() },
      { userId, topK: 101, queryVector: createVector() },
      { userId, queryVector: createVector(), pipeline: [] },
    ];

    for (const options of invalidOptions) {
      await expect(searchCvChunks(options)).rejects.toMatchObject({
        statusCode: 400,
      });
    }
    expect(CVChunk.aggregate).not.toHaveBeenCalled();
  });

  it.each([
    "Search index cv_chunks_vector_index not found",
    "Search index is not yet queryable",
  ])(
    "returns a safe unavailable error when Atlas reports: %s",
    async (message) => {
      CVChunk.aggregate.mockReturnValue({
        option: jest.fn().mockReturnThis(),
        exec: jest.fn().mockRejectedValue(new Error(message)),
      });

      await expect(
        searchCvChunks({ userId, queryVector: createVector() }),
      ).rejects.toMatchObject({
        statusCode: 503,
        code: "VECTOR_SEARCH_INDEX_UNAVAILABLE",
        message: "CV vector search index is unavailable",
      });
    },
  );

  it("returns a sanitized error for other aggregation failures", async () => {
    CVChunk.aggregate.mockReturnValue({
      option: jest.fn().mockReturnThis(),
      exec: jest
        .fn()
        .mockRejectedValue(new Error("failure including private CV content")),
    });

    await expect(
      searchCvChunks({ userId, queryVector: createVector() }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "VECTOR_SEARCH_FAILED",
      message: "CV vector search failed",
    });
  });

  it("uses a bounded database execution time and maps expirations safely", async () => {
    CVChunk.aggregate.mockReturnValue({
      option: jest.fn().mockReturnThis(),
      exec: jest.fn().mockRejectedValue(
        Object.assign(new Error("private query details"), {
          code: 50,
          codeName: "MaxTimeMSExpired",
        }),
      ),
    });

    await expect(
      searchCvChunks({ userId, queryVector: createVector() }),
    ).rejects.toMatchObject({
      statusCode: 504,
      code: "VECTOR_SEARCH_TIMEOUT",
      message: "CV vector search timed out",
    });
    expect(CVChunk.aggregate.mock.results[0].value.option).toHaveBeenCalledWith(
      {
        maxTimeMS: 15000,
      },
    );
  });
});
