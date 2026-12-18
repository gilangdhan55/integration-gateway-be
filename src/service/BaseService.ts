import {env}  from "../config/env.js";

class BaseService {  
  protected LOCAL_INBOX_PO  = env.LOCAL_INBOX_PO;
  protected LOCAL_INBOX_DO  = env.LOCAL_INBOX_DO;
  protected LOCAL_INBOX_STO = env.LOCAL_INBOX_STO;
  protected LOCAL_INBOX_ASN = env.LOCAL_INBOX_ASN;

  protected FTP_INBOX_PO    = env.FTP_INBOX_PO;
  protected FTP_INBOX_DO    = env.FTP_INBOX_DO;
  protected FTP_INBOX_STO   = env.FTP_INBOX_STO;
  protected FTP_INBOX_ASN   = env.FTP_INBOX_ASN;

  protected NODE_ENV        = env.NODE_ENV;

  protected allowedSave:Array<string>  = ['tsap3_id', 'wms_id'];

}

export default BaseService;