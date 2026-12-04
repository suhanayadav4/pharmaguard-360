# Software Requirements Specification (SRS) — PharmaGuard 360

> **Standard:** IEEE Std 830-1998 Format  
> **Project Title:** PharmaGuard 360 — Intelligent Pharmacy Risk Management and Regulatory Compliance Platform  
> **Academic Project:** Final-Year B.Tech Computer Science and Engineering Major Project  
> **Document Version:** 1.0.0  
> **Date:** November 2026  

---

## 1. Introduction

### 1.1 Purpose
This document provides a complete specification of the functional, non-functional, and regulatory requirements for **PharmaGuard 360**. It serves as the authoritative technical reference for developers, quality assurance engineers, project evaluators, and system auditors.

### 1.2 Project Scope
PharmaGuard 360 is a **Modular Monolithic** healthcare enterprise platform designed to transition retail pharmacy management from reactive billing and stock-keeping into proactive risk mitigation. The system focuses on:
* Batch-level medicine traceability and instant recall quarantine (**DrugTrace**).
* Prescription compliance checking and Schedule H1 dispensing register management (**RxCheck**).
* Near-expiry risk categorization and financial loss exposure calculation.
* Physical stock-to-database discrepancy detection and reconciliation (**Inventory Truth Engine**).
* Algorithmic duplicate medicine identity resolution and normalization.
* Privacy-preserving multi-pharmacy collaborative stock discovery and transfers.
* Cold-chain storage temperature monitoring and excursion logging.
* Secure, service-mediated operational querying via an **AI Copilot** (Google Gemini API).

### 1.3 Key Definitions & Acronyms
* **DrugTrace:** The subsystem responsible for ingesting regulatory recall alerts, identifying impacted inventory batches, and locking them from sale.
* **RxCheck:** The prescription verification engine enforcing Schedule H, H1, and X regulatory compliance rules.
* **Schedule H / H1 / X:** Drug schedules defined under the Indian Drugs and Cosmetics Rules, 1945, imposing strict prescription requirements and record-keeping mandates.
* **Sales Eligibility Engine:** The backend service layer that validates batch existence, expiry, recall status, and prescription clearance before authorizing a sale.
* **Inventory Truth Engine:** The reconciliation system comparing physical shelf counts against system-recorded stock to expose unexplained shrinkage.
* **RBAC:** Role-Based Access Control (`SYSTEM_ADMIN`, `PHARMACY_ADMIN`, `PHARMACIST`, `STAFF`, `AUDITOR`).
* **Tenant Isolation:** Architectural separation preventing one pharmacy from viewing or altering another pharmacy's inventory, financial, or customer data.

---

## 2. Overall Description

### 2.1 Product Perspective
PharmaGuard 360 operates as a self-contained modular web application. The backend is built in **Node.js/TypeScript** using **Fastify**, communicating via RESTful APIs with a **React.js** frontend. Data persistence is managed via **PostgreSQL** and the versioned SQL migration files.

```
┌────────────────────────────────────────────────────────┐
│                   React.js Frontend                    │
└──────────────────────────┬─────────────────────────────┘
                           │ HTTPS / REST (JSON)
┌──────────────────────────▼─────────────────────────────┐
│                 Fastify / Node.js Backend              │
│  ┌──────────────────────────────────────────────────┐  │
│  │ Security & Tenant Filter (JWT + PharmacyContext) │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Domain Service Modules (Inventory, Recalls, POS) │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Sales Eligibility Engine (Hard Backend Blocking) │  │
│  ├──────────────────────────────────────────────────┤  │
│  │ Read-only Operational Copilot                     │  │
│  └──────────────────────────────────────────────────┘  │
└──────────────┬──────────────────────────┬──────────────┘
               │ PostgreSQL driver        │ REST API
┌──────────────▼─────────────┐ ┌──────────▼──────────────┐
│    PostgreSQL Database     │ │   Google Gemini API     │
│ (Versioned SQL Migrations) │ │ (Optional integrations) │
└────────────────────────────┘ └─────────────────────────┘
```

### 2.2 User Roles & Permissions
1. **System Administrator:** Oversees platform health, registers new pharmacies, and manages global system configurations.
2. **Pharmacy Administrator:** Manages pharmacy staff, branch settings, supplier relationships, and return policies.
3. **Pharmacist:** Verifies prescriptions, reviews DrugTrace recall matches, conducts stock reconciliation, and dispenses restricted medicines.
4. **Pharmacy Staff (Counter Staff):** Operates Point of Sale (POS), performs physical inventory counts, and records incoming purchases.
5. **Auditor / Compliance Officer:** Read-only access to audit trails, Schedule H1 registers, recall response reports, and discrepancy histories.

---

## 3. Detailed Functional Requirements (The 10 Modules)

### Module 1: Smart Inventory Management
* **FR-INV-01 (Batch-Level Tracking):** The system shall track medicine inventory strictly at the batch level, storing Batch Number, Manufacturing Date, Expiry Date, MRP, Purchase Cost, and Available Quantity.
* **FR-INV-02 (Stock In / Stock Out):** Every inventory adjustment must record a traceable movement in an immutable stock ledger.
* **FR-INV-03 (CSV/Excel Intake):** The system shall provide structured CSV/Excel batch import with validation.
* **FR-INV-04 (Supplier Management):** The system shall associate every purchase batch with an authorized supplier profile.

### Module 2: Medicine Identity Resolution Engine
* **FR-IDR-01 (Duplicate Detection):** The system shall identify duplicate catalogue entries based on brand name, generic formulation, strength (e.g., 500mg), and dosage form (e.g., Tablet).
* **FR-IDR-02 (Fuzzy String Matching):** The engine shall utilize Levenshtein Distance and Jaro-Winkler algorithms to score text similarity between medicine names.
* **FR-IDR-03 (Phonetic Normalization):** The engine shall use Soundex algorithms to detect look-alike/sound-alike (LASA) medicine brands.
* **FR-IDR-04 (Human Review Queue):** Catalogue matches falling between 60% and 85% confidence must be routed to a pharmacist review queue before merging.

### Module 3: DrugTrace — Medicine Recall & Batch Traceability
* **FR-REC-01 (Notice Ingestion):** The system shall allow authorized staff to upload regulatory recall circulars (PDF or text).
* **FR-REC-02 (AI Information Extraction):** The system shall extract recalled medicine brand, active substance, manufacturer, and affected batch numbers.
* **FR-REC-03 (Inventory Match Scoring):** The system shall search active inventory for matching batches and calculate an impact confidence score.
* **FR-REC-04 (Hard Backend Sales Blocking):** When a batch is flagged as `RECALLED` or `QUARANTINED`, the backend `SalesEligibilityEngine` must reject any sale transaction referencing that batch with HTTP 422 Unprocessable Entity.
* **FR-REC-05 (Audit & Notice Log):** Every recall action, batch quarantine, and notification acknowledgment must be recorded immutably.

### Module 4: RxCheck — Prescription Compliance & Verification
* **FR-RXC-01 (Schedule Classification):** The system shall flag medicines categorized under Schedule H, Schedule H1, and Schedule X.
* **FR-RXC-02 (Prescription Upload & Extraction):** The system shall ingest prescription scans/PDFs and extract doctor details, patient details, medicine names, strengths, and dosage instructions.
* **FR-RXC-03 (Pharmacist Verification Workflow):** AI-extracted prescription data must be approved by a verified pharmacist before associated restricted medicines can be dispensed.
* **FR-RXC-04 (Mandatory H1 Register):** Dispensing any Schedule H1 medicine must automatically log Date, Patient Name & Address, Prescriber Name & Address, Drug Name, Batch Number, and Quantity in compliance with Drugs and Cosmetics Rules.

### Module 5: Expiry & Financial Intelligence
* **FR-EXP-01 (Near-Expiry Tiering):** The system shall categorize batches into risk tiers: Critical (< 30 days), High Risk (31–60 days), Medium Risk (61–90 days).
* **FR-EXP-02 (Financial Exposure Calculation):** The system shall compute potential financial loss as $\text{Exposure} = \text{Remaining Units} \times \text{Purchase Cost}$.
* **FR-EXP-03 (Supplier Return Policy Engine):** The system shall cross-reference near-expiry stock against supplier-specific return windows (e.g., returnable within 60 days of expiry) and recommend immediate returns.

### Module 6: Inventory Truth Engine (Reconciliation)
* **FR-ITE-01 (Physical Count Sessions):** The system shall support blind and semi-blind physical stock count sessions.
* **FR-ITE-02 (Discrepancy Computation):** The system shall calculate variance: $\Delta = \text{Physical Count} - \text{System Expected Quantity}$.
* **FR-ITE-03 (Resolution Workflow):** Authorized managers must review discrepancies and record root-cause classifications (Theft, Damage, Misplacement, Administrative Error) before writing off stock.
* **FR-ITE-04 (Ledger Synchronization):** Approved adjustments must automatically post balancing transactions to the stock movement ledger.

### Module 7: Demand & Supply Intelligence
* **FR-DSI-01 (Sales Velocity Tracking):** The system shall compute Average Daily Demand (ADD) over 30, 60, and 90-day rolling windows.
* **FR-DSI-02 (Reorder Point Automation):** The system shall calculate Reorder Points using:
  $$\text{ROP} = (\text{Average Daily Demand} \times \text{Supplier Lead Time}) + \text{Safety Stock}$$
* **FR-DSI-03 (Stockout Warning):** If current stock falls below ROP, the system shall generate an automated purchase requisition alert.

### Module 8: Multi-Pharmacy Network
* **FR-NET-01 (Opt-In Stock Visibility):** Pharmacies may opt to publish surplus or slow-moving stock quantities to the regional network.
* **FR-NET-02 (Strict Privacy Guard):** Participating pharmacies shall never see another pharmacy's total inventory, customer records, pricing margins, or sales volumes.
* **FR-NET-03 (Transfer Requisition):** A requesting pharmacy may submit a stock transfer request to a supplying pharmacy.
* **FR-NET-04 (Transfer Handshake):** Transfers must follow a four-stage state machine: `REQUESTED` $\rightarrow$ `APPROVED & RESERVED` $\rightarrow$ `DISPATCHED` $\rightarrow$ `RECEIVED & COMMITTED`. Both pharmacies' inventory ledgers must update atomically upon confirmation.

### Module 9: Cold Chain & Storage Monitoring
* **FR-STR-01 (Temperature Logging):** The system shall support manual logging or batch CSV uploads of refrigerator and room temperature readings.
* **FR-STR-02 (Excursion Detection):** If readings breach configured thresholds (e.g., outside $2^\circ\text{C} - 8^\circ\text{C}$ for cold storage), the system shall flag a storage excursion incident.
* **FR-STR-03 (Corrective Action Logging):** Affected batches stored in the compromised zone must be flagged for quality inspection until corrective action is documented.

### Module 10: PharmaGuard AI Copilot
* **FR-COP-01 (Natural Language Inquiries):** Authorized users can query platform data using natural language (e.g., "Which batches of Amoxicillin expire next month?").
* **FR-COP-02 (Permission Guardrail):** The Copilot service must enforce the user's role and pharmacy tenant boundaries before dispatching any queries.
* **FR-COP-03 (Deterministic Backend Execution):** The AI model must NOT be granted direct SQL write access. The Node.js service executes verified queries and uses Gemini to synthesize user explanations.

---

## 4. Non-Functional Requirements (NFRs)

### 4.1 Security & Data Isolation
* **NFR-SEC-01:** All passwords must be hashed using BCrypt with a minimum cost factor of 12.
* **NFR-SEC-02:** All endpoints must be secured using stateless JSON Web Tokens (JWT) with RSA or HMAC-SHA256 signatures.
* **NFR-SEC-03 (Tenant Isolation):** Every database query involving inventory, sales, prescriptions, or patients must filter strictly by `pharmacy_id`. Cross-pharmacy access attempts must be rejected with HTTP 403.

### 4.2 Concurrency & Transaction Safety
* **NFR-CON-01 (Optimistic Locking):** All inventory batch records must feature a `@Version` attribute to prevent double-dispensing during concurrent transactions.
* **NFR-CON-02 (ACID Guarantee):** Sales transactions, stock deductions, and ledger entries must execute within PostgreSQL transactions managed by the backend. If any step fails, all mutations must roll back completely.

### 4.3 Performance & Availability
* **NFR-PER-01:** Health check and liveness endpoints (`/api/v1/health`) must respond within 50ms.
* **NFR-PER-02:** Sales eligibility validation must complete within 200ms under standard operational load.
* **NFR-PER-03:** The Node.js PostgreSQL connection pool must be sized appropriately for deployment load and release connections reliably.

### 4.4 Auditability & Compliance
* **NFR-AUD-01:** Every state modification (user creation, recall quarantine, prescription verification, stock adjustment) must generate an immutable entry in the `audit_logs` table containing timestamp, user identity, pharmacy identity, IP address, previous value, and new value.
