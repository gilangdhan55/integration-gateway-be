IF COL_LENGTH('dbo.Tx_UserSession', 'CompanyId') IS NULL
BEGIN
    ALTER TABLE dbo.Tx_UserSession ADD CompanyId VARCHAR(12) NULL
        CONSTRAINT CK_Tx_UserSession_CompanyId
        CHECK (CompanyId IN ('pandurasa_id', 'triboga_id'));
END;
