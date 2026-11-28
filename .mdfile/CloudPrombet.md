Act as a Senior Application Security Engineer specializing in ASP.NET Core, Express APIs, ERP systems, and external financial/healthcare integrations.

Analyze and remediate **SEC-10: Live ZATCA/RSD Endpoint Scope and Authentication**.

**Phase 1 – Investigation**
1. Identify all ZATCA and RSD submission endpoints.
2. Identify all integration mode/configuration endpoints.
3. Trace each endpoint from React to Express/.NET and the external integration.
4. Identify authentication and authorization middleware.
5. Identify which user roles can execute live submissions or change integration modes.
6. Check whether frontend-only restrictions are being used.
7. Identify any endpoint accessible without server-side authorization.
8. Determine whether test and production environments are properly isolated.

**Phase 2 – Security Design**
- Require server-side authentication and authorization for all sensitive operations.
- Deny access by default.
- Apply least-privilege permissions.
- Separate integration configuration permissions from submission permissions.
- Restrict production mode changes to explicitly authorized administrators.
- Prevent ordinary cashiers from executing administrative integration operations.
- Validate company and branch scope server-side.
- Never trust user-supplied company, branch, or role values.
- Add audit logging for sensitive operations.
- Prevent duplicate submissions using idempotency controls where appropriate.
- Protect against CSRF where cookie-based authentication is used.

**Important JWT constraint:**
The actual .NET JWT issuer, audience, signing key, algorithm, and claims are not currently available in this repository.

Do not invent JWT configuration, create a local login system, or introduce authentication bypasses.

If authentication cannot yet be completed, clearly identify the affected endpoints and keep live operations disabled until real JWT validation is configured.

**Phase 3 – Testing**
Test:
- Unauthenticated access.
- Cashier attempting administrative operations.
- Unauthorized production submission.
- Unauthorized mode changes.
- Cross-company and cross-branch access.
- Direct API requests bypassing React restrictions.
- Duplicate submission attempts.
- Audit log completeness.

Use staging/test integrations only. Do not send real production submissions during security testing.

**Phase 4 – Deliverables**
Provide:
1. List of affected endpoints.
2. Before/after authorization matrix.
3. Vulnerabilities discovered.
4. Files changed.
5. Tests executed and results.
6. Remaining risks.
7. Confirmation that no live endpoint can be accessed without the required server-side authorization.

Do not mark SEC-10 as resolved until the actual authorization controls have been implemented and verified.