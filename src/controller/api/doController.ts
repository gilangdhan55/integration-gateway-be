import { Request, Response } from "express";
import BaseController from "../baseController.js";  
import DoService from "../../service/DoService.js";
import { detailDocSchemePayload, loadDoSchemePayload, reuploadDocSchemePayload, reuploadDocSchemePayloads, searchDocSchemePayload, uploadDocSchemePayload } from "../../schemas/global.schema.js";
import { formatZodError } from "../../helper/app-helper.js";
import { docUploadPayload } from "../../types/base.js";
import { doUpdateStatusSchemas } from "../../schemas/do.schema.js";
import baseModel from "../../models/api/baseModel.js";

class doController extends BaseController {
  private static instance: doController;  

  private constructor() {
    super();
    this.loadDocuments = this.loadDocuments.bind(this); 
  }

  static getInstance(): doController {
    if (!doController.instance)
      doController.instance = new doController();
    return doController.instance;
  }

  async loadDocuments(req: Request, res: Response): Promise<void> {
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) controller.abort();
    };
    res.once('close', onClose);
    try {
      if (res.destroyed) return;
      if (!req.auth) return this.sendError(res, "Login session not found", 401);
      const { companyId, dbName } = req.auth;
      const parsed = loadDoSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const result = await DoService.loadListDo(
        { 
          ...parsed.data, 
          companyId, 
          dbName 
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if(!result) { 
        return this.sendError(res, "List is empty", 404);
      }
       
      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result.data,
        page: result.page,
        limit: result.limit,
        totalRecord: result.totalRecord,
        totalPage: result.totalPage,
      });
    } catch (error: unknown) {
      if (!controller.signal.aborted) this.handleError(res, error);
    } finally {
      res.off('close', onClose);
    }
  } 
  
  searchDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = searchDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      
      const payload = parsed.data; 
      
      const result  = await DoService.searchDocuments({
        ...payload, 
        userId: req.auth.username, 
        companyId: req.auth.companyId,
        dbName: req.auth.dbName
      });

      this.sendResponse(res, {
        message: "Success",
        status: true,  
        data: result
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }

  uploadDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = uploadDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      
      const payload = parsed.data; 
      
      const result  = await DoService.uploadDocuments({
        ...payload, 
        userId: req.auth.username, 
        companyId: req.auth.companyId,
        dbName: req.auth.dbName
      });
      
      this.sendResponse(res, {
        message: "Success",
        status: true,  
        data: result
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }

  detailDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = await detailDocSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      const payload = parsed.data;

      const result = await DoService.detailDocument({
        ...payload, 
        userId: req.auth.username, 
        companyId: req.auth.companyId,
        dbName: req.auth.dbName
      } as docUploadPayload);
  
      this.sendResponse(res, {
        message: "Success",
        status: true, 
        data: result
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }
  
  private async runLocalDo(
    req: Request,
    res: Response,
    run: (signal: AbortSignal) => Promise<unknown>,
  ): Promise<void> {
    if (res.destroyed || req.socket.destroyed) return;
    const ip = req.ip || req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) {
      return this.sendError(res, 'Oppss this api forbidden', 403);
    }

    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) controller.abort();
    };
    res.once('close', onClose);
    try {
      const result = await run(controller.signal);
      if (controller.signal.aborted || res.headersSent) return;
      this.sendResponse(res, { message: "Success", status: true, data: result });
    } catch (error: unknown) {
      if (!controller.signal.aborted) this.handleError(res, error);
    } finally {
      res.off('close', onClose);
    }
  }

  checkProgressDo = (req: Request, res: Response) =>
    this.runLocalDo(req, res, signal => DoService.checkProgressDo(signal));

  updateUploadDo = (req: Request, res: Response) =>
    this.runLocalDo(req, res, async signal => {
      const parsed = doUpdateStatusSchemas.safeParse(req.body);
      if (!parsed.success) {
        return this.validationError(res, formatZodError(parsed.error));
      }
      return DoService.updateUploadDo(parsed.data.map((item) => ({
        ...item,
        userId: 'system',
      })), signal);
    });
  
  checkUpdateMaster = (req: Request, res: Response) =>
    this.runLocalDo(req, res, async signal => {
      const parsed = reuploadDocSchemePayloads.safeParse(req.body);
      if (!parsed.success) { 
        return this.validationError(res, formatZodError(parsed.error));
      }
      return DoService.checkUploadMasterDo(parsed.data, signal);
    });

  reUploadDocuments = async (req: Request, res: Response): Promise<void>  => {
    try { 
      const ip = req.ip || req.socket.remoteAddress || ''; 
      
      const isLocalhost =
        ip === '127.0.0.1' ||
        ip === '::1' ||
        ip === '::ffff:127.0.0.1';

      if (!isLocalhost) {
        this.sendError(res, 'Oppss this api forbidden', 403); 
        return;
      }

      const parsed = reuploadDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        console.log(parsed.error)
        this.validationError(res, formatZodError(parsed.error));
        return;
      } 
  
      const company = await baseModel.getCompany(parsed.data.companyId);

      if(!company) { 
        this.sendError(res, 'Company not valid', 403); 
        return;
      }
       
      const result  = await DoService.reUploadDocuments({
        ...parsed.data, 
        userId: 'system',   
        dbName: !Array.isArray(company) ? company.dbName : company[0].dbName
      });  

      this.sendResponse(res, {
        message: "Success",
        status: true, 
        data:result
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }
   

}

export default doController.getInstance(); 
