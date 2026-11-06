import { createAccessToken } from "../utils/jwt.js";
import type { Request, Response } from "express";
import bcrypt from "bcrypt";
import { prisma } from "../config/prisma.js";

export async function register(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { username, email, password } = req.body ?? {};

    if (
      typeof username !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      res.status(400).json({
        message: "Dữ liệu đăng ký không hợp lệ"
      });
      return;
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (
      cleanUsername.length < 3 ||
      cleanUsername.length > 32 ||
      !/^[a-zA-Z0-9_]+$/.test(cleanUsername) ||
      cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
      password.length < 8 ||
      password.length > 72
    ) {
      res.status(400).json({
        message: "Username, email hoặc mật khẩu không hợp lệ"
      });
      return;
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: cleanUsername },
          { email: cleanEmail }
        ]
      }
    });

    if (existingUser) {
      res.status(409).json({
        message: "Username hoặc email đã được sử dụng"
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: {
        username: cleanUsername,
        email: cleanEmail,
        passwordHash
      },
      select: {
        id: true,
        username: true,
        email: true,
        createdAt: true
      }
    });

    res.status(201).json({
      message: "Đăng ký thành công",
      user
    });
  } catch (error: unknown) {
    // P2002: Unique constraint violation
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      res.status(409).json({
        message: "Username hoặc email đã được sử dụng"
      });
      return;
    }

    console.error("Register error:", error);
    res.status(500).json({
      message: "Lỗi máy chủ"
    });
  }
}

export async function login(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const { email, password } = req.body ?? {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      res.status(400).json({
        message: "Email và mật khẩu không hợp lệ"
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: {
        email: email.trim().toLowerCase()
      }
    });

    const isValidPassword = user
      ? await bcrypt.compare(password, user.passwordHash)
      : false;

    if (!user || !isValidPassword) {
      res.status(401).json({
        message: "Email hoặc mật khẩu không chính xác"
      });
      return;
    }

    const accessToken = createAccessToken(user.id);

    res.status(200).json({
      message: "Đăng nhập thành công",
      accessToken,
      tokenType: "Bearer",
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl
      }
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({
      message: "Lỗi máy chủ"
    });
  }
}

export async function getMe(
  res: Response
): Promise<void> {
  try {
    const userId = res.locals.userId as string;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        createdAt: true
      }
    });

    if (!user) {
      res.status(401).json({
        message: "Tài khoản không tồn tại"
      });
      return;
    }

    res.json({ user });
  } catch (error) {
    console.error("GetMe error:", error);
    res.status(500).json({
      message: "Lỗi máy chủ"
    });
  }
}
