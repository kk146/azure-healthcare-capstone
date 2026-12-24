const assert = require('assert');
const { createServer } = require('../src/server');

async function request(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function runTests() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const health = await request(baseUrl, '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.status, 'healthy');

    // 2. Doctor login blocked without MFA
    const docNoMfa = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'doctor@healthcloud.demo', password: 'Doctor@123' }),
    });
    assert.strictEqual(docNoMfa.status, 403);
    assert.strictEqual(docNoMfa.body.mfaRequired, true);

    // 3. Doctor login succeeds with MFA
    const docLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'doctor@healthcloud.demo', password: 'Doctor@123', mfaCode: '123456' }),
    });
    assert.strictEqual(docLogin.status, 200);
    const docToken = docLogin.body.token;

    // 4. Patient login succeeds
    const patLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'patient@healthcloud.demo', password: 'Patient@123' }),
    });
    assert.strictEqual(patLogin.status, 200);
    const patToken = patLogin.body.token;

    // 5. Patient books appointment
    const book = await request(baseUrl, '/api/appointments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({
        doctorId: 'doc-201',
        dateTime: '2026-12-22T11:00:00Z',
        reason: 'Routine cardiac wellness check',
      }),
    });
    assert.strictEqual(book.status, 201);

    // 6. RBAC: Patient cannot issue prescriptions
    const patRx = await request(baseUrl, '/api/prescriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({ patientId: 'pat-101', medication: 'Test', dosage: '1x' }),
    });
    assert.strictEqual(patRx.status, 403);

    // 7. Doctor creates encrypted EHR record
    const ehrCreate = await request(baseUrl, '/api/ehr', {
      method: 'POST',
      headers: { Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        patientId: 'pat-101',
        category: 'Follow-up Exam',
        diagnosis: 'Normal Sinus Rhythm',
        clinicalNotes: 'BP stabilized at 122/78.',
      }),
    });
    assert.strictEqual(ehrCreate.status, 201);
    assert.strictEqual(ehrCreate.body.record.data.diagnosis, 'Normal Sinus Rhythm');

    // 8. Doctor issues digitally signed prescription
    const rxCreate = await request(baseUrl, '/api/prescriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        patientId: 'pat-101',
        medication: 'Atorvastatin 20mg',
        dosage: '1 tablet nightly',
        duration: '60 days',
        refillsRemaining: 1,
      }),
    });
    assert.strictEqual(rxCreate.status, 201);
    assert.ok(rxCreate.body.prescription.digitalSignature.startsWith('KV-RSA256-'));

    // 9. Admin accesses HIPAA Audit Logs
    const admLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@healthcloud.demo', password: 'Admin@123', mfaCode: '123456' }),
    });
    const audits = await request(baseUrl, '/api/audit-logs', {
      headers: { Authorization: `Bearer ${admLogin.body.token}` },
    });
    assert.strictEqual(audits.status, 200);
    assert.ok(audits.body.logs.length >= 5);

    console.log('ALL 9 API & SECURITY TESTS PASSED!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
