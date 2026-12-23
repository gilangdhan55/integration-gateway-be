import { chunkArray, dbName, deleteFiles, execVariableFtp, getFUllPath } from "../helper/app-helper.js";
import PoModel from "../models/api/poModel.js";
import BaseService from './BaseService.js';
import { poDataSchemas } from "../schemas/po.schema.js";
import type { LoadPoPayload } from "../schemas/global.schema.js";
import { typedbName, typeCompany, docCodeTypes, docUploadPayload, IdocNumValidationResult, trkTypInbound } from "../types/base.js";
import { PoDocument, ILocalPo, IPoColdspace, IPOlocalKeyDelete, IPoUpload, IPoValidationDoc, IResDetailItems } from "../types/po.js";
import { AppError } from "../utils/AppError.js";
import ItemModel from "../models/api/ItemModel.js";
import { itemService } from "./item.service.js";
import { generateFileNameTxt, groupPoByOrderType, mappingTxtPO, saveFiles } from "../helper/ftp-helper.js";
import { IFileName, IResulUploadFIle } from "../types/ftp.js";
import { IItemSap } from "../types/item.js";

class PoService extends BaseService {
  async loadListPo(options: LoadPoPayload, signal?: AbortSignal) {
    const header = await PoModel.loadListPo(options, options.dbName, signal);
    const data: PoDocument[] = [];
    // Two SQL parameters per document, below SQL Server's 2100 parameter limit.
    for (const batch of chunkArray(header.data, 1000)) {
      const details = await PoModel.loadPoDetails(options.companyId, batch, signal);
      data.push(...details);
    }
    return { ...header, data };
  }

  async searchDocuments(
    payload: docUploadPayload,
  ): Promise<IdocNumValidationResult[] | undefined> { 
    
    const { docNum, companyId } = payload; 
    const companyDb = dbName[companyId];

    if (!companyDb) throw new Error(`Invalid Company : ${companyId}`);
  
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);

    const poData = await PoModel.checkExistDocSap(companyDb, operator, docNumCondition, docNumConditionTo)  

    if (!poData || poData.length === 0) {
      throw new AppError(`No data found for the provided docNum(s)`, 404);
    }

    return await this.checkLocalPo(poData, companyId, docNums);
  }
 
  async uploadDocuments(
    payload: docUploadPayload
  ) : Promise<IResulUploadFIle[]|undefined>{
    const { docNum, companyId, userId } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new AppError(`Invalid Company : ${companyId}`, 422);

    const condition: string = `T2.DocNum = '${docNum}'`;
    const resultPo = await PoModel.getPoDataSap(condition, companyDb);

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
   
    const isSkuUpdate           = await this.checkSkuUpdate(poData, companyId, companyDb);
    const folderPath            = getFUllPath(this.LOCAL_INBOX_PO);
    const { dataPre, dataOri }  = groupPoByOrderType(poData);

    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataPo : IPoColdspace[]         = [];
    const fileNames : IFileName[]         = [];
    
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
        is_success: this.NODE_ENV === "development" ? 1 : this.allowedSave.includes(companyId) ? 1 : isSkuUpdate ? 4 : null, 
        is_new_sku: isSkuUpdate ? 1 : 0,
      })); 

      dataPo.push(...oksFiltered);
    }
     
    if (this.NODE_ENV !== "development" || this.allowedSave.includes(companyId)) {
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
      [0, 1].includes(Number(item.is_update)),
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
    company: typeCompany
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
    
    await PoModel.deletePoLocal([...numberReset], company);
    
    // Insert new PO
    const chunks        = chunkArray(newRows, 10);
    const numberLogSet  = new Set(
      numberLog.map(value => String(value))
    );

    for (const rows of chunks) {
      const result = await PoModel.insertPoLocal(rows);
      
      if (!result) continue; 

      for (const item of result) {
        const key = String(item.PO_NO);

        if (!numberLogSet.has(key)) {
          numberLogSet.add(key);
          numberLog.push(item.PO_NO);
        }
      }
    }
 
    await deleteFiles(folderPath, deletedFiles); 

  }

  


}

export default new PoService();
