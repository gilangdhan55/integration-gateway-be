import z from 'zod';

export const stoDataSchema = z.object({  
    SERIES: z.string().min(5, 'Series document is required'),
    COMP_CODE: z.string().length(4, 'COMP_CODE must be 4 characters'),
    KEYSTO: z.union([z.string(), z.number()]).optional(),
    STO_NO: z.number().lte(9999999999, 'PO_NO must be at most 9 character'), 
    STO_TYPE:  z.enum(['NORMAL', 'N-TY']), 
    STO_DATE: z.string()
    .regex(/^\d{8}$/, { message: "STO_DATE must be 8 digits (YYYYMMDD)" })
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
        { message: "STO_DATE is not a valid date" }
    ),
    DEL_DATE: z.string()
    .regex(/^\d{8}$/, { message: "DEL_DATE must be 8 digits (YYYYMMDD)" })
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
    COMP_CODE_SUPP: z.string().min(4, "COMP_CODE_SUPP must be at least 4 characters").transform((val) => val.replace(/\s/g, '')),
    COMP_CODE_SUPP_DESC: z.string().max(100, "COMP_CODE_SUPP_DESC must be at most 50 characters").refine((val) => val.trim()),
    COMP_CODE_RCV:  z.string().min(4, "COMP_CODE_RCV must be at least 4 characters").transform((val) => val.replace(/\s/g, '')),
    COMP_CODE_RCV_DESC: z.string().max(100, "COMP_CODE_RCV_DESC must be at most 50 characters").transform((val) => val.replace(/\s/g, '')),
    LINE_NO: z.number().int().lte(9999, 'LINE_NO must be at most 4 digits'),
    SKU: z.string().max(18, 'SKU must be at most 18 characters').transform(val => val.replace(/\s/g, '').toUpperCase()),
    SKU_DESC: z.string().max(200, "SKU_DESC must be at most 200 characters"),
    QTY: z.coerce.number().positive("Qty must be greater than 0"),
    UOM: z.string().max(3, "UOM must be at most 3 characters"),
    SKU_QUALITY: z.string().max(1, "SKU_QUALITY must be at most 1 character"),
    LOT: z.string().max(15, "LOT must be at most 15 characters"),
    GENCOMM: z.string().transform((val) => val.substring(0, 50)),
    WhsCode: z.string().max(15, "WhsCode must be at most 15 characters"),
    FromWhsCod: z.string().max(15, "FromWhsCod must be at most 15 characters"),
    BATCHNUM: z.string().min(1, "BATCHNUM required").max(50, "BATCHNUM must be at most 15 characters"),
});
 
export const stoDataSchemas = z
  .array(stoDataSchema)
  .min(1, "Minimum 1 row data")