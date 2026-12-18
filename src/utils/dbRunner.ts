import { format } from 'sql-formatter';

/**
 * Log SQL query dengan format yang rapi.
 * @param label Judul atau keterangan log (opsional)
 * @param rawQuery Query knex.toString() atau string SQL biasa
 */
export function logQuery(rawQuery: string, label: string = 'Query SQL') {
 
  const formatted = format(rawQuery, { language: 'tsql' });
  console.log(`\n🔍 ${label}\n${formatted}\n`);
}
 

export default logQuery;