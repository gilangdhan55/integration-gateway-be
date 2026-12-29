import z from 'zod';

export const ftpCheckSchemaPayload = z.object({ 
  compCode: z.string().length(4, 'COMP_CODE must be 4 characters'),
  docNum: z
    .string()
    .min(9, 'Series document is required')
    .max(9, 'docnum must be at most 9 character')
    .transform(val => val.replace(/\s/g, '')), 
  trkType: z.enum(['ITEM', 'BUND', 'RPLC', 'LSTG', 'SMPL', 'PROD', 'N-TY', 'N-STO']), 
  series: z
    .string()
    .min(4, 'series must be at least 4 characters')
    .max(5, 'series must be at most 5 characters')
    .transform(val => val.replace(/\s/g, '')),   
  basePath: z.string().min(1, 'basePath is required').transform(val => val.replace(/\s/g, '')),
  historyPath: z.string().min(1, 'historyPath is required').transform(val => val.replace(/\s/g, '')),
  errorPath: z.string().min(1, 'errorPath is required').transform(val => val.replace(/\s/g, '')),
  companyId: z.enum(['pandurasa_id', 'tsap3_id', 'wms_id', 'triboga_id']), 
  fileName: z.string()
  .min(1, 'fileName is required')
  .refine((val) => val.toLowerCase().endsWith('.txt'), {
    message: 'fileName must have .txt extension',
  })
  .transform((val) => val.replace(/\s/g, '')),
  uploadAt: z.string().min(1, 'upload time is required')
});


export const ftpCheckSchemasPayload = z
  .array(ftpCheckSchemaPayload)
  .min(1, "Minimum 1 row data")