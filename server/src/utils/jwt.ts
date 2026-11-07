
import jwt from "jsonwebtoken";

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is missing");
  }

  return secret;
}

const JWT_SECRET = getJwtSecret();

export function createAccessToken(userId: string): string {
  return jwt.sign(
    {},
    JWT_SECRET,
    {
      subject: userId,
      expiresIn: "1h",
      algorithm: "HS256"
    }
  );
}

export function verifyAccessToken(token: string): string {
  const payload = jwt.verify(token, JWT_SECRET, {
    algorithms: ["HS256"]
  });

  if (
    typeof payload === "string" ||
    typeof payload.sub !== "string"
  ) {
    throw new Error("Invalid token payload");
  }

  return payload.sub;
}
