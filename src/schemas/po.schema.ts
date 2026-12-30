import z from 'zod';

export const poDataSchema = z.object({ 
  SERIES: z.string().min(5, 'Series document is required'),
  COMP_CODE: z.string().length(4, 'COMP_CODE must be 4 characters'),
  PO_NO: z.number().lte(9999999999, 'PO_NO must be at most 9 character'),
  PO_TYPE: z.string().max(4, 'PO_TYPE must be at most 4 characters'),
  PO_DATE: z.string().regex(/^\d{8}$/, 'PO_DATE must be in YYYYMMDD format'),
  PO_DEL: z.string().max(8).regex(/^\d{8}$/, 'PO_DEL must be in YYYYMMDD format'),
  VENDOR: z.string().max(10, 'VENDOR must be at most 10 characters'),
  VNAME: z.string().max(35, 'VNAME must be at most 35 characters'),
  LINE_NO: z.number().int().lte(9999, 'LINE_NO must be at most 4 digits'),
  SKU: z.string().max(18, 'SKU must be at most 18 characters'),
  SKU_1: z.string().max(20, 'SKU_1 must be at most 20 characters'),
  DESC: z.string().max(100, 'DESC must be at most 100 characters'),  
  QTY: z.coerce.number().positive("Qty must be greater than 0"),
  FIELD10: z.string().max(13, 'FIELD10 must be at most 13 characters'),
  LOT: z.string().max(15, 'LOT must be at most 15 characters'),
  ExpDate: z.string().max(8, 'EXP DATE must be at most 8 characters'),
  QTY_KG: z.string().max(13, 'QTY KG must be at most 13 characters'),
  WERKS: z.string().max(4, 'WERKS must be at most 4 characters'),
  POREQ: z.string().max(15, 'POREQ must be at most 15 characters'), 
});

export const poDataSchemas = z
  .array(poDataSchema)
  .min(1, "Minimum 1 row data")
 