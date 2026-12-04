const { EmailTemplate } = require("../src/models");
const templateService = require("../src/services/template.service");

describe("Email template placeholder and category behavior", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("extracts the supported template placeholders", () => {
    expect(
      templateService.getPlaceholders(
        "{{companyName}} {{jobRole}} {{hrName}}",
      ),
    ).toEqual(["companyName", "jobRole", "hrName"]);
  });

  it("renders supported placeholders and rejects missing values", () => {
    const rendered = templateService.renderPlaceholders(
      "Hello {{hrName}}, about {{jobRole}} at {{companyName}}.",
      {
        companyName: "Example Inc.",
        jobRole: "Engineer",
        hrName: "Taylor",
      },
    );

    expect(rendered).toBe("Hello Taylor, about Engineer at Example Inc..");
    expect(() =>
      templateService.renderPlaceholders("Hello {{hrName}}", {}),
    ).toThrow(
      expect.objectContaining({ code: "PLACEHOLDER_VALUE_REQUIRED" }),
    );
  });

  it("enforces one template per user and category", () => {
    const categoryIndex = EmailTemplate.schema
      .indexes()
      .find(
        ([fields]) => fields.userId === 1 && fields.category === 1,
      );

    expect(categoryIndex[1].unique).toBe(true);
  });

  it("updates an existing user/category template without conflicting category operators", async () => {
    const userId = "507f1f77bcf86cd799439011";
    const existingTemplate = {
      userId,
      category: "Full-stack developer",
      subject: "Updated subject",
      body: "Updated body",
      isActive: true,
    };
    const updateSpy = jest
      .spyOn(EmailTemplate, "findOneAndUpdate")
      .mockResolvedValue(existingTemplate);

    await expect(
      templateService.saveTemplate(userId, "Full-stack developer", {
        category: "Full-stack developer",
        subject: "Updated subject",
        body: "Updated body",
      }),
    ).resolves.toBe(existingTemplate);

    expect(updateSpy).toHaveBeenCalledWith(
      { userId, category: "Full-stack developer" },
      {
        $set: { subject: "Updated subject", body: "Updated body" },
        $setOnInsert: { userId, category: "Full-stack developer" },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
  });

  it("creates a missing user/category template using the identity only on insert", async () => {
    const userId = "507f1f77bcf86cd799439011";
    const insertedTemplate = {
      userId,
      category: "Full-stack developer",
      subject: "New subject",
      body: "New body",
      isActive: true,
    };
    const updateSpy = jest
      .spyOn(EmailTemplate, "findOneAndUpdate")
      .mockResolvedValue(insertedTemplate);

    await expect(
      templateService.saveTemplate(userId, "Full-stack developer", {
        category: "Full-stack developer",
        subject: "New subject",
        body: "New body",
      }),
    ).resolves.toBe(insertedTemplate);

    expect(updateSpy).toHaveBeenCalledWith(
      { userId, category: "Full-stack developer" },
      {
        $set: { subject: "New subject", body: "New body" },
        $setOnInsert: { userId, category: "Full-stack developer" },
      },
      expect.objectContaining({ upsert: true, setDefaultsOnInsert: true }),
    );
  });
});
