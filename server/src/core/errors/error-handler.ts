import type { ErrorRequestHandler } from "express";
import { AppError } from "./app-error.js";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ message: error.message, ...(error.code ? { code: error.code } : {}) });
    return;
  }

  if (error instanceof SyntaxError && "type" in error && error.type === "entity.parse.failed") {
    res.status(400).json({ message: "JSON không hợp lệ" });
    return;
  }

  // Parser errors can include the original body; Prisma errors can include invite codes.
  console.error("Unhandled request error");
  res.status(500).json({ message: "Lỗi máy chủ" });
};
