import { Request, Response } from "express";
import BaseController from "../baseController.js";  
import { detailDocSchemePayload, loadAsnSchemePayload, searchDocSchemePayload, uploadDocSchemePayload } from "../../schemas/global.schema.js";
import AsnService from "../../service/AsnService.js";
import { formatZodError } from "../../helper/app-helper.js";

class asnController extends BaseController {
  private static instance: asnController;  

  private constructor() {
    super();
    this.loadDocuments = this.loadDocuments.bind(this); 
  }

  static getInstance(): asnController {
    if (!asnController.instance)
      asnController.instance = new asnController();
    return asnController.instance;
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
      const parsed = loadAsnSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const result = await AsnService.loadListAsn(
        { ...parsed.data, companyId, dbName },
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

  searchDocuments = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = searchDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
      
      const payload = parsed.data; 
      
      const result  = await AsnService.searchDocuments({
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
      
      const result  = await AsnService.uploadDocuments({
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

      const result  = await AsnService.detailDocument({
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
 

}

export default asnController.getInstance(); 
