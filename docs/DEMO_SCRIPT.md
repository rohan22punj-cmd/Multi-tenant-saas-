# Product Demo Script (60-90 Seconds)

## Pre-Recording Checklist
- [ ] Wake up the Render service by opening the live URL once.
- [ ] Use a clean browser profile (no extensions/history).
- [ ] Zoom browser to 125% for better visibility.
- [ ] Hide bookmarks and browser toolbar.
- [ ] Test audio levels (keep it clear and steady).

## Scenes

| Time | Scene | Action | Speech |
| :--- | :--- | :--- | :--- |
| 0:00 | Intro | Show the Landing/Login page. | "This is a Multi-Tenant SaaS platform where many companies share one backend, but their data remains completely isolated." |
| 0:10 | Multi-Tenancy | Open two windows side-by-side. Window 1: Login as Acme Admin. Window 2: Login as Globex Admin. | "Notice both Acme and Globex have a 'Website Redesign' project, but the tasks and data are entirely unique to each organization." |
| 0:25 | Isolation Test | Copy the URL of Acme's project. Paste it into Globex's browser window. | "Even if I have the direct link to another company's project, the system returns a 404. Isolation is enforced at the database layer." |
| 0:40 | RBAC in Action | Switch Acme window to a 'Viewer' user. Try to find the 'Delete' button. | "The UI adapts to user roles. As a Viewer, the delete button is hidden, and direct API attempts are rejected with a 403 Forbidden." |
| 0:55 | Team Management | Navigate to the Team page as Acme Admin. Click 'Invite' and enter an email. | "Admins can easily invite teammates and assign roles. The system generates a secure, one-time invitation link." |
| 1:10 | Tech & Security | Show the GitHub README, Green CI Badge, and Swagger Docs. | "The platform is built with Node.js and MongoDB, featuring automated tenant scoping, hashed tokens, and a robust CI/CD pipeline." |
| 1:25 | Outro | Show a "Coming Soon" for Stripe/Pro upgrade (planned feature). | "Coming next: integrated Stripe billing for plan-based limits. Thanks for watching." |

## Export Settings for LinkedIn
- **Format**: MP4 (H.264).
- **Resolution**: 1080p (1920x1080).
- **File Size**: Keep under 100MB for fast loading.
- **Thumbnail**: A split-screen shot of the two different companies' dashboards.
