# PharmaGuard 360 — Project Execution Roadmap & Master Technical Summary

> **Document Type:** Master Architectural Specification & Implementation Ledger  
> **Project Name:** PharmaGuard 360  
> **Academic Domain:** Final-Year B.Tech CSE Major Project  
> **Core Domain:** Healthcare Technology, Pharmacy Risk Management & Regulatory Compliance  
> **Target Audience:** Development Team, Project Evaluators, Viva Examiners, and External LLMs  

> **Current implementation note:** The active API is implemented in Node.js/TypeScript with Fastify and PostgreSQL. The Java/Spring implementation details later in this execution ledger describe the original build history; the Java source tree and Maven build have been removed. The PostgreSQL schema and versioned SQL migrations are retained. The API's Copilot implementation is local and read-only.

---

## 1. Executive Summary & Vision

**PharmaGuard 360** is an enterprise-grade pharmacy risk management and regulatory compliance platform engineered on a **Modular Monolithic Architecture** using **Node.js/TypeScript**, **Fastify**, **PostgreSQL**, and **React.js**.

Traditional pharmacy management tools operate reactively as basic billing and inventory counters. In contrast, **PharmaGuard 360** acts as a proactive risk mitigation system that identifies and halts compliance risks before they cause patient harm or regulatory penalties.

### The 10 Planned Business Modules
1. **Smart Inventory Management:** Batch-level inventory, stock tracking, and supplier integration.
2. **Medicine Identity Resolution Engine:** Deduplication, normalization, and phonetic/fuzzy matching.
3. **DrugTrace (Recall & Traceability):** Regulatory notice ingestion, batch matching, and hard backend sales blocking.
4. **RxCheck (Prescription Compliance):** Schedule H/H1/X compliance workflows, H1 register, and pharmacist approvals.
5. **Expiry & Financial Intelligence:** Near-expiry risk, financial exposure calculation, and return policy optimization.
6. **Inventory Truth Engine:** Physical-to-system stock count reconciliation and discrepancy audit trails.
7. **Demand & Supply Intelligence:** Sales velocity tracking, lead time analysis, safety stock, and reorder point forecasting.
8. **Multi-Pharmacy Network:** Controlled, privacy-preserving inter-pharmacy stock discovery and transfers.
9. **Storage & Compliance Monitoring:** Cold-chain temperature logging, excursion alerts, and corrective action logging.
10. **PharmaGuard AI Copilot:** Secure, read-only operational summaries computed within the Node.js API.

---

## 2. The 8-Part Development & Execution Plan

To ensure structured, test-driven development, the complete lifecycle of PharmaGuard 360 is partitioned into **8 comprehensive execution parts**:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                               PHARMAGUARD 360 - 8 PARTS                                │
├────────────┬─────────────────────────────────────────────────┬─────────────────────────┤
│ Part       │ Title & Scope                                   │ Status                  │
├────────────┼─────────────────────────────────────────────────┼─────────────────────────┤
│ **Part 1** │ Architectural Foundation & Core Infrastructure  │ [x] EXECUTED & VERIFIED │
│ **Part 2** │ Authentication, Multi-Tenancy & Isolation (JWT) │ [ ] Pending             │
│ **Part 3** │ Master Medicine Catalogue & Identity Resolution │ [ ] Pending             │
│ **Part 4** │ Smart Inventory, Batches & Movement Ledger      │ [ ] Pending             │
│ **Part 5** │ DrugTrace (Recalls) & RxCheck (Prescription)    │ [ ] Pending             │
│ **Part 6** │ Inventory Truth, Expiry & Demand Analytics      │ [ ] Pending             │
│ **Part 7** │ Multi-Pharmacy Network, Cold Chain & AI Copilot │ [ ] Pending             │
│ **Part 8** │ React Frontend, E2E Integration & Testing       │ [ ] Pending             │
└────────────┴─────────────────────────────────────────────────┴─────────────────────────┘
```

---

### Detailed Scope of Each Part

#### Part 1: Architectural Foundation, Environment & Core Infrastructure *(Current)*
- Maven modular monolith workspace setup with Java 17 and Spring Boot 3.3.x.
- Global API envelope (`ApiResponse<T>`, `ApiError`, `PageResponse<T>`).
- Centralized exception interception (`GlobalExceptionHandler`) handling 400, 404, 422 (Business Rule Violations), 403 (Cross-Tenant Violations), and 500.
- Base persistence abstractions (`BaseEntity` with UUID, `AuditableEntity` with JPA Auditing and optimistic locking `@Version`).
- SpringDoc OpenAPI 3 / Swagger documentation and interactive testing sandbox.
- Dual-profile configuration (`dev` with in-memory H2, `prod` with PostgreSQL connection pool).
- Baseline Flyway migration (`V1__init_system_schema.sql`).
- Liveness and telemetry diagnostics endpoints (`/api/v1/health`, `/api/v1/system/status`).

#### Part 2: Authentication, Multi-Tenancy & Pharmacy Data Isolation
- Entities: `User`, `Role`, `Pharmacy`, `PharmacyUser`.
- Spring Security 6 filter chain with stateless JWT authentication.
- Role-Based Access Control (RBAC): `SYSTEM_ADMIN`, `PHARMACY_ADMIN`, `PHARMACIST`, `STAFF`, `AUDITOR`.
- Multi-tenant boundary enforcement via `PharmacyContextHolder` (ThreadLocal) to guarantee one pharmacy cannot access another pharmacy's private records.

#### Part 3: Master Medicine Catalogue & Identity Resolution Engine
- Entities: `Medicine`, `Manufacturer`, `DosageForm`, `MedicineAlias`, `RegulatorySchedule`.
- Master medicine CRUD APIs, schedule classification (Schedule H, H1, X, OTC, Narcotic).
- Identity Resolution Engine: Fuzzy string matching (Levenshtein, Jaro-Winkler) and phonetic hashing (Soundex) to eliminate duplicate brands and formulations.
- Human review queue for uncertain matches.

#### Part 4: Smart Inventory, Batch-Level Traceability & Movement Ledger
- Entities: `InventoryBatch`, `Supplier`, `Purchase`, `PurchaseItem`, `StockMovement`.
- Batch-level tracking: batch numbers, manufacturing dates, expiry dates, purchase costs, MRPs, and storage conditions.
- Immutable Stock Movement Ledger: Every stock change (intake, sale, adjustment, return, write-off) produces an immutable debit/credit transaction record.
- CSV/Excel inventory import with validation.

#### Part 5: DrugTrace (Recall System) & RxCheck (Prescription Compliance)
- **DrugTrace:** Regulatory recall notice ingestion, AI extraction of affected batches, confidence scoring, batch status lockdown (`RECALLED`, `QUARANTINED`, `PROHIBITED`).
- **Hard Backend Sales Blocking:** The `SalesEligibilityEngine` stops sales of blocked or recalled batches at the service layer, preventing bypass via direct API calls.
- **RxCheck:** Ingestion of prescription records, Schedule H/H1/X compliance validation, pharmacist approval workflow, and mandatory Schedule H1 dispensing register.

#### Part 6: Inventory Truth Engine, Expiry Risk & Demand Forecasting
- **Inventory Truth Engine:** Physical stock count auditing, discrepancy detection ($Expected - Physical$), resolution workflows, and shrinkage tracking.
- **Expiry Intelligence:** Near-expiry risk categorization, financial exposure calculations ($Exposure = Units \times Cost$), and supplier return eligibility analyzer.
- **Demand Intelligence:** Sales velocity tracking, lead time monitoring, safety stock formulas, and automated Reorder Point ($ROP = ADD \times LeadTime + SafetyStock$).

#### Part 7: Multi-Pharmacy Network, Storage Monitoring & Gemini AI Copilot
- **Multi-Pharmacy Network:** Controlled stock sharing, inter-pharmacy inventory discovery, transfer requisition, source approval, dispatch, and receiving ledger updates.
- **Storage Monitoring:** Temperature logging, excursion detection (e.g., cold chain $2^\circ\text{C}-8^\circ\text{C}$ violations), and incident corrective action logs.
- **PharmaGuard AI Copilot:** Natural language query processor backed by Google Gemini API, mediated strictly through Java services without granting direct database access to the LLM.

#### Part 8: React Frontend, System Integration & Final Documentation
- Responsive React.js frontend built with Tailwind CSS, Lucide Icons, and Recharts.
- Module dashboards: Inventory, DrugTrace, RxCheck, POS/Billing, Cold Chain, and AI Copilot.
- End-to-end integration with Spring Boot REST APIs.
- Comprehensive concurrency tests (preventing race conditions during simultaneous stock sales).
- Complete academic artifacts: ER diagrams, UML class and sequence diagrams, Postman collections, and viva presentation documentation.

---

## 3. Part 1 Detailed Technical Execution Report

### 3.1 Objectives Achieved
1. Initialized clean Git repository and established standardized folder structure (`backend`, `frontend`, `documentation`).
2. Configured Spring Boot 3.3.x backend on Java 17 LTS with Maven build lifecycle.
3. Created the complete domain-driven package structure aligned with the project specification.
4. Implemented standardized API response contracts and error payloads.
5. Engineered centralized exception handling covering validation, not found, cross-tenant isolation, and business rule violations.
6. Implemented JPA auditing and optimistic locking base entities to prevent concurrency anomalies.
7. Configured OpenAPI 3 / Swagger documentation and Web MVC CORS mappings.
8. Configured zero-dependency local development via H2 and production-ready PostgreSQL with Flyway database migrations.
9. Built health and telemetry diagnostics endpoints and verified everything with automated tests.

---

### 3.2 Directory Structure Created

```text
PharmaGuard/
│
├── .gitignore                                 # Git ignore rules for Java, Maven, React, Secrets
├── README.md                                  # Project overview and quickstart guide
├── PROJECT_EXECUTION_ROADMAP_AND_SUMMARY.md   # This master technical roadmap and execution ledger
│
├── documentation/                             # Architecture and project artifacts
│   ├── api/
│   │   └── API_OVERVIEW.md                    # REST API specification, envelopes & status matrix
│   ├── database/
│   │   └── SCHEMA_OVERVIEW.md                 # Data dictionary, Flyway migrations & entity blueprint
│   ├── diagrams/
│   │   └── ARCHITECTURE_DIAGRAMS.md           # Mermaid system, recall, sales & transfer diagrams
│   └── requirements/
│       └── SRS_PharmaGuard360.md              # IEEE 830 Software Requirements Specification
│
├── frontend/                                  # React.js application workspace
│
└── backend/                                   # Spring Boot application
    ├── pom.xml                                # Maven build specification (Java 17, Spring Boot 3.3.5)
    ├── settings.xml                           # Local build settings
    │
    └── src/
        ├── main/
        │   ├── java/com/pharmaguard/
        │   │   ├── PharmaGuardApplication.java# Main application entry point
        │   │   │
        │   │   ├── common/                    # Shared foundation utilities
        │   │   │   ├── api/
        │   │   │   │   ├── ApiResponse.java   # Standard JSON response envelope
        │   │   │   │   ├── ApiError.java      # Structured error payload
        │   │   │   │   └── PageResponse.java  # Generic paginated collection response
        │   │   │   │
        │   │   │   ├── exception/
        │   │   │   │   ├── GlobalExceptionHandler.java        # RestControllerAdvice
        │   │   │   │   ├── ResourceNotFoundException.java     # 404 handler
        │   │   │   │   ├── BusinessRuleViolationException.java# 422 business rule handler
        │   │   │   │   └── PharmacyIsolationException.java    # 403 cross-tenant handler
        │   │   │   │
        │   │   │   ├── entity/
        │   │   │   │   ├── BaseEntity.java        # UUID primary key base class
        │   │   │   │   └── AuditableEntity.java   # Auditing timestamps & @Version counter
        │   │   │   │
        │   │   │   └── config/
        │   │   │       ├── OpenApiConfig.java     # Swagger 3 & JWT scheme configuration
        │   │   │       ├── JpaAuditingConfig.java # Automated entity auditing provider
        │   │   │       └── WebConfig.java         # CORS mappings for React frontend
        │   │   │
        │   │   ├── system/                    # Platform diagnostics & liveness
        │   │   │   ├── HealthController.java  # REST controller (/api/v1/health, /api/v1/system/status)
        │   │   │   ├── SystemStatusService.java # Gathers JVM, uptime & DB diagnostics
        │   │   │   └── dto/
        │   │   │       ├── HealthResponse.java
        │   │   │       └── SystemStatusResponse.java
        │   │   │
        │   │   └── [domain package markers]   # Domain-driven architecture modules:
        │   │       ├── ai/package-info.java
        │   │       ├── audit/package-info.java
        │   │       ├── auth/package-info.java
        │   │       ├── demand/package-info.java
        │   │       ├── document/package-info.java
        │   │       ├── drugtrace/package-info.java
        │   │       ├── eligibility/package-info.java
        │   │       ├── expiry/package-info.java
        │   │       ├── identity/package-info.java
        │   │       ├── inventory/package-info.java
        │   │       ├── inventorytruth/package-info.java
        │   │       ├── medicine/package-info.java
        │   │       ├── network/package-info.java
        │   │       ├── notification/package-info.java
        │   │       ├── pharmacy/package-info.java
        │   │       ├── prescription/package-info.java
        │   │       ├── purchase/package-info.java
        │   │       ├── returns/package-info.java
        │   │       ├── sales/package-info.java
        │   │       ├── storage/package-info.java
        │   │       ├── supplier/package-info.java
        │   │       └── user/package-info.java
        │   │
        │   └── resources/
        │       ├── application.yml            # Core common properties
        │       ├── application-dev.yml        # Development profile (H2 in-memory DB)
        │       ├── application-prod.yml       # Production profile (PostgreSQL datasource)
        │       └── db/migration/
        │           └── V1__init_system_schema.sql # Baseline Flyway migration
        │
        └── test/
            └── java/com/pharmaguard/
                ├── PharmaGuardApplicationTests.java # Context loading test
                ├── HealthControllerTest.java        # WebMvc test for API responses
                └── GlobalExceptionHandlerTest.java  # Unit tests for exception contracts
```

---

### 3.3 Key Architectural Decisions & Engineering Rationale

#### 1. Uniform API Envelope (`ApiResponse<T>`)
- **Problem:** Inconsistent JSON responses make frontend error handling brittle and error-prone.
- **Solution:** Every endpoint across all modules returns:
  ```json
  {
    "success": true,
    "message": "Service is healthy and operating normally",
    "data": { ... },
    "statusCode": 200,
    "timestamp": "2026-11-18T03:00:00Z"
  }
  ```

#### 2. Domain-Specific HTTP Status Codes & Exception Mapping
- **Problem:** Generic 500 errors obscure whether an issue was a client mistake, a missing record, or a regulatory violation.
- **Solution:** `GlobalExceptionHandler` maps domain exceptions cleanly:
  - `MethodArgumentNotValidException` $\rightarrow$ **400 Bad Request** with field-level error mapping.
  - `ResourceNotFoundException` $\rightarrow$ **404 Not Found**.
  - `BusinessRuleViolationException` $\rightarrow$ **422 Unprocessable Entity** (used for DrugTrace recalls and dispensing rule blocks).
  - `PharmacyIsolationException` $\rightarrow$ **403 Forbidden** (alerts to cross-tenant data access attempts).
  - `Exception` $\rightarrow$ **500 Internal Server Error** (sanitized response protecting stack trace leaks).

#### 3. Concurrency Protection & JPA Auditing (`AuditableEntity`)
- **Problem:** In retail pharmacies, two counters might sell the last units of a medicine batch simultaneously, causing negative stock.
- **Solution:** `AuditableEntity` includes `@Version Long version`. Hibernate uses optimistic locking to reject stale concurrent updates, ensuring race conditions are intercepted at the database transaction level.

#### 4. Dual-Profile Database Strategy
- **Problem:** Local development often stalls if PostgreSQL is not yet installed or running.
- **Solution:** 
  - `dev` profile uses in-memory H2 with PostgreSQL compatibility mode, enabling instant local runs and unit testing.
  - `prod` profile connects to PostgreSQL with HikariCP connection pooling and Flyway database migrations.

---

### 3.4 Verification & Testing

The Part 1 implementation includes automated tests:
1. **`PharmaGuardApplicationTests`:** Asserts the complete Spring Boot 3 context boots cleanly.
2. **`HealthControllerTest`:** Validates that the `/api/v1/health` endpoint conforms to the `ApiResponse` contract.
3. **`GlobalExceptionHandlerTest`:** Validates that custom business exceptions produce proper HTTP status codes (404, 422, 403).

---

### 3.5 Quick Start Guide

#### Running with Development Profile (Zero Database Setup Required)
```bash
cd backend
mvn spring-boot:run -Dspring-boot.run.profiles=dev
```

#### Accessing Interactive Swagger Documentation
Open your browser and navigate to:
- **Swagger UI:** `http://localhost:8081/swagger-ui.html`
- **OpenAPI Schema:** `http://localhost:8081/v3/api-docs`
- **Health Endpoint:** `http://localhost:8081/api/v1/health`
- **System Status:** `http://localhost:8081/api/v1/system/status`
- **H2 Web Console:** `http://localhost:8081/h2-console` (JDBC URL: `jdbc:h2:mem:pharmaguard_dev`)

---

### 3.6 Viva & Technical Interview Questions (Part 1 Focus)

**Q1: Why did you choose a Modular Monolith over Microservices for PharmaGuard 360?**  
*Answer:* A modular monolith provides clean domain boundaries and high maintainability without the network latency, distributed transaction complexity, and deployment overhead of microservices. In pharmacy operations, atomic database transactions across inventory, sales, and audit ledgers are critical, which is straightforward to maintain with ACID transactions in a modular monolith.

**Q2: Why use HTTP 422 Unprocessable Entity instead of 400 Bad Request for business rule violations?**  
*Answer:* HTTP 400 indicates malformed syntax (e.g., bad JSON format). HTTP 422 (RFC 4918) indicates that the syntax is well-formed, but the semantic instructions cannot be processed due to business or regulatory rules—such as attempting to sell a batch that has been recalled by DrugTrace.

**Q3: How does the platform prevent concurrency issues when dispensing stock?**  
*Answer:* We introduced an optimistic locking version counter (`@Version Long version`) inside `AuditableEntity`. When concurrent transactions attempt to modify the same batch quantity, Hibernate detects version divergence and raises an `OptimisticLockException`, preventing inventory overselling.

---

## 4. Next Milestone: Part 2 Execution Plan

With Part 1 verified, the project is ready for **Part 2: Authentication, Multi-Tenancy & Pharmacy Data Isolation**:
- Implement `User`, `Role`, `Pharmacy`, and `PharmacyUser` JPA entities.
- Configure Spring Security 6 with stateless JWT Bearer token authentication.
- Create user registration, login, and token refresh endpoints.
- Build `PharmacyContextHolder` (ThreadLocal context) to enforce strict pharmacy-level tenant isolation across all service queries.
