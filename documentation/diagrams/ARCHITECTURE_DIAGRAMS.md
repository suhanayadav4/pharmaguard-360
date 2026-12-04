# PharmaGuard 360 — Architecture & Workflow Diagrams

> **Document Type:** System Architecture and UML Interaction Diagrams  
> **Target Audience:** System Architects, Developers, and Technical Evaluators  
> **Specification Format:** GitHub Flavored Markdown with Mermaid Diagrams  

---

## 1. High-Level Modular Monolith Architecture

PharmaGuard 360 is built as a **Modular Monolith**. It unites domain modules into a single maintainable deployment unit while enforcing strict boundaries between modules.

```mermaid
graph TD
    Client["React.js Frontend (Tailwind CSS, Axios, Recharts)"]
    API_Gateway["Fastify REST API Layer (/api/v1/*)"]
    Sec_Filter["JWT Authentication & Tenant Context"]

    subgraph Core_Engine ["PharmaGuard 360 Core Backend Modules"]
        Auth_Mod["Auth & User Directory"]
        Inv_Mod["Smart Inventory & Movement Ledger"]
        DrugTrace_Mod["DrugTrace Recall System"]
        RxCheck_Mod["RxCheck Prescription Engine"]
        Truth_Mod["Inventory Truth Engine"]
        Expiry_Mod["Expiry & Financial Risk"]
        Network_Mod["Multi-Pharmacy Transfer Network"]
        Copilot_Mod["PharmaGuard AI Copilot Service"]
        Sales_Engine["Sales Eligibility Engine (Hard Backend Blocking)"]
    end

    subgraph Data_Layer ["Persistence & External Services"]
        PG_DB[("PostgreSQL Database (Versioned SQL Migrations)")]
        Gemini_API["Google Gemini API (Document & Copilot Processing)"]
        Audit_Store[("Immutable Audit Trail (audit_logs)")]
    end

    Client -->|HTTPS REST JSON| API_Gateway
    API_Gateway --> Sec_Filter
    Sec_Filter --> Core_Engine

    DrugTrace_Mod -->|Sets Restriction Status| Sales_Engine
    RxCheck_Mod -->|Verifies Prescription| Sales_Engine
    Sales_Engine -->|Authorizes Stock Deduction| Inv_Mod

    Copilot_Mod -->|Sanitized Structured Queries| Gemini_API
    Core_Engine -->|node-postgres connection pool| PG_DB
    Core_Engine -->|Captures Audit Events| Audit_Store
```

---

## 2. Sales Eligibility Engine (Hard Backend Blocking)

This sequence diagram illustrates how PharmaGuard 360 prevents illegal or recalled medicines from being sold. Frontend checks alone are insufficient; the backend service validates all compliance rules in an atomic transaction before committing the sale.

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Pharmacy Counter Staff
    participant POS as POS Frontend
    participant Gateway as REST Controller
    participant Eligibility as SalesEligibilityEngine
    participant DrugTrace as DrugTrace Module
    participant Inv as Inventory Service
    participant Audit as Audit Service
    participant DB as PostgreSQL Database

    Staff->>POS: Scan medicine batch barcode & submit sale
    POS->>Gateway: POST /api/v1/sales (batchId, quantity, prescriptionId)
    Gateway->>Eligibility: validateSaleEligibility(batchId, quantity, prescriptionId)
    
    Eligibility->>DB: Query Batch, Expiry, Status, & Available Quantity
    DB-->>Eligibility: Return Batch Record
    
    alt Batch is Expired or Insufficient Stock
        Eligibility-->>Gateway: Throw BusinessRuleViolationException(STOCK_INVALID)
        Gateway-->>POS: HTTP 422: Stock expired or insufficient
    else Batch is RECALLED or QUARANTINED in DrugTrace
        Eligibility->>DrugTrace: Check recall registry for Batch Number
        DrugTrace-->>Eligibility: Batch is RECALLED
        Eligibility->>Audit: Log unauthorized sale attempt (ALERT)
        Eligibility-->>Gateway: Throw BusinessRuleViolationException(RECALL_BLOCKED)
        Gateway-->>POS: HTTP 422: "Dispensing Blocked - Batch subject to official recall"
    else Prescription Required (Schedule H/H1/X) and Unapproved
        Eligibility-->>Gateway: Throw BusinessRuleViolationException(PRESCRIPTION_REQUIRED)
        Gateway-->>POS: HTTP 422: "Dispensing Blocked - Validated pharmacist approval required"
    else All Eligibility Criteria Passed
        Eligibility-->>Gateway: Eligibility Verified (OK)
        Gateway->>Inv: Deduct stock quantity atomically (@Version check)
        Inv->>DB: Update batch quantity & insert stock movement
        Gateway->>Audit: Record sale transaction & H1 register if applicable
        Gateway-->>POS: HTTP 200: Sale Approved & Receipt Generated
        POS-->>Staff: Dispense medicine to patient
    end
```

---

## 3. DrugTrace Medicine Recall Workflow

This sequence diagram illustrates the lifecycle of a medicine recall: from official notification ingestion to inventory batch matching and immediate point-of-sale blocking.

```mermaid
sequenceDiagram
    autonumber
    actor Officer as Regulatory / Pharmacist
    participant UI as DrugTrace Dashboard
    participant NoticeService as Regulatory Notice Service
    participant AI as Gemini Document Parser
    participant Matcher as Batch Matcher Engine
    participant DB as PostgreSQL Database
    participant Sales as Sales Eligibility Engine

    Officer->>UI: Upload official recall circular (PDF/Image)
    UI->>NoticeService: POST /api/v1/drugtrace/notices
    NoticeService->>AI: Extract Drug Name, Manufacturer, Batch Numbers & Severity
    AI-->>NoticeService: Structured JSON (Batches: ['B102', 'B104'], Drug: 'Paracetamol 500mg')
    
    NoticeService->>Matcher: Find matching batches in pharmacy inventory
    Matcher->>DB: Query active inventory matching batch numbers & drug name
    DB-->>Matcher: Found 2 matching batches (In Stock: 140 units)
    Matcher-->>UI: Display Affected Batches with Confidence Score (100%)
    
    Officer->>UI: Confirm and Authorize Quarantine
    UI->>NoticeService: POST /api/v1/drugtrace/quarantine (batchIds)
    NoticeService->>DB: Update batch status = 'RECALLED', available_qty = 0
    NoticeService->>Sales: Update in-memory cache / blocklist
    NoticeService->>DB: Record immutable audit log & notify counter staff
    NoticeService-->>UI: Confirmation: "Batches isolated and blocked from Point of Sale"
```

---

## 4. Multi-Pharmacy Stock Transfer Workflow

This diagram demonstrates how independent pharmacies securely discover surplus stock and complete stock transfers without exposing their full inventory or sales numbers to one another.

```mermaid
sequenceDiagram
    autonumber
    actor PharmB as Requesting Pharmacy (Pharmacy B)
    participant NetUI as Network Transfer Dashboard
    participant NetService as Multi-Pharmacy Network Service
    actor PharmA as Supplying Pharmacy (Pharmacy A)
    participant InvA as Pharmacy A Inventory
    participant InvB as Pharmacy B Inventory
    participant DB as PostgreSQL Database

    PharmA->>NetUI: Publish surplus batch (e.g., 50 units Amoxicillin, Opt-In)
    NetUI->>DB: Save network_stock_listing (pharmacy_a_id, qty, expiry)
    
    PharmB->>NetUI: Search network for "Amoxicillin"
    NetUI->>NetService: GET /api/v1/network/search
    NetService-->>NetUI: Returns available listings (Masking Pharmacy A private data)
    
    PharmB->>NetUI: Submit Transfer Request (30 units)
    NetUI->>NetService: POST /api/v1/network/transfers (from A to B)
    NetService-->>PharmA: Push Transfer Notification: "30 units requested by Pharmacy B"
    
    PharmA->>NetUI: Approve Transfer Request
    NetUI->>InvA: Reserve 30 units (status = 'RESERVED')
    InvA->>DB: Record debit stock movement (Transfer Out Pending)
    
    PharmA->>NetUI: Mark as Dispatched (with courier details)
    NetUI->>NetService: Update status = 'DISPATCHED'
    
    PharmB->>NetUI: Confirm Physical Delivery & Quality Check
    NetUI->>InvB: Ingest 30 units into Pharmacy B inventory
    InvB->>DB: Create new batch in Pharmacy B & credit stock movement
    NetService->>DB: Mark transfer status = 'COMPLETED'
    NetService-->>NetUI: Dual ledger reconciliation completed successfully
```
