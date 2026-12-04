import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { totalmem } from 'node:os';
import { HttpError, requirePharmacy, requireRole, success, type TokenClaims } from './types.js';
import { registerModuleRoutes } from './routes-modules.js';

type JsonRecord = Record<string, unknown>;

const iso = () => new Date().toISOString();
const id = () => randomUUID();
const input = (request: FastifyRequest) => (request.body ?? {}) as JsonRecord;
const params = (request: FastifyRequest) => request.params as Record<string, string>;
const query = (request: FastifyRequest) => request.query as Record<string, string | undefined>;
const claims = (request: FastifyRequest) => request.user as TokenClaims;
const camelKey = (key: string) => key.replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase());
const camelize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(camelize);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [camelKey(key), camelize(child)]));
  }
  return value;
};
const send = (reply: FastifyReply, data: unknown, message?: string, status = 200) =>
  success(reply, camelize(data), message, status);
const required = (body: JsonRecord, key: string, label = key): string => {
  const value = body[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'VALIDATION_FAILED', `${label} is required`, { [key]: `${label} is required` });
  }
  return value.trim();
};

export async function registerRoutes(app: FastifyInstance) {
  const auth = { preHandler: app.authenticate };

  app.get('/api/v1/health', async (_request, reply) =>
    send(reply, { status: 'UP', service: 'pharmaguard-backend', environment: process.env.NODE_ENV ?? 'dev', timestamp: iso() }, 'Service is healthy and operating normally'));

  app.get('/api/v1/system/status', async (_request, reply) => {
    let database: Record<string, string>;
    try {
      const result = await app.db.query('SELECT current_database() AS name,version() AS version');
      database = {
        status: 'CONNECTED',
        productName: 'PostgreSQL',
        productVersion: result.rows[0].version,
        databaseName: result.rows[0].name,
        driverName: 'node-postgres',
      };
    } catch (error) {
      database = {
        status: 'DISCONNECTED',
        error: error instanceof Error ? error.message : 'Database connectivity check failed',
      };
    }
    const memory = process.memoryUsage();
    return send(reply, {
      applicationName: 'pharmaguard-backend',
      version: '1.0.0',
      nodeVersion: process.version,
      activeProfiles: [process.env.NODE_ENV ?? 'dev'],
      uptimeSeconds: Math.floor(process.uptime()),
      memory: {
        usedMb: Math.round(memory.heapUsed / 1048576),
        freeMb: Math.round((memory.heapTotal - memory.heapUsed) / 1048576),
        totalAllocatedMb: Math.round(memory.heapTotal / 1048576),
        maxAvailableMb: Math.round(totalmem() / 1048576),
      },
      database,
      timestamp: iso(),
    }, 'System diagnostics retrieved successfully');
  });
  app.get('/v3/api-docs', async (_request, reply) => reply.send(app.swagger()));

  app.post('/api/v1/auth/register', async (request, reply) => {
    const body = input(request);
    const email = required(body, 'email');
    const password = required(body, 'password');
    const fullName = required(body, 'fullName');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'VALIDATION_FAILED', 'Email is invalid', { email: 'Email is invalid' });
    if (password.length < 8) throw new HttpError(400, 'VALIDATION_FAILED', 'Password must be at least 8 characters', { password: 'Password must be at least 8 characters' });

    const pharmacyId = typeof body.pharmacyId === 'string' ? body.pharmacyId : undefined;
    const roleName = typeof body.roleName === 'string' ? body.roleName : 'ROLE_STAFF';
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const exists = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
      if (exists.rowCount) throw new HttpError(422, 'EMAIL_ALREADY_EXISTS', `A user already exists with email: ${email}`);
      if (pharmacyId) {
        const pharmacy = await client.query('SELECT id, name FROM pharmacies WHERE id = $1', [pharmacyId]);
        if (!pharmacy.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Pharmacy not found: ${pharmacyId}`);
      }

      const userId = id();
      const passwordHash = await bcrypt.hash(password, 12);
      await client.query(
        `INSERT INTO users (id,email,password_hash,full_name,phone,active,created_at)
         VALUES ($1,$2,$3,$4,$5,TRUE,NOW())`,
        [userId, email, passwordHash, fullName, body.phone ?? null],
      );
      if (pharmacyId) {
        await client.query(
          `INSERT INTO pharmacy_users (id,pharmacy_id,user_id,role_name,is_primary_branch,created_at)
           VALUES ($1,$2,$3,$4,TRUE,NOW())`,
          [id(), pharmacyId, userId, roleName],
        );
      }
      const tokenPayload: TokenClaims = { sub: email, userId, fullName, ...(pharmacyId ? { pharmacyId } : {}), roles: [roleName] };
      const token = app.jwt.sign(tokenPayload);
      const pharmacyName = pharmacyId
        ? (await client.query('SELECT name FROM pharmacies WHERE id = $1', [pharmacyId])).rows[0]?.name
        : null;
      await client.query('COMMIT');
      return send(reply, { token, userId, email, fullName, pharmacyId: pharmacyId ?? null, pharmacyName: pharmacyName ?? null, roles: [roleName] }, 'User registered successfully', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.post('/api/v1/auth/setup', async (request, reply) => {
    const body = input(request);
    const email = required(body, 'email');
    const password = required(body, 'password');
    const fullName = required(body, 'fullName');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'VALIDATION_FAILED', 'Email is invalid', { email: 'Email is invalid' });
    if (password.length < 8) throw new HttpError(400, 'VALIDATION_FAILED', 'Password must be at least 8 characters', { password: 'Password must be at least 8 characters' });

    const pharmacyName = required(body, 'pharmacyName');
    const licenseNumber = required(body, 'licenseNumber');
    const contactEmail = required(body, 'contactEmail');
    const contactPhone = required(body, 'contactPhone');
    const address = required(body, 'address');
    const city = required(body, 'city');
    const state = required(body, 'state');
    const postalCode = required(body, 'postalCode');
    const pharmacyId = id();
    const userId = id();
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const exists = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
      if (exists.rowCount) throw new HttpError(422, 'EMAIL_ALREADY_EXISTS', `A user already exists with email: ${email}`);

      await client.query(
        `INSERT INTO pharmacies (id,name,license_number,contact_email,contact_phone,address,city,state,postal_code,status,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',NOW())`,
        [pharmacyId, pharmacyName, licenseNumber, contactEmail, contactPhone, address, city, state, postalCode],
      );
      const passwordHash = await bcrypt.hash(password, 12);
      await client.query(
        `INSERT INTO users (id,email,password_hash,full_name,phone,active,created_at)
         VALUES ($1,$2,$3,$4,$5,TRUE,NOW())`,
        [userId, email, passwordHash, fullName, body.phone ?? null],
      );
      const roleName = 'ROLE_PHARMACY_ADMIN';
      await client.query(
        `INSERT INTO pharmacy_users (id,pharmacy_id,user_id,role_name,is_primary_branch,created_at)
         VALUES ($1,$2,$3,$4,TRUE,NOW())`,
        [id(), pharmacyId, userId, roleName],
      );
      const token = app.jwt.sign({ sub: email, userId, fullName, pharmacyId, roles: [roleName] });
      await client.query('COMMIT');
      return send(reply, { token, userId, email, fullName, pharmacyId, pharmacyName, roles: [roleName] }, 'Pharmacy and administrator account created successfully', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const body = input(request);
    const email = required(body, 'email');
    const password = required(body, 'password');
    const result = await app.db.query(
      `SELECT u.id, u.email, u.password_hash, u.full_name, u.active,
              pu.pharmacy_id, pu.role_name, p.name AS pharmacy_name
       FROM users u
       LEFT JOIN LATERAL (
         SELECT pharmacy_id, role_name FROM pharmacy_users
         WHERE user_id = u.id ORDER BY is_primary_branch DESC, created_at LIMIT 1
       ) pu ON TRUE
       LEFT JOIN pharmacies p ON p.id = pu.pharmacy_id
       WHERE lower(u.email) = lower($1)`,
      [email],
    );
    const user = result.rows[0];
    if (!user || !user.active || !(await bcrypt.compare(password, user.password_hash))) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Invalid email or password');
    }
    const roleList = user.role_name ? [user.role_name] : ['ROLE_STAFF'];
    const token = app.jwt.sign({
      sub: user.email,
      userId: user.id,
      fullName: user.full_name,
      ...(user.pharmacy_id ? { pharmacyId: user.pharmacy_id } : {}),
      roles: roleList,
    } satisfies TokenClaims);
    return send(reply, { token, userId: user.id, email: user.email, fullName: user.full_name, pharmacyId: user.pharmacy_id ?? null, pharmacyName: user.pharmacy_name ?? null, roles: roleList }, 'Authentication successful');
  });

  app.get('/api/v1/auth/me', auth, async (request, reply) => {
    const userId = claims(request).userId;
    const result = await app.db.query(
      `SELECT u.id, u.email, u.full_name, u.phone, pu.pharmacy_id, p.name AS pharmacy_name, pu.role_name
       FROM users u
       LEFT JOIN pharmacy_users pu ON pu.user_id = u.id
       LEFT JOIN pharmacies p ON p.id = pu.pharmacy_id
       WHERE u.id = $1 ORDER BY pu.is_primary_branch DESC`,
      [userId],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `User not found: ${userId}`);
    const primary = result.rows[0];
    return send(reply, {
      id: primary.id,
      email: primary.email,
      fullName: primary.full_name,
      phone: primary.phone,
      pharmacyId: primary.pharmacy_id ?? null,
      pharmacyName: primary.pharmacy_name ?? null,
      roles: [...new Set(result.rows.map((row) => row.role_name).filter(Boolean))],
    }, 'Profile retrieved successfully');
  });

  app.get('/api/v1/pharmacies/current', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const result = await app.db.query('SELECT * FROM pharmacies WHERE id = $1', [pharmacyId]);
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Pharmacy not found: ${pharmacyId}`);
    return send(reply, result.rows[0], 'Pharmacy retrieved');
  });

  app.get('/api/v1/medicines', auth, async (_request, reply) => {
    const result = await app.db.query(
      `SELECT m.*, mf.name AS manufacturer_name FROM medicines m
       LEFT JOIN manufacturers mf ON mf.id = m.manufacturer_id ORDER BY m.brand_name`,
    );
    return send(reply, result.rows, 'Medicines retrieved');
  });
  app.post('/api/v1/medicines', auth, async (request, reply) => {
    requireRole(request, 'ROLE_PHARMACIST', 'ROLE_PHARMACY_ADMIN', 'ROLE_SYSTEM_ADMIN');
    const b = input(request);
    const medicineId = id();
    const result = await app.db.query(
      `INSERT INTO medicines
       (id,brand_name,generic_name,dosage_form,strength,uom,manufacturer_id,regulatory_schedule,is_narcotic,storage_condition,status,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',NOW()) RETURNING *`,
      [medicineId, required(b, 'brandName'), required(b, 'genericName'), required(b, 'dosageForm'), required(b, 'strength'), b.uom ?? 'mg', b.manufacturerId ?? null, b.regulatorySchedule ?? 'OTC', b.isNarcotic ?? false, b.storageCondition ?? 'ROOM_TEMPERATURE'],
    );
    return send(reply, result.rows[0], 'Medicine registered successfully', 201);
  });
  app.get('/api/v1/medicines/search', auth, async (request, reply) => {
    const q = query(request).q;
    if (!q) throw new HttpError(400, 'VALIDATION_FAILED', 'q is required', { q: 'q is required' });
    const result = await app.db.query(
      `SELECT m.*, mf.name AS manufacturer_name FROM medicines m
       LEFT JOIN manufacturers mf ON mf.id = m.manufacturer_id
       WHERE m.brand_name ILIKE $1 OR m.generic_name ILIKE $1 ORDER BY m.brand_name`,
      [`%${q}%`],
    );
    return send(reply, result.rows, 'Search results retrieved');
  });
  app.get('/api/v1/medicines/schedule/:schedule', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM medicines WHERE regulatory_schedule = $1 ORDER BY brand_name', [params(request).schedule]);
    return send(reply, result.rows, 'Scheduled medicines retrieved');
  });
  app.get('/api/v1/medicines/:id', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT m.*, mf.name AS manufacturer_name FROM medicines m LEFT JOIN manufacturers mf ON mf.id=m.manufacturer_id WHERE m.id=$1`,
      [params(request).id],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Medicine not found: ${params(request).id}`);
    return send(reply, result.rows[0], 'Medicine retrieved');
  });

  app.get('/api/v1/suppliers', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const result = await app.db.query('SELECT * FROM suppliers WHERE pharmacy_id=$1 ORDER BY name', [pharmacyId]);
    return send(reply, result.rows, 'Suppliers retrieved');
  });
  app.post('/api/v1/suppliers', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = input(request);
    const result = await app.db.query(
      `INSERT INTO suppliers (id,pharmacy_id,name,gstin,drug_license_no,contact_person,email,phone,address,credit_period_days,status,created_at,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',NOW(),$11) RETURNING *`,
      [id(), pharmacyId, required(b, 'name'), b.gstin ?? null, b.drugLicenseNo ?? null, b.contactPerson ?? null, b.email ?? null, required(b, 'phone'), b.address ?? null, b.creditPeriodDays ?? 30, claims(request).sub],
    );
    return send(reply, result.rows[0], 'Supplier created successfully', 201);
  });
  app.get('/api/v1/suppliers/:id', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM suppliers WHERE id=$1 AND pharmacy_id=$2', [params(request).id, requirePharmacy(request)]);
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Supplier not found: ${params(request).id}`);
    return send(reply, result.rows[0], 'Supplier retrieved');
  });

  app.get('/api/v1/inventory/batches', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT b.*, m.brand_name, m.generic_name, s.name AS supplier_name FROM inventory_batches b
       LEFT JOIN medicines m ON m.id=b.medicine_id LEFT JOIN suppliers s ON s.id=b.supplier_id
       WHERE b.pharmacy_id=$1 ORDER BY b.created_at DESC`,
      [requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Batches retrieved');
  });
  app.get('/api/v1/inventory/batches/near-expiry', auth, async (request, reply) => {
    const days = Number(query(request).days ?? 60);
    if (!Number.isInteger(days) || days < 0) throw new HttpError(400, 'VALIDATION_FAILED', 'days must be a non-negative integer', { days: 'Invalid days value' });
    const result = await app.db.query(
      `SELECT b.*,m.brand_name,m.generic_name,s.name AS supplier_name FROM inventory_batches b
       LEFT JOIN medicines m ON m.id=b.medicine_id LEFT JOIN suppliers s ON s.id=b.supplier_id
       WHERE b.pharmacy_id=$1 AND b.expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + $2::integer
       ORDER BY b.expiry_date`,
      [requirePharmacy(request), days],
    );
    return send(reply, result.rows, 'Near-expiry batches retrieved');
  });
  app.post('/api/v1/inventory/batches', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = input(request);
    const newId = id();
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const exists = await client.query('SELECT 1 FROM inventory_batches WHERE pharmacy_id=$1 AND batch_number=$2', [pharmacyId, required(b, 'batchNumber')]);
      if (exists.rowCount) throw new HttpError(422, 'BATCH_ALREADY_EXISTS', `A batch with number '${b.batchNumber}' already exists in this pharmacy`);
      const result = await client.query(
        `INSERT INTO inventory_batches (id,pharmacy_id,medicine_id,supplier_id,batch_number,manufacturing_date,expiry_date,purchase_price,mrp,selling_price,quantity_available,storage_condition,status,rack_location,created_at,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ACTIVE',$13,NOW(),$14) RETURNING *`,
        [newId, pharmacyId, required(b, 'medicineId'), b.supplierId ?? null, b.batchNumber, required(b, 'manufacturingDate'), required(b, 'expiryDate'), Number(b.purchasePrice), Number(b.mrp), Number(b.sellingPrice), Number(b.quantity), b.storageCondition ?? 'ROOM_TEMPERATURE', b.rackLocation ?? null, claims(request).sub],
      );
      await client.query(
        `INSERT INTO stock_movements (id,pharmacy_id,batch_id,medicine_id,movement_type,quantity,previous_quantity,new_quantity,reference_type,reference_id,reason,performed_by,created_at)
         VALUES ($1,$2,$3,$4,'PURCHASE_INTAKE',$5,0,$5,'MANUAL_INTAKE',$3,'Initial batch intake',$6,NOW())`,
        [id(), pharmacyId, newId, b.medicineId, Number(b.quantity), claims(request).sub],
      );
      await client.query('COMMIT');
      return send(reply, result.rows[0], 'Inventory batch created successfully', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/inventory/batches/medicine/:medicineId', auth, async (request, reply) => {
    const result = await app.db.query(
      'SELECT * FROM inventory_batches WHERE pharmacy_id=$1 AND medicine_id=$2 ORDER BY expiry_date',
      [requirePharmacy(request), params(request).medicineId],
    );
    return send(reply, result.rows, 'Batches for medicine retrieved');
  });
  app.get('/api/v1/inventory/batches/:id', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT b.*,m.brand_name,m.generic_name,s.name AS supplier_name FROM inventory_batches b
       LEFT JOIN medicines m ON m.id=b.medicine_id LEFT JOIN suppliers s ON s.id=b.supplier_id
       WHERE b.id=$1 AND b.pharmacy_id=$2`,
      [params(request).id, requirePharmacy(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `InventoryBatch not found: ${params(request).id}`);
    return send(reply, result.rows[0], 'Batch retrieved');
  });
  app.post('/api/v1/inventory/batches/:id/adjust', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const bId = params(request).id;
    const q = query(request);
    const newQuantity = Number(q.newQuantity ?? input(request).newQuantity);
    if (!Number.isInteger(newQuantity) || newQuantity < 0) throw new HttpError(400, 'VALIDATION_FAILED', 'newQuantity must be a non-negative integer');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT * FROM inventory_batches WHERE id=$1 AND pharmacy_id=$2 FOR UPDATE', [bId, pharmacyId]);
      if (!existing.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `InventoryBatch not found: ${bId}`);
      const previous = existing.rows[0].quantity_available as number;
      const updated = await client.query('UPDATE inventory_batches SET quantity_available=$1,updated_at=NOW() WHERE id=$2 RETURNING *', [newQuantity, bId]);
      await client.query(
        `INSERT INTO stock_movements (id,pharmacy_id,batch_id,medicine_id,movement_type,quantity,previous_quantity,new_quantity,reference_type,reference_id,reason,performed_by,created_at)
         VALUES ($1,$2,$3,$4,'STOCK_ADJUSTMENT',$5,$6,$7,'MANUAL_ADJUSTMENT',$3,$8,$9,NOW())`,
        [id(), pharmacyId, bId, existing.rows[0].medicine_id, newQuantity - previous, previous, newQuantity, q.reason ?? 'Manual discrepancy count', claims(request).sub],
      );
      await client.query('COMMIT');
      return send(reply, updated.rows[0], 'Stock quantity adjusted');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/v1/inventory/batches/:id/quarantine', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const bId = params(request).id;
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT * FROM inventory_batches WHERE id=$1 AND pharmacy_id=$2 FOR UPDATE', [bId, pharmacyId]);
      if (!existing.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `InventoryBatch not found: ${bId}`);
      const batch = existing.rows[0];
      const qty = Number(batch.quantity_available);
      const updated = await client.query(
        `UPDATE inventory_batches SET status='QUARANTINED',quantity_quarantined=quantity_quarantined+$1,quantity_available=0,updated_at=NOW() WHERE id=$2 RETURNING *`,
        [qty, bId],
      );
      await client.query(
        `INSERT INTO stock_movements (id,pharmacy_id,batch_id,medicine_id,movement_type,quantity,previous_quantity,new_quantity,reference_type,reference_id,reason,performed_by,created_at)
         VALUES ($1,$2,$3,$4,'RECALL_QUARANTINE',$5,$6,0,'QUARANTINE_ACTION',$3,$7,$8,NOW())`,
        [id(), pharmacyId, bId, batch.medicine_id, -qty, qty, query(request).reason ?? input(request).reason ?? 'Suspected defect or temperature excursion', claims(request).sub],
      );
      await client.query('COMMIT');
      return send(reply, updated.rows[0], 'Batch quarantined successfully');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.get('/api/v1/inventory/movements', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM stock_movements WHERE pharmacy_id=$1 ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Stock movements retrieved');
  });
  app.get('/api/v1/inventory/movements/batch/:batchId', auth, async (request, reply) => {
    const result = await app.db.query(
      'SELECT * FROM stock_movements WHERE pharmacy_id=$1 AND batch_id=$2 ORDER BY created_at DESC',
      [requirePharmacy(request), params(request).batchId],
    );
    return send(reply, result.rows, 'Batch movements retrieved');
  });

  await registerModuleRoutes(app);
}
