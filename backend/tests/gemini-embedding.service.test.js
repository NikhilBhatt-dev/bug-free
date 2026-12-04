const {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_TIMEOUT_MS,
  GEMINI_EMBEDDING_URL,
} = require("../src/config/gemini");
const {
  generateEmbeddings,
  generateQueryEmbedding,
} = require("../src/services/gemini-embedding.service");

const originalFetch = global.fetch;
const originalApiKey = process.env.GEMINI_API_KEY;

function createEmbedding(value) {
  return {
    values: Array(GEMINI_EMBEDDING_DIMENSIONS).fill(value),
  };
}

function createResponse(embeddings) {
  return {
    ok: true,
    status: 200,
    json: jest.fn().mockResolvedValue({ embeddings }),
  };
}

describe("Gemini embedding service", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-gemini-api-key";
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
    jest.useRealTimers();
  });

  it("generates one 3072-dimensional embedding for a text chunk", async () => {
    global.fetch.mockResolvedValue(createResponse([createEmbedding(0.25)]));

    const embeddings = await generateEmbeddings(["A CV text chunk"]);

    expect(embeddings).toHaveLength(1);
    expect(embeddings[0]).toHaveLength(GEMINI_EMBEDDING_DIMENSIONS);
    expect(embeddings[0].every(Number.isFinite)).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      GEMINI_EMBEDDING_URL,
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": "test-gemini-api-key",
        },
      }),
    );
  });

  it("embeds multiple chunks in input order as retrieval documents", async () => {
    global.fetch.mockResolvedValue(
      createResponse([createEmbedding(0.1), createEmbedding(0.2)]),
    );

    const chunks = ["first CV chunk", "second CV chunk"];
    const embeddings = await generateEmbeddings(chunks);
    const request = JSON.parse(global.fetch.mock.calls[0][1].body);

    expect(embeddings.map((vector) => vector[0])).toEqual([0.1, 0.2]);
    expect(request.requests).toEqual(
      chunks.map((text) => ({
        model: `models/${GEMINI_EMBEDDING_MODEL}`,
        content: { parts: [{ text }] },
        taskType: "RETRIEVAL_DOCUMENT",
      })),
    );
    expect(request.outputDimensionality).toBeUndefined();
  });

  it("embeds a search query using RETRIEVAL_QUERY", async () => {
    global.fetch.mockResolvedValue(createResponse([createEmbedding(0.35)]));

    const embedding = await generateQueryEmbedding("A software role");
    const request = JSON.parse(global.fetch.mock.calls[0][1].body);

    expect(embedding[0]).toBe(0.35);
    expect(request.requests[0].taskType).toBe("RETRIEVAL_QUERY");
    expect(request.requests[0].content.parts[0].text).toBe("A software role");
  });

  it("rejects empty search queries without making a request", async () => {
    await expect(generateQueryEmbedding(" \n ")).rejects.toMatchObject({
      code: "INVALID_EMBEDDING_INPUT",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("preserves order when chunk arrays span multiple API requests", async () => {
    const chunks = Array.from({ length: 101 }, (_, index) => `chunk-${index}`);
    global.fetch
      .mockResolvedValueOnce(
        createResponse(
          Array.from({ length: 100 }, (_, index) => createEmbedding(index)),
        ),
      )
      .mockResolvedValueOnce(createResponse([createEmbedding(100)]));

    const embeddings = await generateEmbeddings(chunks);
    const secondRequest = JSON.parse(global.fetch.mock.calls[1][1].body);

    expect(embeddings.map((vector) => vector[0])).toEqual(
      Array.from({ length: 101 }, (_, index) => index),
    );
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(secondRequest.requests).toHaveLength(1);
    expect(secondRequest.requests[0].content.parts[0].text).toBe("chunk-100");
  });

  it("returns no vectors and makes no request for an empty chunk list", async () => {
    await expect(generateEmbeddings([])).resolves.toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects missing vectors and malformed or non-finite embedding values", async () => {
    const nonFiniteVector = Array(GEMINI_EMBEDDING_DIMENSIONS).fill(0.1);
    nonFiniteVector[42] = Number.NaN;
    const malformedResponses = [
      {},
      { embeddings: [{}] },
      { embeddings: [{ values: [0.1] }] },
      { embeddings: [{ values: nonFiniteVector }] },
    ];

    for (const responseBody of malformedResponses) {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(responseBody),
      });

      await expect(generateEmbeddings(["CV chunk"])).rejects.toMatchObject({
        statusCode: 502,
        code: "GEMINI_RESPONSE_INVALID",
      });
    }
  });

  it("rejects provider failures without exposing provider or request content", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: jest.fn().mockResolvedValue({
        error: { message: "provider error containing private CV text" },
      }),
    });

    let thrownError;
    try {
      await generateEmbeddings(["private CV text"]);
    } catch (error) {
      thrownError = error;
    }

    expect(thrownError).toMatchObject({
      statusCode: 502,
      code: "GEMINI_API_REQUEST_FAILED",
      message: "Gemini embedding request failed",
    });
    expect(thrownError.message).not.toContain("test-gemini-api-key");
    expect(thrownError.message).not.toContain("private CV text");
  });

  it("maps request timeouts to a safe error", async () => {
    jest.useFakeTimers();
    global.fetch.mockImplementation(
      (_url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              const error = new Error("private CV text");
              error.name = "AbortError";
              reject(error);
            },
            { once: true },
          );
        }),
    );

    const pending = generateEmbeddings(["private CV text"]);
    const expectedError = expect(pending).rejects.toMatchObject({
      statusCode: 504,
      code: "GEMINI_REQUEST_TIMEOUT",
      message: "Gemini embedding request timed out",
    });
    await jest.advanceTimersByTimeAsync(GEMINI_EMBEDDING_TIMEOUT_MS);

    await expectedError;
  });

  it("rejects missing API keys without making a request", async () => {
    delete process.env.GEMINI_API_KEY;

    await expect(generateEmbeddings(["CV chunk"])).rejects.toMatchObject({
      statusCode: 503,
      code: "GEMINI_NOT_CONFIGURED",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects chunks that are not non-empty strings", async () => {
    await expect(
      generateEmbeddings(["valid chunk", " \n "]),
    ).rejects.toMatchObject({
      code: "INVALID_EMBEDDING_INPUT",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
