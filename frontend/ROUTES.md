# API Routes for Frontend Integration

| Method | Path | Protect | Permission Required | Description |
| :--- | :--- | :--- | :--- | :--- |
| GET | `/health` | No | None | Health check |
| POST | `/api/auth/signup` | No | None | Signup |
| POST | `/api/auth/login` | No | None | Login |
| POST | `/api/auth/refresh` | No | None | Token refresh |
| POST | `/api/auth/logout` | No | None | Logout |
| POST | `/api/auth/forgot-password` | No | None | Forgot password |
| POST | `/api/auth/reset-password` | No | None | Reset password |
| POST | `/api/auth/auth/accept-invite` | No | None | Accept invite |
| POST | `/api/auth/users/invite` | Yes | `user:invite` | Invite user |
| POST | `/api/auth/users/invites/:id/resend` | Yes | `user:invite` | Resend invite |
| GET | `/api/auth/users` | Yes | `user:manage` | List users |
| PATCH | `/api/users/:id/deactivate` | Yes | `user:manage` | Deactivate user |
| PATCH | `/api/users/:id/reactivate` | Yes | `user:manage` | Reactivate user |
| PATCH | `/api/users/:id/role` | Yes | `user:manage` | Change role |
| POST | `/api/projects` | Yes | `project:create` | Create project |
| GET | `/api/projects` | Yes | `project:read` | List projects |
| GET | `/api/projects/:id` | Yes | `project:read` | Get project |
| PATCH | `/api/projects/:id` | Yes | `project:update` | Update project |
| DELETE | `/api/projects/:id` | Yes | `project:delete` | Delete project |
| POST | `/api/projects/:projectId/tasks` | Yes | `task:create` | Create task |
| GET | `/api/projects/:projectId/tasks` | Yes | `task:read` | List project tasks |
| GET | `/api/tasks/mine` | Yes | `task:read` | List my tasks |
| GET | `/api/tasks/:id` | Yes | `task:read` | Get task |
| PATCH | `/api/tasks/:id` | Yes | `task:update` | Update task |
| DELETE | `/api/tasks/:id` | Yes | `task:delete` | Delete task |
| GET | `/api/activity` | Yes | `user:manage` | Activity log |
| POST | `/api/activity/checkout` | Yes | `billing:manage` | Stripe Checkout |
| POST | `/api/activity/portal` | Yes | `billing:manage` | Stripe Portal |
| GET | `/api/projects/permissions` | Yes | `project:read` | Get effective permissions |
| GET | `/api/me` | Yes | None | Get session user info |
| POST | `/api/webhooks/stripe` | No | None | Stripe webhook |
EOF
