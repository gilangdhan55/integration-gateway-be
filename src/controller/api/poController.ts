import { Request, Response } from "express";
import BaseController from "../baseController.js";  
import PoService from "../../service/PoService.js";
import { detailDocSchemePayload, loadPoSchemePayload, searchDocSchemePayload, uploadDocSchemePayload } from "../../schemas/global.schema.js";
import { formatZodError } from "../../helper/app-helper.js";
import { hitProsesGrSap } from "../../service/sapApi.js";

class poController extends BaseController {
  private static instance: poController;  

  private constructor() {
    super();
    this.loadDocuments = this.loadDocuments.bind(this); 
  }

  static getInstance(): poController {
    if (!poController.instance)
      poController.instance = new poController();
    return poController.instance;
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
      const parsed = loadPoSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const result = await PoService.loadListPo(
        { ...parsed.data,
          companyId,
          dbName
        },
        controller.signal,
      );
      
      if (controller.signal.aborted) return;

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

  detailDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = await detailDocSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const result = await PoService.detailDocument({
        ...parsed.data, 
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

  searchDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = searchDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      
      const payload = parsed.data; 

      const result  = await PoService.searchDocuments({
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
      
      const result  = await PoService.uploadDocuments({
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

  prosesGrSap = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = await detailDocSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
       
      const message = await hitProsesGrSap({
        ...parsed.data, 
        userId: req.auth.username, 
        companyId: req.auth.companyId,
        dbName: req.auth.dbName
      });

      this.sendResponse(res, {
        message,
        status: true,
        data: { docNum: parsed.data.docNum },
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }
}

export default poController.getInstance(); 
