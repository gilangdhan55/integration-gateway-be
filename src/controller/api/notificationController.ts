import type { Request, Response } from 'express';
import { z } from 'zod';
import BaseController from '../baseController.js';
import { formatZodError } from '../../helper/app-helper.js';
import { countUnread, listNotifications, markRead } from '../../models/api/notificationModel.js';

const pagination = z.object({
  page: z.coerce.number().int().min(1).max(21474836).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const notificationId = z.string().regex(/^[1-9]\d{0,18}$/)
  .refine(id => id.length < 19 || id <= '9223372036854775807');

class NotificationController extends BaseController {
  list = async (req: Request, res: Response) => {
    try {
      if (!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = pagination.safeParse(req.query);
      if (!parsed.success) return this.validationError(res, formatZodError(parsed.error));
      const { page, limit } = parsed.data;
      const result = await listNotifications(req.auth, page, limit);
      this.sendResponse(res, { status: true, message: 'Success', ...result });
    } catch (error) {
      this.handleError(res, error);
    }
  };

  unreadCount = async (req: Request, res: Response) => {
    try {
      if (!req.auth) return this.sendError(res, 'Login session not found', 401);
      const unreadCount = await countUnread(req.auth);
      this.sendResponse(res, { status: true, message: 'Success', data: { unreadCount } });
    } catch (error) {
      this.handleError(res, error);
    }
  };

  read = async (req: Request, res: Response) => {
    const parsed = notificationId.safeParse(req.params.id);
    if (!parsed.success) return this.validationError(res, { id: ['Invalid notification ID'] });
    await this.saveRead(req, res, parsed.data);
  };

  readAll = (req: Request, res: Response) => this.saveRead(req, res);

  private async saveRead(req: Request, res: Response, id?: string) {
    try {
      if (!req.auth) return this.sendError(res, 'Login session not found', 401);
      const markedCount = await markRead(req.auth, id);
      if (markedCount === null) return this.sendError(res, 'Notification not found', 404);
      const data = id ? { notificationId: id, isRead: true, markedCount } : { markedCount };
      this.sendResponse(res, { status: true, message: 'Success', data });
    } catch (error) {
      this.handleError(res, error);
    }
  }
}

export default new NotificationController();
