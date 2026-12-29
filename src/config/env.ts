import dotenv from 'dotenv';
import print from '../helper/console.js';

const NODE_ENV = process.env.NODE_ENV ?? 'development';
const envFile = NODE_ENV === 'production' ? '.env' : '.env.development';

dotenv.config({
  path: envFile,
  override: true,
  quiet: true
});

if (!process.env.APP_NAME) {
  print.error(`[Config] APP_NAME is not defined in ${envFile}`);
  process.exit(1);
}

console.log(print.info(`[Config] Loaded environment variables from ${envFile}`));

export const env = {
  APP_NAME: process.env.APP_NAME ?? 'Integration Gateway BE',
  NODE_ENV, 
  PATH_FILE_ROOT: process.env.PATH_FILE_ROOT ?? '../',
  PORT: Number(process.env.PORT ?? 3212), 
  DB_SERVER: process.env.DB_SERVER ?? '',
  DB_PORT: Number(process.env.DB_PORT ?? 1433),
  DB_DATABASE: process.env.DB_DATABASE ?? '',
  DB_USER: process.env.DB_USER ?? '',
  DB_PASSWORD: process.env.DB_PASSWORD ?? '',
  DB_ENCRYPT: process.env.DB_ENCRYPT ?? 'false',
  DB_SAP: process.env.DB_SAP ?? '',
  TB_ASN: process.env.TB_ASN ?? 'r_asn_coldspace',
  TB_STO: process.env.TB_STO ?? 'r_sto_coldspace',
  TB_PO: process.env.TB_PO ?? 'r_po_coldspace_dev',
  TB_NOTIF: process.env.TB_NOTIF || (NODE_ENV === 'production' ? 'Tx_Notification' : 'Tx_Notification_dev'),
  TB_NOTIF_READ: process.env.TB_NOTIF_READ || (NODE_ENV === 'production' ? 'Tx_NotificationRead' : 'Tx_NotificationRead_dev'),
  TB_DO: process.env.TB_DO ?? 'r_do_coldspace_dev',
  TB_GR: process.env.TB_GR ?? 'r_grpo_coldspace',
  TB_DN: process.env.TB_DN ?? 'r_dn_coldspace',
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? '',
  JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN ?? '30m',
  JWT_ISSUER: process.env.JWT_ISSUER,
  JWT_AUDIENCE: process.env.JWT_AUDIENCE, 
  FTP_HOST: process.env.FTP_HOST ?? '',
  FTP_PORT: Number(process.env.FTP_PORT ?? 0),
  FTP_USER: process.env.FTP_USER ?? '',
  FTP_PASS: process.env.FTP_PASS ?? '',
  FTP_INBOX_PRODUCT: process.env.FTP_INBOX_PRODUCT ?? '',
  FTP_INBOX_OUTLET: process.env.FTP_INBOX_OUTLET ?? '',
  FTP_INBOX_PO: process.env.FTP_INBOX_PO ?? '',
  FTP_INBOX_DO: process.env.FTP_INBOX_DO ?? '',
  FTP_INBOX_STO: process.env.FTP_INBOX_STO ?? '',
  FTP_INBOX_ASN: process.env.FTP_INBOX_ASN ?? '',
  LOCAL_INBOX_PRODUCT: process.env.LOCAL_INBOX_PRODUCT ?? '',
  LOCAL_INBOX_PO: process.env.LOCAL_INBOX_PO ?? '',
  LOCAL_INBOX_DO: process.env.LOCAL_INBOX_DO ?? '',
  LOCAL_INBOX_STO: process.env.LOCAL_INBOX_STO ?? '',
  LOCAL_INBOX_ASN: process.env.LOCAL_INBOX_ASN ?? '',
  LOCAL_INBOX_OUTLET: process.env.LOCAL_INBOX_OUTLET ?? '',
};