import type { Knex } from 'knex';
import { saveNotification, type SavedNotification } from '../models/api/notificationModel.js';
import DoModel from "../models/api/doModel.js";
import BaseService from './BaseService.js'; 
import type { LoadDoPayload } from "../schemas/global.schema.js";
import { deleteFiles, execVariableFtp, getFUllPath } from "../helper/app-helper.js";
import { typedbName, typeCompany, docCodeTypes, docUploadPayload, trkTypeOutbond, docReUploadPayload, IUpdateDocPayload, ICheckUpdMaster, ICheckUpdMasterResult } from "../types/base.js";
import { AppError } from "../utils/AppError.js";
import { DoDocumentDetail, DoType, doValidationDoc, IDoColdspace, IDOlocalKeyDelete, IDoUpload, IDoValidationDoc, ILocalDo, IProgresCheckDo } from "../types/do.js";
import { IdocNumValidationResult } from "../types/base.js"; 
import { doDataSchemas } from "../schemas/do.schema.js";
import ItemModel from "../models/api/ItemModel.js";
import { IItemSap, ISkuCreated } from "../types/item.js";
import { itemService } from "./item.service.js";
import OutletModel from "../models/api/outletModel.js";
import { IOutletLocal, IOutletSap } from "../types/outlet.js";
import { outletService } from "./outlet.service.js";
import { generateFileNameTxtSafe, groupDoByOrderType, mappingTxtDO, saveFiles } from "../helper/ftp-helper.js";
import { IFileName, IResulUploadFIle } from "../types/ftp.js";
import { db } from "../config/db.js"; 
import { setTimeout as delay } from 'node:timers/promises';
import { sseService } from "./SseService.js";
import logger from "../config/logger.js";
import baseModel from '../models/api/baseModel.js';
 

class DoService extends BaseService {
  async loadListDo(options: LoadDoPayload, signal?: AbortSignal) {
    return DoModel.loadListDo(options, signal);
  }
 
  async searchDocuments(
    payload: docUploadPayload,
  ): Promise<IdocNumValidationResult[] | undefined> {
    const { docNum, companyId, orderType, dbName } = payload;  

    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);
      
    const handlers: Record<string, doValidationDoc> = {
      ITEM: (c, o, d, t, n) => DoModel.checkExistDoItemSap(c, o, d, t, n),   
      IT: (c, o, d, t, n) => DoModel.checkExistDoItSap(c, o, d, t, n), 
      RPLC: (c, o, d, t, n) => DoModel.checkExistDoItSap(c, o, d, t, n),
    }

    const submitFn = handlers[orderType];

    if (!submitFn)
      throw new AppError(
        `${orderType} : Transaksi type ${orderType} belum tersedia`,
        400,
      ); 
 
    const result = await submitFn(dbName, operator, docNumCondition, docNumConditionTo, null); 
    
    if (!result || result.length === 0) {
      return docNums.map((docNum) => ({
        docNum,
        existsInLocal: false,
        countInLocal: 0,
        countInSap: 0,
        messsageConfirm: '',
        needConfirm: false,
        status: false, // 
      } as IdocNumValidationResult));
    }

    return await this.checkLocalDo(result, companyId, docNums); 
  }

  async uploadDocuments(
    payload: docUploadPayload 
  ) : Promise<IResulUploadFIle[]|undefined>{
    const { docNum, companyId, orderType, userId, dbName } = payload; 

    const resultDo = await DoModel.getDoDataSap(orderType, dbName, '=', docNum, null);

    if (!resultDo || resultDo.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);
    
    const parsed = await doDataSchemas.safeParse(resultDo);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid DO data: ${details.join("; ")}`, 422);
    }
    
    const doData                = parsed.data as unknown as IDoColdspace[];

    const [isSkuUpdate, isOutletUpdate] = await Promise.all([
      this.checkSkuUpdate(doData, companyId, dbName),
      this.checkOutletUpdate(doData, companyId, dbName)
    ]);
     
    const folderPath            = getFUllPath(this.LOCAL_INBOX_DO);
    
    const { dataPre, dataOri }  = groupDoByOrderType(doData); 

    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataDo : IDoColdspace[]         = [];
    const fileNames : IFileName[]         = [];
    
    const isDevelopment = this.NODE_ENV === "development";
    const isAllowed = this.allowedSave.includes(companyId);

    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo = Object.keys(dataPre[key])[0].split("#")[0];
      
      const oxs: IDoColdspace[] = Object.values(dataGroup).flat();
      const fileName: IFileName[] = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        txtFiles[code] = await mappingTxtDO(oxs, code, companyId);
        
        const nameFile = await generateFileNameTxtSafe("DO", code, folderPath); 
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
      }

      const isUpdateData = isOutletUpdate ? true : isSkuUpdate ? true : false;

      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_DO ?? `./STG/INBOX/DO`,
        companyId,
        stoNo,
        true,
        isUpdateData,
      );
      
      const successFiles = respon
        .filter((f) => f.status === true)
        .map((f) => f.fileName);
      const dataOriPo = dataOri[key]?.[stoNo] ?? [];
      const oksFiltered = dataOriPo
      .filter((item) => {
        const matchedFile = fileNames.find(
          (f: IFileName) => f.code.toString() === item.COMP_CODE.toString(),
        )?.name;
        return successFiles.includes(matchedFile ?? "");
      })
      .map((item: IDoColdspace) => ({
        ...item, 
        is_success: isDevelopment || isAllowed ? 1 : isUpdateData ? 4 : null,
        is_new_sku: isDevelopment && isAllowed ? 0 : isUpdateData ? 1 : 0,
        is_new_outlet: isDevelopment && isAllowed ? 0 : isUpdateData ? 1 : 0,
      })); 

      dataDo.push(...oksFiltered);
    } 
    
    if (!isDevelopment || isAllowed) {
      await this.saveData(
        { 
          data: dataDo,
          fileNames,
          respon,
          folderPath,
          userId: userId, 
          numberLog,
          company: companyId
        }
      );
    }
    
    return respon;
  }
  
  async reUploadDocuments(
    payload: docReUploadPayload,
    signal?: AbortSignal,
  ) : Promise<IResulUploadFIle[]|undefined>{
    signal?.throwIfAborted();
    const { docNum, companyId, orderType, dbName, trkType, series, compCode} = payload; 
    
    const lastUploadDo = await DoModel.getLastUploadDoc(docNum, trkType, series, companyId, compCode, signal); 

    const userId = lastUploadDo ? lastUploadDo.created_by : payload.userId;
 
    const resultDo = await DoModel.getDoDataSap(orderType, dbName, '=', docNum, null, signal);
    signal?.throwIfAborted();

    if (!resultDo || resultDo.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);
     
    const parsed = await doDataSchemas.safeParse(resultDo.filter((item) => item.COMP_CODE === compCode));
 
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid DO data: ${details.join("; ")}`, 422);
    }
    
    const doData                = parsed.data as unknown as IDoColdspace[];

    const [isSkuUpdate, isOutletUpdate] = await Promise.all([
      this.checkSkuUpdate(doData, companyId, dbName, signal),
      this.checkOutletUpdate(doData, companyId, dbName, signal)
    ]);
     
    signal?.throwIfAborted();
    const folderPath            = getFUllPath(this.LOCAL_INBOX_DO);
    
    const { dataPre, dataOri }  = groupDoByOrderType(doData); 

    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataDo : IDoColdspace[]         = [];
    const fileNames : IFileName[]         = [];
    
    const isDevelopment = this.NODE_ENV === "development";
    const isAllowed = this.allowedSave.includes(companyId);

    let savingFiles = false;
    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo = Object.keys(dataPre[key])[0].split("#")[0];
      
      const oxs: IDoColdspace[] = Object.values(dataGroup).flat();
      const fileName: IFileName[] = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        txtFiles[code] = await mappingTxtDO(oxs, code, companyId);
        
        const nameFile = await generateFileNameTxtSafe("DO", code, folderPath); 
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
      }

      const isUpdateData = isOutletUpdate ? true : isSkuUpdate ? true : false;

      // Once file delivery starts, finish recording the batch even on disconnect.
      if (!savingFiles) signal?.throwIfAborted();
      savingFiles = true;
      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_DO ?? `./STG/INBOX/DO`,
        companyId,
        stoNo,
        true,
        isUpdateData,
      );
      
      const successFiles = respon
        .filter((f) => f.status === true)
        .map((f) => f.fileName);
      const dataOriPo = dataOri[key]?.[stoNo] ?? [];
      const oksFiltered = dataOriPo
      .filter((item) => {
        const matchedFile = fileNames.find(
          (f: IFileName) => f.code.toString() === item.COMP_CODE.toString(),
        )?.name;
        return successFiles.includes(matchedFile ?? "");
      })
      .map((item: IDoColdspace) => ({
        ...item, 
        is_success: isDevelopment || isAllowed ? 1 : isUpdateData ? 4 : null,
        is_new_sku: isDevelopment && isAllowed ? 0 : isUpdateData ? 1 : 0,
        is_new_outlet: isDevelopment && isAllowed ? 0 : isUpdateData ? 1 : 0,
      })); 

      dataDo.push(...oksFiltered);
    } 
    
    let notifications: SavedNotification[] = [];
    const saveReuploadNotifications = async (trx: Knex.Transaction) => {
      // A deadlock retry must only publish IDs from the committed attempt.
      const saved: SavedNotification[] = [];
      for (const row of respon) {
        saved.push(await saveNotification(trx, 'do-upload-reupload', {
          companyId,
          fileName: row.fileName,
          compCode: payload.compCode,
          docNum,
          status: row.status ? 'Waiting' : 'Failed',
          trkType: payload.trkType,
          series: payload.series,
          typedoc: payload.trkType === 'PROD' || payload.trkType === 'RPLC' ? 'combine' : 'do',
          message: row.status
            ? `DO file: ${row.fileName} - ${docNum} Waiting for processing.`
            : `DO file: ${row.fileName} - ${docNum} Re-upload failed.`,
          timestamp: new Date().toISOString(),
        }, row.status ? null : 3));
      }
      notifications = saved;
    };

    if ((!isDevelopment || isAllowed) && dataDo.length) {
      await this.saveData({
        data: dataDo, fileNames, respon, folderPath, userId, numberLog,
        company: companyId,
        beforeCommit: saveReuploadNotifications,
      });
    } else if (respon.length) {
      // Failed uploads can have no DO rows to replace.
      await db.transaction(saveReuploadNotifications);
    }

    await this.publishNotifications(notifications, 0, signal);
    return respon;
  }

  async detailDocument(
    payload: docUploadPayload
  ): Promise<DoDocumentDetail> {
    const header = await DoModel.headerDocumentDo(payload);
    
    if(!header) {
      throw new AppError(`Detail DO ${payload.docNum} not found`, 404);
    }

    const items = await DoModel.detailItemsDo(payload);
    return { ...header, items };
  }

  async checkUploadDoc(signal?: AbortSignal) : Promise<IProgresCheckDo[]|[]> {
    const resultDo = await DoModel.checkUploadDoc(signal);

    if(!resultDo) return  [];

    return resultDo; 
  }
 
  async updateUploadDoc(input: IUpdateDocPayload[], signal?: AbortSignal) {
    signal?.throwIfAborted();
    const messages: Partial<Record<number, string>> = {
      1: 'File received successfully.',
      2: 'Processing failed.\nThe file was moved to the history_error folder.',
      3: 'File upload failed. The system will automatically retry the upload.',
    };
    const { results, notifications } = await db.transaction(async (trx) => {
      // Knex pins this connection to trx until commit or rollback.
      const connection = await trx.client.acquireConnection();
      const cancel = () => connection.cancel();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const results = [];
        const notifications: SavedNotification[] = [];
        for (const row of input) {
          signal?.throwIfAborted();
          const updated = await DoModel.updateStatusDoc(trx, row);
          results.push({ ...row, updated });
          const { companyId, fileName, docNum, isSuccess, trkType, series, compCode } = row;
          const status = messages[isSuccess];
          if (updated && status) {
            signal?.throwIfAborted();
            notifications.push(await saveNotification(trx, 'do-upload-updated', {
              companyId,
              fileName,
              compCode,
              docNum,
              isSuccess,
              trkType,
              series,
              typedoc: trkType === 'PROD' || trkType === 'RPLC' ? 'combine' : 'do',
              message: `DO file: ${fileName} - ${docNum} ${status}`,
              timestamp: new Date().toISOString(),
            }, isSuccess));
          }
        }
        signal?.throwIfAborted();
        return { results, notifications };
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    });
    signal?.throwIfAborted();
 
    await this.publishNotifications(notifications, 3000, signal);
    return results;
  }

  async checkUploadMaster(
    input: ICheckUpdMaster[], 
    signal?: AbortSignal
  ) : Promise<ICheckUpdMasterResult[]> {
    signal?.throwIfAborted();
    
    const results = await db.transaction(async (trx) => {
      // Knex pins this connection to trx until commit or rollback.
      const connection = await trx.client.acquireConnection();
      const cancel = () => connection.cancel();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const results = []; 
        for (const row of input) {
          const { orderType, companyId } = row;
          signal?.throwIfAborted();
          const companys = await baseModel.getCompany(companyId);
          if(!companys) continue;
          
          const company  = Array.isArray(companys) ? companys[0] : companys;

          const handlers: Record<string, doValidationDoc> = {
            ITEM: (c, o, d, t, n) => DoModel.checkExistDoItemSap(c, o, d, t, n),   
            IT: (c, o, d, t, n) => DoModel.checkExistDoItSap(c, o, d, t, n), 
            RPLC: (c, o, d, t, n) => DoModel.checkExistDoItSap(c, o, d, t, n),
          }

          const submitFn = handlers[orderType];

          if (!submitFn)
            throw new AppError(
              `${orderType} : Transaksi type ${orderType} belum tersedia`,
              400,
            ); 
      
          const result = await submitFn(company.dbName, '=', row.docNum, null, row.compCode); 
          
          if (!result || result.length === 0) continue;
 
          const [isSkuCreated, isOutletCreated] = await Promise.all([
            this.checkSkuCreated(result),
            this.checkOutletCreated(result)
          ]);
          
          results.push({
            ...row, 
            isSkuCreated, 
            isOutletCreated
          }); 
        }
        signal?.throwIfAborted();
        return results;
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    });
    signal?.throwIfAborted();
  
    return results;
  }

  private async publishNotifications(
    notifications: SavedNotification[],
    interval = 0,
    signal?: AbortSignal,
  ) {
    for (const [index, { event, data }] of notifications.entries()) {
      if (index && interval) await delay(interval, undefined, { signal });
      signal?.throwIfAborted();
      try {
        await sseService.sendToCompany(data.companyId, event, data, signal);
      } catch (error) {
        signal?.throwIfAborted();
        logger.error(`DO notification ${data.notificationId} failed for ${data.companyId}: ${String(error)}`);
      }
    }
  }

  private async checkLocalDo(
    doData: IDoValidationDoc[],
    company: typeCompany, 
    docRequired: (string|Number)[]
  ): Promise<IdocNumValidationResult[] | undefined> {
    const docNums: Array<string | number> = [
      ...new Set(doData.map((item) => item.DO_NO)),
    ];

    const trkType : DoType[] = [ 
      ...new Set(doData.map((item) => item.ORDER_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(doData.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid DO numbers found in the provided data`, 400);
    }
     
    const localData = await DoModel.getLocalDoData(docNums, trkType, series, company);
    
    const docNumValidationResults =  docNums.map((docNum) => {
      const existsInLocal = localData.some((localItem: ILocalDo) => localItem.DO_NO === docNum);
      const countInLocal  = localData.filter((localItem: ILocalDo) => localItem.DO_NO === docNum).length;
      const countInSap    = doData.filter((sapItem: IDoValidationDoc) => String(sapItem.DO_NO) === String(docNum)).length;
      const needConfirm   = localData.some(
        (localItem: ILocalDo) =>
          localItem.DO_NO == docNum &&
          (localItem.is_success === 0 ||
            localItem.is_success === 1 ||
            localItem.jo_status === 3),
      );
      const messsageConfirm: string | string[] = needConfirm
        ? [
            ...new Set<string>(
              localData
                .map((item: ILocalDo): string | undefined => {
                  if (item.DO_NO == docNum && item.jo_status === 3) {
                    return `DO ${item.DO_NO} has been created Delivery Note . you want to re-upload?`;
                  }
                  
                  if (
                    item.DO_NO == docNum &&
                    (item.is_success === 0 || item.is_success === 1)
                  ) {
                    return `DO ${item.DO_NO} has been uploaded. you want to re-upload?`;
                  }
                  return undefined;
                })
                .filter(
                  (message: string | undefined): message is string => message !== undefined,
                ),
            ),
          ]
        : "";
      return {
        docNum,
        existsInLocal,
        countInLocal,
        countInSap,
        messsageConfirm: messsageConfirm.length > 0 ? messsageConfirm : "",
        needConfirm,
        status: true,
        documentCode: 'do' as docCodeTypes
      };
    });

    const docNotFound = docRequired.filter((item) => !docNums.some((row) => row.toString()===item.toString()));

    const docNotFoundResults: IdocNumValidationResult[] = docNotFound.map((docNum) => ({
      docNum,
      existsInLocal: false,
      countInLocal: 0,
      countInSap: 0,
      messsageConfirm: '',
      needConfirm: false,
      status: false, // 
      documentCode: 'do' as docCodeTypes
    } as IdocNumValidationResult));

    return [...docNumValidationResults, ...docNotFoundResults];
  }

  private async checkSkuUpdate(
    doData: IDoColdspace[],
    companyId: typeCompany,
    company: typedbName,
    signal?: AbortSignal,
  ): Promise<boolean | undefined> {
    const skuPo = [...new Set(doData.map((item: IDoColdspace) => item.SKU))];

    if (skuPo.length === 0) {
      throw new AppError(`Invalid SKU on PO ${doData[0].DO_NO}`, 422);
    } 

    const checkSku = await ItemModel.getProductSap(skuPo, company);

    if (checkSku.length === 0) return false;

    const skuUpdate = checkSku.filter((item: IItemSap) =>
      [0, 1].includes(Number(item.is_update)),
    );
    
    signal?.throwIfAborted();
    const resultProduct = await itemService.uploadProduct(skuUpdate, companyId);

    return resultProduct.length > 0;
  }
 
  private async checkSkuCreated(
    doData: IDoValidationDoc[] 
  ): Promise<boolean> {
    const skuPo = [...new Set(doData.map((item: IDoValidationDoc) => item.SKU))];

    if (skuPo.length === 0)  return false

    const checkSku = await ItemModel.getExistsSku(skuPo);
    
    if (!checkSku) return false;

    const skuNotCreated = checkSku.filter((item: ISkuCreated) =>
      [0].includes(Number(item.isExists)),
    ); 
 
    return skuNotCreated.length === 0;
  }

  private async checkOutletUpdate(
    doData: IDoColdspace[],
    companyId: typeCompany,
    company: typedbName,
    signal?: AbortSignal,
  ): Promise<boolean | undefined> {
    const outletDo          = this.uniqueOutlet(
      doData.filter(item => item.SITE !== 'VIRTUAL')
        .map((item: IDoColdspace) => (
          {
            SITE: item.SITE, 
            OUTLETID: item.OUTLETID
          }
        )
      )
    ); 

    const outletId          = [...new Set(doData.map((item: IDoColdspace) => item.SITE.toLowerCase().trim()))]; 
    const outletIds         = [...new Set(doData.filter(item => item.SITE !== 'VIRTUAL').map((item: IDoColdspace) => item.OUTLETID.toLowerCase().trim()))];
  
    if (outletDo.length === 0)  return false;

    const checkOutlet = await OutletModel.getOutletSap(company, outletId);
    
    if (checkOutlet.length === 0) return false;

    const outletNew = checkOutlet.filter((item: IOutletSap) => 
      outletIds.includes(item.Outlet_ID.toLowerCase().trim()))
      .filter((item: IOutletSap) => Number(item.is_update) === 0) 

    if(outletNew.length === 0) return false;
 
    signal?.throwIfAborted();
    const resultOutlet = await outletService.uploadOutlet(outletNew, companyId);
    
    return resultOutlet.length > 0;
  }
 
  private async checkOutletCreated(
    doData: IDoValidationDoc[] 
  ): Promise<boolean> { 
    const outletDo          = this.uniqueOutlet(
      doData.filter(item => item.OUTLETID !== 'VIRTUAL')
        .map((item: IDoValidationDoc) => (
          {
            SITE: item.SITE, 
            OUTLETID: item.OUTLETID
          }
        )
      )
    ); 

    const outletId          = [...new Set(doData.map((item: IDoValidationDoc) => item.SITE.toLowerCase().trim()))]; 
    const outletIds         = [...new Set(doData.filter(item => item.SITE !== 'VIRTUAL').map((item: IDoValidationDoc) => item.OUTLETID.toLowerCase().trim()))];
  
    if (outletDo.length === 0)  return true;

    const outletLocal = await OutletModel.getOutletLocal(outletId);

    if (outletLocal.length === 0) return false;
     
    const outletCreated = outletLocal.filter(
      (item: IOutletLocal) => outletIds.includes(item.outletId.toLowerCase().trim())
    );
    
    if(outletCreated.length === 0) return false;
  
    return true;
  }

  private uniqueOutlet(data: { SITE: string; OUTLETID: string }[]) {
    return [
      ...new Map(
      data.map(item => [
          `${item.SITE}|${item.OUTLETID}`,
          item
      ])
      ).values()
    ];
  }

  private async saveData(input: { 
    data: IDoColdspace[],
    fileNames: IFileName[],
    respon: IResulUploadFIle[],
    folderPath: string,
    userId: string, 
    numberLog: (string | number)[],
    company: typeCompany;
    beforeCommit?: (trx: Knex.Transaction) => Promise<void>;
  }) {
    const {data, fileNames, respon, userId, folderPath, numberLog, company} = input;
 
    if (data.length === 0) return;
    
    const resetKeys       = new Set<string>(); 
    const numberReset     = new Set<IDOlocalKeyDelete>();
    const deletedFiles    = new Set<string>(); 

    const localPoMap      = new Map<string, Set<string>>();
    
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.DO_NO)),
    ];

    const trkType : DoType[] = [ 
      ...new Set(data.map((item) => item.ORDER_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(data.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid PO numbers found in the provided data`, 400);
    }
 
    const localData = await DoModel.getLocalDoData(docNums, trkType, series, company);
        

    for (const row of localData) {
      const key = String(row.DO_NO);

      if (!localPoMap.has(key)) {
        localPoMap.set(key, new Set());
      }

      if (row.name_file) {
        localPoMap.get(key)!.add(row.name_file);
      }
    }
    
    const fileNameMap = new Map<string, string>();
    
    for (const file of fileNames) {
      const key = `${file.code}_${file.docNum}`;
      fileNameMap.set(key, file.name);
    }
    
    const uploadStatusMap = new Map<string, boolean>();

    for (const item of respon) {
      if (!item.fileName) continue;

      uploadStatusMap.set(item.fileName, Boolean(item.status));
    }
  
    const newRows: IDoUpload[] = data.map(item => {
      const resetKey = [item.DO_NO,item.ORDER_TYPE,item.COMP_CODE,company].join("_");
      
      if (!resetKeys.has(resetKey)) {
        resetKeys.add(resetKey);

        numberReset.add({
          DO_NO: Number(item.DO_NO),
          ORDER_TYPE: item.ORDER_TYPE,
          COMP_CODE: Number(item.COMP_CODE),
          COMPANY_ID: company,
        });
      }
 
      const localFiles = localPoMap.get(String(item.DO_NO));

      if (localFiles) {
        for (const file of localFiles) {
          deletedFiles.add(file);
        }
      }

      const fileKey = `${item.COMP_CODE}_${item.DO_NO}`;
      const fileName = fileNameMap.get(fileKey);

      const isUpload = fileName ? Number(uploadStatusMap.get(fileName) ?? false) : 0;

      return {
        ...item,
        name_file: fileName,
        is_upload: isUpload,
        created_by: userId,
        path_file: this.LOCAL_INBOX_PO?.replace(".", ""),
        COMPANY_ID: company
      };
    });
    
    const inserted = await DoModel.replaceDoLocal([...numberReset], newRows, company, input.beforeCommit);
    const numberLogSet = new Set(
      numberLog.map(value => String(value))
    );

    for (const item of inserted) {
      const key = String(item.DO_NO);

      if (!numberLogSet.has(key)) {
        numberLogSet.add(key);
        numberLog.push(item.DO_NO);
      }
    }
 
    await deleteFiles(folderPath, deletedFiles); 

  }

}

export default new DoService();
