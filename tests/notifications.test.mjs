// Run with node --import tsx --test tests/notifications.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.ts';
import { db } from '../src/config/db.ts';
import auth from '../src/models/api/auth.ts';
import redis from '../src/config/redis.ts';
import routes from '../src/routes/index.ts';

test('notification history and read receipts are scoped to company and user', async t => {

  t.after(() => redis.disconnect());
  const conn = await db.client.acquireConnection();
  const release = db.client.releaseConnection.bind(db.client);
  t.after(async () => { await release(conn); await db.destroy(); });
  t.mock.method(db.client, 'acquireConnection', async () => conn);
  t.mock.method(db.client, 'releaseConnection', async () => {});
  env.TB_NOTIF = '#Notifications';
  env.TB_NOTIF_READ = '#Receipts';
  await new Promise((resolve, reject) => conn.execSqlBatch(db.client._makeRequest({ sql: `
    CREATE TABLE #Notifications (Id bigint PRIMARY KEY, CompanyId varchar(30), Event varchar(100),
      TypeDoc varchar(30), DocNum nvarchar(100), FileName nvarchar(255), Status int,
      Message nvarchar(max), Payload nvarchar(max), CreatedAt datetime2(3) DEFAULT SYSUTCDATETIME());
    CREATE TABLE #Receipts (NotificationId bigint, UserId int, ReadAt datetime2(3) DEFAULT SYSUTCDATETIME(),
      PRIMARY KEY(NotificationId, UserId));
    INSERT #Notifications (Id, CompanyId, Payload) VALUES
      (1,'wms_id',NULL),(2,'triboga_id',NULL),(9007199254740993,'wms_id','{"ok":true}');
  ` }, err => err ? reject(err) : resolve())));
  t.mock.method(auth, 'findActiveSession', async companyId => ({ companyId }));
  const server = express().use(routes).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  async function request(path, user = 1, companyId = 'wms_id', expected = 200) {
    const token = jwt.sign({ sub: user, username: 'test', companyId, sessionId: companyId, dbName: 'test' },
      env.JWT_ACCESS_SECRET, { issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, expiresIn: 60 });
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/notifications' + path, {
      method: path.includes('/read') ? 'PATCH' : 'GET',
      headers: user ? { Authorization: 'Bearer ' + token } : {},
    });
    const body = await res.json();
    assert.equal(res.status, expected, JSON.stringify(body));
    return body;
  }
  await request('', 0, undefined, 401);
  await request('?limit=101', 1, undefined, 422);
  await request('/0/read', 1, undefined, 422);
  const list = await request('?limit=1&userId=2&companyId=triboga_id');
  assert.equal(list.totalRecord, 2);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].notificationId, '9007199254740993');
  assert.equal(list.data[0].payload.ok, true);
  assert.equal(list.data[0].isRead, false);
  await request('/2/read', 1, undefined, 404);
  assert.equal((await request('/9007199254740993/read')).data.markedCount, 1);
  assert.equal((await request('/9007199254740993/read')).data.markedCount, 0);
  assert.equal((await request('')).data[0].isRead, true);
  assert.equal((await request('/unread-count')).data.unreadCount, 1);
  assert.equal((await request('/read-all')).data.markedCount, 1);
  assert.equal((await request('/read-all')).data.markedCount, 0);
  assert.equal((await request('/unread-count')).data.unreadCount, 0);
  assert.equal((await request('/unread-count', 2)).data.unreadCount, 2);
  assert.equal((await request('/unread-count', 1, 'triboga_id')).data.unreadCount, 1);
  await db.raw(`
    UPDATE #Notifications SET CreatedAt = DATEADD(DAY, -29, SYSUTCDATETIME()) WHERE Id = 1;
    INSERT #Notifications (Id, CompanyId, CreatedAt)
    VALUES (3, 'wms_id', DATEADD(DAY, -31, SYSUTCDATETIME()));
  `);
  const second = await request('?page=2&limit=1');
  assert.equal(second.totalRecord, 2);
  assert.equal(second.totalPage, 2);
  assert.deepEqual(second.data.map(item => item.notificationId), ['1']);
  assert.deepEqual((await request('?page=3&limit=1')).data, []);
});
