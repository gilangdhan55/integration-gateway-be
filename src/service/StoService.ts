import { chunkArray, dbName, deleteFiles, execVariableFtp, getFUllPath } from '../helper/app-helper.js';
import { generateFileNameTxtSafe, groupStoByOrderType, mappingTxtSTO, saveFiles } from '../helper/ftp-helper.js';
import StoModel from '../models/api/stoModel.js';
import type { LoadStoPayload } from '../schemas/global.schema.js';
import { stoDataSchemas } from '../schemas/sto.schema.js';
import { companyIdType, docCodeTypes, docUploadPayload, trkTypInbound } from '../types/base.js';
import { IFileName, IResulUploadFIle } from '../types/ftp.js';
import { IdocNumValidationResult } from '../types/base.js';
import type { ILoadStoDocuments, ILocalSto, IStoColdspace, IStolocalKeyDelete, IStoUpload, IStoValidationDoc, StoDocumentDetail, stoValidationDoc } from '../types/sto.js';
import { AppError } from '../utils/AppError.js';
import BaseService from './BaseService.js';

class StoService extends BaseService {
  async loadListSto(options: LoadStoPayload, signal?: AbortSignal): Promise<ILoadStoDocuments> {
    return StoModel.loadListSto(options, signal);
  }

  async searchDocuments(
    payload: docUploadPayload,
  ): Promise<IdocNumValidationResult[] | undefined> { 
    
    const { docNum, companyId, orderType } = payload; 
    const companyDb = dbName[companyId];

    if (!companyDb) throw new Error(`Invalid Company : ${companyId}`);
  
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);
    
    const handlers: Record<string, stoValidationDoc> = {
      STO: (c, o, d, t) => StoModel.checkExistDocSap(c, o, d, t),  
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
 
    return await this.checkLocalSto(result, companyId, docNums);
  }

  async uploadDocuments(
    payload: docUploadPayload 
  ) : Promise<IResulUploadFIle[]|undefined>{
    const { docNum, companyId, userId } = payload;

    const companyDb = dbName[companyId];

    if (!companyDb) throw new AppError(`Invalid Company : ${companyId}`, 422);
 
    const resultSto = await StoModel.getStoDataSap('STO', companyDb,'=', docNum, null);
    
    if (!resultSto || resultSto.length === 0) throw new AppError(`No data found for the provided docNum(s)`, 404);

    const parsed = await stoDataSchemas.safeParse(resultSto);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const [row, ...fieldParts] = issue.path;
        const field = fieldParts.map(String).join(".");
        const rowLabel = typeof row === "number" ? `row ${row + 1}` : "data";
        return `${rowLabel}${field ? `, ${field}` : ""}: ${issue.message}`;
      });

      throw new AppError(`Invalid PO data: ${details.join("; ")}`, 422);
    }

    const stoData                = parsed.data as IStoColdspace[];
      
    const folderPath            = getFUllPath(this.LOCAL_INBOX_STO);
    const { dataPre, dataOri }  = groupStoByOrderType(stoData);

    const respon: IResulUploadFIle[]      = [];
    const numberLog: (string | number)[]  = [];
    const dataPo : IStoColdspace[]        = [];
    const fileNames : IFileName[]         = [];
    
    for (const [key, dataGroup] of Object.entries(dataPre)) {
      const stoNo       = Object.keys(dataPre[key])[0].split("#")[0];
      const findCycle   = await StoModel.getStoCycleCount(stoNo, key);
      const cycleCount  = (findCycle ?? 0) + 1; 
      
      const oxs: IStoColdspace[]    = Object.values(dataGroup).flat();
      const fileName: IFileName[]   = [];
      const txtFiles: Record<string, string> = {};
      
      for (const code of ["1107", "1108", "1109", "1110"]) {
        // txtFiles[code] = await mappingTxtSTO(oxs, code, findCycle ? findCycle + 1 : 0, companyId);
        txtFiles[code] = await mappingTxtSTO(oxs, code, 0, companyId);
        const nameFile = await generateFileNameTxtSafe("STO", code, folderPath); 
        fileNames.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
        fileName.push({ code, name: `${nameFile}.txt`, docNum: stoNo, trkType: key as trkTypInbound});
      }

      await saveFiles(
        folderPath,
        fileName,
        txtFiles,
        respon,
        this.FTP_INBOX_STO ?? `./STG/INBOX/STO`,
        companyId,
        stoNo,
        true,
        false,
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
      .map((item: IStoColdspace) => ({
        ...item,
        is_success: this.allowedSave.includes(companyId) || this.allowedSave.includes(companyId) ? 1 : null, 
        cylce_send: cycleCount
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

  private async checkLocalSto(
    data: IStoValidationDoc[],
    company: companyIdType,    
    docRequired: (string|Number)[]
  ): Promise<IdocNumValidationResult[] | undefined> {
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.STO_NO)),
    ];

    const trkType : Array<'NORMAL'|'N-TY'> = [ 
      ...new Set(data.map((item) => item.STO_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(data.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid STO numbers found in the provided data`, 400);
    }
 
    const localData = await StoModel.getLocalStoData(docNums, trkType, series, company);
    
    const docNumValidationResults =  docNums.map((docNum) => {
      const existsInLocal = localData.some((localItem: ILocalSto) => localItem.STO_NO === docNum);
      const countInLocal  = localData.filter((localItem: ILocalSto) => localItem.STO_NO === docNum).length;
      const countInSap    = data.filter((sapItem: IStoValidationDoc) => String(sapItem.STO_NO) === String(docNum)).length;
      const needConfirm   = localData.some(
        (localItem: ILocalSto) =>
          localItem.STO_NO == docNum &&
          (localItem.is_success === 0 ||
            localItem.is_success === 1 || (
              localItem.need_dn_gr === 'between' ? (localItem.jo_status_dn === 3 || localItem.jo_status_gr === 3) : 
              localItem.need_dn_gr === 'need dn' ? localItem.jo_status_dn === 3 : localItem.jo_status_gr === 3
            )  
          ),
      );

      const messsageConfirm: string | string[] = needConfirm
        ? [
            ...new Set<string>(
              localData
                .map((item: ILocalSto): string | undefined => { 
                  if(
                    item.STO_NO == docNum 
                    && item.need_dn_gr === 'between' 
                    && (item.jo_status_dn === 3 || item.jo_status_gr === 3)
                  ) {
                    return `STO ${item.STO_NO} has been created ${item.jo_status_dn === 3 && item.jo_status_gr === 3? 'Delivery & Receive' : item.jo_status_dn === 3 ? 'Delivery Notes' : 'Good Receive'} . you want to re-upload?`;
                  }
                  if (item.STO_NO == docNum 
                    && item.need_dn_gr === 'need dn' 
                    && item.jo_status_dn === 3
                  ) {
                    return `STO ${item.STO_NO} has been created Delivery Note . you want to re-upload?`;
                  }
                  if (item.STO_NO == docNum 
                    && item.need_dn_gr === 'need gr' 
                    && item.jo_status_dn === 3
                  ) {
                    return `STO ${item.STO_NO} has been created Good Receive . you want to re-upload?`;
                  }

                  if (
                    item.STO_NO == docNum &&
                    (item.is_success === 0 || item.is_success === 1)
                  ) {
                    return `STO ${item.STO_NO} has been uploaded. you want to re-upload?`;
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
        documentCode: 'sto' as docCodeTypes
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
      documentCode: 'sto' as docCodeTypes
    } as IdocNumValidationResult));

    return [...docNumValidationResults, ...docNotFoundResults];
  }

  async detailDocument(
    payload: docUploadPayload
  ): Promise<StoDocumentDetail> {
    const header = await StoModel.headerDocumentSto(payload);
    
    if (!header) {
      throw new AppError(`Detail STO ${payload.docNum} not found`, 404);
    }

    const items = await StoModel.detailItemsSto(payload, header.series);

    return { ...header, items };
  }

  private async saveData(input: { 
    data: IStoColdspace[],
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
    const numberReset     = new Set<IStolocalKeyDelete>();
    const deletedFiles    = new Set<string>(); 

    const localPoMap      = new Map<string, Set<string>>();
    
    const docNums: Array<string | number> = [
      ...new Set(data.map((item) => item.STO_NO)),
    ];

    const trkType : Array<'NORMAL'|'N-TY'> = [ 
      ...new Set(data.map((item) => item.STO_TYPE)),
    ];

    const series : Array<string> = [
      ...new Set(data.map((item) => item.SERIES)),
    ]

    if (docNums.length === 0) {
      throw new AppError(`No valid PO numbers found in the provided data`, 400);
    }
 
    const localData = await StoModel.getLocalStoData(docNums, trkType, series, company);
        

    for (const row of localData) {
      const key = `${String(row.STO_NO)}${row.STO_TYPE}`;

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
  
    const newRows: IStoUpload[] = data.map(item => {
      const resetKey = [item.STO_NO,item.STO_TYPE,item.COMP_CODE,company].join("_");
      
      if (!resetKeys.has(resetKey)) {
        resetKeys.add(resetKey);

        numberReset.add({
          STO_NO: Number(item.STO_NO),
          STO_TYPE: item.STO_TYPE,
          COMP_CODE: Number(item.COMP_CODE),
          COMPANY_ID: company,
        });
      }
 
      const localFiles = localPoMap.get(String(item.STO_NO));

      if (localFiles) {
        for (const file of localFiles) {
          deletedFiles.add(file);
        }
      }

      const fileKey = `${item.COMP_CODE}_${item.STO_NO}`;
      const fileName = fileNameMap.get(fileKey);

      const isUpload = fileName ? Number(uploadStatusMap.get(fileName) ?? false) : 0;

      return {
        ...item,
        name_file: fileName ?? '',
        is_upload: isUpload,
        created_by: userId,
        path_file: this.LOCAL_INBOX_STO?.replace(".", ""),
        COMPANY_ID: company, 
      };
    });
    
    await StoModel.deleteStoLocal([...numberReset], company);
    
    // // Insert new STO
    const chunks        = chunkArray(newRows, 10);
    const numberLogSet  = new Set(
      numberLog.map(value => String(value))
    );

    for (const rows of chunks) {
      const result = await StoModel.insertStoLocal(rows);
      
      if (!result) continue; 

      for (const item of result) {
        const key = String(item.STO_NO);

        if (!numberLogSet.has(key)) {
          numberLogSet.add(key);
          numberLog.push(item.STO_NO);
        }
      }
    }
 
    await deleteFiles(folderPath, deletedFiles); 

  }

}

export default new StoService();
