import { ftpGetFileName } from '../helper/ftp-helper.js';
import { IFtpCheckPayload, IFTPCheckResult } from '../types/ftp.js';
import BaseService from './BaseService.js'; 

class FtpService extends BaseService { 

  async checkFileFtp(input: IFtpCheckPayload[]) : Promise<IFTPCheckResult[]> {
    const newData : IFTPCheckResult[] = [];
    for(const row of input){
      const [checkBasePath, checkHistoryPath, checkErrorPath] = await Promise.all([ 
        ftpGetFileName(row.basePath, row.fileName),
        ftpGetFileName(row.historyPath, row.fileName),
        ftpGetFileName(row.errorPath, row.fileName), 
      ]); 
      
      newData.push({
        ...row,
        checkBasePath,checkHistoryPath, checkErrorPath
      }) 
    } 

    return newData;
  }


}

export default new FtpService();
