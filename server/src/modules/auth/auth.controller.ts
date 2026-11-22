import type { NextFunction, Request, Response } from "express";
import { parseLoginRequest, parseRegisterRequest } from "./auth.schema.js";
import type { AuthService } from "./auth.service.js";

export class AuthController {
  constructor(private readonly service: AuthService) {}

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(201).json(await this.service.register(parseRegisterRequest(req.body)));
    } catch (error) {
      next(error);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json(await this.service.login(parseLoginRequest(req.body)));
    } catch (error) {
      next(error);
    }
  };

  getMe = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ user: await this.service.getMe(res.locals.userId as string) });
    } catch (error) {
      next(error);
    }
  };
}
