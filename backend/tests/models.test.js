const mongoose = require("mongoose");
const {
  Application,
  CV,
  CVChunk,
  EmailJob,
  EmailTemplate,
  SentEmail,
  User,
  UserSettings,
} = require("../src/models");

const userId = new mongoose.Types.ObjectId();
const applicationId = new mongoose.Types.ObjectId();
const cvId = new mongoose.Types.ObjectId();

async function getValidationErrors(document) {
  try {
    await document.validate();
    return null;
  } catch (error) {
    return error.errors;
  }
}

describe("Mongoose model validation and indexes", () => {
  it("validates required User fields and normalizes email", async () => {
    const invalidUser = new User({ displayName: "Missing Email" });
    const invalidUserErrors = await getValidationErrors(invalidUser);
    expect(invalidUserErrors.email).toBeDefined();

    const user = new User({
      googleId: "google-user-id",
      email: "PERSON@EXAMPLE.COM",
      displayName: "Person",
    });
    expect(await getValidationErrors(user)).toBeNull();
    expect(user.email).toBe("person@example.com");
  });

  it("enforces application categories and email validation", async () => {
    const application = new Application({
      userId,
      companyName: "Example Inc.",
      jobRole: "Developer",
      hrEmail: "not-an-email",
      category: "not-a-category",
    });
    const validationErrors = await getValidationErrors(application);

    expect(validationErrors.hrEmail).toBeDefined();
    expect(validationErrors.category).toBeDefined();
  });

  it("declares a unique user/category index for CVs", () => {
    const indexes = CV.schema.indexes();
    const categoryIndex = indexes.find(
      ([fields]) => fields.userId === 1 && fields.category === 1,
    );
    expect(categoryIndex[1].unique).toBe(true);
  });

  it("declares the CV chunk collection and duplicate-prevention indexes", () => {
    const indexes = CVChunk.schema.indexes();
    const uniqueChunkIndex = indexes.find(
      ([fields]) =>
        fields.userId === 1 &&
        fields.cvId === 1 &&
        fields.chunkIndex === 1,
    );
    const categoryIndex = indexes.find(
      ([fields]) => fields.userId === 1 && fields.category === 1,
    );

    expect(CVChunk.collection.collectionName).toBe("cv_chunks");
    expect(uniqueChunkIndex[1].unique).toBe(true);
    expect(categoryIndex).toBeDefined();
  });

  it("validates CV chunk ownership fields and finite 3072-value embeddings", async () => {
    const chunkData = {
      userId,
      cvId,
      category: "Full-stack developer",
      chunkIndex: 0,
      text: "CV text",
      embedding: Array(3072).fill(0.25),
      textHash: "a".repeat(64),
      sourceVersion: 1,
      modelName: "gemini-embedding-001",
    };
    const validChunk = new CVChunk(chunkData);
    expect(await getValidationErrors(validChunk)).toBeNull();

    const shortEmbedding = new CVChunk({
      ...chunkData,
      embedding: [0.25],
    });
    expect((await getValidationErrors(shortEmbedding)).embedding).toBeDefined();

    const nonFiniteEmbedding = [...chunkData.embedding];
    nonFiniteEmbedding[10] = Number.POSITIVE_INFINITY;
    const invalidEmbedding = new CVChunk({
      ...chunkData,
      embedding: nonFiniteEmbedding,
    });
    expect(
      (await getValidationErrors(invalidEmbedding)).embedding,
    ).toBeDefined();
  });

  it("validates template, sent-email, and job safety bounds", async () => {
    const template = new EmailTemplate({
      userId,
      category: "Full-stack developer",
      subject: "",
      body: "",
    });
    const templateErrors = await getValidationErrors(template);
    expect(templateErrors.subject).toBeDefined();

    const sentEmail = new SentEmail({
      userId,
      applicationId,
      recipient: "person@example.com",
      subject: "Hello",
      body: "Message",
      cvReference: {
        cvId,
        cloudinaryPublicId: "cv",
        originalFileName: "cv.pdf",
      },
    });
    const sentEmailErrors = await getValidationErrors(sentEmail);
    expect(sentEmailErrors.idempotencyKey).toBeDefined();

    const job = new EmailJob({ userId, items: [], delayMs: 500 });
    const jobErrors = await getValidationErrors(job);
    expect(jobErrors.items).toBeDefined();
    expect(jobErrors.delayMs).toBeDefined();
  });

  it("limits settings to JobPilot's daily cap", async () => {
    const settings = new UserSettings({ userId, dailySendingLimit: 21 });
    const settingsErrors = await getValidationErrors(settings);
    expect(settingsErrors.dailySendingLimit).toBeDefined();
  });

  it("defaults the application category to a valid enum value", async () => {
    const settings = new UserSettings({ userId });
    const categoryPath = UserSettings.schema.path("defaultApplicationCategory");

    expect(categoryPath.enumValues).toContain(
      settings.defaultApplicationCategory,
    );
    expect(await getValidationErrors(settings)).toBeNull();
  });
});
