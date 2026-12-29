import z from 'zod'; 
import { isValidISODate, isValidSAPDate } from '../helper/date-helper.js';

export const doDataSchema = z.object({
  SERIES: z.string().min(5, 'SERIES is Required').transform(val => val.replace(/\s/g, '').toUpperCase()),
  COMP_CODE: z.string().length(4, 'COMP_CODE must be 4 characters'),
  DO_NO: z.number().lte(9999999999, 'DO_NO must be at most 9 character'),
  STO_NO: z.string().min(1, 'STO No is Required').max(80, 'STO No must be at most 80 characters').transform(val => val.replace(/\s/g, '')),
  ORDER_TYPE: z.enum(['ITEM','BUND','RPLC','LSTG','SMPL','PROD']), 
  DO_DATE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'DO_DATE must be in YYYY-MM-DD format'), 
  DEL_DATE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'DEL_DATE must be in YYYY-MM-DD format').refine((val) => isValidISODate(val), "DEL_DATE is invalid (format YYYYMMDD)"),
  SUP_SITE: z.string().min(1, 'SUP Site is Required').transform(val => val.replace(/\s/g, '')),
  SITE: z.string().min(1,'Site is Required').transform(val => val.replace(/\s/g, '')),
  LINE_NO: z.number().int().lte(9999, 'LINE_NO must be at most 4 digits'),
  SKU: z.string().max(18, 'SKU must be at most 18 characters').transform(val => val.replace(/\s/g, '').toUpperCase()),
  QTY: z.coerce.number().positive("Qty must be greater than 0"),
  LOT: z.union([ z.string().min(1, "Lot is Required"), z.number().transform(val => String(val)) ]).transform(val => val.toString().replace(/\s/g, '')),
  PRICE: z.union([ z.string().regex(/^\d+(\.\d+)?$/).transform(val => parseFloat(val)), z.number() ]).refine(val => val >= 0, { message: "Price must be >= 0" }),
  ADDRESS: z.string().max(50, "ADDRESS must be at most 50 characters").optional().default(""),
  ADDRESS2: z.string().max(50, "ADDRESS must be at most 50 characters").optional().default(""), 
  URGENT: z.string().default(""),
  ETA: z.string().default(""),
  GENCOMM: z.string().default(""),
  CUST_INST: z.string().default(""),
  OUTLETID: z.string().min(1, "OUTLETID is Required").max(50, "OUTLETID must be at most 50 characters").transform(val => val.toUpperCase()),
  PO_EXPIRY_DATE: z.string().min(8, "PO_EXPIRY_DATE is Required").refine((val) => isValidSAPDate(val), "PO_EXPIRY_DATE is invalid (format YYYYMMDD)"),
  MED_TYPE: z.number().default(0),
  MED_REASON: z.string().default(""),
  CONSIGNEE_DESC: z.string().default(""),  
  WhsCode: z.string().optional(),
  Type: z.string().optional(),
  BATCHNUM: z.string().optional(),
  status: z.number().optional(),
  CARRIER_NAME: z.preprocess(
    val => val ?? '',
    z.string()
  ), 
  SERVICE_TYPE: z.preprocess(
    val => val ?? '',
    z.string()
  ),
});


export const doDataSchemas = z
  .array(doDataSchema)
  .min(1, "Minimum 1 row data")

  
export const doUpdateStatusSchema = z.object({
  compCode: z.string().length(4, 'COMP_CODE must be 4 characters'),
  docNum: z
    .string()
    .min(9, 'Series document is required')
    .max(9, 'docnum must be at most 9 character')
    .transform(val => val.replace(/\s/g, '')), 
  trkType: z.enum(['ITEM', 'BUND', 'RPLC', 'LSTG', 'SMPL', 'PROD']), 
  series: z
    .string()
    .min(4, 'series must be at least 4 characters')
    .max(5, 'series must be at most 5 characters')
    .transform(val => val.replace(/\s/g, '')),    
  companyId: z.enum(['pandurasa_id', 'tsap3_id', 'wms_id', 'triboga_id']), 
  fileName: z.string()
  .min(1, 'fileName is required')
  .refine((val) => val.toLowerCase().endsWith('.txt'), {
    message: 'fileName must have .txt extension',
  })
  .transform((val) => val.replace(/\s/g, '')),
  isSuccess: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  uploadAt: z.string().min(1, 'upload time is required')
});


export const doUpdateStatusSchemas = z
  .array(doUpdateStatusSchema)
  .min(1, "Minimum 1 row data")