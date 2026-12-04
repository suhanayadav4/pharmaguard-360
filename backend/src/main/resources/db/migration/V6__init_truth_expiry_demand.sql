-- ============================================================
-- V6: Inventory Truth Engine, Expiry Risk, Demand Analytics
-- H2-compatible (VARCHAR(36) PKs, TIMESTAMP, no gen_random_uuid)
-- ============================================================

-- Stock Count Sessions
CREATE TABLE IF NOT EXISTS stock_count_sessions (
    id VARCHAR(36) PRIMARY KEY,
    pharmacy_id VARCHAR(36) NOT NULL,
    session_date DATE NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'IN_PROGRESS',
    notes TEXT,
    conducted_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Stock Count Items (individual batch counts within a session)
CREATE TABLE IF NOT EXISTS stock_count_items (
    id VARCHAR(36) PRIMARY KEY,
    session_id VARCHAR(36) NOT NULL,
    batch_id VARCHAR(36) NOT NULL,
    expected_quantity INT NOT NULL DEFAULT 0,
    counted_quantity INT NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Stock Discrepancies detected during count sessions
CREATE TABLE IF NOT EXISTS stock_discrepancies (
    id VARCHAR(36) PRIMARY KEY,
    session_id VARCHAR(36) NOT NULL,
    batch_id VARCHAR(36) NOT NULL,
    discrepancy_quantity INT NOT NULL,
    resolution_status VARCHAR(30) NOT NULL DEFAULT 'UNRESOLVED',
    resolution_notes TEXT,
    resolved_by VARCHAR(255),
    resolved_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Supplier Return Policies
CREATE TABLE IF NOT EXISTS supplier_return_policies (
    id VARCHAR(36) PRIMARY KEY,
    supplier_id VARCHAR(36) NOT NULL,
    return_window_days INT NOT NULL DEFAULT 30,
    accepts_expired BOOLEAN NOT NULL DEFAULT FALSE,
    min_days_before_expiry INT NOT NULL DEFAULT 60,
    notes TEXT,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);
