import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { buildApp } from '../dist/node/app.js';

const databaseUrl = process.env.DATABASE_URL;

test('PostgreSQL migrations support inventory intake and recalled-batch blocking', {
  skip: !databaseUrl && 'Set DATABASE_URL to a migrated PostgreSQL database to run integration tests',
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const app = await buildApp({ db: pool, jwtSecret: process.env.JWT_SECRET, logger: { level: 'error' } });
  const pharmacyId = randomUUID();
  const medicineId = randomUUID();
  const batchNumber = `IT-${randomUUID()}`;
  const noticeNumber = `IT-${randomUUID()}`;

  try {
    await pool.query(
      `INSERT INTO pharmacies (id,name,license_number,contact_email,contact_phone,address,city,state,postal_code,status,created_at)
       VALUES ($1,'Integration Pharmacy',$2,'integration@example.test','0000000000','Test address','Test city','Test state','000000','ACTIVE',NOW())`,
      [pharmacyId, `LIC-${pharmacyId}`],
    );
    await pool.query(
      `INSERT INTO medicines (id,brand_name,generic_name,dosage_form,strength,uom,regulatory_schedule,is_narcotic,storage_condition,status,created_at)
       VALUES ($1,'Integration Medicine','Test generic','TABLET','100mg','mg','OTC',FALSE,'ROOM_TEMPERATURE','ACTIVE',NOW())`,
      [medicineId],
    );

    const token = app.jwt.sign({
      sub: 'integration@example.test',
      userId: randomUUID(),
      fullName: 'Integration User',
      pharmacyId,
      roles: ['ROLE_PHARMACIST'],
    });
    const headers = { authorization: `Bearer ${token}` };
    const batchResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/batches',
      headers,
      payload: {
        medicineId,
        batchNumber,
        manufacturingDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
        expiryDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
        purchasePrice: 10,
        mrp: 15,
        sellingPrice: 14,
        quantity: 8,
      },
    });
    assert.equal(batchResponse.statusCode, 201, batchResponse.body);
    const batch = batchResponse.json().data;
    assert.equal(batch.quantityAvailable, 8);

    const allowed = await app.inject({
      method: 'POST',
      url: '/api/v1/eligibility/check',
      headers,
      payload: { batchId: batch.id, quantity: 2 },
    });
    assert.equal(allowed.statusCode, 200, allowed.body);
    assert.equal(allowed.json().data.eligible, true);

    const recall = await app.inject({
      method: 'POST',
      url: '/api/v1/drugtrace/notices',
      headers,
      payload: {
        noticeNumber,
        issuingAuthority: 'Integration Test Authority',
        title: 'Integration test recall',
        description: 'Test-only notice',
        issueDate: new Date().toISOString().slice(0, 10),
        medicineName: 'Integration Medicine',
        affectedBatches: [batchNumber],
        severity: 'HIGH',
      },
    });
    assert.equal(recall.statusCode, 201, recall.body);
    assert.equal(recall.json().data.matchedBatchCount, 1);

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/eligibility/check',
      headers,
      payload: { batchId: batch.id, quantity: 1 },
    });
    assert.equal(blocked.statusCode, 422);
    assert.equal(blocked.json().data.errorCode, 'RECALL_BLOCKED');
  } finally {
    await app.close();
    await pool.query('DELETE FROM regulatory_notices WHERE notice_number=$1', [noticeNumber]);
    await pool.query('DELETE FROM pharmacies WHERE id=$1', [pharmacyId]);
    await pool.query('DELETE FROM medicines WHERE id=$1', [medicineId]);
    await pool.end();
  }
});

test('PostgreSQL-backed authentication and operational modules work end to end', {
  skip: !databaseUrl && 'Set DATABASE_URL to a migrated PostgreSQL database to run integration tests',
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const app = await buildApp({ db: pool, jwtSecret: process.env.JWT_SECRET, logger: { level: 'error' } });
  const pharmacyId = randomUUID();
  const medicineId = randomUUID();
  const batchId = randomUUID();
  const email = `integration-${randomUUID()}@example.test`;
  let stockSessionId;

  try {
    await pool.query(
      `INSERT INTO pharmacies (id,name,license_number,contact_email,contact_phone,address,city,state,postal_code,status,created_at)
       VALUES ($1,'Module Test Pharmacy',$2,'module@example.test','0000000000','Test address','Test city','Test state','000000','ACTIVE',NOW())`,
      [pharmacyId, `LIC-${pharmacyId}`],
    );
    await pool.query(
      `INSERT INTO medicines (id,brand_name,generic_name,dosage_form,strength,uom,regulatory_schedule,is_narcotic,storage_condition,status,created_at)
       VALUES ($1,'Module Medicine','Module generic','TABLET','100mg','mg','OTC',FALSE,'ROOM_TEMPERATURE','ACTIVE',NOW())`,
      [medicineId],
    );

    const registration = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'LocalTestPassword123!', fullName: 'Module Tester', pharmacyId, roleName: 'ROLE_PHARMACIST' },
    });
    assert.equal(registration.statusCode, 201, registration.body);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'LocalTestPassword123!' },
    });
    assert.equal(login.statusCode, 200, login.body);
    const headers = { authorization: `Bearer ${login.json().data.token}` };
    const profile = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers });
    assert.equal(profile.statusCode, 200, profile.body);
    assert.equal(profile.json().data.email, email);

    const batch = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/batches',
      headers,
      payload: {
        medicineId,
        batchNumber: `MODULE-${randomUUID()}`,
        manufacturingDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
        expiryDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
        purchasePrice: 12,
        mrp: 20,
        sellingPrice: 18,
        quantity: 15,
      },
    });
    assert.equal(batch.statusCode, 201, batch.body);
    const createdBatch = batch.json().data;
    assert.equal(createdBatch.id.length, 36);

    const supplier = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers,
      payload: { name: 'Module Test Supplier', phone: '0000000000', email: 'supplier@example.test' },
    });
    assert.equal(supplier.statusCode, 201, supplier.body);
    const purchase = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases',
      headers,
      payload: {
        supplierId: supplier.json().data.id,
        invoiceNumber: `INV-${randomUUID()}`,
        invoiceDate: new Date().toISOString().slice(0, 10),
        taxAmount: 0,
        items: [{
          medicineId,
          batchNumber: `PURCHASE-${randomUUID()}`,
          mfgDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
          expDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
          quantity: 3,
          purchasePrice: 12,
          mrp: 20,
        }],
      },
    });
    assert.equal(purchase.statusCode, 201, purchase.body);
    assert.equal(purchase.json().data.itemCount, 1);

    const prescription = await app.inject({
      method: 'POST',
      url: '/api/v1/rxcheck/prescriptions',
      headers,
      payload: {
        patientName: 'Integration Patient',
        doctorName: 'Integration Doctor',
        doctorRegNo: 'TEST-REG',
        prescriptionDate: new Date().toISOString().slice(0, 10),
        items: [{ medicineId, dosageInstructions: 'One daily', quantityPrescribed: 2 }],
      },
    });
    assert.equal(prescription.statusCode, 201, prescription.body);
    const verified = await app.inject({
      method: 'POST',
      url: `/api/v1/rxcheck/prescriptions/${prescription.json().data.id}/verify`,
      headers,
      payload: { status: 'VERIFIED', notes: 'Integration test verification' },
    });
    assert.equal(verified.statusCode, 200, verified.body);

    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory-truth/sessions',
      headers,
      payload: { notes: 'Integration test count' },
    });
    assert.equal(session.statusCode, 200, session.body);
    stockSessionId = session.json().data.id;
    const countItem = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory-truth/sessions/${stockSessionId}/items`,
      headers,
      payload: { batchId: createdBatch.id, expectedQuantity: 15, countedQuantity: 14 },
    });
    assert.equal(countItem.statusCode, 200, countItem.body);
    const discrepancy = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory-truth/sessions/${stockSessionId}/discrepancies`,
      headers,
    });
    assert.equal(discrepancy.statusCode, 200, discrepancy.body);
    assert.equal(discrepancy.json().data.length, 1);

    const temperature = await app.inject({
      method: 'POST',
      url: '/api/v1/storage/temperature-logs',
      headers,
      payload: { location: 'Cold room', temperatureCelsius: 12, minThreshold: 2, maxThreshold: 8 },
    });
    assert.equal(temperature.statusCode, 200, temperature.body);
    const incidents = await app.inject({ method: 'GET', url: '/api/v1/storage/incidents/open', headers });
    assert.equal(incidents.statusCode, 200, incidents.body);
    assert.equal(incidents.json().data.length, 1);

    const listing = await app.inject({
      method: 'POST',
      url: '/api/v1/network/listings',
      headers,
      payload: { medicineId, quantity: 2, askingPrice: 15 },
    });
    assert.equal(listing.statusCode, 200, listing.body);
    const transfer = await app.inject({
      method: 'POST',
      url: '/api/v1/network/transfers/request',
      headers,
      payload: { sourcePharmacyId: pharmacyId, medicineId, quantity: 1 },
    });
    assert.equal(transfer.statusCode, 200, transfer.body);

    const identity = await app.inject({
      method: 'POST',
      url: '/api/v1/identity/resolve',
      headers,
      payload: { candidateName: 'Module Medicine', candidateGeneric: 'Module generic', candidateStrength: '100mg' },
    });
    assert.equal(identity.statusCode, 200, identity.body);
    assert.equal(identity.json().data.resolutionStatus, 'EXACT_MATCH');
    const exposure = await app.inject({ method: 'GET', url: '/api/v1/expiry/financial-exposure', headers });
    assert.equal(exposure.statusCode, 200, exposure.body);
    const reorder = await app.inject({ method: 'GET', url: `/api/v1/demand/reorder-point/${medicineId}`, headers });
    assert.equal(reorder.statusCode, 200, reorder.body);
    const copilot = await app.inject({
      method: 'POST',
      url: '/api/v1/copilot/query',
      headers,
      payload: { question: 'Summarize expiry risk' },
    });
    assert.equal(copilot.statusCode, 200, copilot.body);
    assert.equal(copilot.json().data.success, true);

    const status = await app.inject({ method: 'GET', url: '/api/v1/system/status' });
    assert.equal(status.statusCode, 200, status.body);
    assert.equal(status.json().data.database.status, 'CONNECTED');
  } finally {
    await app.close();
    if (stockSessionId) {
      await pool.query('DELETE FROM stock_discrepancies WHERE session_id=$1', [stockSessionId]);
      await pool.query('DELETE FROM stock_count_items WHERE session_id=$1', [stockSessionId]);
      await pool.query('DELETE FROM stock_count_sessions WHERE id=$1', [stockSessionId]);
    }
    await pool.query('DELETE FROM ai_copilot_queries WHERE pharmacy_id=$1', [pharmacyId]);
    await pool.query('DELETE FROM storage_incidents WHERE pharmacy_id=$1', [pharmacyId]);
    await pool.query('DELETE FROM temperature_logs WHERE pharmacy_id=$1', [pharmacyId]);
    await pool.query('DELETE FROM transfer_requests WHERE source_pharmacy_id=$1 OR destination_pharmacy_id=$1', [pharmacyId]);
    await pool.query('DELETE FROM network_stock_listings WHERE pharmacy_id=$1', [pharmacyId]);
    await pool.query('DELETE FROM users WHERE email=$1', [email]);
    await pool.query('DELETE FROM pharmacies WHERE id=$1', [pharmacyId]);
    await pool.query('DELETE FROM medicines WHERE id=$1', [medicineId]);
    await pool.end();
  }
});

test('first-run setup creates a pharmacy administrator and returns an inventory-ready token', {
  skip: !databaseUrl && 'Set DATABASE_URL to a migrated PostgreSQL database to run integration tests',
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const app = await buildApp({ db: pool, jwtSecret: process.env.JWT_SECRET, logger: { level: 'error' } });
  const email = `setup-${randomUUID()}@example.test`;
  let pharmacyId;

  try {
    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        fullName: 'Setup Administrator',
        email,
        password: 'LocalTestPassword123!',
        pharmacyName: `Setup Pharmacy ${randomUUID()}`,
        licenseNumber: `SETUP-${randomUUID()}`,
        contactEmail: email,
        contactPhone: '0000000000',
        address: 'Test address',
        city: 'Test city',
        state: 'Test state',
        postalCode: '000000',
      },
    });
    assert.equal(setup.statusCode, 201, setup.body);
    const result = setup.json().data;
    pharmacyId = result.pharmacyId;
    assert.equal(result.roles[0], 'ROLE_PHARMACY_ADMIN');

    const inventory = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/batches',
      headers: { authorization: `Bearer ${result.token}` },
    });
    assert.equal(inventory.statusCode, 200, inventory.body);
    assert.deepEqual(inventory.json().data, []);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        fullName: 'Duplicate Administrator',
        email,
        password: 'LocalTestPassword123!',
        pharmacyName: 'Should not be created',
        licenseNumber: `DUPLICATE-${randomUUID()}`,
        contactEmail: email,
        contactPhone: '0000000000',
        address: 'Test address',
        city: 'Test city',
        state: 'Test state',
        postalCode: '000000',
      },
    });
    assert.equal(duplicate.statusCode, 422, duplicate.body);
    const duplicates = await pool.query('SELECT count(*)::int AS count FROM pharmacies WHERE name=$1', ['Should not be created']);
    assert.equal(duplicates.rows[0].count, 0);
  } finally {
    await app.close();
    await pool.query('DELETE FROM users WHERE email=$1', [email]);
    if (pharmacyId) await pool.query('DELETE FROM pharmacies WHERE id=$1', [pharmacyId]);
    await pool.end();
  }
});
