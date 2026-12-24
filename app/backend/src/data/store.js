const { encryptPHI, decryptPHI, hashPassword } = require('../utils/encryption');

/**
 * In-Memory Cache (Simulates Azure Cache for Redis with TTL)
 * Production uses `redis` client connected via Private Endpoint over TLS 1.2+.
 */
class CacheLayer {
  constructor() {
    this.store = new Map();
    this.stats = { hits: 0, misses: 0 };
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.stats.misses++;
      return null;
    }
    this.stats.hits++;
    return entry.value;
  }

  set(key, value, ttlSeconds = 60) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  invalidatePrefix(prefix) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }
}

const cache = new CacheLayer();

// Seeded Users (Passwords hashed with scrypt; Doctors & Admins require MFA code '123456' in demo)
const users = [
  {
    id: 'pat-101',
    name: 'Aarav Sharma',
    email: 'patient@healthcloud.demo',
    role: 'patient',
    passwordHash: hashPassword('Patient@123'),
    mfaEnabled: false,
    department: null,
    createdAt: '2026-01-15T09:00:00Z',
  },
  {
    id: 'doc-201',
    name: 'Dr. Elena Rostova',
    email: 'doctor@healthcloud.demo',
    role: 'doctor',
    passwordHash: hashPassword('Doctor@123'),
    mfaEnabled: true,
    specialty: 'Cardiology',
    licenseNo: 'MD-994821',
    createdAt: '2026-01-10T08:30:00Z',
  },
  {
    id: 'adm-301',
    name: 'Marcus Vance',
    email: 'admin@healthcloud.demo',
    role: 'admin',
    passwordHash: hashPassword('Admin@123'),
    mfaEnabled: true,
    department: 'Cloud Security & Compliance',
    createdAt: '2026-01-01T08:00:00Z',
  },
];

// Seeded Appointments
const appointments = [
  {
    id: 'apt-1001',
    patientId: 'pat-101',
    patientName: 'Aarav Sharma',
    doctorId: 'doc-201',
    doctorName: 'Dr. Elena Rostova',
    specialty: 'Cardiology',
    dateTime: '2026-12-18T10:30:00Z',
    reason: 'Annual ECG and blood pressure review',
    status: 'Scheduled',
    createdAt: '2026-12-10T11:20:00Z',
  },
  {
    id: 'apt-1002',
    patientId: 'pat-101',
    patientName: 'Aarav Sharma',
    doctorId: 'doc-201',
    doctorName: 'Dr. Elena Rostova',
    specialty: 'Cardiology',
    dateTime: '2026-11-05T14:00:00Z',
    reason: 'Follow-up lipid panel consultation',
    status: 'Completed',
    createdAt: '2026-10-25T09:15:00Z',
  },
];

// Seeded EHR Records (Sensitive PHI fields encrypted at rest with AES-256-GCM)
const ehrRecords = [
  {
    id: 'ehr-5001',
    patientId: 'pat-101',
    doctorId: 'doc-201',
    recordedAt: '2026-11-05T14:35:00Z',
    category: 'Cardiology Consultation',
    encryptedPayload: encryptPHI({
      diagnosis: 'Mild Essential Hypertension (ICD-10: I10)',
      vitals: { bp: '134/86 mmHg', hr: '72 bpm', spo2: '99%', temp: '98.4 F' },
      allergies: ['Penicillin'],
      clinicalNotes: 'Patient responding well to lifestyle adjustments and low-dose ACE inhibitor. Recommend follow-up in 6 weeks.',
    }),
  },
];

// Seeded Digital Prescriptions
const prescriptions = [
  {
    id: 'rx-9001',
    patientId: 'pat-101',
    patientName: 'Aarav Sharma',
    doctorId: 'doc-201',
    doctorName: 'Dr. Elena Rostova',
    medication: 'Lisinopril 10mg',
    dosage: '1 tablet once daily in the morning',
    duration: '90 days',
    refillsRemaining: 2,
    issuedAt: '2026-11-05T14:40:00Z',
    status: 'Active',
    digitalSignature: 'SHA256-KEYVAULT-SIGNED-DOC201-9001',
  },
];

// HIPAA Audit Trail Log (Streamed to Azure Monitor / Log Analytics in production)
const auditLogs = [
  {
    id: 'aud-1',
    timestamp: '2026-12-14T02:00:00Z',
    actorId: 'adm-301',
    actorRole: 'admin',
    action: 'SYSTEM_INIT',
    resource: 'azure-sql-tde',
    outcome: 'SUCCESS',
    details: 'TDE enabled, Geo-replication active (East US -> West US 2), Key Vault CMK verified.',
  },
];

function logAudit(actor, action, resource, outcome = 'SUCCESS', details = '') {
  auditLogs.unshift({
    id: `aud-${auditLogs.length + 1}`,
    timestamp: new Date().toISOString(),
    actorId: actor ? actor.sub || actor.id : 'anonymous',
    actorRole: actor ? actor.role : 'guest',
    action,
    resource,
    outcome,
    details,
  });
  if (auditLogs.length > 200) auditLogs.pop();
}

function getDecryptedEhr(record) {
  return {
    id: record.id,
    patientId: record.patientId,
    doctorId: record.doctorId,
    recordedAt: record.recordedAt,
    category: record.category,
    encryptedPreview: `${record.encryptedPayload.slice(0, 28)}...`,
    data: decryptPHI(record.encryptedPayload),
  };
}

module.exports = {
  cache,
  users,
  appointments,
  ehrRecords,
  prescriptions,
  auditLogs,
  logAudit,
  getDecryptedEhr,
};
