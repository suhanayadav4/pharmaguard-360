# PharmaGuard 360

> **Intelligent Pharmacy Risk Management & Compliance Platform**  
> *Final-Year B.Tech Computer Science and Engineering Major Project*

---

## 1. Project Overview

**PharmaGuard 360** is an intelligent pharmacy risk management and regulatory compliance platform engineered to transform retail pharmacy operations from reactive mitigation to proactive risk prevention. 

Unlike traditional pharmacy billing or POS software, PharmaGuard 360 focuses on:
- Batch-level medicine traceability and instant recall containment (**DrugTrace**).
- Prescription-aware compliance and dispensing verification (**RxCheck**).
- Near-expiry financial exposure intelligence and return policy optimization.
- Physical-to-system stock reconciliation (**Inventory Truth Engine**).
- Collaborative stock discovery and secure pharmacy-to-pharmacy transfers.
- AI-assisted invoice and prescription extraction with human-in-the-loop review.
- Operational intelligence queryable via a secure **PharmaGuard AI Copilot**.

---

## 2. Technology Stack

### Backend
- **Runtime & Language:** Node.js 20+ / TypeScript
- **Framework:** Fastify 5
- **Database:** PostgreSQL
- **Data Access:** `pg` (node-postgres)
- **Authentication:** JWT and bcrypt
- **Database Migrations:** Node runner using the existing versioned SQL migrations
- **API Documentation:** OpenAPI 3 / Swagger UI

### Frontend
- **Framework:** React.js + Vite
- **Styling:** Tailwind CSS + Lucide Icons
- **State & HTTP:** Axios, Context API / TanStack Query
- **Visualizations:** Recharts

### AI & Services
- **Copilot:** Local, read-only operational summaries

---

## 3. Project Structure

```text
PharmaGuard/
│
├── backend/                       # Fastify / TypeScript API
│   ├── src/node/                  # API, routes, and PostgreSQL migration runner
│   ├── src/main/resources/        # Versioned SQL migration history
│   └── package.json               # Node dependencies and scripts
│
├── frontend/                      # React.js application
│
├── documentation/                 # Technical project documentation
│   ├── requirements/              # Functional & non-functional requirements
│   ├── database/                  # ER diagrams and schema specifications
│   ├── api/                       # OpenAPI specifications and Postman collections
│   └── diagrams/                  # System architecture, UML, and sequence diagrams
│
├── PROJECT_EXECUTION_ROADMAP_AND_SUMMARY.md # Master 8-Part roadmap and execution ledger
├── README.md                      # Project overview
└── .gitignore                     # Git ignore rules
```

---

## 4. 8-Part Development Roadmap

PharmaGuard 360 is engineered systematically across 8 distinct phases:

1. **Part 1:** Architectural foundation, API contracts, error handling, auditing, OpenAPI/Swagger & health verification. *(Executed)*
2. **Part 2:** Multi-Tenant Pharmacy Management, User Directory & JWT/RBAC.
3. **Part 3:** Master Medicine Catalogue, Regulatory Status Registry & Identity Resolution Engine (Fuzzy Matching & Deduplication).
4. **Part 4:** Smart Inventory Management, Batch-Level Traceability, Supplier Management & Immutable Stock Movement Ledger.
5. **Part 5:** DrugTrace (Medicine Recall & Hard Backend Sales Blocking) & RxCheck (Prescription Compliance & H1 Register).
6. **Part 6:** Inventory Truth Engine (Reconciliation & Discrepancies), Expiry/Financial Risk Intelligence & Demand/Reorder Analytics.
7. **Part 7:** Multi-Pharmacy Collaborative Network, Storage Temperature Monitoring & local operational Copilot.
8. **Part 8:** React Frontend UI, End-to-End System Integration, Security/Concurrency Testing & Final Viva/Project Documentation.

For complete execution records, architectural decisions, and testing guides, see:
[`PROJECT_EXECUTION_ROADMAP_AND_SUMMARY.md`](./PROJECT_EXECUTION_ROADMAP_AND_SUMMARY.md)

---

## 5. Quick Start (Backend)

### Prerequisites
- **Node.js 20+** (`node --version`)
- **PostgreSQL 15+**

### Running the Application

```bash
# Copy backend/.env.example to backend/.env and set DATABASE_URL and JWT_SECRET.

# Install dependencies from the repository root
npm --prefix backend install

# Apply the existing versioned PostgreSQL migrations
npm --prefix backend run migrate

# Start the API
npm --prefix backend run dev
```

On the first visit, use **Set up your pharmacy** to create a pharmacy administrator account. Later visits can use **Sign in**. A new database has no inventory batches; add medicines and stock before expecting inventory rows.

### Interactive API Documentation (Swagger)
Once started, visit:
- **Swagger UI:** [http://localhost:3001/swagger-ui.html](http://localhost:3001/swagger-ui.html)
- **OpenAPI JSON:** [http://localhost:3001/v3/api-docs](http://localhost:3001/v3/api-docs)
- **Health Check:** [http://localhost:3001/api/v1/health](http://localhost:3001/api/v1/health)
- **System Status:** [http://localhost:3001/api/v1/system/status](http://localhost:3001/api/v1/system/status)
