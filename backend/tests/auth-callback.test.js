jest.mock("../src/services/auth.service", () => ({
  createLoginToken: jest.fn(),
  findOrCreateGoogleUser: jest.fn(),
  getPublicUser: jest.fn(),
}));

const request = require("supertest");
const app = require("../src/app");
const { passport } = require("../src/config/passport");
const {
  createLoginToken,
  findOrCreateGoogleUser,
} = require("../src/services/auth.service");

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  FRONTEND_URL: process.env.FRONTEND_URL,
  COOKIE_SECURE: process.env.COOKIE_SECURE,
  COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE,
};

function restoreEnvironment() {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

describe("Google OAuth callback", () => {
  let authenticateSpy;

  beforeEach(() => {
    process.env.NODE_ENV = "production";
    process.env.FRONTEND_URL = "https://app.example.test";
    process.env.COOKIE_SECURE = "true";
    process.env.COOKIE_SAME_SITE = "none";
    findOrCreateGoogleUser.mockResolvedValue({
      _id: { toString: () => "user-id" },
      email: "user@example.test",
      role: "user",
    });
    createLoginToken.mockReturnValue("opaque-test-token");
    authenticateSpy = jest
      .spyOn(passport, "authenticate")
      .mockImplementation((...args) => {
        const callback = args[2];
        return () =>
          callback(null, {
            id: "google-id",
            displayName: "Test User",
            emails: [{ value: "user@example.test", verified: true }],
            photos: [],
          });
      });
  });

  afterEach(() => {
    authenticateSpy.mockRestore();
    jest.clearAllMocks();
    restoreEnvironment();
  });

  it("sets a secure auth cookie before redirecting to the frontend", async () => {
    const response = await request(app)
      .get("/api/auth/google/callback?state=matching-state")
      .set("Cookie", "jobpilot_oauth_state=matching-state");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("https://app.example.test/dashboard");

    const authCookie = response.headers["set-cookie"].find((cookie) =>
      cookie.startsWith("jobpilot_auth="),
    );
    expect(authCookie).toContain("jobpilot_auth=opaque-test-token;");
    expect(authCookie).toContain("Path=/");
    expect(authCookie).toContain("HttpOnly");
    expect(authCookie).toContain("Secure");
    expect(authCookie).toContain("SameSite=None");
  });
});
