import jwt from "jsonwebtoken";
import { getJwtSecret } from "../config/env.js";

export function createAccessToken(userId: string): string {
  return jwt.sign({}, getJwtSecret(), {
    subject: userId,
    expiresIn: "1h",
    algorithm: "HS256"
  });
}

export function verifyAccessTokenClaims(token: string) {
  const payload = jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"]
  });

  if (typeof payload === "string" || typeof payload.sub !== "string") {
    throw new Error("Invalid token payload");
  }

  return { ...payload, sub: payload.sub };
}

export function verifyAccessToken(token: string): string {
  return verifyAccessTokenClaims(token).sub;
}
