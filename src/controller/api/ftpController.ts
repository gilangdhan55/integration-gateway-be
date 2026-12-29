import { Request, Response } from "express";
import BaseController from "../baseController.js";   
import { formatZodError } from "../../helper/app-helper.js"; 
import { ftpCheckSchemasPayload } from "../../schemas/ftp.schema.js";
import FtpService from "../../service/FtpService.js";

class ftpController extends BaseController {
  private static instance: ftpController;

  private constructor() {
    super();
    this.checkFileFtp = this.checkFileFtp.bind(this);
  }

  static getInstance(): ftpController {
    if (!ftpController.instance)
      ftpController.instance = new ftpController();
    return ftpController.instance;
  }

  async checkFileFtp(req: Request, res: Response): Promise<void> {  
    try {  
      const parsed = ftpCheckSchemasPayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      
      const data = await FtpService.checkFileFtp(parsed.data);

      this.sendResponse(res, {
        message: "Success",
        status: true, 
        data
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }
 
}

export default ftpController.getInstance(); 
