# PharmaGuard 360 — Database Schema & Data Dictionary

> **Primary Database:** PostgreSQL 15+  
> **Development Database:** PostgreSQL
> **Migration Engine:** Node.js runner applying the existing versioned SQL migrations
> **Baseline Version:** `V1__init_system_schema.sql`  

---

## 1. Database Design Philosophy

1. **UUID Primary Keys:** All major entities use 36-character UUID primary keys (`UUID` / `VARCHAR(36)`), eliminating enumerable ID security vulnerabilities and supporting distributed multi-tenant sharding.
2. **Strict Multi-Tenant Isolation:** All operational tables contain a mandatory `pharmacy_id` foreign key with dedicated B-Tree indices to ensure queries are partitioned per pharmacy.
3. **Optimistic Concurrency Control:** Tables managing transactional quantities (`inventory_batches`, `sales`, `transfers`) include a `version BIGINT` column used by Hibernate to prevent concurrent overselling.
4. **Immutable Audit Trails:** State changes are captured in `audit_logs` rather than silently mutating records without a traceable history.

---

## 2. Baseline Schema (Flyway V1 Migration)

The initial migration (`V1__init_system_schema.sql`) provisions platform metadata and core audit logging. The Node.js migration runner preserves the existing `flyway_schema_history` and skips versions already recorded as successful.

### 2.1 Table: `system_metadata`
Stores system configuration, platform health telemetry, and release information.

| Column | Data Type | Nullable | Description |
|---|---|---|---|
| `id` | `VARCHAR(36)` | NO | Primary key (UUID). |
| `key_name` | `VARCHAR(100)` | NO | Unique configuration or telemetry key. |
| `key_value` | `TEXT` | NO | Configuration value. |
| `description` | `VARCHAR(255)` | YES | Human-readable explanation. |
| `created_at` | `TIMESTAMP` | NO | Creation timestamp. |
| `updated_at` | `TIMESTAMP` | YES | Last update timestamp. |

---

### 2.2 Table: `audit_logs`
Implements Section 6D of the Technical Specification: an immutable audit ledger recording every user action, pharmacy identity, and state transition.

| Column | Data Type | Nullable | Description |
|---|---|---|---|
| `id` | `VARCHAR(36)` | NO | Primary key (UUID). |
| `pharmacy_id` | `VARCHAR(36)` | YES | Tenant pharmacy ID (null for platform-level actions). |
| `user_id` | `VARCHAR(36)` | YES | ID of the acting user. |
| `user_email` | `VARCHAR(150)` | YES | Email address for fast audit inspection. |
| `action` | `VARCHAR(100)` | NO | Action identifier (e.g., `RECALL_QUARANTINE`, `STOCK_DEDUCT`). |
| `entity_name` | `VARCHAR(100)` | NO | Affected entity type (e.g., `InventoryBatch`, `Sale`). |
| `entity_id` | `VARCHAR(36)` | YES | Primary key of the affected entity. |
| `previous_state` | `TEXT` | YES | JSON representation of state before modification. |
| `new_state` | `TEXT` | YES | JSON representation of state after modification. |
| `client_ip` | `VARCHAR(50)` | YES | IP address of the client request. |
| `created_at` | `TIMESTAMP` | NO | Timestamp of the event. |
| `created_by` | `VARCHAR(100)` | YES | Username or system principal. |
| `version` | `BIGINT` | YES | Version counter. |

**Indexes:**
* `idx_audit_pharmacy_id` on `audit_logs(pharmacy_id)`
* `idx_audit_action` on `audit_logs(action)`
* `idx_audit_created_at` on `audit_logs(created_at)`

---

## 3. Planned Schema Roadmap (Parts 2 to 7)

As development advances through subsequent parts, Flyway migrations will incrementally establish:

```
Part 2 (V2): Authentication & Tenancy
├── pharmacies
├── users
├── roles
├── user_roles
└── pharmacy_users

Part 3 (V3): Master Medicine Catalogue
├── medicines
├── manufacturers
├── dosage_forms
├── medicine_aliases
└── regulatory_schedules

Part 4 (V4): Smart Inventory & Movement
├── suppliers
├── inventory_batches
├── stock_movements (Immutable Ledger)
├── purchases
└── purchase_items

Part 5 (V5): DrugTrace & RxCheck
├── regulatory_notices
├── recalled_batches
├── prescriptions
├── prescription_items
├── prescription_verifications
└── h1_dispensing_register

Part 6 (V6): Inventory Truth & Expiry
├── stock_count_sessions
├── stock_count_items
├── stock_discrepancies
├── return_policies
└── expiry_alerts

Part 7 (V7): Pharmacy Network & Storage
├── network_stock_listings
├── transfer_requests
├── transfer_items
├── temperature_logs
└── storage_incidents
```
