
import type {
  Request,
  Response,
  NextFunction
} from "express";

import { verifyAccessToken } from "../utils/jwt.js";

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({
      message: "Bạn chưa đăng nhập"
    });
    return;
  }

  const token = authorization.slice(7);

  try {
    const userId = verifyAccessToken(token);

    res.locals.userId = userId;
    next();
  } catch {
    res.status(401).json({
      message: "Token không hợp lệ hoặc đã hết hạn"
    });
  }
}
