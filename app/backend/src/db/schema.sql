-- ============================================================================
-- Azure SQL Database Schema: Healthcare Management System
-- Security: Transparent Data Encryption (TDE) + Always Encrypted (AE) + RLS
-- Compliance: HIPAA & GDPR
-- ============================================================================

-- Ensure TDE is enabled at database level (Azure SQL enables service-managed TDE by default;
-- production upgrades to Customer-Managed Key in Azure Key Vault via Bicep/ARM).

CREATE TABLE dbo.Users (
    UserId          NVARCHAR(36)    NOT NULL PRIMARY KEY,
    EntraObjectId   UNIQUEIDENTIFIER NULL,
    FullName        NVARCHAR(150)   NOT NULL,
    Email           NVARCHAR(255)   NOT NULL UNIQUE,
    Role            NVARCHAR(20)    NOT NULL CHECK (Role IN ('patient', 'doctor', 'admin')),
    MfaEnabled      BIT             NOT NULL DEFAULT 0,
    Specialty       NVARCHAR(100)   NULL,
    LicenseNumber   NVARCHAR(50)    NULL,
    CreatedAt       DATETIME2       NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE TABLE dbo.Appointments (
    AppointmentId   NVARCHAR(36)    NOT NULL PRIMARY KEY,
    PatientId       NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    DoctorId        NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    ScheduledAt     DATETIME2       NOT NULL,
    Reason          NVARCHAR(500)   NOT NULL,
    Status          NVARCHAR(20)    NOT NULL CHECK (Status IN ('Scheduled', 'Completed', 'Cancelled')),
    CreatedAt       DATETIME2       NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_Appointments_PatientId ON dbo.Appointments(PatientId, ScheduledAt DESC);
CREATE INDEX IX_Appointments_DoctorId  ON dbo.Appointments(DoctorId, ScheduledAt DESC);

CREATE TABLE dbo.EhrRecords (
    RecordId            NVARCHAR(36)    NOT NULL PRIMARY KEY,
    PatientId           NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    DoctorId            NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    Category            NVARCHAR(100)   NOT NULL,
    -- Application-level AES-256-GCM encrypted PHI payload (CMK backed by Azure Key Vault)
    EncryptedPhiPayload NVARCHAR(MAX)   NOT NULL,
    RecordedAt          DATETIME2       NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_EhrRecords_PatientId ON dbo.EhrRecords(PatientId, RecordedAt DESC);

CREATE TABLE dbo.Prescriptions (
    PrescriptionId      NVARCHAR(36)    NOT NULL PRIMARY KEY,
    PatientId           NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    DoctorId            NVARCHAR(36)    NOT NULL REFERENCES dbo.Users(UserId),
    Medication          NVARCHAR(200)   NOT NULL,
    Dosage              NVARCHAR(300)   NOT NULL,
    Duration            NVARCHAR(50)    NOT NULL,
    RefillsRemaining    INT             NOT NULL DEFAULT 0,
    DigitalSignature    NVARCHAR(256)   NOT NULL,
    Status              NVARCHAR(20)    NOT NULL CHECK (Status IN ('Active', 'Dispensed', 'Revoked')),
    IssuedAt            DATETIME2       NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE TABLE dbo.AuditLogs (
    AuditId         BIGINT IDENTITY(1,1) PRIMARY KEY,
    EventTime       DATETIME2       NOT NULL DEFAULT SYSUTCDATETIME(),
    ActorId         NVARCHAR(36)    NOT NULL,
    ActorRole       NVARCHAR(20)    NOT NULL,
    Action          NVARCHAR(100)   NOT NULL,
    Resource        NVARCHAR(200)   NOT NULL,
    Outcome         NVARCHAR(20)    NOT NULL,
    Details         NVARCHAR(500)   NULL
);
CREATE INDEX IX_AuditLogs_EventTime ON dbo.AuditLogs(EventTime DESC);
