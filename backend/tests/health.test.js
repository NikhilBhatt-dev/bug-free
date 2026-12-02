const request = require("supertest");
const app = require("../src/app");

describe("GET /", () => {
  it("returns the standard welcome response", async () => {
    const response = await request(app).get("/");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: "Welcome to JobPilot API",
      data: { status: "Operational", version: "1.0.0" },
      error: null,
    });
  });
});

describe("GET /api/health", () => {
  it("returns the standard healthy response", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe("ok");
    expect(response.body.error).toBeNull();
  });
});
