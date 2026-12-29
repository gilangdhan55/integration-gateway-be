import type { Knex } from 'knex'; 
import { AppError } from '../utils/AppError.js';
import { docCodeTypes, trkTypeDocType } from '../types/base.js';
// import { getToday } from './date-helper.js'; 
   
export const lockTransaction = async (trx: Knex.Transaction, lockKey: string) => {
  const result = await trx.raw(`
    SET LOCK_TIMEOUT 10000;
    DECLARE @lockResult INT;

    EXEC @lockResult = sp_getapplock
    @Resource = ?,
    @LockMode = 'Exclusive',
    @LockOwner = 'Transaction',
    @LockTimeout = 10000;

    SELECT @lockResult AS lockResult;
  `,
  [lockKey]
  );

  const rows = Array.isArray(result) ? result : result?.recordset ?? [];

  const lockResult = rows[0]?.lockResult;
  
  if (lockResult === undefined || lockResult < 0) {
    throw new AppError(
      `Gagal memperoleh application lock: ${lockKey}, result: ${lockResult}`
    );
  }
};

export const execDo = (
  trkType: trkTypeDocType, 
  documentCode: docCodeTypes
) : string | undefined => {
  const filterTrkType = trkType.toLowerCase();

  if(filterTrkType === 'item' && documentCode == 'do') return 'sp_do_item';
  if(filterTrkType ==='it' && documentCode == 'do') return 'sp_do_it';
  if(filterTrkType ==='rplc' && documentCode == 'do') return 'sp_do_rplc';
  if(filterTrkType === 'prod-s' && documentCode == 'do') return 'sp_do_prod_standart';
  if(filterTrkType === 'prod-d' && documentCode == 'do') return 'sp_do_prod_disassembly';

  if(filterTrkType === 'sto' && documentCode == 'sto') return 'sp_sto';
  
  if(filterTrkType === 'n-ty' && documentCode == 'asn') return 'sp_asn_retur';
  if(filterTrkType === 'prod-s' && documentCode == 'asn') return 'sp_asn_prod_standart';
  if(filterTrkType === 'prod-d' && documentCode == 'asn') return 'sp_asn_prod_disassembly';
  if(filterTrkType === 'rplc' && documentCode == 'asn') return 'sp_asn_rplc';

  else false;
}
 
