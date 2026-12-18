
import { dbName, execVariableFtp } from '../helper/app-helper.js';
import AsnModel from '../models/api/asnModel.js';
import CombineModel from '../models/api/combineModel.js';
import DoModel from '../models/api/doModel.js';
import type { CombineDetailPayload, LoadCombinePayload } from '../schemas/global.schema.js';
import { IAsnValidationDoc, ILocalAsn } from '../types/asn.js';
import { companyIdType, docCodeTypes, docUploadPayload } from '../types/base.js';
import type { combineDetailItemDn, combineValidationDocAsn, combineValidationDocDo, IDetailCombine, ILoadCombineDocuments } from '../types/combine.js'; 
import { IDoValidationDoc, ILocalDo } from '../types/do.js';
import { IdocNumValidationResult } from '../types/base.js';
import { AppError } from '../utils/AppError.js';
import BaseService from './BaseService.js'; 

class CombineService extends BaseService { 
  async loadListCombine(
    options: LoadCombinePayload, 
    signal?: AbortSignal
  ): Promise<ILoadCombineDocuments> {
    return CombineModel.loadListData(options, signal);
  }

  async searchDocuments(
    payload: docUploadPayload,  
  ): Promise<IdocNumValidationResult[] | undefined> {  
    const { docNum, companyId, orderType } = payload;

    const splitOrder  = orderType.split('-');
    const companyDb   = dbName[companyId];

    if (!companyDb) throw new Error(`Invalid Company : ${companyId}`);
  
    const {operator, docNumCondition, docNumConditionTo, docNums} = execVariableFtp(docNum);
    
    const handlersAsn: Record<string, combineValidationDocAsn> = {
      "PROD": (c, o, d, t, s) => AsnModel.checkExistProd(c, o, d, t, s),  
      "RPLC": (c, o, d, t) => AsnModel.checkExistRplcSap(c, o, d, t),  
    }
    
    const handlersDo: Record<string, combineValidationDocDo> = {
      "PROD": (c, o, d, t, s) => DoModel.checkExistProd(c, o, d, t, s),  
      "RPLC": (c, o, d, t) => DoModel.checkExistDoItSap(c, o, d, t),  
    }
    
    const submitAsn = handlersAsn[splitOrder[0]];
    const submitDo  = handlersDo[splitOrder[0]];
 
    if (!submitAsn || !submitDo)
      throw new AppError(
        `${orderType} : Transaksi type ${orderType} belum tersedia`,
        400,
      ); 
    
    const suffix    = splitOrder[0] === 'PROD' ? splitOrder[1]?.toLowerCase() : undefined;
    const typeOrder = suffix === 's' || suffix === 'd' ? suffix : undefined;


    const [resultAsn, resultDo]  = await Promise.all([
      submitAsn(companyDb, operator, docNumCondition, docNumConditionTo, typeOrder),
      submitDo(companyDb, operator, docNumCondition, docNumConditionTo, typeOrder)
    ]);  
    
    if (!resultAsn || resultAsn.length === 0 || !resultDo || resultDo.length === 0) {
      return docNums.map((docNum) => ({
        docNum,
        existsInLocal: false,
        countInLocal: 0,
        countInSap: 0,
        messsageConfirm: '',
        needConfirm: false,
        status: false, //  
        documentCode: resultAsn?.length === 0 ? 'asn' : 'do' as docCodeTypes
      } as IdocNumValidationResult));
    }
    
    return await this.checkLocal({resultAsn, resultDo}, companyId, docNums);
  }

  
  async detailDocument(input: CombineDetailPayload) : Promise<IDetailCombine|undefined> {
    const header = await CombineModel.detailHeader(input);

    if(!header) { 
      throw new AppError(`Detail ${input.orderType} ${input.docNum} not found`, 404);
    }

    const handlersDn: Record<string, combineDetailItemDn> = {
      "RPLC": (i) => CombineModel.detailDnItemRplc(i),
      "PROD": (i) => CombineModel.detailDnItemProd(i),   
    }

    const submitDn = handlersDn[input.orderType];

    if (!submitDn)
      throw new AppError(
        `${input.orderType} : Transaksi type ${input.orderType} belum tersedia`,
        400,
      ); 

    const [resultDn, resultGr]  = await Promise.all([
       submitDn(input),
       CombineModel.detailGritem(input)
    ]);
     

    return {
      ...header,
      dn: resultDn ?? [],
      gr: resultGr
    }
  }

  private async checkLocal(
    { resultAsn, resultDo }: { resultAsn: IAsnValidationDoc[], resultDo: IDoValidationDoc[] },
    company: companyIdType,
    docRequired: (string | number)[]
  ): Promise<IdocNumValidationResult[]> {
    const asnNums = resultAsn.map(row => row.ASN_DOC_NO);
    const doNums = resultDo.map(row => row.DO_NO);
    const docNums = [...new Set([...asnNums, ...doNums])];

    if (!docNums.length) {
      throw new AppError('No valid STO numbers found in the provided data', 400);
    }

    const asnTypes = [...new Set(resultAsn.map(row => row.ASN_TYPE))];
    const doTypes = [...new Set(resultDo.map(row => row.ORDER_TYPE))];
    const series = [...new Set(resultAsn.map(row => row.SERIES))];
    const [localAsn, localDo] = await Promise.all([
      AsnModel.getLocalAsnData(docNums, asnTypes, series, company),
      DoModel.getLocalDoData(docNums, doTypes, series, company),
    ]);

    function validate<T extends ILocalAsn | ILocalDo>(
      documentCode: 'asn' | 'do', sapNums: number[], rows: T[], getNum: (row: T) => number
    ) {
      const label = documentCode.toUpperCase();
      const created = documentCode === 'asn' ? 'ASN' : 'DO';
      const counts = new Map<string, number>();
      for (const key of sapNums.map(String)) counts.set(key, (counts.get(key) ?? 0) + 1);

      return docNums.map((docNum) => {
        let countInLocal = 0;
        const messages = new Set<string>();
        for (const row of rows) {
          const num = getNum(row);
          if (num === docNum) countInLocal++;
          // Confirmation also matches numeric strings, unlike the local count.
          if (num != docNum) continue;

          if (row.jo_status === 3) {
            messages.add(`${label} ${num} has been created ${created} . you want to re-upload?`);
          } else if (row.is_success === 0 || row.is_success === 1) {
            messages.add(`${label} ${num} has been uploaded. you want to re-upload?`);
          }
        }

        return {
          docNum,
          existsInLocal: countInLocal > 0,
          countInLocal,
          countInSap: counts.get(String(docNum)) ?? 0,
          messsageConfirm: messages.size ? [...messages] : '',
          needConfirm: messages.size > 0,
          status: true,
          documentCode,
        };
      });
    }

    const found = new Set(docNums.map(String));
    const missing = docRequired.filter(num => !found.has(String(num)));
    return [
      ...validate('asn', asnNums, localAsn, row => row.ASN_DOC_NO),
      ...validate('do', doNums, localDo, row => row.DO_NO),
      ...missing.map<IdocNumValidationResult>(docNum => ({
        docNum,
        existsInLocal: false,
        countInLocal: 0,
        countInSap: 0,
        messsageConfirm: '',
        needConfirm: false,
        status: false,
        documentCode: 'do',
      })),
    ];
  }
}

export default new CombineService();
