import DoModel from "../models/api/doModel.js";
import BaseService from './BaseService.js'; 
import type { LoadDoPayload } from "../schemas/global.schema.js";
import { chunkArray, dbName, deleteFiles, execVariableFtp, getFUllPath } from "../helper/app-helper.js";
import { typedbName, typeCompany, docCodeTypes, docUploadPayload, trkTypeOutbond } from "../types/base.js";
import { AppError } from "../utils/AppError.js";
import { DoDocumentDetail, DoType, doValidationDoc, IDoColdspace, IDOlocalKeyDelete, IDoUpload, IDoValidationDoc, ILocalDo } from "../types/do.js";
import { IdocNumValidationResult } from "../types/base.js"; 
import { doDataSchemas } from "../schemas/do.schema.js";
import ItemModel from "../models/api/ItemModel.js";
import { IItemSap } from "../types/item.js";
import { itemService } from "./item.service.js";
import OutletModel from "../models/api/outletModel.js";
import { IOutletSap } from "../types/outlet.js";
import { outletService } from "./outlet.service.js";
import { generateFileNameTxtSafe, groupDoByOrderType, mappingTxtDO, saveFiles } from "../helper/ftp-helper.js";
import { IFileName, IResulUploadFIle } from "../types/ftp.js";
 

class DoService extends BaseService {
  async loadListDo(options: LoadDoPayload, signal?: AbortSignal) {
    return DoModel.loadListDo(options, signal);
  }
 
  async searchDocuments(
    payload: docUploadPayload,
  ): Promise<IdocNumValidationResult[] | undefined> {
    const { docNum, companyId, orderType } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new Error(`Invalid Company : ${companyId}`);
 
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);
     

    const handlers: Record<string, doValidationDoc> = {
      ITEM: (c, o, d, t) => DoModel.checkExistDoItemSap(c, o, d, t),   
      IT: (c, o, d, t) => DoModel.checkExistDoItSap(c, o, d, t), 
      RPLC: (c, o, d, t) => DoModel.checkExistDoItSap(c, o, d, t),
    }

    const submitFn = handlers[orderType];

    if (!submitFn)
      throw new AppError(
        `${orderType} : Transaksi type ${orderType} belum tersedia`,
        400,
      ); 
 
    const result = await submitFn(companyDb, operator, docNumCondition, docNumConditionTo); 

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
    const { docNum, companyId, orderType, userId } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new AppError(`Invalid Company : ${companyId}`, 422);
  
    const resultDo = await DoModel.getDoDataSap(orderType, companyDb, '=', docNum, null);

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
      this.checkSkuUpdate(doData, companyId, companyDb),
      this.checkOutletUpdate(doData, companyId, companyDb)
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
    
    const resultProduct = await itemService.uploadProduct(skuUpdate, companyId);

    return resultProduct.length > 0;
  }

  private async checkOutletUpdate(
    doData: IDoColdspace[],
    companyId: typeCompany,
    company: typedbName,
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
 
    const resultOutlet = await outletService.uploadOutlet(outletNew, companyId);
    
    return resultOutlet.length > 0;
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
    company: typeCompany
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
    
    await DoModel.deleteDoLocal([...numberReset], company);
    
    // Insert new PO
    const chunks        = chunkArray(newRows, 10);
    const numberLogSet  = new Set(
      numberLog.map(value => String(value))
    );

    for (const rows of chunks) {
      const result = await DoModel.insertDoLocal(rows);
      
      if (!result) continue; 

      for (const item of result) {
        const key = String(item.DO_NO);

        if (!numberLogSet.has(key)) {
          numberLogSet.add(key);
          numberLog.push(item.DO_NO);
        }
      }
    }
 
    await deleteFiles(folderPath, deletedFiles); 

  }

}

export default new DoService();
