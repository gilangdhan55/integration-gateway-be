import { chunkArray, dbName, deleteFiles, execVariableFtp, getFUllPath } from '../helper/app-helper.js';
import { generateFileNameTxtSafe, groupAsnByAsnType, mappingTxtAsn, saveFiles } from '../helper/ftp-helper.js';
import type { AsnDocumentDetail } from '../types/asn.js';
import AsnModel from '../models/api/asnModel.js';
import { asnDataSchemas } from '../schemas/asn.schema.js';
import type { LoadAsnPayload } from '../schemas/global.schema.js';
import type { asnTypesDoc, asnValidationDoc, IAsnColdspace, IAsnlocalKeyDelete, IAsnUpload, IAsnValidationDoc, ILoadAsnDocuments, ILocalAsn } from '../types/asn.js';
import { companyIdType, docCodeTypes, docUploadPayload, trkTypeOutbond } from '../types/base.js';
import { IFileName, IResulUploadFIle } from '../types/ftp.js';
import { IdocNumValidationResult } from '../types/base.js';
import { AppError } from '../utils/AppError.js';
import BaseService from './BaseService.js';

class AsnService extends BaseService {
  async loadListAsn(
    options: LoadAsnPayload, 
    signal?: AbortSignal
  ): Promise<ILoadAsnDocuments> {
    return AsnModel.loadListAsn(options, signal);
  }

  async searchDocuments(
    payload: docUploadPayload, 
  ): Promise<IdocNumValidationResult[] | undefined> { 
    
    const { docNum, companyId, orderType } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new Error(`Invalid Company : ${companyId}`);
  
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);
    
    const handlers: Record<string, asnValidationDoc> = {
      "N-TY": (c, o, d, t) => AsnModel.checkExistRrSap(c, o, d, t),  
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
    
    return await this.checkLocalAsn(result, companyId, docNums);
  }

  private async checkLocalAsn(
    data: IAsnValidationDoc[],
    company: companyIdType,
    docRequired: (string|Number)[]
  ): Promise<IdocNumValidationResult[] | undefined> {
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.ASN_DOC_NO)),
    ];

    const trkType : asnTypesDoc[] = [ 
      ...new Set(data.map((item) => item.ASN_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(data.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid STO numbers found in the provided data`, 400);
    }
    
    const localData = await AsnModel.getLocalAsnData(docNums, trkType, series, company);
      
    const docNumValidationResults =  docNums.map((docNum) => {
      const existsInLocal = localData.some((localItem: ILocalAsn) => localItem.ASN_DOC_NO === docNum);
      const countInLocal  = localData.filter((localItem: ILocalAsn) => localItem.ASN_DOC_NO === docNum).length;
      const countInSap    = data.filter((sapItem: IAsnValidationDoc) => String(sapItem.ASN_DOC_NO) === String(docNum)).length;
      
      const needConfirm   = localData.some(
        (localItem: ILocalAsn) =>
          localItem.ASN_DOC_NO == docNum &&
          (localItem.is_success === 0 ||
            localItem.is_success === 1 ||  
            localItem.jo_status === 3
          ),
      );
 
      const messsageConfirm: string | string[] = needConfirm ? [
            ...new Set<string>(
              localData
                .map((item: ILocalAsn): string | undefined => { 
                  
                  if (item.ASN_DOC_NO == docNum  
                    && item.jo_status === 3
                  ) {
                    return `ASN ${item.ASN_DOC_NO} has been created Good Receive . you want to re-upload?`;
                  }

                  if (
                    item.ASN_DOC_NO == docNum &&
                    (item.is_success === 0 || item.is_success === 1)
                  ) {
                    return `ASN ${item.ASN_DOC_NO} has been uploaded. you want to re-upload?`;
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
        documentCode: 'asn' as docCodeTypes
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
      status: false, 
      documentCode: 'asn' as docCodeTypes
    } as IdocNumValidationResult));


    return [...docNumValidationResults, ...docNotFoundResults];
  }

  async uploadDocuments(
    payload: docUploadPayload  
  ) : Promise<IResulUploadFIle[]|undefined>{
    const { docNum, companyId, orderType, userId } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new AppError(`Invalid Company : ${companyId}`, 422);
    
    const resultAsn = await AsnModel.getAsnDataSap(orderType, companyDb, '=', docNum, null);
    
    if (!resultAsn || resultAsn.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);
 
    const parsed = await asnDataSchemas.safeParse(resultAsn);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid ASN data: ${details.join("; ")}`, 422);
    }
    
    const asnData                = parsed.data as unknown as IAsnColdspace[];
 
    const folderPath            = getFUllPath(this.LOCAL_INBOX_ASN);
    
    const { dataPre, dataOri }  = groupAsnByAsnType(asnData); 

    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataAsn : IAsnColdspace[]       = [];
    const fileNames : IFileName[]         = [];
    
    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo = Object.keys(dataPre[key])[0].split("#")[0];
      
      const oxs: IAsnColdspace[] = Object.values(dataGroup).flat();
      const fileName: IFileName[] = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        txtFiles[code] = await mappingTxtAsn(oxs, code, companyId);
        const nameFile = await generateFileNameTxtSafe("ASN", code, folderPath); 
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypeOutbond});
      }
      
      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_ASN ?? `./STG/INBOX/DO`,
        companyId,
        stoNo,
        true,
        false,
      );
      
      const successFiles = respon
        .filter((f) => f.status === true)
        .map((f) => f.fileName);
        
      const dataOriAsn = dataOri[key]?.[stoNo] ?? [];
      const oksFiltered = dataOriAsn
      .filter((item) => {
        const matchedFile = fileNames.find(
          (f: IFileName) => f.code.toString() === item.COMP_CODE.toString(),
        )?.name;
        return successFiles.includes(matchedFile ?? "");
      })
      .map((item: IAsnColdspace) => ({
        ...item,
        is_success: this.NODE_ENV === "development" || this.allowedSave.includes(companyId) ? 1 : null, 
      })); 

      dataAsn.push(...oksFiltered);
    }

    if (this.NODE_ENV !== "development" || this.allowedSave.includes(companyId)) {
      await this.saveData(
        { 
          data: dataAsn,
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

  private async saveData(input: { 
    data: IAsnColdspace[],
    fileNames: IFileName[],
    respon: IResulUploadFIle[],
    folderPath: string,
    userId: string, 
    numberLog: (string | number)[],
    company: companyIdType
  }) {
    const {data, fileNames, respon, userId, folderPath, numberLog, company} = input;
 
    if (data.length === 0) return;
    
    const resetKeys       = new Set<string>(); 
    const numberReset     = new Set<IAsnlocalKeyDelete>();
    const deletedFiles    = new Set<string>(); 

    const localPoMap      = new Map<string, Set<string>>();
    
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.ASN_DOC_NO)),
    ];

    const trkType : asnTypesDoc[] = [ 
      ...new Set(data.map((item) => item.ASN_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(data.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid PO numbers found in the provided data`, 400);
    }
 
    const localData = await AsnModel.getLocalAsnData(docNums, trkType, series, company);
        

    for (const row of localData) {
      const key = String(row.ASN_DOC_NO);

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
  
    const newRows: IAsnUpload[] = data.map(item => {
      const resetKey = [item.ASN_DOC_NO,item.ASN_TYPE,item.COMP_CODE,company].join("_");
      
      if (!resetKeys.has(resetKey)) {
        resetKeys.add(resetKey);

        numberReset.add({
          ASN_DOC_NO: Number(item.ASN_DOC_NO),
          ASN_TYPE: item.ASN_TYPE,
          COMP_CODE: Number(item.COMP_CODE),
          COMPANY_ID: company,
        });
      }
 
      const localFiles = localPoMap.get(String(item.ASN_DOC_NO));

      if (localFiles) {
        for (const file of localFiles) {
          deletedFiles.add(file);
        }
      }

      const fileKey = `${item.COMP_CODE}_${item.ASN_DOC_NO}`;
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
    
    await AsnModel.deleteAsnLocal([...numberReset], company);
    
    // Insert new PO
    const chunks        = chunkArray(newRows, 10);
    const numberLogSet  = new Set(
      numberLog.map(value => String(value))
    );

    for (const rows of chunks) {
      const result = await AsnModel.insertAsnLocal(rows);
      
      if (!result) continue; 

      for (const item of result) {
        const key = String(item.ASN_DOC_NO);

        if (!numberLogSet.has(key)) {
          numberLogSet.add(key);
          numberLog.push(item.ASN_DOC_NO);
        }
      }
    }
 
    await deleteFiles(folderPath, deletedFiles);  
  }

  async detailDocument(
    payload: docUploadPayload
  ): Promise<AsnDocumentDetail> {
    const header = await AsnModel.headerDocumentNty(payload);
    
    if (!header) {
      throw new AppError(`Detail ASN ${payload.docNum} not found`, 404);
    }

    const items = await AsnModel.detailItemsNty(payload);

    return { ...header, items };
  }
}

export default new AsnService();
 

