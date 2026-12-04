const mongoose = require("mongoose");
const { User, UserSettings } = require("../src/models");
const { findOrCreateGoogleUser } = require("../src/services/auth.service");

describe("Google user creation", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("creates missing user settings with a valid default category", async () => {
    const userId = new mongoose.Types.ObjectId();
    const user = {
      _id: userId,
      email: "person@example.com",
      displayName: "Person",
      role: "user",
    };

    jest.spyOn(User, "findOne").mockResolvedValue(null);
    jest.spyOn(User, "create").mockResolvedValue(user);
    const settingsUpsert = jest
      .spyOn(UserSettings.collection, "updateOne")
      .mockResolvedValue({
        acknowledged: true,
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 1,
      });

    await expect(
      findOrCreateGoogleUser({
        id: "google-user-id",
        displayName: "Person",
        emails: [{ value: "person@example.com", verified: true }],
        photos: [],
      }),
    ).resolves.toBe(user);

    expect(settingsUpsert).toHaveBeenCalledWith(
      { userId },
      expect.objectContaining({
        $setOnInsert: expect.objectContaining({
          userId,
          defaultApplicationCategory: "Other",
        }),
      }),
      expect.objectContaining({ upsert: true }),
    );
  });
});
