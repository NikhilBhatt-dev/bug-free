const { ApiError } = require("../utils/apiError");
const { verifyAccessToken } = require("../utils/jwt");

function getRequestToken(req) {
  const authorization = req.get("authorization");
  if (authorization?.startsWith("Bearer "))
    return authorization.slice(7).trim();
  return req.cookies?.jobpilot_auth;
}

function authenticate(req, res, next) {
  const token = getRequestToken(req);
  if (!token) {
    return next(
      new ApiError(401, "Authentication is required", "AUTH_REQUIRED"),
    );
  }

  try {
    const claims = verifyAccessToken(token);
    req.user = { id: claims.sub, email: claims.email, role: claims.role };
    return next();
  } catch (error) {
    if (error instanceof ApiError) return next(error);
    return next(
      new ApiError(401, "Your session is invalid or expired", "AUTH_INVALID"),
    );
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user)
      return next(
        new ApiError(401, "Authentication is required", "AUTH_REQUIRED"),
      );
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(
          403,
          "You do not have permission for this action",
          "FORBIDDEN",
        ),
      );
    }
    return next();
  };
}

function requireSelf(paramName = "userId") {
  return (req, res, next) => {
    if (!req.user)
      return next(
        new ApiError(401, "Authentication is required", "AUTH_REQUIRED"),
      );
    if (req.user.id !== req.params[paramName]) {
      return next(
        new ApiError(
          403,
          "You cannot access another user's data",
          "RESOURCE_FORBIDDEN",
        ),
      );
    }
    return next();
  };
}

function getRefererOrigin(req) {
  const referer = req.get("referer");
  if (!referer) return undefined;

  try {
    const url = new URL(referer);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

function requireSameOrigin(req, res, next) {
  const requestOrigin = req.get("origin");
  const origin =
    requestOrigin === undefined ? getRefererOrigin(req) : requestOrigin;

  if (!origin) {
    const hasBearerToken = /^Bearer\s+\S+$/i.test(
      req.get("authorization") || "",
    );
    if (process.env.NODE_ENV === "production" && !hasBearerToken) {
      return next(
        new ApiError(
          403,
          "A trusted request origin is required",
          "ORIGIN_REQUIRED",
        ),
      );
    }
    return next();
  }

  const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:3000")
    .split(",")
    .map((value) => value.trim());

  if (!allowedOrigins.includes(origin)) {
    return next(
      new ApiError(403, "Request origin is not allowed", "ORIGIN_FORBIDDEN"),
    );
  }

  return next();
}

module.exports = { authenticate, requireRole, requireSameOrigin, requireSelf };
