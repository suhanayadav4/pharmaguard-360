-- ============================================================
-- V7: Multi-Pharmacy Network, Cold Chain Storage, AI Copilot Logs
-- H2-compatible (VARCHAR(36) PKs, TIMESTAMP, no gen_random_uuid)
-- ============================================================

-- Network Stock Listings (pharmacies opting in to share stock)
CREATE TABLE IF NOT EXISTS network_stock_listings (
    id VARCHAR(36) PRIMARY KEY,
    pharmacy_id VARCHAR(36) NOT NULL,
    medicine_id VARCHAR(36) NOT NULL,
    available_quantity INT NOT NULL DEFAULT 0,
    asking_price DECIMAL(12,2),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Transfer Requests between pharmacies
CREATE TABLE IF NOT EXISTS transfer_requests (
    id VARCHAR(36) PRIMARY KEY,
    source_pharmacy_id VARCHAR(36) NOT NULL,
    destination_pharmacy_id VARCHAR(36) NOT NULL,
    medicine_id VARCHAR(36) NOT NULL,
    requested_quantity INT NOT NULL,
    approved_quantity INT,
    status VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
    request_notes TEXT,
    approval_notes TEXT,
    dispatch_notes TEXT,
    received_notes TEXT,
    requested_by VARCHAR(255),
    approved_by VARCHAR(255),
    dispatched_by VARCHAR(255),
    received_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Temperature Logs for Cold Chain monitoring
CREATE TABLE IF NOT EXISTS temperature_logs (
    id VARCHAR(36) PRIMARY KEY,
    pharmacy_id VARCHAR(36) NOT NULL,
    location_name VARCHAR(255) NOT NULL,
    temperature_celsius DECIMAL(5,2) NOT NULL,
    min_threshold DECIMAL(5,2),
    max_threshold DECIMAL(5,2),
    is_excursion BOOLEAN NOT NULL DEFAULT FALSE,
    logged_at TIMESTAMP NOT NULL,
    logged_by VARCHAR(255),
    notes TEXT,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- Storage Incidents recorded when excursions occur
CREATE TABLE IF NOT EXISTS storage_incidents (
    id VARCHAR(36) PRIMARY KEY,
    pharmacy_id VARCHAR(36) NOT NULL,
    temperature_log_id VARCHAR(36),
    description TEXT NOT NULL,
    corrective_action TEXT,
    severity VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    resolved_at TIMESTAMP,
    resolved_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP,
    created_by VARCHAR(100),
    updated_by VARCHAR(100),
    version BIGINT NOT NULL DEFAULT 0
);

-- AI Copilot Query Audit Log
CREATE TABLE IF NOT EXISTS ai_copilot_queries (
    id VARCHAR(36) PRIMARY KEY,
    pharmacy_id VARCHAR(36),
    query_text TEXT NOT NULL,
    response_text TEXT,
    intent_detected VARCHAR(100),
    tokens_used INT,
    model_used VARCHAR(100),
    success BOOLEAN NOT NULL DEFAULT FALSE,
    error_message TEXT,
    created_at TIMESTAMP NOT NULL,
    created_by VARCHAR(100)
);
