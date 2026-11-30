import type { NextFunction, Request, Response } from "express";
import { verifyAccessTokenClaims } from "../../core/security/jwt.js";

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Bạn chưa đăng nhập" });
    return;
  }

  try {
    const { sub, exp } = verifyAccessTokenClaims(authorization.slice(7));
    res.locals.userId = sub;
    res.locals.authExpiresAt = exp === undefined ? undefined : exp * 1000;
    next();
  } catch {
    res.status(401).json({ message: "Token không hợp lệ hoặc đã hết hạn" });
  }
}
