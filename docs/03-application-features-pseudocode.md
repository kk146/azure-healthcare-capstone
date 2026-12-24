# Deliverable 3: Application Features & Pseudo-Code

## 1. Core Application Features
The working starter implementation is located in [app/backend](../app/backend) and [app/frontend](../app/frontend).

1. **User Management & Identity Security:**
   - Self-registration for Patients and Doctors with strong password hashing (`scrypt`).
   - OAuth 2.0 / OpenID Connect JWT authentication with role claims (`patient`, `doctor`, `admin`).
   - Conditional Access **MFA enforcement** for Doctor and Administrator logins.
2. **Appointment Scheduling:**
   - Patients browse doctors (cached via Azure Cache for Redis) and book time-slotted appointments.
   - Doctors view their assigned schedule and update appointment statuses (`Scheduled`, `Completed`, `Cancelled`).
   - Automatic cache invalidation upon booking or status change.
3. **Electronic Health Records (EHR) Management:**
   - Role-based access: Patients read only their own records; Doctors create and view clinical encounters.
   - Sensitive PHI (diagnosis, vitals, allergies, clinical notes) is encrypted using **AES-256-GCM** via Azure Key Vault before persisting to Azure SQL (which also enforces TDE).
   - Every EHR read/write emits an immutable **HIPAA audit event**.
4. **Digital Prescription Management:**
   - Doctors issue digital prescriptions linked to a patient encounter.
   - Each prescription is cryptographically signed using a **SHA-256 / Key Vault RSA signature** for tamper-proof verification by patients and pharmacies.
5. **Admin Compliance & Telemetry Dashboard:**
   - Administrators monitor real-time HIPAA/GDPR audit logs, Redis cache hit ratios, and Azure service health.

---

## 2. Pseudo-Code for Key Functionalities

### 2.1 User Authentication, MFA & RBAC Middleware
```text
FUNCTION AuthenticateAndAuthorize(request, allowedRoles):
    token = ExtractBearerToken(request.headers["Authorization"])
    IF token IS NULL:
        RETURN HTTP 401 "Missing authentication token"

    claims = VerifyJwtSignatureWithEntraIdJWKS(token)
    IF claims IS INVALID OR claims.exp < CurrentUnixTime():
        RETURN HTTP 401 "Invalid or expired token"

    // Enforce Conditional Access MFA for privileged clinical/admin roles
    IF claims.role IN ["doctor", "admin"] AND ("mfa" NOT IN claims.amr):
        LogAuditEvent(claims.sub, "MFA_VIOLATION", request.path, "DENIED")
        RETURN HTTP 403 "Multi-Factor Authentication required"

    IF claims.role NOT IN allowedRoles:
        LogAuditEvent(claims.sub, "RBAC_DENIED", request.path, "DENIED")
        RETURN HTTP 403 "Insufficient role permissions"

    RETURN ALLOW (claims)
END FUNCTION
```

### 2.2 Appointment Scheduling with Redis Cache-Aside
```text
FUNCTION GetAppointments(currentUser):
    cacheKey = "appointments:" + currentUser.role + ":" + currentUser.id
    cachedData = RedisCache.Get(cacheKey)

    IF cachedData IS NOT NULL:
        RETURN HTTP 200 (cachedData, cacheHit = TRUE)

    IF currentUser.role == "patient":
        rows = AzureSQL.Query("SELECT * FROM Appointments WHERE PatientId = @id", currentUser.id)
    ELSE IF currentUser.role == "doctor":
        rows = AzureSQL.Query("SELECT * FROM Appointments WHERE DoctorId = @id", currentUser.id)
    ELSE:
        rows = AzureSQL.Query("SELECT * FROM Appointments")

    RedisCache.Set(cacheKey, rows, TTL = 30 seconds)
    RETURN HTTP 200 (rows, cacheHit = FALSE)
END FUNCTION

FUNCTION BookAppointment(currentUser, doctorId, dateTime, reason):
    ASSERT currentUser.role IN ["patient", "admin"]
    VALIDATE DoctorExists(doctorId) AND dateTime > Now()

    appointment = AzureSQL.Insert("Appointments", {
        PatientId: currentUser.id, DoctorId: doctorId,
        ScheduledAt: dateTime, Reason: reason, Status: "Scheduled"
    })

    // Invalidate stale appointment caches
    RedisCache.DeleteByPrefix("appointments:")
    LogAuditEvent(currentUser.id, "APPOINTMENT_BOOKED", appointment.id, "SUCCESS")
    RETURN HTTP 201 (appointment)
END FUNCTION
```

### 2.3 Encrypted EHR Management (Azure Key Vault Envelope Encryption)
```text
FUNCTION CreateEhrRecord(doctorUser, patientId, phiData):
    ASSERT doctorUser.role == "doctor" AND doctorUser.mfaVerified == TRUE

    // Retrieve Data Encryption Key (DEK) wrapped by Azure Key Vault CMK
    encryptionKey = AzureKeyVault.GetKey("ehr-phi-aes256-cmk")
    iv = GenerateCryptographicRandomBytes(12)

    (ciphertext, authTag) = AES_256_GCM_Encrypt(
        key = encryptionKey,
        iv = iv,
        plaintext = SerializeJSON(phiData)
    )
    encryptedPayload = Base64(iv) + "." + Base64(authTag) + "." + Base64(ciphertext)

    recordId = AzureSQL.Insert("EhrRecords", {
        PatientId: patientId,
        DoctorId: doctorUser.id,
        EncryptedPhiPayload: encryptedPayload
    })

    LogAuditEvent(doctorUser.id, "EHR_CREATED", recordId, "SUCCESS")
    RETURN HTTP 201 (recordId)
END FUNCTION

FUNCTION ReadEhrRecords(currentUser, requestedPatientId):
    IF currentUser.role == "patient" AND requestedPatientId != currentUser.id:
        RETURN HTTP 403 "Patients can only access their own medical records"

    encryptedRows = AzureSQL.Query("SELECT * FROM EhrRecords WHERE PatientId = @pid", requestedPatientId)
    encryptionKey = AzureKeyVault.GetKey("ehr-phi-aes256-cmk")

    decryptedRecords = []
    FOR EACH row IN encryptedRows:
        plainPhi = AES_256_GCM_Decrypt(encryptionKey, row.EncryptedPhiPayload)
        decryptedRecords.Append({ id: row.id, data: ParseJSON(plainPhi) })

    LogAuditEvent(currentUser.id, "EHR_READ", requestedPatientId, "SUCCESS")
    RETURN HTTP 200 (decryptedRecords)
END FUNCTION
```

### 2.4 Digitally Signed Prescription Issuance
```text
FUNCTION IssuePrescription(doctorUser, patientId, medication, dosage, duration):
    ASSERT doctorUser.role == "doctor" AND doctorUser.mfaVerified == TRUE

    rxId = GenerateUUID()
    canonicalPayload = rxId + "|" + doctorUser.id + "|" + patientId + "|" + medication + "|" + dosage

    // Sign with RSA-256 key stored in Azure Key Vault (non-exportable HSM-backed key)
    digitalSignature = AzureKeyVault.Sign("rx-signing-rsa-key", SHA256(canonicalPayload))

    AzureSQL.Insert("Prescriptions", {
        PrescriptionId: rxId, PatientId: patientId, DoctorId: doctorUser.id,
        Medication: medication, Dosage: dosage, Duration: duration,
        DigitalSignature: digitalSignature, Status: "Active"
    })

    LogAuditEvent(doctorUser.id, "PRESCRIPTION_ISSUED", rxId, "SUCCESS")
    RETURN HTTP 201 (rxId, digitalSignature)
END FUNCTION
```
