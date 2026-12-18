import z from 'zod';
import { cleanEnter } from '../helper/app-helper.js';

export const asnDataSchema = z.object({   
    SERIES: z.string().min(5, 'SERIES is Required').transform(val => val.replace(/\s/g, '').toUpperCase()),
    ASN_DOC_NO: z.number().lte(9999999999, 'DO_NO must be at most 9 character'),
    COMP_CODE: z.string().length(4, 'COMP_CODE must be 4 characters'),
    ASN_TYPE: z.enum(['N-TY','PROD','RPLC']),
    ASN_DATE: z.string()
    .regex(/^\d{8}$/, { message: "ASN_DATE must be 8 digits (YYYYMMDD)" })
    .refine(
        (val) => {
        const y = Number(val.slice(0, 4));
        const m = Number(val.slice(4, 6));
        const d = Number(val.slice(6, 8));
        if (m < 1 || m > 12 || d < 1 || d > 31) return false;
        const dt = new Date(Date.UTC(y, m - 1, d));
        return (
            dt.getUTCFullYear() === y &&
            dt.getUTCMonth() === m - 1 &&
            dt.getUTCDate() === d
        );
        },
        { message: "DEL_DATE is not a valid date" }
    ),
    ETA: z.string()
    .regex(/^\d{8}$/, { message: "ETA must be 8 digits (YYYYMMDD)" })
    .refine(
        (val) => {
        const y = Number(val.slice(0, 4));
        const m = Number(val.slice(4, 6));
        const d = Number(val.slice(6, 8));
        if (m < 1 || m > 12 || d < 1 || d > 31) return false;
        const dt = new Date(Date.UTC(y, m - 1, d));
        return (
            dt.getUTCFullYear() === y &&
            dt.getUTCMonth() === m - 1 &&
            dt.getUTCDate() === d
        );
        },
        { message: "DEL_DATE is not a valid date" }
    ),
    SITE: z.string().min(1,'Site is Required').max(10, "SITE maksimal 10 karakter").transform(val => val.replace(/\s/g, '')),
    SUP_SITE: z.string().max(100, { message: "SUP_SITE maksimal 100 karakter" }).optional(),
    LINE_NO: z.number().int().lte(9999, 'LINE_NO must be at most 4 digits'),
    SKU: z.string().max(18, 'SKU must be at most 18 characters').transform(val => val.replace(/\s/g, '').toUpperCase()),
    DESC: z.string().max(40, "DESC must be at most 40 characters").transform((val) => val.trim()),
    QTY: z.coerce.number().positive("Qty must be greater than 0"),
    UOM: z.enum(['PC','GR','CAR']),
    LOT: z.union([ z.string().min(1, "Lot is Required"), z.number().transform(val => String(val)) ]).transform(val => val.toString().replace(/\s/g, '')),
    GENCOMM: z.preprocess(
        v => (typeof v === "string" ? cleanEnter(v) : v),
        z.string().max(50, "GENCOMM must be at most 50 characters")
    ).optional(),
    CONSIGNEE_DESC: z.string().optional(),
    Reff_now: z.preprocess((val) => val?.toString().trim(), 
        z.string().max(30, { message: "Reff_no must be at most 30 characters" })
    )
}); 


export const asnDataSchemas = z
  .array(asnDataSchema)
  .min(1, "Minimum 1 row data")