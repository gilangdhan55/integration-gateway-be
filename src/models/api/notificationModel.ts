import { db } from '../../config/db.js';
import type { AuthenticatedUser } from '../../types/auth.js';
import type { Knex } from 'knex';
import { env } from '../../config/env.js';

interface NotificationData {
  companyId: string;
  typedoc: string;
  docNum: string;
  fileName?: string;
  message: string;
  timestamp: string;
}

export async function saveNotification<T extends NotificationData>(
  trx: Knex.Transaction,
  event: string,
  data: T,
  status: number | null,
) {
  const [row] = await trx(env.TB_NOTIF).withSchema('dbo').insert({
    CompanyId: data.companyId,
    Event: event,
    TypeDoc: data.typedoc,
    DocNum: data.docNum,
    FileName: data.fileName ?? null,
    Status: status,
    Message: data.message,
    Payload: JSON.stringify(data),
  }).returning(['Id']);

  return { event, data: { ...data, notificationId: String(row.Id) } };
}

export type SavedNotification = Awaited<ReturnType<typeof saveNotification>>;

type Viewer = Pick<AuthenticatedUser, 'companyId' | 'userId'>;

function visibleNotifications({ companyId, userId }: Viewer) {
  return db(`dbo.${env.TB_NOTIF} as n`)
    .leftJoin(`dbo.${env.TB_NOTIF_READ} as r`, function () {
      this.on('r.NotificationId', 'n.Id').andOnVal('r.UserId', userId);
    })
    .where('n.CompanyId', companyId);
}

export async function listNotifications(viewer: Viewer, page: number, limit: number) {
  const query = visibleNotifications(viewer)
    .whereRaw('n.CreatedAt BETWEEN DATEADD(DAY, -30, SYSUTCDATETIME()) AND SYSUTCDATETIME()');
  const [[count], rows] = await Promise.all([
    query.clone().count({ total: '*' }),
    query.select(
      db.raw('CONVERT(varchar(20), n.Id) AS notificationId'),
      'n.CompanyId as companyId', 'n.Event as event', 'n.TypeDoc as typedoc',
      'n.DocNum as docNum', 'n.FileName as fileName', 'n.Status as status',
      'n.Message as message', 'n.Payload as payload',
      db.raw("CONVERT(varchar(23), n.CreatedAt, 126) + 'Z' AS createdAt"),
      db.raw("CONVERT(varchar(23), r.ReadAt, 126) + 'Z' AS readAt"),
    ).orderBy('n.CreatedAt', 'desc').orderBy('n.Id', 'desc')
      .offset((page - 1) * limit).limit(limit),
  ]);
  const totalRecord = Number(count.total);
  return {
    page, limit, totalRecord, totalPage: Math.ceil(totalRecord / limit),
    data: rows.map(row => ({
      ...row, isRead: row.readAt != null, payload: row.payload && JSON.parse(row.payload),
    })),
  };
}

export async function countUnread(viewer: Viewer) {
  const [row] = await visibleNotifications(viewer).whereNull('r.NotificationId').count({ total: '*' });
  return Number(row.total);
}

export async function markRead({ userId, companyId }: Viewer, id?: string) {
  // Lock matching keys until the INSERT finishes, including missing read receipts.
  const [result] = await db.raw(`
    INSERT INTO dbo.?? (NotificationId, UserId)
    SELECT n.Id, ? FROM dbo.?? AS n
    WHERE n.CompanyId = ?
      ${id ? 'AND n.Id = CAST(? AS bigint)' : ''}
      AND NOT EXISTS (
        SELECT 1 FROM dbo.?? AS r WITH (UPDLOCK, HOLDLOCK)
        WHERE r.NotificationId = n.Id AND r.UserId = ?
      );
    SELECT @@ROWCOUNT AS markedCount;
  `, [env.TB_NOTIF_READ, userId, env.TB_NOTIF, companyId,
      ...(id ? [id] : []), env.TB_NOTIF_READ, userId]);
  if (id && !result.markedCount) {
    const existing = await visibleNotifications({ userId, companyId })
      .where('n.Id', id).whereNotNull('r.NotificationId').first('n.Id');
    if (!existing) return null;
  }
  return Number(result.markedCount);
}
