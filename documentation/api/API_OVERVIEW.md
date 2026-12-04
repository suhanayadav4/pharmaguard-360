# PharmaGuard 360 — REST API Specification & Developer Guide

> **Base URL:** `http://localhost:3001/api/v1`
> **API Version:** 1.0.0  
> **Default Encoding:** UTF-8  
> **Content-Type:** `application/json`  
> **Backend:** Node.js / TypeScript with Fastify

---

## 1. General API Principles

All RESTful endpoints in PharmaGuard 360 follow uniform request and response contracts.

### 1.1 Success Response Envelope (`ApiResponse<T>`)
Every successful API request returns an HTTP 2xx status code and wraps the payload inside a uniform envelope:

```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": { ... },
  "statusCode": 200,
  "timestamp": "2026-11-18T03:00:00.000Z"
}
```

### 1.2 Error Response Envelope (`ApiError`)
When a request fails, the API returns a structured error object indicating the exact error code and field-level validation breakdowns:

```json
{
  "success": false,
  "message": "Validation failed on one or more fields",
  "data": {
    "errorCode": "VALIDATION_FAILED",
    "message": "Request validation failed on one or more fields",
    "path": "/api/v1/purchases",
    "validationErrors": {
      "batchNumber": "Batch number must not be blank",
      "expiryDate": "Expiry date must be in the future"
    },
    "timestamp": "2026-11-18T03:00:00.000Z"
  },
  "statusCode": 400,
  "timestamp": "2026-11-18T03:00:00.000Z"
}
```

### 1.3 HTTP Status Code Mapping Matrix

| Status Code | Meaning | When It Is Used in PharmaGuard 360 |
|---|---|---|
| **200 OK** | Success | Successful `GET`, `PUT`, or standard query. |
| **201 Created** | Created | Successful resource creation (`POST`), e.g., new batch intake, new pharmacy. |
| **400 Bad Request** | Bad Input | Malformed JSON or DTO validation failures (`@NotNull`, `@Size`, etc.). |
| **401 Unauthorized** | Unauthenticated | Missing or expired JWT token. |
| **403 Forbidden** | Access Denied | Insufficient role permissions or cross-pharmacy data isolation violation (`PharmacyIsolationException`). |
| **404 Not Found** | Missing Resource | Entity ID does not exist in the database (`ResourceNotFoundException`). |
| **422 Unprocessable** | Business Rule Violation | Request syntax is valid, but violates clinical, pharmacy, or regulatory rules (e.g., selling recalled stock or expired medicine). |
| **500 Server Error** | Internal Error | Unhandled server error. Stack trace is sanitized to prevent leakage. |

---

## 2. Authentication & Headers

Protected endpoints require the standard HTTP Bearer token header:

```http
Authorization: Bearer <JWT_ACCESS_TOKEN>
Content-Type: application/json
```

### First-run pharmacy setup

Use the public setup endpoint to create a pharmacy and its administrator account in one transaction. The response includes a JWT used for protected endpoints.

* **Endpoint:** `POST /api/v1/auth/setup`
* **Request:** `fullName`, `email`, `password` (at least 8 characters), `pharmacyName`, `licenseNumber`, `contactEmail`, `contactPhone`, `address`, `city`, `state`, and `postalCode`.
* **Subsequent sign-in:** `POST /api/v1/auth/login` with `email` and `password`.

---

## 3. Implemented Endpoints (Part 1 Foundation)

### 3.1 Service Liveness Probe
Checks if the PharmaGuard API is running and accessible.

* **Endpoint:** `GET /api/v1/health`
* **Security:** Public
* **Response (HTTP 200):**
```json
{
  "success": true,
  "message": "Service is healthy and operating normally",
  "data": {
    "status": "UP",
    "service": "pharmaguard-backend",
    "environment": "dev",
    "timestamp": "2026-11-18T03:19:35.485Z"
  },
  "statusCode": 200,
  "timestamp": "2026-11-18T03:19:35.485Z"
}
```

---

### 3.2 System Diagnostics & Telemetry
Returns operational telemetry including Node.js memory stats, the active environment, uptime, and PostgreSQL connection details.

* **Endpoint:** `GET /api/v1/system/status`
* **Security:** Public (Can be restricted to `SYSTEM_ADMIN` in production)
* **Response (HTTP 200):**
```json
{
  "success": true,
  "message": "System diagnostics retrieved successfully",
  "data": {
    "applicationName": "pharmaguard-backend",
    "version": "1.0.0",
    "nodeVersion": "v22.0.0",
    "activeProfiles": [
      "dev"
    ],
    "uptimeSeconds": 42,
    "memory": {
      "usedMb": 118,
      "freeMb": 138,
      "totalAllocatedMb": 256,
      "maxAvailableMb": 16384
    },
    "database": {
      "status": "CONNECTED",
      "productName": "PostgreSQL",
      "productVersion": "PostgreSQL 16",
      "databaseName": "pharmaguard",
      "driverName": "node-postgres"
    },
    "timestamp": "2026-11-18T03:19:40.123Z"
  },
  "statusCode": 200,
  "timestamp": "2026-11-18T03:19:40.123Z"
}
```

---

## 4. Interactive Swagger UI & OpenAPI Specification

PharmaGuard 360 exposes interactive Swagger documentation and an OpenAPI 3 specification.

* **Swagger UI Web Sandbox:** [http://localhost:3001/swagger-ui.html](http://localhost:3001/swagger-ui.html)
* **OpenAPI 3 Raw JSON Spec:** [http://localhost:3001/v3/api-docs](http://localhost:3001/v3/api-docs)

You can test endpoints, inspect schemas, and verify response formats directly from your browser.
