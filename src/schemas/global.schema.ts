import type { AuthenticatedUser } from '../types/auth.js';
import { z } from 'zod';
import { allowedCompanCode, allowedCompanyId, allowedOrderTypeDoc } from '../types/base.js';

const orderTypeByLowercase = new Map(allowedOrderTypeDoc.map(value => [value.toLowerCase(), value]));
const orderTypeSchema = z.string().trim().min(1, 'orderType is required').toLowerCase()
  .transform(value => orderTypeByLowercase.get(value) ?? value)
  .pipe(z.enum(allowedOrderTypeDoc));
 
const DIGITS = '\\d{9}';            
export const DOC_NUM_RE   = new RegExp(`^${DIGITS}(?:-${DIGITS}|(?:,${DIGITS})+)?$`);
const RANGE_RE     = new RegExp(`^(${DIGITS})-(${DIGITS})$`);
const MULTI_RE     = new RegExp(`^${DIGITS}(?:,${DIGITS})+$`);

const hasSafePaginationOffset = ({ page = 1, limit = 10 }) =>
  Number.isSafeInteger((page - 1) * limit);
const paginationOffsetError = {
  path: ['page'],
  message: 'Pagination offset is too large',
};
 
export const loadDocSchemePayload = z.object({
  search: z.string().trim().optional(),
  page: z.int().positive().optional(),
  limit: z.int().positive().optional(),
  sortBy: z.enum([
    'status', 'companyId', 'compCode', 'docNum', 'trkType', 'docDate',
    'docDelDate', 'vendor', 'vendorName', 'noReff', 'uploadAt', 'created_at'
  ]).default('uploadAt'),
  sortOrder: z.string().trim().toLowerCase().pipe(z.enum(['asc', 'desc'])).default('desc'),
}).refine(hasSafePaginationOffset, paginationOffsetError);

type DocumentContext = Pick<AuthenticatedUser, 'companyId' | 'dbName'>;

export type LoadDocPayload = z.infer<typeof loadDocSchemePayload>;

export const loadDoSchemePayload = loadDocSchemePayload.safeExtend({
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
});

export type LoadDoPayload = z.infer<typeof loadDoSchemePayload> & DocumentContext;

export const loadPoSchemePayload = z.object({
  ...loadDoSchemePayload.shape,
  docNum: z.string().trim().nullish(),
  noReff: z.string().trim().nullish(),
  docDate: z.iso.date().nullish(),
  delDate: z.iso.date().nullish(),
  vendor: z.array(z.string().trim().min(1)).nullish(),
  search: loadDoSchemePayload.shape.search.nullable(),
  dateFrom: loadDoSchemePayload.shape.dateFrom.nullable(),
  dateTo: loadDoSchemePayload.shape.dateTo.nullable(),
  sortBy: z.enum([...loadDocSchemePayload.shape.sortBy.unwrap().options, 'delDate']).default('created_at'),
}).refine(hasSafePaginationOffset, paginationOffsetError);

export type LoadPoPayload = z.infer<typeof loadPoSchemePayload> & DocumentContext;

export const loadStoSchemePayload = z.object({
  ...loadDoSchemePayload.shape,
  sortBy: z.enum([
    'status', 'companyId', 'compCode', 'docNum', 'docDate', 'docDelDate',
    'compCodeFrom', 'compCodeSupp', 'compDescFrom', 'compCodeTo', 'compCodeRcv',
    'compDescTo', 'remarks', 'series', 'need_dn_gr', 'uploadAt', 'created_at', 'statusDn', 'statusGr',
  ]).default('uploadAt'),
}).refine(hasSafePaginationOffset, paginationOffsetError);

export type LoadStoPayload = z.infer<typeof loadStoSchemePayload> & DocumentContext;

export const loadAsnSchemePayload = z.object({
  ...loadDoSchemePayload.shape,
  sortBy: z.enum([
    'docNum', 'trkType', 'docDate', 'delDate', 'docDelDate',
    'vendor', 'vendorName', 'noReff', 'comments', 'series', 'seriesName', 'uploadAt',
  ]).default('uploadAt'),
}).refine(hasSafePaginationOffset, paginationOffsetError);

export type LoadAsnPayload = z.infer<typeof loadAsnSchemePayload> & DocumentContext;


export const loadCombinechemePayload = z.object({
  ...loadDoSchemePayload.shape,
  sortBy: z.enum([
    'docNum', 'trkType', 'trkDesc' ,'docDate', 'delDate', 'remarks', 'series', 'uploadAt',
  ]).default('uploadAt'),
}).refine(hasSafePaginationOffset, paginationOffsetError);

export type LoadCombinePayload = z.infer<typeof loadCombinechemePayload> & DocumentContext;

export const searchDocSchemePayload = z.object({
  docNum: z
    .string()
    .trim()
    .min(9, 'docNum must be at least 9 characters long')
    .regex(
      DOC_NUM_RE,
      'docNum must be 1–9 digits, a "A-B" range, or comma-separated 1–9 digit numbers'
    )
    .refine(
      (v) => {
        const m = v.match(RANGE_RE);
        return !m || Number(m[1]) <= Number(m[2]);
      },
      { message: 'range start must be ≤ range end' }
    )
    .refine(
      (v) => {
        if (!MULTI_RE.test(v)) return true;
        const parts = v.split(',');
        return new Set(parts).size === parts.length;
      },
      { message: 'duplicate docNum entries are not allowed' }
    ), 
  orderType: orderTypeSchema,
});

export const uploadDocSchemePayload = z.object({
  docNum: z
  .string()
  .trim()
  .min(9, 'docNum must be at least 9 characters long')
  .max(9, `docNum must be 1–9 digits, a "A-B" range, or comma-separated 1–9 digit numbers`), 
  orderType: orderTypeSchema,
});

export const reuploadDocSchemePayload = z.object({ 
  companyId: z.enum(allowedCompanyId),
  compCode: z.enum(allowedCompanCode),
  trkType: z.enum(allowedOrderTypeDoc), 
  series: z.string().min(5, 'SERIES is Required').transform(val => val.replace(/\s/g, '').toUpperCase()),
}).merge(uploadDocSchemePayload);
 
 
export const combineDetailSchema = z.object({
  docNum: z.string().trim().regex(/^\d{9}$/), 
  orderType: z.string().trim().toUpperCase().pipe(z.enum(['PROD', 'RPLC'])),
});
export type CombineDetailPayload = z.infer<typeof combineDetailSchema>;

export const detailDocSchemePayload = z.object({
  docNum: z
  .string()
  .trim()
  .min(9, 'docNum must be at least 9 characters long')
  .max(9, `docNum must be 1–9 digits, a "A-B" range, or comma-separated 1–9 digit numbers`),
  orderType: orderTypeSchema,
  series: z.string().optional()
});



export const reuploadDocSchemePayloads = z
  .array(reuploadDocSchemePayload)
  .min(1, "Minimum 1 row data")