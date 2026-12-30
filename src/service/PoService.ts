import { chunkArray, deleteFiles, execVariableFtp, getFUllPath } from "../helper/app-helper.js";
import PoModel from "../models/api/poModel.js";
import BaseService from './BaseService.js';
import { poDataSchemas } from "../schemas/po.schema.js";
import type { LoadPoPayload } from "../schemas/global.schema.js";
import { typedbName, typeCompany, docCodeTypes, docUploadPayload, IdocNumValidationResult, trkTypInbound, IUpdateDocPayload, docReUploadPayload, ICheckUpdMaster, ICheckUpdMasterResult } from "../types/base.js";
import { PoDocument, ILocalPo, IPoColdspace, IPOlocalKeyDelete, IPoUpload, IPoValidationDoc, IResDetailItems } from "../types/po.js";
import { AppError } from "../utils/AppError.js";
import ItemModel from "../models/api/ItemModel.js";
import { itemService } from "./item.service.js";
import { generateFileNameTxt, groupPoByOrderType, mappingTxtPO, saveFiles } from "../helper/ftp-helper.js";
import { IFileName, IResulUploadFIle } from "../types/ftp.js";
import { IItemSap, ISkuCreated } from "../types/item.js";
import { db } from "../config/db.js";
import { setTimeout as delay } from 'node:timers/promises';
import { SavedNotification, saveNotification } from "../models/api/notificationModel.js";
import { sseService } from "./SseService.js";
import logger from "../config/logger.js";
import { Knex } from "knex";
import baseModel from "../models/api/baseModel.js";

class PoService extends BaseService {
  async loadListPo(options: LoadPoPayload, signal?: AbortSignal) {
    const header = await PoModel.loadListPo(options, options.dbName, signal);
    const data: PoDocument[] = [];
    // Three SQL parameters per document, below SQL Server's 2100 parameter limit.
    for (const batch of chunkArray(header.data, 650)) {
      const details = await PoModel.loadPoDetails(options.companyId, batch, signal);
      data.push(...details);
    }
    return { ...header, data };
  }

  async searchDocuments(
    payload: docUploadPayload,
  ): Promise<IdocNumValidationResult[] | undefined> { 
    
    const { docNum, companyId, dbName } = payload;  
  
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);

    const poData = await PoModel.checkExistDocSap(dbName, operator, docNumCondition, docNumConditionTo, null)  

    if (!poData || poData.length === 0) {
      throw new AppError(`No data found for the provided docNum(s)`, 404);
    }

    return await this.checkLocalPo(poData, companyId, docNums);
  }
 
  async uploadDocuments(
    payload: docUploadPayload
  ) : Promise<IResulUploadFIle[]|undefined>{
    const { docNum, companyId, userId, dbName } = payload;
   
    const condition: string = `T2.DocNum = '${docNum}'`;
    const resultPo = await PoModel.getPoDataSap(condition, dbName);

    if (!resultPo || resultPo.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);

    const parsed = await poDataSchemas.safeParse(resultPo);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid PO data: ${details.join("; ")}`, 422);
    }

    const poData                = parsed.data as IPoColdspace[];
   
    const isSkuUpdate           = await this.checkSkuUpdate(poData, companyId, dbName);
    const folderPath            = getFUllPath(this.LOCAL_INBOX_PO);
    const { dataPre, dataOri }  = groupPoByOrderType(poData);
    
    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataPo : IPoColdspace[]         = [];
    const fileNames : IFileName[]         = [];
    
    const isDevelopment = this.NODE_ENV === "development";
    const isAllowed     = this.allowedSave.includes(companyId);
    
    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo = Object.keys(dataPre[key])[0].split("#")[0];
      
      const oxs: IPoColdspace[] = Object.values(dataGroup).flat();
      const fileName: IFileName[] = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        txtFiles[code] = await mappingTxtPO(oxs, code, companyId);
        const nameFile = await generateFileNameTxt("PO", code);
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
      }

      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_PO ?? `./STG/INBOX/PO`,
        companyId,
        stoNo,
        true,
        isSkuUpdate,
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
      .map((item: IPoColdspace) => ({
        ...item,
        is_success: isDevelopment || isAllowed ? 1 : isSkuUpdate ? 4 : null,
        is_new_sku: isDevelopment && isAllowed ? 0 : isSkuUpdate ? 1 : 0,
      })); 

      dataPo.push(...oksFiltered);
    } 

    if (!isDevelopment || isAllowed) {
      await this.saveData(
        { 
          data: dataPo,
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

  async detailDocument(
    payload: docUploadPayload
  ) : Promise<IResDetailItems | undefined> {
    const header = await PoModel.headerDocumentPo(payload);

    if(!header) {
      throw new AppError(`Detail PO ${payload.docNum} not found`, 404);
    }

    const items = await PoModel.detailItemsPo(payload);

    if(!items) { 
      throw new AppError(`Details PO ${payload.docNum} not found`, 404);
    }
    
    return {
      ...header,
      items: items.map((item) => {
        return {
          ...item, batches: typeof item.batches === "string" ? JSON.parse(item.batches) : []
        }
      })
    }
  }

  async checkUploadDoc(signal?: AbortSignal)   {
    const resultDo = await PoModel.checkUploadDoc(signal);

    if(!resultDo) return  [];

    return resultDo; 
  }

  async updateUploadDoc(
    input: IUpdateDocPayload[], 
    signal?: AbortSignal
  ) {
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
          const updated = await PoModel.updateStatusDoc(trx, row);
          results.push({ ...row, updated });
          const { companyId, fileName, docNum, isSuccess, trkType, series, compCode } = row;
          const status = messages[isSuccess];
          if (updated && status) {
            signal?.throwIfAborted();
            notifications.push(await saveNotification(trx, 'po-upload-updated', {
              companyId,
              fileName,
              compCode,
              docNum,
              isSuccess,
              trkType,
              series,
              typedoc: 'po',
              message: `PO file: ${fileName} - ${docNum} ${status}`,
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
   
  private async checkLocalPo(
    data: IPoValidationDoc[],
    company: typeCompany,    
    docRequired: (string|Number)[]
  ): Promise<IdocNumValidationResult[] | undefined> {
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.PO_NO)),
    ];

    if (docNums.length === 0) {
      throw new AppError(`No valid PO numbers found in the provided data`, 400);
    }
  
    const localData = await PoModel.getLocalPoData(docNums, company);

    const docNumValidationResults =  docNums.map((docNum) => {
      const existsInLocal = localData.some((localItem: ILocalPo) => localItem.PO_NO === docNum);
      const countInLocal  = localData.filter((localItem: ILocalPo) => localItem.PO_NO === docNum).length;
      const countInSap    = data.filter((sapItem: IPoValidationDoc) => String(sapItem.PO_NO) === String(docNum)).length;
      const needConfirm   = localData.some(
        (localItem: ILocalPo) =>
          localItem.PO_NO == docNum &&
          (localItem.is_success === 0 ||
            localItem.is_success === 1 ||
            localItem.jo_status === 3),
      );
      const messsageConfirm: string | string[] = needConfirm
        ? [
            ...new Set<string>(
              localData
                .map((item: ILocalPo): string | undefined => {
                  if (
                    item.PO_NO == docNum &&
                    (item.is_success === 0 || item.is_success === 1)
                  ) {
                    return `PO ${item.PO_NO} has been uploaded. you want to re-upload?`;
                  }
                  if (item.PO_NO == docNum && item.jo_status === 3) {
                    return `PO ${item.PO_NO} has been created grpo. you want to re-upload?`;
                  }
                  return undefined;
                })
                .filter(
                  (message: string | undefined): message is string =>
                    message !== undefined,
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
        documentCode: 'po' as docCodeTypes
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
      documentCode: 'po' as docCodeTypes
    } as IdocNumValidationResult));

    return [...docNumValidationResults, ...docNotFoundResults];
  }

  private async checkSkuUpdate(
    poData: IPoColdspace[],
    companyId: typeCompany,
    company: typedbName,
  ): Promise<boolean | undefined> {
    const skuPo = [...new Set(poData.map((item: IPoColdspace) => item.SKU))];

    if (skuPo.length === 0) {
      throw new AppError(`Invalid SKU on PO ${poData[0].PO_NO}`, 422);
    }

    const checkSku = await ItemModel.getProductSap(skuPo, company);
 
    if (checkSku.length === 0) return false;

    const skuUpdate = checkSku.filter((item: IItemSap) =>
      [0,1].includes(Number(item.is_update)),
    );
    
    const resultProduct = await itemService.uploadProduct(skuUpdate, companyId);

    return resultProduct.length > 0;
  }
 
  private async saveData(input: { 
    data: IPoColdspace[],
    fileNames: IFileName[],
    respon: IResulUploadFIle[],
    folderPath: string,
    userId: string, 
    numberLog: (string | number)[],
    company: typeCompany,
    beforeCommit?: (trx: Knex.Transaction) => Promise<void>;
  }) {
    const {data, fileNames, respon, userId, folderPath, numberLog, company} = input;
 
    if (data.length === 0) return;
    
    const resetKeys       = new Set<string>(); 
    const numberReset     = new Set<IPOlocalKeyDelete>();
    const deletedFiles    = new Set<string>(); 

    const localPoMap      = new Map<string, Set<string>>();
    
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.PO_NO)),
    ];
       
    const localData = await PoModel.getLocalPoData(docNums, company); 

    for (const row of localData) {
      const key = String(row.PO_NO);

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
  
    const newRows: IPoUpload[] = data.map(item => {
      const resetKey = [item.PO_NO,item.PO_TYPE,item.COMP_CODE,company].join("_");
      
      if (!resetKeys.has(resetKey)) {
        resetKeys.add(resetKey);

        numberReset.add({
          PO_NO: Number(item.PO_NO),
          PO_TYPE: item.PO_TYPE,
          COMP_CODE: Number(item.COMP_CODE),
          COMPANY_ID: company,
        });
      }
 
      const localFiles = localPoMap.get(String(item.PO_NO));

      if (localFiles) {
        for (const file of localFiles) {
          deletedFiles.add(file);
        }
      }

      const fileKey = `${item.COMP_CODE}_${item.PO_NO}`;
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
    
    const inserted = await PoModel.replacePoLocal([...numberReset], newRows, company, input.beforeCommit);
    const numberLogSet = new Set(numberLog.map(value => String(value)));

    for (const item of inserted) {
      const key = String(item.PO_NO);

      if (!numberLogSet.has(key)) {
        numberLogSet.add(key);
        numberLog.push(item.PO_NO);
      }
    }

    await deleteFiles(folderPath, deletedFiles); 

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
          const { companyId } = row;
          signal?.throwIfAborted();
          const companys = await baseModel.getCompany(companyId);
          if(!companys) continue;
          
          const company  = Array.isArray(companys) ? companys[0] : companys;
 
          const result = await PoModel.checkExistDocSap(company.dbName, '=', row.docNum, null, row.compCode); 
          
          if (!result || result.length === 0) continue;
           
          const isSkuCreated = await this.checkSkuCreated(result); 
          
          results.push({
            ...row, 
            isSkuCreated, 
            isOutletCreated: true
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
  
  async reUploadDocuments(
    payload: docReUploadPayload,
    signal?: AbortSignal,
  ): Promise<IResulUploadFIle[]> {
    signal?.throwIfAborted();
    const { docNum, companyId, dbName, trkType, series, compCode} = payload; 
    
    const lastUploadDoc = await PoModel.getLastUploadDoc(docNum, trkType, series, companyId, compCode, signal);  

    const userId = lastUploadDoc ? lastUploadDoc.created_by : payload.userId;
    const condition: string = `T2.DocNum = '${docNum}'`;
    const resultPo = await PoModel.getPoDataSap(condition, dbName, signal);
    
    signal?.throwIfAborted();

    if (!resultPo || resultPo.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);
     
    const parsed = await poDataSchemas.safeParse(resultPo.filter((item) => item.COMP_CODE === compCode)); 
 
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid PO data: ${details.join("; ")}`, 422);
    }
    
    const poData                = parsed.data as unknown as IPoColdspace[];

    const isSkuUpdate           = await this.checkSkuUpdate(poData, companyId, dbName);
    
    signal?.throwIfAborted();
    const folderPath            = getFUllPath(this.LOCAL_INBOX_PO);

    const { dataOri, dataPre }  = groupPoByOrderType(poData); 
       
    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataPo : IPoColdspace[]         = [];
    const fileNames : IFileName[]         = [];
    
    const isDevelopment = this.NODE_ENV === "developments";
    const isAllowed     = this.allowedSave.includes(companyId);
    
    let savingFiles = false;
    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo = Object.keys(dataPre[key])[0].split("#")[0];
      
      const oxs: IPoColdspace[] = Object.values(dataGroup).flat();
      const fileName: IFileName[] = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        txtFiles[code] = await mappingTxtPO(oxs, code, companyId);
        const nameFile = await generateFileNameTxt("PO", code);
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
      }

      if (!savingFiles) signal?.throwIfAborted();
      savingFiles = true;
      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_PO ?? `./STG/INBOX/PO`,
        companyId,
        stoNo,
        true,
        isSkuUpdate,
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
      .map((item: IPoColdspace) => ({
        ...item,
        is_success: isDevelopment || isAllowed ? 1 : isSkuUpdate ? 4 : null,
        is_new_sku: isDevelopment && isAllowed ? 0 : isSkuUpdate ? 1 : 0,
      })); 

      dataPo.push(...oksFiltered);
    } 
   
    let notifications: SavedNotification[] = [];

    const saveReuploadNotifications = async (trx: Knex.Transaction) => {
      // A deadlock retry must only publish IDs from the committed attempt.
      const saved: SavedNotification[] = [];
      for (const row of respon) {
        saved.push(await saveNotification(trx, 'po-upload-reupload', {
          companyId,
          fileName: row.fileName,
          compCode: payload.compCode,
          docNum,
          status: row.status ? 'Waiting' : 'Failed',
          trkType: payload.trkType,
          series: payload.series,
          typedoc: payload.trkType === 'PROD' || payload.trkType === 'RPLC' ? 'combine' : 'po',
          message: row.status
            ? `PO file: ${row.fileName} - ${docNum} Waiting for processing.`
            : `PO file: ${row.fileName} - ${docNum} Re-upload failed.`,
          timestamp: new Date().toISOString(),
        }, row.status ? null : 3));
      }
      notifications = saved;
    };

    if ((!isDevelopment || isAllowed) && dataPo.length) {
      await this.saveData({
        data: dataPo, 
        fileNames, 
        respon, 
        folderPath, 
        userId, 
        numberLog,
        company: companyId,
        beforeCommit: saveReuploadNotifications,
      });
    } else if (respon.length) {
      // Failed uploads can have no PO rows to replace.
      await db.transaction(saveReuploadNotifications);
    }

    await this.publishNotifications(notifications, 0, signal);
    return respon;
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
        logger.error(`PO notification ${data.notificationId} failed for ${data.companyId}: ${String(error)}`);
      }
    }
  } 

  private async checkSkuCreated(
    doData: IPoValidationDoc[] 
  ): Promise<boolean> {
    const skuPo = [...new Set(doData.map((item: IPoValidationDoc) => item.SKU))];

    if (skuPo.length === 0)  return false

    const checkSku = await ItemModel.getExistsSku(skuPo);
     
    if (!checkSku) return false;

    const skuNotCreated = checkSku.filter((item: ISkuCreated) =>
      [0].includes(Number(item.isExists)),
    ); 
 
    return skuNotCreated.length === 0;
  }
  
}

export default new PoService();
