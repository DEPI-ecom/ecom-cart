const jwt = require("jsonwebtoken");

function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "A valid Bearer token is required."
      }
    });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);

    // Support the common JWT subject claim and the userId/id claims.
    const userId = payload.sub || payload.userId || payload.id;

    if (!userId) {
      return res.status(401).json({
        error: {
          code: "INVALID_TOKEN",
          message: "The token does not contain a user identifier."
        }
      });
    }

    req.user = { id: userId, payload };
    next();
  } catch (error) {
    return res.status(401).json({
      error: {
        code: "INVALID_TOKEN",
        message: "The access token is invalid or expired."
      }
    });
  }
}

module.exports = authenticate;
