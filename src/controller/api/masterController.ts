import { Request, Response } from "express";
import BaseController from "../baseController.js";  
import MasterService from '../../service/MasterService.js';
import { docTypes } from "../../types/base.js";

class MasterController extends BaseController {
  private static instance: MasterController; 
  private readonly typeDocAllowed : string[] = ['do','sto','asn','po','combine'];

  private constructor() {
    super();
    this.documentsLoadType = this.documentsLoadType.bind(this); 
  }

  static getInstance(): MasterController {
    if (!MasterController.instance)
      MasterController.instance = new MasterController();
    return MasterController.instance;
  }

  async documentsLoadType(req: Request, res: Response): Promise<void> {
    try {  
      if(!this.typeDocAllowed.includes(req.params.type as string)){
        return this.sendError(res, "Type doc tidak di izinkan", 403);
      }
      
      const typeDoc = req.params.type;

      if (typeof typeDoc !== 'string' || !typeDoc) {
        return this.sendError(res, "Type doc tidak di izinkan", 403);
      }

      const result = await MasterService.documentLoadType(typeDoc.trim().replace(/\s/g, "") as docTypes);
      
      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result 
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  } 

  summaryDocuments = async (req: Request, res: Response): Promise<void>  => {
    try { 
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);

      const result = await MasterService.documentSummary(req.auth.companyId);

      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result 
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }

  }
  
  volumeSummary = async (req: Request, res: Response): Promise<void>  => {
    try { 
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);

      const result = await MasterService.volumeSummary(req.auth.companyId);

      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result 
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    } 
  }

  documentStatus = async (req: Request, res: Response): Promise<void>  => {
    try { 
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);

      const result = await MasterService.documentStatus(req.auth.companyId);

      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result 
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    } 
  }

  documentLatest = async (req: Request, res: Response): Promise<void>  => {
    try { 
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);

      const result = await MasterService.documentLatest(req.auth.companyId);

      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result 
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    } 
  }

  vendor = async (req: Request, res: Response): Promise<void>  => {
    try { 
      if(!req.auth) return this.sendError(res, 'Login session not found', 401);

      const result = await MasterService.vendor(req.auth.dbName);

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

export default MasterController.getInstance(); 