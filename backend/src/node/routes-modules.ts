import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { HttpError, requirePharmacy, requireRole, success, type TokenClaims } from './types.js';

type JsonRecord = Record<string, unknown>;
const newId = () => randomUUID();
const bodyOf = (request: FastifyRequest) => (request.body ?? {}) as JsonRecord;
const queryOf = (request: FastifyRequest) => request.query as Record<string, string | undefined>;
const paramsOf = (request: FastifyRequest) => request.params as Record<string, string>;
const userOf = (request: FastifyRequest) => request.user as TokenClaims;
const camelKey = (key: string) => key.replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase());
const camelize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(camelize);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [camelKey(key), camelize(child)]));
  }
  return value;
};
const send = (reply: FastifyReply, data: unknown, message = 'Operation completed successfully', status = 200) =>
  success(reply, camelize(data), message, status);
const required = (body: JsonRecord, name: string) => {
  const value = body[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'VALIDATION_FAILED', `${name} is required`, { [name]: `${name} is required` });
  }
  return value.trim();
};
const queryAndBody = (request: FastifyRequest) => ({ ...queryOf(request), ...bodyOf(request) });

export async function registerModuleRoutes(app: FastifyInstance) {
  const auth = { preHandler: app.authenticate };

  app.post('/api/v1/pharmacies', async (request, reply) => {
    const b = bodyOf(request);
    const result = await app.db.query(
      `INSERT INTO pharmacies (id,name,license_number,contact_email,contact_phone,address,city,state,postal_code,status,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',NOW()) RETURNING *`,
      [newId(), required(b, 'name'), required(b, 'licenseNumber'), required(b, 'contactEmail'), required(b, 'contactPhone'), required(b, 'address'), required(b, 'city'), required(b, 'state'), required(b, 'postalCode')],
    );
    return send(reply, result.rows[0], 'Pharmacy registered successfully', 201);
  });
  app.get('/api/v1/pharmacies', auth, async (request, reply) => {
    requireRole(request, 'ROLE_SYSTEM_ADMIN');
    const result = await app.db.query('SELECT * FROM pharmacies ORDER BY name');
    return send(reply, result.rows, 'Pharmacies retrieved');
  });
  app.get('/api/v1/pharmacies/:id', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM pharmacies WHERE id=$1', [paramsOf(request).id]);
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Pharmacy not found: ${paramsOf(request).id}`);
    return send(reply, result.rows[0], 'Pharmacy retrieved');
  });

  app.post('/api/v1/eligibility/check', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    const batchId = required(b, 'batchId');
    const quantity = Number(b.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new HttpError(400, 'VALIDATION_FAILED', 'quantity must be a positive integer');
    }
    const result = await app.db.query(
      `SELECT b.*,m.brand_name,m.regulatory_schedule FROM inventory_batches b
       JOIN medicines m ON m.id=b.medicine_id WHERE b.id=$1`,
      [batchId],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `InventoryBatch not found: ${batchId}`);
    const batch = result.rows[0];
    if (batch.pharmacy_id !== pharmacyId) {
      throw new HttpError(403, 'PHARMACY_DATA_ISOLATION_VIOLATION', 'Access denied across pharmacy boundaries');
    }

    let rule: { code: string; message: string } | undefined;
    if (batch.status === 'RECALLED') {
      rule = { code: 'RECALL_BLOCKED', message: `DISPENSING BLOCKED: Batch '${batch.batch_number}' of '${batch.brand_name}' is subject to an active regulatory recall notice. Immediate quarantine required.` };
    } else if (['QUARANTINED', 'DAMAGED'].includes(batch.status)) {
      rule = { code: 'BATCH_NOT_SALEABLE', message: `DISPENSING BLOCKED: Batch '${batch.batch_number}' is marked as ${batch.status} and cannot be sold.` };
    } else if (new Date(batch.expiry_date) < new Date(new Date().toISOString().slice(0, 10))) {
      rule = { code: 'BATCH_EXPIRED', message: `DISPENSING BLOCKED: Batch '${batch.batch_number}' expired on ${batch.expiry_date}. Expired medicine dispensing is strictly prohibited.` };
    } else if (Number(batch.quantity_available) < quantity) {
      rule = { code: 'INSUFFICIENT_STOCK', message: `Insufficient stock for batch '${batch.batch_number}'. Available: ${batch.quantity_available}, Requested: ${quantity}` };
    }

    const schedule = String(batch.regulatory_schedule);
    const prescriptionRequired = ['SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X'].includes(schedule);
    const h1RegisterRequired = schedule === 'SCHEDULE_H1';
    if (!rule && prescriptionRequired && !b.prescriptionId) {
      rule = { code: 'PRESCRIPTION_REQUIRED', message: `'${batch.brand_name}' is a ${schedule} scheduled medicine and requires a valid physician prescription.` };
    }
    if (!rule && prescriptionRequired) {
      const prescription = await app.db.query(
        'SELECT status FROM prescriptions WHERE id=$1 AND pharmacy_id=$2',
        [b.prescriptionId, pharmacyId],
      );
      if (!prescription.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Prescription not found: ${b.prescriptionId}`);
      if (prescription.rows[0].status !== 'VERIFIED') {
        rule = { code: 'PRESCRIPTION_UNVERIFIED', message: `Prescription '${b.prescriptionId}' is in '${prescription.rows[0].status}' status. Licensed pharmacist approval is required prior to dispensing.` };
      }
    }
    if (rule) throw new HttpError(422, rule.code, rule.message);

    const daysLeft = Math.ceil((new Date(batch.expiry_date).getTime() - Date.now()) / 86400000);
    const warnings = daysLeft < 30
      ? [`WARNING: Batch '${batch.batch_number}' is nearing expiry (${batch.expiry_date}). Recommend dispensing oldest stock first.`]
      : [];
    return send(reply, {
      eligible: true,
      batchId: batch.id,
      batchNumber: batch.batch_number,
      medicineName: batch.brand_name,
      regulatorySchedule: schedule,
      message: 'Batch passed all clinical and regulatory safety checks',
      prescriptionRequired,
      h1RegisterRequired,
      warnings,
    }, 'Eligibility check completed');
  });

  app.post('/api/v1/purchases', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    const supplierId = required(b, 'supplierId');
    const invoiceNumber = required(b, 'invoiceNumber');
    const invoiceDate = required(b, 'invoiceDate');
    const items = b.items;
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'VALIDATION_FAILED', 'At least one purchase item is required');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const supplier = await client.query('SELECT id FROM suppliers WHERE id=$1 AND pharmacy_id=$2', [supplierId, pharmacyId]);
      if (!supplier.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Supplier not found: ${supplierId}`);
      const duplicate = await client.query('SELECT 1 FROM purchases WHERE pharmacy_id=$1 AND invoice_number=$2', [pharmacyId, invoiceNumber]);
      if (duplicate.rowCount) throw new HttpError(422, 'INVOICE_ALREADY_EXISTS', `A purchase invoice with number '${invoiceNumber}' already exists for your pharmacy`);
      const taxAmount = Number(b.taxAmount ?? 0);
      const total = items.reduce((sum: number, item: JsonRecord) => sum + Number(item.quantity) * Number(item.purchasePrice), 0) + taxAmount;
      const purchaseId = newId();
      const purchase = await client.query(
        `INSERT INTO purchases (id,pharmacy_id,supplier_id,invoice_number,invoice_date,total_amount,tax_amount,status,created_at,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'RECEIVED',NOW(),$8) RETURNING *`,
        [purchaseId, pharmacyId, supplierId, invoiceNumber, invoiceDate, total, taxAmount, userOf(request).sub],
      );
      for (const item of items as JsonRecord[]) {
        const medicineId = required(item, 'medicineId');
        const batchNumber = required(item, 'batchNumber');
        const quantity = Number(item.quantity);
        const price = Number(item.purchasePrice);
        if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
          throw new HttpError(400, 'VALIDATION_FAILED', 'Purchase quantities and prices must be valid');
        }
        const med = await client.query('SELECT id,storage_condition FROM medicines WHERE id=$1', [medicineId]);
        if (!med.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Medicine not found: ${medicineId}`);
        const mfgDate = required(item, 'mfgDate');
        const expDate = required(item, 'expDate');
        await client.query(
          `INSERT INTO purchase_items (id,purchase_id,medicine_id,batch_number,mfg_date,exp_date,quantity,purchase_price,mrp,total_amount,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())`,
          [newId(), purchaseId, medicineId, batchNumber, mfgDate, expDate, quantity, price, Number(item.mrp), quantity * price],
        );
        const existing = await client.query(
          'SELECT * FROM inventory_batches WHERE pharmacy_id=$1 AND batch_number=$2 FOR UPDATE',
          [pharmacyId, batchNumber],
        );
        let batchId: string;
        let previous = 0;
        let newQuantity = quantity;
        if (existing.rowCount) {
          const batch = existing.rows[0];
          batchId = batch.id;
          previous = Number(batch.quantity_available);
          newQuantity += previous;
          await client.query('UPDATE inventory_batches SET quantity_available=$1,purchase_price=$2,mrp=$3,updated_at=NOW() WHERE id=$4', [newQuantity, price, Number(item.mrp), batchId]);
        } else {
          batchId = newId();
          await client.query(
            `INSERT INTO inventory_batches (id,pharmacy_id,medicine_id,supplier_id,batch_number,manufacturing_date,expiry_date,purchase_price,mrp,selling_price,quantity_available,storage_condition,status,rack_location,created_at,created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,'ACTIVE','RACK-DEFAULT',NOW(),$12)`,
            [batchId, pharmacyId, medicineId, supplierId, batchNumber, mfgDate, expDate, price, Number(item.mrp), quantity, med.rows[0].storage_condition ?? 'ROOM_TEMPERATURE', userOf(request).sub],
          );
        }
        await client.query(
          `INSERT INTO stock_movements (id,pharmacy_id,batch_id,medicine_id,movement_type,quantity,previous_quantity,new_quantity,reference_type,reference_id,reason,performed_by,created_at)
           VALUES ($1,$2,$3,$4,'PURCHASE_INTAKE',$5,$6,$7,'PURCHASE_INVOICE',$8,$9,$10,NOW())`,
          [newId(), pharmacyId, batchId, medicineId, quantity, previous, newQuantity, purchaseId, `Purchase invoice intake: ${invoiceNumber}`, userOf(request).sub],
        );
      }
      await client.query('COMMIT');
      const supplierName = await app.db.query('SELECT name FROM suppliers WHERE id=$1', [supplierId]);
      return send(reply, { ...purchase.rows[0], supplier_name: supplierName.rows[0]?.name, item_count: items.length }, 'Purchase invoice recorded successfully', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/purchases', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT p.*,s.name AS supplier_name,(SELECT count(*) FROM purchase_items i WHERE i.purchase_id=p.id) AS item_count
       FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.pharmacy_id=$1 ORDER BY p.invoice_date DESC`,
      [requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Purchases retrieved');
  });
  app.get('/api/v1/purchases/:id', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT p.*,s.name AS supplier_name,(SELECT count(*) FROM purchase_items i WHERE i.purchase_id=p.id) AS item_count
       FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1 AND p.pharmacy_id=$2`,
      [paramsOf(request).id, requirePharmacy(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Purchase not found: ${paramsOf(request).id}`);
    return send(reply, result.rows[0], 'Purchase retrieved');
  });

  app.post('/api/v1/drugtrace/notices', auth, async (request, reply) => {
    requireRole(request, 'ROLE_PHARMACIST', 'ROLE_PHARMACY_ADMIN', 'ROLE_SYSTEM_ADMIN');
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    if (!Array.isArray(b.affectedBatches) || b.affectedBatches.length === 0) throw new HttpError(400, 'VALIDATION_FAILED', 'affectedBatches must be a non-empty array');
    const noticeNumber = required(b, 'noticeNumber');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const duplicate = await client.query('SELECT 1 FROM regulatory_notices WHERE notice_number=$1', [noticeNumber]);
      if (duplicate.rowCount) throw new HttpError(422, 'NOTICE_ALREADY_EXISTS', `A regulatory notice with number '${noticeNumber}' has already been recorded`);
      const noticeId = newId();
      await client.query(
        `INSERT INTO regulatory_notices (id,notice_number,issuing_authority,title,description,issue_date,medicine_name,affected_batches,severity,status,created_at,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',NOW(),$10)`,
        [noticeId, noticeNumber, required(b, 'issuingAuthority'), required(b, 'title'), required(b, 'description'), required(b, 'issueDate'), required(b, 'medicineName'), b.affectedBatches.map((batch) => String(batch).trim()).join(','), b.severity ?? 'HIGH', userOf(request).sub],
      );
      let matchedCount = 0;
      for (const batchNumber of b.affectedBatches as unknown[]) {
        const batches = await client.query('SELECT * FROM inventory_batches WHERE pharmacy_id=$1 AND batch_number=$2 FOR UPDATE', [pharmacyId, String(batchNumber).trim()]);
        for (const batch of batches.rows) {
          const quantity = Number(batch.quantity_available);
          await client.query("UPDATE inventory_batches SET status='RECALLED',quantity_quarantined=quantity_quarantined+$1,quantity_available=0,updated_at=NOW() WHERE id=$2", [quantity, batch.id]);
          await client.query(
            `INSERT INTO recalled_batches (id,notice_id,pharmacy_id,batch_id,batch_number,recall_status,units_isolated,action_taken,created_at)
             VALUES ($1,$2,$3,$4,$5,'QUARANTINED',$6,$7,NOW())`,
            [newId(), noticeId, pharmacyId, batch.id, batch.batch_number, quantity, `Quarantined via DrugTrace notice: ${noticeNumber}`],
          );
          await client.query(
            `INSERT INTO stock_movements (id,pharmacy_id,batch_id,medicine_id,movement_type,quantity,previous_quantity,new_quantity,reference_type,reference_id,reason,performed_by,created_at)
             VALUES ($1,$2,$3,$4,'RECALL_QUARANTINE',$5,$6,0,'REGULATORY_RECALL',$7,$8,$9,NOW())`,
            [newId(), pharmacyId, batch.id, batch.medicine_id, -quantity, quantity, noticeId, `Regulatory Recall Quarantine by ${b.issuingAuthority}`, userOf(request).sub],
          );
          matchedCount += 1;
        }
      }
      await client.query('COMMIT');
      return send(reply, { id: noticeId, noticeNumber, issuingAuthority: b.issuingAuthority, title: b.title, description: b.description, issueDate: b.issueDate, medicineName: b.medicineName, affectedBatches: b.affectedBatches, severity: b.severity ?? 'HIGH', status: 'ACTIVE', matchedBatchCount: matchedCount, createdAt: new Date().toISOString() }, 'Regulatory notice processed and matching batches quarantined', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/drugtrace/notices', auth, async (_request, reply) => {
    const result = await app.db.query('SELECT * FROM regulatory_notices ORDER BY created_at DESC');
    return send(reply, result.rows.map((row) => ({ ...row, affected_batches: String(row.affected_batches).split(',') })), 'Notices retrieved');
  });
  app.get('/api/v1/drugtrace/recalled-batches', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM recalled_batches WHERE pharmacy_id=$1 ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Recalled batches retrieved');
  });

  app.get('/api/v1/expiry/alerts', auth, async (request, reply) => {
    const days = Number(queryOf(request).withinDays ?? 90);
    if (!Number.isInteger(days) || days < 0) throw new HttpError(400, 'VALIDATION_FAILED', 'withinDays must be a non-negative integer');
    const result = await app.db.query(
      `SELECT id AS batch_id,medicine_id,batch_number,expiry_date,expiry_date-CURRENT_DATE AS days_to_expiry,
              quantity_available AS quantity,purchase_price,purchase_price*quantity_available AS financial_exposure
       FROM inventory_batches WHERE pharmacy_id=$1 AND status='ACTIVE' AND quantity_available>0
         AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+$2::integer ORDER BY expiry_date`,
      [requirePharmacy(request), days],
    );
    const rows = result.rows.map((row) => ({
      ...row,
      risk_tier: Number(row.days_to_expiry) <= 30 ? 'CRITICAL' : Number(row.days_to_expiry) <= 60 ? 'HIGH' : 'MEDIUM',
    }));
    return send(reply, rows, 'Expiry alerts retrieved');
  });
  app.get('/api/v1/expiry/financial-exposure', auth, async (request, reply) => {
    const withinDays = Number(queryOf(request).withinDays ?? 90);
    const result = await app.db.query(
      `SELECT expiry_date-CURRENT_DATE AS days_to_expiry,purchase_price*quantity_available AS exposure
       FROM inventory_batches WHERE pharmacy_id=$1 AND status='ACTIVE' AND quantity_available>0
         AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+$2::integer`,
      [requirePharmacy(request), withinDays],
    );
    const tiers: Record<string, number> = {};
    for (const row of result.rows) {
      const tier = Number(row.days_to_expiry) <= 30 ? 'CRITICAL' : Number(row.days_to_expiry) <= 60 ? 'HIGH' : 'MEDIUM';
      tiers[tier] = (tiers[tier] ?? 0) + Number(row.exposure);
    }
    return send(reply, {
      totalExposureRupees: result.rows.reduce((sum, row) => sum + Number(row.exposure), 0),
      byRiskTier: tiers,
      affectedBatches: result.rowCount,
      withinDays,
      asOfDate: new Date().toISOString().slice(0, 10),
    }, 'Financial exposure retrieved');
  });

  app.get('/api/v1/demand/reorder-point/:medicineId', auth, async (request, reply) => {
    const q = queryOf(request);
    const leadTime = Number(q.leadTimeDays ?? 5);
    const safety = Number(q.safetyStock ?? 20);
    const windowDays = Number(q.analysisWindowDays ?? 30);
    if ([leadTime, safety, windowDays].some((value) => !Number.isInteger(value) || value < 0) || windowDays === 0) {
      throw new HttpError(400, 'VALIDATION_FAILED', 'leadTimeDays, safetyStock, and analysisWindowDays must be valid non-negative integers');
    }
    const movements = await app.db.query('SELECT movement_type,quantity,created_at FROM stock_movements WHERE pharmacy_id=$1 AND medicine_id=$2', [requirePharmacy(request), paramsOf(request).medicineId]);
    const from = Date.now() - windowDays * 86400000;
    const sales = movements.rows.filter((row) => row.movement_type === 'SALE_DEDUCT' && new Date(row.created_at).getTime() > from);
    const totalSold = sales.reduce((sum, row) => sum + Math.abs(Number(row.quantity)), 0);
    const avgDaily = totalSold / windowDays;
    const reorderPoint = Math.ceil(avgDaily * leadTime) + safety;
    const currentStock = Math.max(0, movements.rows.reduce((stock, row) => {
      const qty = Math.abs(Number(row.quantity));
      if (['PURCHASE_INTAKE', 'SALE_RETURN', 'TRANSFER_IN'].includes(row.movement_type)) return stock + qty;
      if (['SALE_DEDUCT', 'TRANSFER_OUT', 'WRITE_OFF', 'RECALL_QUARANTINE'].includes(row.movement_type)) return stock - qty;
      return stock;
    }, 0));
    return send(reply, { medicineId: paramsOf(request).medicineId, avgDailyDemand: Math.round(avgDaily * 100) / 100, supplierLeadTimeDays: leadTime, safetyStock: safety, reorderPoint, currentStock, requiresReorder: currentStock <= reorderPoint, analysisWindowDays: windowDays }, 'Reorder recommendation calculated');
  });
  app.get('/api/v1/demand/sales-trend/:medicineId', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT created_at::date AS date,SUM(ABS(quantity))::int AS units_sold
       FROM stock_movements WHERE pharmacy_id=$1 AND medicine_id=$2 AND movement_type='SALE_DEDUCT'
         AND created_at>=NOW()-($3::integer * INTERVAL '1 day') GROUP BY created_at::date ORDER BY date`,
      [requirePharmacy(request), paramsOf(request).medicineId, Number(queryOf(request).days ?? 30)],
    );
    return send(reply, result.rows, 'Sales trend retrieved');
  });

  await registerWorkflowRoutes(app, auth);
}

async function registerWorkflowRoutes(app: FastifyInstance, auth: { preHandler: FastifyInstance['authenticate'] }) {
  app.get('/api/v1/inventory-truth/sessions', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM stock_count_sessions WHERE pharmacy_id=$1 ORDER BY session_date DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Stock count sessions retrieved');
  });
  app.post('/api/v1/inventory-truth/sessions', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const result = await app.db.query(
      `INSERT INTO stock_count_sessions (id,pharmacy_id,session_date,status,notes,conducted_by,created_at)
       VALUES ($1,$2,$3,'IN_PROGRESS',$4,$5,NOW()) RETURNING *`,
      [newId(), requirePharmacy(request), b.sessionDate ?? new Date().toISOString().slice(0, 10), b.notes ?? null, b.conductedBy ?? userOf(request).sub],
    );
    return send(reply, result.rows[0], 'Stock count session created');
  });
  app.get('/api/v1/inventory-truth/sessions/:sessionId', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM stock_count_sessions WHERE id=$1 AND pharmacy_id=$2', [paramsOf(request).sessionId, requirePharmacy(request)]);
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `StockCountSession not found: ${paramsOf(request).sessionId}`);
    return send(reply, result.rows[0], 'Stock count session retrieved');
  });
  app.post('/api/v1/inventory-truth/sessions/:sessionId/complete', auth, async (request, reply) => {
    const result = await app.db.query(
      `UPDATE stock_count_sessions SET status='COMPLETED',updated_at=NOW() WHERE id=$1 AND pharmacy_id=$2 RETURNING *`,
      [paramsOf(request).sessionId, requirePharmacy(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `StockCountSession not found: ${paramsOf(request).sessionId}`);
    return send(reply, result.rows[0], 'Stock count session completed');
  });
  app.post('/api/v1/inventory-truth/sessions/:sessionId/items', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const sessionId = paramsOf(request).sessionId;
    const expected = Number(b.expectedQuantity);
    const counted = Number(b.countedQuantity);
    if (![expected, counted].every(Number.isInteger) || expected < 0 || counted < 0) {
      throw new HttpError(400, 'VALIDATION_FAILED', 'Count quantities must be non-negative integers');
    }
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const session = await client.query('SELECT id FROM stock_count_sessions WHERE id=$1 AND pharmacy_id=$2', [sessionId, requirePharmacy(request)]);
      if (!session.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `StockCountSession not found: ${sessionId}`);
      const item = await client.query(
        `INSERT INTO stock_count_items (id,session_id,batch_id,expected_quantity,counted_quantity,notes,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW()) RETURNING *`,
        [newId(), sessionId, required(b, 'batchId'), expected, counted, b.notes ?? null],
      );
      if (counted !== expected) {
        await client.query(
          `INSERT INTO stock_discrepancies (id,session_id,batch_id,discrepancy_quantity,resolution_status,created_at)
           VALUES ($1,$2,$3,$4,'UNRESOLVED',NOW())`,
          [newId(), sessionId, b.batchId, counted - expected],
        );
      }
      await client.query('COMMIT');
      return send(reply, item.rows[0], 'Count item recorded');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/inventory-truth/sessions/:sessionId/items', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT i.* FROM stock_count_items i JOIN stock_count_sessions s ON s.id=i.session_id
       WHERE i.session_id=$1 AND s.pharmacy_id=$2`,
      [paramsOf(request).sessionId, requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Count items retrieved');
  });
  app.get('/api/v1/inventory-truth/sessions/:sessionId/discrepancies', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT d.* FROM stock_discrepancies d JOIN stock_count_sessions s ON s.id=d.session_id
       WHERE d.session_id=$1 AND s.pharmacy_id=$2`,
      [paramsOf(request).sessionId, requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Discrepancies retrieved');
  });
  app.get('/api/v1/inventory-truth/discrepancies/unresolved', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT d.* FROM stock_discrepancies d JOIN stock_count_sessions s ON s.id=d.session_id
       WHERE s.pharmacy_id=$1 AND d.resolution_status='UNRESOLVED'`,
      [requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Unresolved discrepancies retrieved');
  });
  app.patch('/api/v1/inventory-truth/discrepancies/:discrepancyId/resolve', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const status = required(b, 'status');
    if (!['RESOLVED', 'APPROVED', 'REJECTED'].includes(status)) throw new HttpError(400, 'VALIDATION_FAILED', 'Invalid discrepancy resolution status');
    const result = await app.db.query(
      `UPDATE stock_discrepancies d SET resolution_status=$1,resolution_notes=$2,resolved_by=$3,resolved_at=NOW(),updated_at=NOW()
       FROM stock_count_sessions s WHERE d.session_id=s.id AND s.pharmacy_id=$4 AND d.id=$5 RETURNING d.*`,
      [status, required(b, 'resolutionNotes'), b.resolvedBy ?? userOf(request).sub, requirePharmacy(request), paramsOf(request).discrepancyId],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `StockDiscrepancy not found: ${paramsOf(request).discrepancyId}`);
    return send(reply, result.rows[0], 'Discrepancy resolved');
  });

  app.post('/api/v1/storage/temperature-logs', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const temp = Number(b.temperatureCelsius);
    if (!Number.isFinite(temp)) throw new HttpError(400, 'VALIDATION_FAILED', 'temperatureCelsius must be numeric');
    const min = b.minThreshold === undefined || b.minThreshold === '' ? null : Number(b.minThreshold);
    const max = b.maxThreshold === undefined || b.maxThreshold === '' ? null : Number(b.maxThreshold);
    const excursion = (min !== null && temp < min) || (max !== null && temp > max);
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const log = await client.query(
        `INSERT INTO temperature_logs (id,pharmacy_id,location_name,temperature_celsius,min_threshold,max_threshold,is_excursion,logged_at,logged_by,notes,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),$8,$9,NOW()) RETURNING *`,
        [newId(), requirePharmacy(request), required(b, 'location'), temp, min, max, excursion, b.loggedBy ?? userOf(request).sub, b.notes ?? null],
      );
      if (excursion) {
        await client.query(
          `INSERT INTO storage_incidents (id,pharmacy_id,temperature_log_id,description,severity,status,created_at)
           VALUES ($1,$2,$3,$4,'HIGH','OPEN',NOW())`,
          [newId(), requirePharmacy(request), log.rows[0].id, `Temperature excursion detected at ${b.location}: ${temp.toFixed(1)}°C (threshold: ${(min ?? 0).toFixed(1)}-${(max ?? 999).toFixed(1)}°C)`],
        );
      }
      await client.query('COMMIT');
      return send(reply, log.rows[0], 'Temperature logged');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/storage/temperature-logs', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM temperature_logs WHERE pharmacy_id=$1 ORDER BY logged_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Temperature logs retrieved');
  });
  app.get('/api/v1/storage/temperature-logs/excursions', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM temperature_logs WHERE pharmacy_id=$1 AND is_excursion=TRUE ORDER BY logged_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Temperature excursions retrieved');
  });
  app.get('/api/v1/storage/incidents/open', auth, async (request, reply) => {
    const result = await app.db.query("SELECT * FROM storage_incidents WHERE pharmacy_id=$1 AND status='OPEN' ORDER BY created_at DESC", [requirePharmacy(request)]);
    return send(reply, result.rows, 'Open incidents retrieved');
  });
  app.patch('/api/v1/storage/incidents/:incidentId/resolve', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const result = await app.db.query(
      `UPDATE storage_incidents SET corrective_action=$1,status='RESOLVED',resolved_by=$2,resolved_at=NOW(),updated_at=NOW()
       WHERE id=$3 AND pharmacy_id=$4 RETURNING *`,
      [required(b, 'correctiveAction'), b.resolvedBy ?? userOf(request).sub, paramsOf(request).incidentId, requirePharmacy(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `StorageIncident not found: ${paramsOf(request).incidentId}`);
    return send(reply, result.rows[0], 'Incident resolved');
  });

  app.post('/api/v1/network/listings', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const quantity = Number(b.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new HttpError(400, 'VALIDATION_FAILED', 'quantity must be a positive integer');
    const result = await app.db.query(
      `INSERT INTO network_stock_listings (id,pharmacy_id,medicine_id,available_quantity,asking_price,is_active,notes,created_at,created_by)
       VALUES ($1,$2,$3,$4,$5,TRUE,$6,NOW(),$7) RETURNING *`,
      [newId(), requirePharmacy(request), required(b, 'medicineId'), quantity, b.askingPrice ?? null, b.notes ?? null, userOf(request).sub],
    );
    return send(reply, result.rows[0], 'Stock listing created');
  });
  app.get('/api/v1/network/listings/search', auth, async (request, reply) => {
    const medicineId = queryOf(request).medicineId;
    const result = medicineId
      ? await app.db.query('SELECT * FROM network_stock_listings WHERE is_active=TRUE AND medicine_id=$1 ORDER BY created_at DESC', [medicineId])
      : await app.db.query('SELECT * FROM network_stock_listings WHERE is_active=TRUE ORDER BY created_at DESC');
    return send(reply, result.rows, 'Network listings retrieved');
  });
  app.get('/api/v1/network/listings/mine', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM network_stock_listings WHERE pharmacy_id=$1 AND is_active=TRUE ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Your network listings retrieved');
  });
  app.delete('/api/v1/network/listings/:listingId', auth, async (request, reply) => {
    const result = await app.db.query('UPDATE network_stock_listings SET is_active=FALSE,updated_at=NOW() WHERE id=$1 AND pharmacy_id=$2 RETURNING *', [paramsOf(request).listingId, requirePharmacy(request)]);
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `NetworkStockListing not found: ${paramsOf(request).listingId}`);
    return send(reply, result.rows[0], 'Network listing deactivated');
  });
  app.post('/api/v1/network/transfers/request', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const quantity = Number(b.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new HttpError(400, 'VALIDATION_FAILED', 'quantity must be a positive integer');
    const result = await app.db.query(
      `INSERT INTO transfer_requests (id,source_pharmacy_id,destination_pharmacy_id,medicine_id,requested_quantity,status,request_notes,requested_by,created_at)
       VALUES ($1,$2,$3,$4,$5,'REQUESTED',$6,$7,NOW()) RETURNING *`,
      [newId(), required(b, 'sourcePharmacyId'), requirePharmacy(request), required(b, 'medicineId'), quantity, b.notes ?? null, b.requestedBy ?? userOf(request).sub],
    );
    return send(reply, result.rows[0], 'Transfer requested');
  });
  app.get('/api/v1/network/transfers/incoming', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM transfer_requests WHERE source_pharmacy_id=$1 ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Incoming transfer requests retrieved');
  });
  app.get('/api/v1/network/transfers/outgoing', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM transfer_requests WHERE destination_pharmacy_id=$1 ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Outgoing transfer requests retrieved');
  });
  app.patch('/api/v1/network/transfers/:transferId/status', auth, async (request, reply) => {
    const b = queryAndBody(request);
    const status = required(b, 'status').toUpperCase();
    if (!['APPROVED', 'REJECTED', 'DISPATCHED', 'RECEIVED'].includes(status)) throw new HttpError(400, 'VALIDATION_FAILED', 'Invalid transfer status');
    const fields = status === 'APPROVED' || status === 'REJECTED' ? ['approval_notes', 'approved_by']
      : status === 'DISPATCHED' ? ['dispatch_notes', 'dispatched_by'] : ['received_notes', 'received_by'];
    const values: unknown[] = [status, b.notes ?? null, b.actionBy ?? userOf(request).sub];
    let approvedColumn = '';
    if (status === 'APPROVED') {
      values.push(Number(b.approvedQuantity ?? 0));
      approvedColumn = `,approved_quantity=$${values.length}`;
    }
    values.push(paramsOf(request).transferId, requirePharmacy(request));
    const idParam = values.length - 1;
    const pharmacyParam = values.length;
    const result = await app.db.query(
      `UPDATE transfer_requests SET status=$1,${fields[0]}=$2,${fields[1]}=$3${approvedColumn},updated_at=NOW()
       WHERE id=$${idParam} AND (source_pharmacy_id=$${pharmacyParam} OR destination_pharmacy_id=$${pharmacyParam}) RETURNING *`,
      values,
    );
    if (!result.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `TransferRequest not found: ${paramsOf(request).transferId}`);
    return send(reply, result.rows[0], 'Transfer status updated');
  });

  app.get('/api/v1/copilot/history', auth, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM ai_copilot_queries WHERE pharmacy_id=$1 ORDER BY created_at DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Copilot history retrieved');
  });
  app.post('/api/v1/copilot/query', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    const prompt = typeof b.question === 'string' ? b.question.trim() : '';
    if (!prompt) throw new HttpError(400, 'VALIDATION_FAILED', 'question is required');
    const result = await app.db.query(
      `SELECT COUNT(*) FILTER (WHERE expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+30 AND status='ACTIVE') AS expiring_soon,
              COALESCE(SUM(purchase_price*quantity_available) FILTER (WHERE expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+90 AND status='ACTIVE'),0) AS expiry_exposure,
              COUNT(*) FILTER (WHERE status IN ('RECALLED','QUARANTINED')) AS blocked_batches
       FROM inventory_batches WHERE pharmacy_id=$1`,
      [pharmacyId],
    );
    const summary = result.rows[0];
    const answer = /expir/i.test(prompt)
      ? `${summary.expiring_soon} active batches expire within 30 days. Estimated 90-day expiry exposure: ₹${Number(summary.expiry_exposure).toFixed(2)}.`
      : /recall|quarantin/i.test(prompt)
        ? `${summary.blocked_batches} batches are recalled or quarantined in this pharmacy.`
        : `Operational summary: ${summary.expiring_soon} batches expire within 30 days; ${summary.blocked_batches} batches are recalled or quarantined. Estimated 90-day expiry exposure: ₹${Number(summary.expiry_exposure).toFixed(2)}.`;
    const audit = await app.db.query(
      `INSERT INTO ai_copilot_queries (id,pharmacy_id,query_text,response_text,success,model_used,created_at,created_by)
       VALUES ($1,$2,$3,$4,TRUE,'local-rules',NOW(),$5) RETURNING id,created_at`,
      [newId(), pharmacyId, prompt, answer, userOf(request).sub],
    );
    return send(reply, { answer, success: true, errorMessage: null, queryId: audit.rows[0].id }, 'Copilot query processed');
  });

  app.post('/api/v1/rxcheck/prescriptions', auth, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    if (!Array.isArray(b.items) || b.items.length === 0) throw new HttpError(400, 'VALIDATION_FAILED', 'items must be a non-empty array');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const prescriptionId = newId();
      const result = await client.query(
        `INSERT INTO prescriptions (id,pharmacy_id,patient_name,patient_phone,patient_address,doctor_name,doctor_reg_no,doctor_clinic,prescription_date,file_url,status,created_at,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING_VERIFICATION',NOW(),$11) RETURNING *`,
        [prescriptionId, pharmacyId, required(b, 'patientName'), b.patientPhone ?? null, b.patientAddress ?? null, required(b, 'doctorName'), required(b, 'doctorRegNo'), b.doctorClinic ?? null, required(b, 'prescriptionDate'), b.fileUrl ?? null, userOf(request).sub],
      );
      for (const item of b.items as JsonRecord[]) {
        await client.query(
          `INSERT INTO prescription_items (id,prescription_id,medicine_id,dosage_instructions,quantity_prescribed,created_at)
           VALUES ($1,$2,$3,$4,$5,NOW())`,
          [newId(), prescriptionId, required(item, 'medicineId'), required(item, 'dosageInstructions'), Number(item.quantityPrescribed)],
        );
      }
      await client.query('COMMIT');
      return send(reply, { ...result.rows[0], items: b.items }, 'Prescription registered successfully', 201);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/rxcheck/prescriptions', auth, async (request, reply) => {
    const result = await app.db.query(
      `SELECT p.*,COALESCE(json_agg(json_build_object('medicineId',i.medicine_id,'dosageInstructions',i.dosage_instructions,'quantityPrescribed',i.quantity_prescribed))
       FILTER (WHERE i.id IS NOT NULL),'[]') AS items
       FROM prescriptions p LEFT JOIN prescription_items i ON i.prescription_id=p.id
       WHERE p.pharmacy_id=$1 GROUP BY p.id ORDER BY p.prescription_date DESC`,
      [requirePharmacy(request)],
    );
    return send(reply, result.rows, 'Prescriptions retrieved');
  });
  app.post('/api/v1/rxcheck/prescriptions/:id/verify', { preHandler: [app.authenticate, async (request) => requireRole(request, 'ROLE_PHARMACIST')] }, async (request, reply) => {
    const pharmacyId = requirePharmacy(request);
    const b = bodyOf(request);
    const status = required(b, 'status').toUpperCase();
    if (!['VERIFIED', 'REJECTED'].includes(status)) throw new HttpError(400, 'VALIDATION_FAILED', 'status must be VERIFIED or REJECTED');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query('UPDATE prescriptions SET status=$1,updated_at=NOW() WHERE id=$2 AND pharmacy_id=$3 RETURNING *', [status, paramsOf(request).id, pharmacyId]);
      if (!updated.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `Prescription not found: ${paramsOf(request).id}`);
      await client.query(
        `INSERT INTO prescription_verifications (id,prescription_id,pharmacist_id,pharmacist_name,status,verification_notes,verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [newId(), updated.rows[0].id, userOf(request).userId, userOf(request).fullName, status, b.notes ?? null],
      );
      await client.query('COMMIT');
      return send(reply, updated.rows[0], 'Prescription verification status updated');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/v1/rxcheck/h1-register', { preHandler: [app.authenticate, async (request) => requireRole(request, 'ROLE_PHARMACIST', 'ROLE_PHARMACY_ADMIN', 'ROLE_AUDITOR')] }, async (request, reply) => {
    const result = await app.db.query('SELECT * FROM h1_dispensing_register WHERE pharmacy_id=$1 ORDER BY dispensing_date DESC', [requirePharmacy(request)]);
    return send(reply, result.rows, 'Schedule H1 register records retrieved');
  });

  app.post('/api/v1/identity/resolve', auth, async (request, reply) => {
    const b = bodyOf(request);
    const candidateName = required(b, 'candidateName');
    const candidateGeneric = typeof b.candidateGeneric === 'string' ? b.candidateGeneric : '';
    const candidateStrength = typeof b.candidateStrength === 'string' ? b.candidateStrength : '';
    const medicines = await app.db.query('SELECT id,brand_name,generic_name,strength FROM medicines');
    const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
    const similarity = (a: string, b: string) => {
      const left = normalize(a);
      const right = normalize(b);
      const width = right.length + 1;
      let previous = Array.from({ length: width }, (_unused, i) => i);
      for (let i = 1; i <= left.length; i++) {
        const current = [i];
        for (let j = 1; j <= right.length; j++) {
          current[j] = Math.min(
            (previous[j] ?? 0) + 1,
            (current[j - 1] ?? 0) + 1,
            (previous[j - 1] ?? 0) + (left[i - 1] === right[j - 1] ? 0 : 1),
          );
        }
        previous = current;
      }
      return 1 - (previous[right.length] ?? Math.max(left.length, right.length)) / Math.max(left.length, right.length, 1);
    };
    const ranked = medicines.rows.map((medicine) => {
      const nameScore = similarity(candidateName, String(medicine.brand_name));
      const genericScore = candidateGeneric ? similarity(candidateGeneric, String(medicine.generic_name)) : nameScore;
      const strengthScore = candidateStrength && medicine.strength
        ? (normalize(candidateStrength) === normalize(String(medicine.strength)) ? 1 : 0)
        : 1;
      return { medicine, score: nameScore * 0.6 + genericScore * 0.3 + strengthScore * 0.1 };
    }).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    let resolutionStatus = 'NEW_MEDICINE';
    let matchReason = 'Similarity below 60% threshold. Candidate eligible for new catalogue entry.';
    let match = null;
    let reviewQueueId: string | null = null;
    if (best && best.score >= 0.98) {
      resolutionStatus = 'EXACT_MATCH';
      matchReason = `Exact/High-fidelity match with ${best.medicine.brand_name} (${best.medicine.strength})`;
      match = best.medicine;
    } else if (best && best.score >= 0.85) {
      resolutionStatus = 'PROBABLE_MATCH';
      matchReason = `High similarity (${(best.score * 100).toFixed(1)}%) with catalogue medicine ${best.medicine.brand_name}`;
      match = best.medicine;
    } else if (best && best.score >= 0.6) {
      resolutionStatus = 'NEEDS_REVIEW';
      matchReason = `Moderate similarity (${(best.score * 100).toFixed(1)}%) with ${best.medicine.brand_name}. Flagged for pharmacist verification`;
      match = best.medicine;
      const queued = await app.db.query(
        `INSERT INTO medicine_review_queue (id,incoming_name,incoming_generic,incoming_strength,matched_medicine_id,match_score,match_reason,status,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',NOW()) RETURNING id`,
        [newId(), candidateName, candidateGeneric || null, candidateStrength || null, best.medicine.id, best.score, matchReason],
      );
      reviewQueueId = queued.rows[0].id;
    }
    return send(reply, {
      candidateName,
      resolutionStatus,
      matchScore: best?.score ?? 0,
      matchedMedicineId: match?.id ?? null,
      matchedBrandName: match?.brand_name ?? null,
      matchedGenericName: match?.generic_name ?? null,
      matchReason,
      reviewQueueId,
    }, 'Medicine resolved successfully');
  });
  app.get('/api/v1/identity/review-queue', { preHandler: [app.authenticate, async (request) => requireRole(request, 'ROLE_PHARMACIST', 'ROLE_PHARMACY_ADMIN')] }, async (_request, reply) => {
    const result = await app.db.query("SELECT * FROM medicine_review_queue WHERE status='PENDING' ORDER BY created_at");
    return send(reply, result.rows, 'Review queue retrieved');
  });
  app.post('/api/v1/identity/review-queue/:id/decide', { preHandler: [app.authenticate, async (request) => requireRole(request, 'ROLE_PHARMACIST', 'ROLE_PHARMACY_ADMIN')] }, async (request, reply) => {
    const b = bodyOf(request);
    const decision = required(b, 'decision').toUpperCase();
    const approved = decision === 'APPROVE_MERGE';
    if (!approved && decision !== 'REJECT_AS_NEW') throw new HttpError(400, 'VALIDATION_FAILED', 'decision must be APPROVE_MERGE or REJECT_AS_NEW');
    const client = await app.db.connect();
    try {
      await client.query('BEGIN');
      const item = await client.query('SELECT * FROM medicine_review_queue WHERE id=$1 FOR UPDATE', [paramsOf(request).id]);
      if (!item.rowCount) throw new HttpError(404, 'RESOURCE_NOT_FOUND', `MedicineReviewItem not found: ${paramsOf(request).id}`);
      const targetId = b.targetMedicineId ?? item.rows[0].matched_medicine_id;
      if (approved && targetId) {
        await client.query(
          `INSERT INTO medicine_aliases (id,medicine_id,alias_name,alias_type,created_at) VALUES ($1,$2,$3,'REVIEW_MERGE',NOW())`,
          [newId(), targetId, item.rows[0].incoming_name],
        );
      }
      const reason = b.notes
        ? `${item.rows[0].match_reason} | Pharmacist Note: ${String(b.notes)}`
        : item.rows[0].match_reason;
      const updated = await client.query(
        `UPDATE medicine_review_queue SET status=$1,reviewed_by=$2,reviewed_at=NOW(),match_reason=$3 WHERE id=$4 RETURNING *`,
        [approved ? 'APPROVED_MERGE' : 'REJECTED_AS_NEW', userOf(request).sub, reason, paramsOf(request).id],
      );
      await client.query('COMMIT');
      return send(reply, updated.rows[0], 'Decision recorded successfully');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
}
