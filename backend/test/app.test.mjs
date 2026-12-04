import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../dist/node/app.js';

test('health endpoint returns the API envelope without database access', async () => {
  const app = await buildApp({ logger: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.success, true);
    assert.equal(body.statusCode, 200);
    assert.equal(body.data.status, 'UP');
  } finally {
    await app.close();
  }
});

test('OpenAPI endpoint documents the registered API routes', async () => {
  const app = await buildApp({ logger: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/v3/api-docs' });
    assert.equal(response.statusCode, 200);
    const spec = response.json();
    assert.ok(spec.paths['/api/v1/auth/login']);
    assert.ok(spec.paths['/api/v1/inventory/batches']);
  } finally {
    await app.close();
  }
});

test('protected routes reject requests without a JWT using the standard error envelope', async () => {
  const app = await buildApp({ logger: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/v1/medicines' });
    assert.equal(response.statusCode, 401);
    const body = response.json();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 401);
    assert.equal(body.data.errorCode, 'UNAUTHORIZED');
  } finally {
    await app.close();
  }
});

test('registration validates required user details before touching the database', async () => {
  const app = await buildApp({ logger: false });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'not-an-email', password: 'short' },
    });
    assert.equal(response.statusCode, 400);
    const body = response.json();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 400);
    assert.equal(body.data.errorCode, 'VALIDATION_FAILED');
  } finally {
    await app.close();
  }
});

test('first-run setup validates account details before touching the database', async () => {
  const app = await buildApp({ logger: false });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: { email: 'not-an-email', password: 'short' },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().data.errorCode, 'VALIDATION_FAILED');
  } finally {
    await app.close();
  }
});

test('batch reads scope SQL by the JWT pharmacy and return camelCase response fields', async () => {
  const calls = [];
  const db = {
    query: async (sql, values) => {
      calls.push({ sql, values });
      return {
        rowCount: 1,
        rows: [{ id: 'batch-1', pharmacy_id: 'pharmacy-1', medicine_id: 'medicine-1', quantity_available: 4 }],
      };
    },
  };
  const app = await buildApp({ db, logger: false, jwtSecret: 'test-secret-with-at-least-32-characters' });
  try {
    const token = app.jwt.sign({
      sub: 'staff@example.test',
      userId: 'user-1',
      fullName: 'Staff',
      pharmacyId: 'pharmacy-1',
      roles: ['ROLE_STAFF'],
    });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/batches/batch-1',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls[0].values, ['batch-1', 'pharmacy-1']);
    assert.equal(response.json().data.medicineId, 'medicine-1');
    assert.equal(response.json().data.quantityAvailable, 4);
  } finally {
    await app.close();
  }
});

test('a token without pharmacy membership cannot access tenant inventory', async () => {
  const db = { query: async () => { throw new Error('Database should not be queried'); } };
  const app = await buildApp({ db, logger: false, jwtSecret: 'test-secret-with-at-least-32-characters' });
  try {
    const token = app.jwt.sign({
      sub: 'staff@example.test',
      userId: 'user-1',
      fullName: 'Staff',
      roles: ['ROLE_STAFF'],
    });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/batches',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().data.errorCode, 'PHARMACY_REQUIRED');
  } finally {
    await app.close();
  }
});
