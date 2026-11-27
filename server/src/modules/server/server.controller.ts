import type { NextFunction, Request, Response } from "express";
import { parseCreateServerRequest, parseServerId } from "./server.schema.js";
import type { ServerService } from "./server.service.js";

export class ServerController {
  constructor(private readonly service: ServerService) {}

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const server = await this.service.create(
        res.locals.userId as string,
        parseCreateServerRequest(req.body)
      );
      res.status(201).json({ server });
    } catch (error) {
      next(error);
    }
  };

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ servers: await this.service.list(res.locals.userId as string) });
    } catch (error) {
      next(error);
    }
  };

  detail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const server = await this.service.getDetail(
        parseServerId(req.params.serverId),
        res.locals.userId as string
      );
      res.json({ server });
    } catch (error) {
      next(error);
    }
  };
}
