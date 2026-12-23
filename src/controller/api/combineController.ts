import { Request, Response } from "express";
import BaseController from "../baseController.js";  
import {combineDetailSchema, detailDocSchemePayload, loadCombinechemePayload, searchDocSchemePayload} from "../../schemas/global.schema.js";
import { formatZodError } from "../../helper/app-helper.js";
import CombineService from "../../service/CombineService.js";
import { hitProsesGrProdSap } from "../../service/sapApi.js";

class combineController extends BaseController {
  private static instance: combineController;

  private constructor() {
    super();
    this.loadDocuments = this.loadDocuments.bind(this);
  }

  static getInstance(): combineController {
    if (!combineController.instance)
      combineController.instance = new combineController();
    return combineController.instance;
  }

  async loadDocuments(req: Request, res: Response): Promise<void> {
    const controller = new AbortController();

    const onClose = () => {
      if (!res.writableFinished) controller.abort();
    };
    
    res.once("close", onClose);
    try {
      if (res.destroyed) return;
      if (!req.auth) return this.sendError(res, "Login session not found", 401);
      const { companyId, dbName } = req.auth;
      const parsed = loadCombinechemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const result = await CombineService.loadListCombine(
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
      res.off("close", onClose);
    }
  }

  searchDocuments = async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.auth) return this.sendError(res, "Login session not found", 401);
      const parsed = searchDocSchemePayload.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const payload = parsed.data;

      const result = await CombineService.searchDocuments({
        ...payload,
        userId: req.auth.username,
        companyId: req.auth.companyId,  
        dbName: req.auth.dbName
      });

      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result,
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  };

  detailDocuments = async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = combineDetailSchema.safeParse({
        ...req.body, 
      });

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }

      const data = await CombineService.detailDocument({
        ...parsed.data,
        companyId: req.auth.companyId,
        userId: String(req.auth.userId),
        dbName: req.auth.dbName,
      });

      this.sendResponse(res, { 
        status: true, 
        message: "Success", 
        data 
      });
    } catch (error) {
      this.handleError(res, error);
    }
  };

  prosesGrSap = async (req: Request, res: Response): Promise<void>  => {
    try {
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);
      const parsed = await detailDocSchemePayload.safeParse(req.body ?? {});

      if (!parsed.success) {
        this.validationError(res, formatZodError(parsed.error));
        return;
      }
        
      const message = await hitProsesGrProdSap({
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

export default combineController.getInstance(); 
