# React Frontend - Multi-Tenant SaaS

## Setup Instructions

1.  **Backend Config**:
    Ensure the backend runs and supports the frontend by updating the CORS origins in `.env` (or `src/config/env.js` defaults):
    ```env
    CORS_ORIGINS=http://localhost:5173
    ```

2.  **Run Backend**:
    ```bash
    npm run dev
    ```

3.  **Run Frontend**:
    ```bash
    cd frontend
    npm install
    npm run dev
    ```

## Development Status
- **Implemented**: Project setup, Auth/Router architecture, Route definitions.
- **Pending**: Screen implementations, Permission hooks, State management.
- **Note**: Billing and Custom Roles routes are present in the backend but the frontend UI is "Coming soon" until billing/role-customization business logic is fully integrated and tested via the backend.

## Seed Script
The backend `scripts/seed-demo.js` can be executed to populate the test environment.
Login credentials will be printed upon execution.
EOF
