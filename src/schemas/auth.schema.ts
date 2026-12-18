import { z } from 'zod';

export const changeCompanySchema = z.object({
  companyId: z.enum(['pandurasa_id', 'triboga_id', 'tsap3_id','wms_id']),
});

export const loginSchema = changeCompanySchema.extend({
  username: z
    .string()
    .trim()
    .min(1, 'Username wajib diisi')
    .max(50, 'Username maksimal 50 karakter')
    .transform((value) => value.replace(/\s+/g, '')),

  password: z
    .string()
    .min(1, 'Password wajib diisi')
    .max(100, 'Password maksimal 100 karakter'),

  remember: z
    .boolean()
    .default(false),

  ipAddress: z
    .string()
    .trim()
    .max(45, 'IP address maksimal 45 karakter')
    .nullish()
    .transform((value) => value || null),

  userAgent: z
    .string()
    .trim()
    .max(500, 'User agent maksimal 500 karakter')
    .nullish()
    .transform((value) => value || null)
});

export type LoginPayload = z.infer<typeof loginSchema>;