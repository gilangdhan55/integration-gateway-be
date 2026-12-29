
export interface IOutletSap {
  Company_Code: string;
  Carrier_Code: string;
  Subgroup: string; 
  Ship_Point_ID: string;
  Ship_Point_Description: string; 
  ADDRESS: string;
  ADDRESS2?: string;
  ADDRESS3?: string; 
  Postal_Code: string;
  Phone_Number?: string;
  fax?: string;
  Contact_Person?: string; 
  Method_pick: string;
  Min_Exp_day: number;
  Type_tax?: string; 
  long: string;
  Lat: string;
  Dist?: string; 
  Outlet_ID: string;
  linenum: number; 
  is_update?: number;
}

export interface IOutletLocal {
  outletId: string;
  site: string;
}