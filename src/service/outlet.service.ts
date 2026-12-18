import { env } from "../config/env.js";
import { getFUllPath, setEnvPath, setEnvPathLocal } from "../helper/app-helper.js";
import { generateFileNameMasterTxtSafe, mappingTxtOutlet, saveFiles } from "../helper/ftp-helper.js";
import { companyIdType } from "../types/base.js";
import { IFileName, IResulUploadFIle } from "../types/ftp.js"; 
import { IOutletSap } from "../types/outlet.js";

const {FTP_INBOX_OUTLET, LOCAL_INBOX_OUTLET, NODE_ENV} = env; 

export class outletService {

  static async uploadOutlet(
    outlet: IOutletSap[], 
    companyId: companyIdType,
    folder?: string 
  ) : Promise<IResulUploadFIle[]> { 

    const fileName: IFileName[]             = [];
    const txtFiles: Record<string, string>  = {};

    const pathFolder        = typeof folder === 'string' ? folder : NODE_ENV === 'development' ? 'stg' : 'prod';
    
    const remoteFolder      = FTP_INBOX_OUTLET ? setEnvPath(FTP_INBOX_OUTLET, pathFolder) : `./${pathFolder.toUpperCase()}/INBOX/PRODUCT`;
    const localInbox        = LOCAL_INBOX_OUTLET ? setEnvPathLocal(LOCAL_INBOX_OUTLET, pathFolder) : `./${pathFolder.toUpperCase()}/INBOX/PRODUCT`;
    const folderPath        = await getFUllPath(localInbox || "");  
 
    const respon: IResulUploadFIle[] = [];
    for (const code of ["0","1"]) {
      txtFiles[code] = mappingTxtOutlet(outlet, code);
      
      const nameFile = await generateFileNameMasterTxtSafe('MProdRDA', code == "1" ? 'Upd' : 'Ins', localInbox); 
      fileName.push({ code, name: `${nameFile}.txt`}); 
    } 
      
    await saveFiles(folderPath, fileName, txtFiles, respon, remoteFolder, companyId); 
    return respon as IResulUploadFIle[];
  }
}