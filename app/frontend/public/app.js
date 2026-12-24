const state = {
  token: null,
  user: null,
};

const DEMO_ACCOUNTS = {
  patient: { email: 'patient@healthcloud.demo', password: 'Patient@123', mfa: '' },
  doctor: { email: 'doctor@healthcloud.demo', password: 'Doctor@123', mfa: '123456' },
  admin: { email: 'admin@healthcloud.demo', password: 'Admin@123', mfa: '123456' },
};

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Demo credential quick-fill
document.querySelectorAll('[data-demo]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const creds = DEMO_ACCOUNTS[btn.dataset.demo];
    document.getElementById('loginEmail').value = creds.email;
    document.getElementById('loginPassword').value = creds.password;
    const mfaField = document.getElementById('mfaField');
    if (creds.mfa) {
      mfaField.classList.remove('hidden');
      document.getElementById('loginMfa').value = creds.mfa;
    } else {
      mfaField.classList.add('hidden');
      document.getElementById('loginMfa').value = '';
    }
  });
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('loginEmail').value,
        password: document.getElementById('loginPassword').value,
        mfaCode: document.getElementById('loginMfa').value,
      }),
    });
    state.token = data.token;
    state.user = data.user;
    enterDashboard();
  } catch (err) {
    if (err.message.includes('MFA')) {
      document.getElementById('mfaField').classList.remove('hidden');
    }
    errEl.textContent = err.message;
  }
});

document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('regMessage');
  msg.textContent = '';
  try {
    const data = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('regName').value,
        email: document.getElementById('regEmail').value,
        password: document.getElementById('regPassword').value,
        role: document.getElementById('regRole').value,
      }),
    });
    msg.textContent = `Account created for ${data.user.name} (${data.user.role}). You may now sign in.`;
  } catch (err) {
    msg.textContent = err.message;
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  state.token = null;
  state.user = null;
  document.getElementById('dashboardSection').classList.add('hidden');
  document.getElementById('userBadge').classList.add('hidden');
  document.getElementById('authSection').classList.remove('hidden');
});

document.querySelectorAll('.tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    tabBtn.classList.add('active');
    document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.remove('hidden');
  });
});

async function enterDashboard() {
  document.getElementById('authSection').classList.add('hidden');
  document.getElementById('dashboardSection').classList.remove('hidden');
  document.getElementById('userBadge').classList.remove('hidden');
  document.getElementById('userRolePill').textContent = state.user.role;
  document.getElementById('userNameLabel').textContent = state.user.name;

  // Toggle role-restricted UI controls
  document.querySelectorAll('.doctor-only').forEach((el) =>
    el.classList.toggle('hidden', state.user.role !== 'doctor')
  );
  document.querySelectorAll('.admin-only').forEach((el) =>
    el.classList.toggle('hidden', state.user.role !== 'admin')
  );
  document.getElementById('bookAptCard').classList.toggle('hidden', state.user.role === 'doctor');

  await Promise.all([loadHealth(), loadDoctors(), loadAppointments(), loadEhr(), loadPrescriptions()]);
  if (state.user.role === 'admin') await loadAuditLogs();
}

async function loadHealth() {
  const health = await api('/api/health');
  const strip = document.getElementById('azureStatusStrip');
  strip.innerHTML = Object.values(health.azureServices)
    .map((s) => `<span class="status-chip">✓ ${s}</span>`)
    .join('');
}

async function loadDoctors() {
  const { doctors } = await api('/api/doctors');
  const sel = document.getElementById('aptDoctor');
  sel.innerHTML = doctors.map((d) => `<option value="${d.id}">${d.name} (${d.specialty || 'MD'})</option>`).join('');
}

async function loadAppointments() {
  const { appointments, cacheHit } = await api('/api/appointments');
  const el = document.getElementById('appointmentsList');
  el.innerHTML =
    `<div class="item-meta">Redis Cache: ${cacheHit ? 'HIT' : 'MISS'} • ${appointments.length} record(s)</div>` +
    appointments
      .map(
        (a) => `
      <div class="item">
        <strong>${a.reason}</strong> — <span>${a.status}</span>
        <div class="item-meta">Patient: ${a.patientName} | Doctor: ${a.doctorName} (${a.specialty}) | ${new Date(a.dateTime).toLocaleString()}</div>
      </div>`
      )
      .join('');
}

async function loadEhr() {
  const { records, encryptionStandard } = await api('/api/ehr');
  const el = document.getElementById('ehrList');
  el.innerHTML =
    `<div class="item-meta">Encryption: ${encryptionStandard}</div>` +
    records
      .map(
        (r) => `
      <div class="item">
        <strong>${r.category}: ${r.data.diagnosis}</strong>
        <div class="item-meta">Patient: ${r.patientId} | Recorded: ${new Date(r.recordedAt).toLocaleString()}</div>
        <p style="margin:6px 0 0;font-size:0.9rem;">${r.data.clinicalNotes || ''}</p>
        <div class="cipher-tag">Ciphertext at rest: ${r.encryptedPreview}</div>
      </div>`
      )
      .join('');
}

async function loadPrescriptions() {
  const { prescriptions } = await api('/api/prescriptions');
  const el = document.getElementById('rxList');
  el.innerHTML = prescriptions
    .map(
      (p) => `
      <div class="item">
        <strong>${p.medication}</strong> (${p.status})
        <div>${p.dosage} • Duration: ${p.duration} • Refills: ${p.refillsRemaining}</div>
        <div class="item-meta">Prescribed by ${p.doctorName} for ${p.patientName}</div>
        <div class="cipher-tag">Signature: ${p.digitalSignature}</div>
      </div>`
    )
    .join('');
}

async function loadAuditLogs() {
  const { logs, compliance } = await api('/api/audit-logs');
  const el = document.getElementById('auditList');
  el.innerHTML =
    `<div class="item-meta">HIPAA: ${compliance.hipaa} | GDPR: ${compliance.gdpr} | Defender Secure Score: ${compliance.defenderScore}</div>` +
    logs
      .slice(0, 25)
      .map(
        (l) => `
      <div class="item">
        <strong>${l.action}</strong> [${l.outcome}] — ${l.resource}
        <div class="item-meta">${l.timestamp} | Actor: ${l.actorId} (${l.actorRole}) | ${l.details}</div>
      </div>`
      )
      .join('');
}

document.getElementById('bookAptForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/appointments', {
    method: 'POST',
    body: JSON.stringify({
      doctorId: document.getElementById('aptDoctor').value,
      dateTime: new Date(document.getElementById('aptDateTime').value).toISOString(),
      reason: document.getElementById('aptReason').value,
    }),
  });
  e.target.reset();
  await loadAppointments();
});

document.getElementById('ehrForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/ehr', {
    method: 'POST',
    body: JSON.stringify({
      patientId: document.getElementById('ehrPatientId').value,
      category: document.getElementById('ehrCategory').value,
      diagnosis: document.getElementById('ehrDiagnosis').value,
      clinicalNotes: document.getElementById('ehrNotes').value,
    }),
  });
  e.target.reset();
  await loadEhr();
});

document.getElementById('rxForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/prescriptions', {
    method: 'POST',
    body: JSON.stringify({
      patientId: document.getElementById('rxPatientId').value,
      medication: document.getElementById('rxMedication').value,
      dosage: document.getElementById('rxDosage').value,
      duration: document.getElementById('rxDuration').value,
    }),
  });
  e.target.reset();
  await loadPrescriptions();
});
