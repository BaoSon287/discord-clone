import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../../core/security/jwt.js";

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Bạn chưa đăng nhập" });
    return;
  }

  try {
    res.locals.userId = verifyAccessToken(authorization.slice(7));
    next();
  } catch {
    res.status(401).json({ message: "Token không hợp lệ hoặc đã hết hạn" });
  }
}
