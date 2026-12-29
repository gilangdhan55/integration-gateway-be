export interface IItemSap { 
  Customer_PLU_code: string;
  Long_Description: string;
  ORDER_UNIT: string;
  'C/F': string;
  stock_unit: string;
  Pack_Size: string;
  Ruang: string;
  Category?: string;
  Storage_Live?: string;
  BARCODE_ID: string;
  Length: string;
  Width: string;
  Height: string;
  Weight: string;
  Status: string;
  Customer: string;
  Movement_Type: string;
  Currency: string;
  Tracking: string;
  Critical_Days: string;
  Location: string;
  Volume_Unit: string;
  Weight_UOM: string;
  Storage_Temp_From: string;
  Storage_Temp_To: string;
  Shelf_Life: string;
  Critical_Days1: string;
  Volume_UOM: string;
  name_file: string;
  name_file_old: string[];
  is_update: number;
}

export interface ISkuCreated {
  isExists: 0 | 1;
  sku: string;
}