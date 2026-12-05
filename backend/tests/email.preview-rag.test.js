process.env.JWT_SECRET = "test-only-jwt-secret-that-is-not-used-outside-tests";

const mongoose = require("mongoose");
const { ApiError } = require("../src/utils/apiError");

jest.mock("../src/models", () => ({
  Application: { findOne: jest.fn() },
  CV: { findOne: jest.fn() },
  EmailTemplate: { findOne: jest.fn() },
  EmailJob: {
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
  SentEmail: { countDocuments: jest.fn(), findOne: jest.fn() },
  UserSettings: { findOne: jest.fn(), updateOne: jest.fn() },
}));

jest.mock("../src/services/gemini-embedding.service", () => ({
  generateQueryEmbedding: jest.fn(),
}));

jest.mock("../src/services/vector-search.service", () => ({
  searchCvChunks: jest.fn(),
}));

jest.mock("../src/services/llm.service", () => ({
  generateApplicationEmail: jest.fn(),
}));

const { Application, CV, EmailTemplate } = require("../src/models");
const {
  generateQueryEmbedding,
} = require("../src/services/gemini-embedding.service");
const { searchCvChunks } = require("../src/services/vector-search.service");
const { generateApplicationEmail } = require("../src/services/llm.service");
const { previewEmail } = require("../src/services/email.service");

const userId = new mongoose.Types.ObjectId().toString();
const jobDescription =
  "Build reliable services for customer account management.";
const queryVector = [0.1, 0.2, 0.3];
const chunkText = "Built services for customer account management.";

function configurePreview() {
  const applicationId = new mongoose.Types.ObjectId();
  const templateId = new mongoose.Types.ObjectId();
  const cvId = new mongoose.Types.ObjectId();
  const category = "Full-stack developer";
  const cv = {
    _id: cvId,
    userId: new mongoose.Types.ObjectId(userId),
    category,
    cloudinaryPublicId: "private-cv-object",
    originalFileName: "resume.pdf",
    mimeType: "application/pdf",
    fileSizeBytes: 512,
  };
  const template = {
    _id: templateId,
    subject: "Application for {{jobRole}} at {{companyName}}",
    body: "Hello {{hrName}}, I am applying for {{jobRole}}.",
  };
  const chunk = {
    text: chunkText,
    cvId,
    category,
    score: 0.91,
  };

  Application.findOne.mockResolvedValue({
    _id: applicationId,
    companyName: "Example Inc.",
    jobRole: "Platform Engineer",
    hrEmail: "hr@example.com",
    hrName: "Taylor",
    category,
  });
  EmailTemplate.findOne.mockResolvedValue(template);
  CV.findOne.mockResolvedValue(cv);
  generateQueryEmbedding.mockResolvedValue(queryVector);
  searchCvChunks.mockResolvedValue([chunk]);
  generateApplicationEmail.mockResolvedValue({
    subject: "Application for Platform Engineer at Example Inc.",
    body: "My experience includes building reliable services.",
    provider: "gemini",
  });

  return { applicationId, category, chunk, cv, cvId, template, templateId };
}

describe("RAG email preview integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("rejects missing or oversized job descriptions before reading application data", async () => {
    await expect(
      previewEmail(userId, { applicationId: new mongoose.Types.ObjectId() }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_JOB_DESCRIPTION",
    });
    await expect(
      previewEmail(userId, {
        applicationId: new mongoose.Types.ObjectId(),
        jobDescription: "x".repeat(20001),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_JOB_DESCRIPTION",
    });

    expect(Application.findOne).not.toHaveBeenCalled();
  });

  it("retrieves only the owned CV context and generates the existing preview shape", async () => {
    const { applicationId, category, chunk, cv, cvId, template } =
      configurePreview();

    const preview = await previewEmail(userId, {
      applicationId: applicationId.toString(),
      jobDescription,
    });

    expect(CV.findOne).toHaveBeenCalledWith({ userId, category });
    expect(generateQueryEmbedding).toHaveBeenCalledWith(jobDescription);
    expect(searchCvChunks).toHaveBeenCalledWith({
      userId,
      cvId,
      category,
      queryVector,
    });
    expect(generateApplicationEmail).toHaveBeenCalledWith({
      jobDescription,
      template: { subject: template.subject, body: template.body },
      placeholders: {
        companyName: "Example Inc.",
        jobRole: "Platform Engineer",
        hrName: "Taylor",
      },
      relevantCvChunks: [chunk],
    });
    expect(preview).toMatchObject({
      subject: "Application for Platform Engineer at Example Inc.",
      body: "My experience includes building reliable services.",
      cvReference: {
        cvId: cvId.toString(),
        cloudinaryPublicId: cv.cloudinaryPublicId,
      },
    });
    expect(preview).not.toHaveProperty("provider");
    expect(console.log).toHaveBeenCalledWith("AI email preview generated", {
      provider: "gemini",
    });
  });

  it("rejects a CV owned by another user before embedding or retrieval", async () => {
    const { applicationId, cv, category } = configurePreview();
    CV.findOne.mockResolvedValue({
      ...cv,
      userId: new mongoose.Types.ObjectId(),
    });

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "MATCHING_CV_REQUIRED" });

    expect(CV.findOne).toHaveBeenCalledWith({ userId, category });
    expect(generateQueryEmbedding).not.toHaveBeenCalled();
    expect(searchCvChunks).not.toHaveBeenCalled();
    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("rejects preview when the authenticated user's category CV is missing", async () => {
    const { applicationId } = configurePreview();
    CV.findOne.mockResolvedValue(null);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({ code: "MATCHING_CV_REQUIRED" });
    expect(generateQueryEmbedding).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "Email preview dependency failed",
      {
        stage: "cv_lookup",
        provider: "mongodb",
        errorCode: "MATCHING_CV_REQUIRED",
        status: 404,
      },
    );
  });

  it("logs sanitized diagnostics when CV lookup fails", async () => {
    const { applicationId } = configurePreview();
    const databaseError = new Error("database URL and private user data");
    databaseError.code = "MONGO_LOOKUP_FAILED";
    databaseError.status = 503;
    CV.findOne.mockRejectedValue(databaseError);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toBe(databaseError);

    expect(console.error).toHaveBeenCalledWith(
      "Email preview dependency failed",
      {
        stage: "cv_lookup",
        provider: "mongodb",
        errorCode: "MONGO_LOOKUP_FAILED",
        status: 503,
      },
    );
    expect(JSON.stringify(console.error.mock.calls)).not.toContain(
      "database URL",
    );
    expect(JSON.stringify(console.error.mock.calls)).not.toContain(userId);
  });

  it("logs sanitized Gemini embedding diagnostics", async () => {
    const { applicationId } = configurePreview();
    const providerError = new ApiError(
      504,
      "Embedding failed with private prompt content",
      "GEMINI_REQUEST_TIMEOUT",
    );
    generateQueryEmbedding.mockRejectedValue(providerError);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toBe(providerError);

    expect(console.error).toHaveBeenCalledWith(
      "Email preview dependency failed",
      {
        stage: "gemini_embedding",
        provider: "gemini",
        errorCode: "GEMINI_REQUEST_TIMEOUT",
        status: 504,
      },
    );
    expect(JSON.stringify(console.error.mock.calls)).not.toContain(
      "private prompt content",
    );
    expect(searchCvChunks).not.toHaveBeenCalled();
  });

  it("logs sanitized vector-search diagnostics", async () => {
    const { applicationId } = configurePreview();
    const searchError = new ApiError(
      503,
      "Atlas failure with private CV content",
      "VECTOR_SEARCH_INDEX_UNAVAILABLE",
    );
    searchCvChunks.mockRejectedValue(searchError);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toBe(searchError);

    expect(console.error).toHaveBeenCalledWith(
      "Email preview dependency failed",
      {
        stage: "vector_search",
        provider: "mongodb_atlas",
        errorCode: "VECTOR_SEARCH_INDEX_UNAVAILABLE",
        status: 503,
      },
    );
    expect(JSON.stringify(console.error.mock.calls)).not.toContain(
      "private CV content",
    );
    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("fails safely and does not generate when retrieval finds no chunks", async () => {
    const { applicationId } = configurePreview();
    searchCvChunks.mockResolvedValue([]);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: "CV_CONTEXT_NOT_FOUND",
    });
    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("fails safely when the vector index is unavailable", async () => {
    const { applicationId } = configurePreview();
    searchCvChunks.mockRejectedValue(
      new ApiError(
        503,
        "CV vector search index is unavailable",
        "VECTOR_SEARCH_INDEX_UNAVAILABLE",
      ),
    );

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "VECTOR_SEARCH_INDEX_UNAVAILABLE",
      message: "CV vector search index is unavailable",
    });
    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("does not generate an email when retrieval times out", async () => {
    const { applicationId } = configurePreview();
    searchCvChunks.mockRejectedValue(
      new ApiError(504, "CV vector search timed out", "VECTOR_SEARCH_TIMEOUT"),
    );

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({
      statusCode: 504,
      code: "VECTOR_SEARCH_TIMEOUT",
    });

    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("propagates a safe generation timeout without changing preview data", async () => {
    const { applicationId } = configurePreview();
    generateApplicationEmail.mockRejectedValue(
      new ApiError(504, "AI email generation failed", "LLM_REQUEST_TIMEOUT"),
    );

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({
      statusCode: 504,
      code: "LLM_REQUEST_TIMEOUT",
      message: "AI email generation failed",
    });
  });

  it("rejects retrieval results that reference a different CV", async () => {
    const { applicationId, category } = configurePreview();
    searchCvChunks.mockResolvedValue([
      {
        text: chunkText,
        cvId: new mongoose.Types.ObjectId(),
        category,
        score: 0.91,
      },
    ]);

    await expect(
      previewEmail(userId, {
        applicationId: applicationId.toString(),
        jobDescription,
      }),
    ).rejects.toMatchObject({ code: "CV_CONTEXT_INVALID" });
    expect(generateApplicationEmail).not.toHaveBeenCalled();
  });

  it("keeps a successful Groq fallback provider internal to the preview", async () => {
    const { applicationId } = configurePreview();
    generateApplicationEmail.mockResolvedValue({
      subject: "Application for Platform Engineer at Example Inc.",
      body: "Fallback-generated email.",
      provider: "groq",
    });

    const preview = await previewEmail(userId, {
      applicationId: applicationId.toString(),
      jobDescription,
    });

    expect(preview.body).toBe("Fallback-generated email.");
    expect(preview).not.toHaveProperty("provider");
    expect(console.log).toHaveBeenCalledWith("AI email preview generated", {
      provider: "groq",
    });
  });
});
