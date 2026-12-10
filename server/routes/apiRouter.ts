import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { dbManager, getDbConfigFromEnv } from '../mysqlDatabase';
import { accountingService } from '../services/accountingService';
import { authService } from '../services/authService';
import { generateToken, isOpaqueSessionToken, isTokenRevoked, revokeToken, verifyToken } from '../services/tokenService';
import {
  apiRateLimiter,
  authRateLimiter,
  filterExpensesForActor,
  filterNotificationsForActor,
  filterServiceTicketsForActor,
  isAssignedServiceTicket,
  requireGlobalApiAuth,
  sanitizeAclConfigForActor,
  sanitizeEmployeesForActor,
  sanitizeProjectsForActor,
  sanitizeSettingsForCustomer,
  scrubClientErrorMessage
} from '../middleware/security';
import {
  decryptSecret,
  encryptSecret,
  formatSmtpError,
  isValidEmailAddress,
  normalizeAppPassword,
  sendConfiguredEmail,
  SmtpSecurity,
  validateEmailConfigInput,
  verifyAndSendTestEmail
} from '../services/emailService';

export const apiRouter = Router();

// Initialize DB Manager
dbManager.init().catch(err => {
  console.warn('[DB Manager] Startup notice connecting to MySQL:', err?.message || err);
});

// Role-based helper functions
export function isCustomerUser(user: any): boolean {
  if (!user) return false;
  const accountType = String(user.accountType || '').toUpperCase();
  const role = String(user.role || '').toUpperCase();
  return accountType === 'CUSTOMER' || role === 'CUSTOMER' || role === 'CLIENT';
}

export function isStaffOrAdminUser(user: any): boolean {
  if (!user) return false;
  const accountType = String(user.accountType || '').toUpperCase();
  const role = String(user.role || '').toUpperCase();
  if (accountType === 'ADMIN' || accountType === 'EMPLOYEE') return true;
  if (role === 'ADMIN' || role === 'SUPER ADMIN') return true;
  const allowed = [
    'PROJECT MANAGER', 'SITE ENGINEER', 'TECHNICIAN', 'QUALITY INSPECTOR',
    'FIELD EXECUTIVE', 'OPERATIONS', 'SOLAR TECHNICIAN', 'ENGINEER',
    'SALES EXECUTIVE', 'HR MANAGER', 'ACCOUNTANT', 'EMPLOYEE'
  ];
  return allowed.includes(role);
}

export function isAdminOrHrUser(user: any): boolean {
  if (!user) return false;
  const roleUpper = String(user.role || '').trim().toUpperCase();
  return ['ADMIN', 'SUPER ADMIN', 'HR MANAGER'].includes(roleUpper);
}

async function getCustomerScopeContextNode(user: any): Promise<{ customerIds: Set<string>; projectIds: Set<string>; userId: string }> {
  const userId = String(user?.id || '').trim();
  const actorCustId = String(user?.customerId || user?.linkedEntityId || '').trim();
  const actorEmail = String(user?.email || '').trim().toLowerCase();
  const customerIds = new Set<string>();
  if (actorCustId) customerIds.add(actorCustId);

  const [customers, projects] = await Promise.all([
    dbManager.getCustomers().catch(() => []),
    dbManager.getProjects().catch(() => [])
  ]);

  if (actorEmail) {
    for (const c of customers) {
      if (String(c?.email || '').trim().toLowerCase() === actorEmail && c?.id) {
        customerIds.add(String(c.id).trim());
      }
    }
  }

  const projectIds = new Set<string>();
  for (const p of projects) {
    const cid = String(p?.customerId || '').trim();
    if (cid && customerIds.has(cid) && p?.id) {
      projectIds.add(String(p.id).trim());
    }
  }

  return { customerIds, projectIds, userId };
}

function recordMatchesCustomerScopeNode(rec: any, scope: { customerIds: Set<string>; projectIds: Set<string> }): boolean {
  const cid = String(rec?.customerId || rec?.customer_id || '').trim();
  if (cid && scope.customerIds.has(cid)) return true;
  const pid = String(rec?.projectId || rec?.project_id || '').trim();
  if (pid && scope.projectIds.has(pid)) return true;
  return false;
}

// Unified session token extractor from cookies (parsed or raw header), Bearer authorization, or custom header
export function extractSessionToken(req: Request): string | null {
  // 1. Direct cookie-parser
  if (req.cookies && req.cookies.rejoysolar_session) {
    const val = String(req.cookies.rejoysolar_session).trim();
    if (val && val !== 'null' && val !== 'undefined') return val;
  }
  if (req.cookies && req.cookies.rejoysolar_session_lax) {
    const val = String(req.cookies.rejoysolar_session_lax).trim();
    if (val && val !== 'null' && val !== 'undefined') return val;
  }
  // 2. Fallback to raw Cookie header regex for rejoysolar_session
  if (req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)rejoysolar_session=([^;]*)/);
    if (match && match[1]) {
      const decoded = decodeURIComponent(match[1].trim());
      if (decoded && decoded !== 'null' && decoded !== 'undefined') return decoded;
    }
    const laxMatch = req.headers.cookie.match(/(?:^|;\s*)rejoysolar_session_lax=([^;]*)/);
    if (laxMatch && laxMatch[1]) {
      const decoded = decodeURIComponent(laxMatch[1].trim());
      if (decoded && decoded !== 'null' && decoded !== 'undefined') return decoded;
    }
    const legacyMatch = req.headers.cookie.match(/(?:^|;\s*)rejoysolar_auth_token=([^;]*)/);
    if (legacyMatch && legacyMatch[1]) {
      const decoded = decodeURIComponent(legacyMatch[1].trim());
      if (decoded && decoded !== 'null' && decoded !== 'undefined') return decoded;
    }
  }
  // 3. Authorization Bearer header
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const h = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    if (h && h !== 'null' && h !== 'undefined') return h;
  }
  // 4. Custom token headers
  const xAuth = (req.headers['x-auth-token'] as string) || (req.headers['x-session-token'] as string);
  if (xAuth && typeof xAuth === 'string') {
    const val = xAuth.trim();
    if (val && val !== 'null' && val !== 'undefined') return val;
  }
  return null;
}

// Role-based authorization middleware
export async function authenticateSessionMiddleware(req: Request, _res: Response, next: () => void) {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      return next();
    }
    if (isTokenRevoked(token)) {
      (req as any).authFailureReason = 'REVOKED';
      return next();
    }

    await dbManager.ensureConnected().catch(() => false);
    const pool = dbManager.getPool();

    if (pool) {
      try {
        if (await authService.isTokenRevokedInDb(pool, token)) {
          (req as any).authFailureReason = 'REVOKED';
          return next();
        }
        const val = await authService.validateSession(pool, token);
        if (val.valid && val.user) {
          (req as any).user = val.user;
          return next();
        }
        if (val.reason === 'DISABLED' || val.reason === 'EXPIRED' || isOpaqueSessionToken(token)) {
          (req as any).authFailureReason = val.reason || 'NOT_FOUND';
          return next();
        }
      } catch (sessErr: any) {
        console.warn(`[Auth Middleware][reqId=${(req as any).requestId || 'n/a'}] Session lookup error:`, sessErr?.code || sessErr?.message || sessErr);
      }
    }

    const jwtVal = verifyToken(token);
    if (jwtVal.valid && jwtVal.payload) {
      if (pool && (await authService.isJwtIssuedBeforePasswordChange(pool, jwtVal.payload))) {
        (req as any).authFailureReason = 'REVOKED';
        return next();
      }
      const u = await dbManager.findUserByIdOrEmail(jwtVal.payload.sub || jwtVal.payload.email);
      if (u && !['DISABLED', 'INACTIVE', 'TERMINATED', 'SUSPENDED'].includes(String(u.status || 'ACTIVE').trim().toUpperCase())) {
        (req as any).user = u;
        return next();
      }
      if (u) {
        (req as any).authFailureReason = 'DISABLED';
      }
    }
  } catch (err: any) {
    console.warn(`[Auth Middleware][reqId=${(req as any).requestId || 'n/a'}] Verification notice:`, err?.message || err);
  }
  next();
}

// Mount session authenticator, global rate limiter, and deny-by-default auth guard on API router
apiRouter.use(apiRateLimiter);
apiRouter.use(authenticateSessionMiddleware);
apiRouter.use(requireGlobalApiAuth);

export function requireRole(allowedRoles: string[]) {
  return (req: Request, res: Response, next: () => void) => {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (user.role === 'Admin' || user.role === 'Super Admin' || allowedRoles.includes(user.role)) {
      return next();
    }
    return res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
  };
}

// Admin security check for sensitive database migration and dump endpoints (no localhost bypass)
async function checkAdminAuth(req: Request, res: Response, next: () => void) {
  let user = (req as any).user;
  if (!user) {
    const adminKey = req.headers['x-admin-token'] || req.headers['x-admin-key'];
    const pool = dbManager.getPool();
    if (adminKey && typeof adminKey === 'string' && pool) {
      const val = await authService.validateSession(pool, adminKey.trim()).catch(() => ({ valid: false, user: null }));
      if (val.valid && val.user) {
        user = val.user;
        (req as any).user = user;
      }
    }
  }
  if (!user) {
    res.status(401).json({ success: false, error: 'Authentication required. Valid Administrator session required.' });
    return;
  }
  const roleUpper = String(user.role || '').trim().toUpperCase();
  if (roleUpper === 'ADMIN' || roleUpper === 'SUPER ADMIN') {
    return next();
  }
  res.status(403).json({ success: false, error: 'Access Denied: Administrative authorization required for database operations.' });
}

// Strict Admin-only middleware for sensitive Gmail SMTP credential endpoints (no localhost bypass)
function requireAdminOnly(req: Request, res: Response, next: () => void) {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in as an Administrator.'
    });
  }
  const role = String(user.role || '').trim().toUpperCase();
  if (role !== 'ADMIN' && role !== 'SUPER ADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Only authorized Administrators can view or modify Gmail email configuration.'
    });
  }
  next();
}

function requireVendorSalesInvoiceAdmin(req: Request, res: Response, next: () => void) {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in as an Administrator.'
    });
  }
  const role = String(user.role || '').trim().toUpperCase();
  if (role !== 'ADMIN' && role !== 'SUPER ADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Only Administrators can view, create, edit, or manage Vendor Sales Invoices.'
    });
  }
  next();
}

function sendApiError(res: Response, err: any, fallbackMessage: string, extra?: Record<string, any>) {
  const isUnavailable = err?.code === 'DB_UNAVAILABLE' || err?.statusCode === 503 || err?.name === 'DbConnectionError';
  const statusCode = isUnavailable ? 503 : (typeof err?.statusCode === 'number' ? err.statusCode : 500);
  const requestId = res.getHeader('X-Request-Id') || undefined;
  const safeMsg = isUnavailable
    ? (err?.message || 'Database service is temporarily unavailable.')
    : scrubClientErrorMessage(err, fallbackMessage, statusCode);
  res.status(statusCode).json({
    success: false,
    code: err?.code || (isUnavailable ? 'DB_UNAVAILABLE' : 'SERVER_ERROR'),
    ...(requestId ? { requestId } : {}),
    ...(err?.field ? { field: err.field } : {}),
    ...(err?.links ? { links: err.links } : {}),
    ...(typeof err?.totalLinked === 'number' ? { totalLinked: err.totalLinked } : {}),
    error: safeMsg,
    message: safeMsg,
    ...(extra || {})
  });
}

// ==========================================================
// 1. DATABASE & PRODUCTION MIGRATION APIS
// ==========================================================

// DB Status & Diagnostics (Admin Only)
apiRouter.get('/db/status', requireAdminOnly, (_req: Request, res: Response) => {
  try {
    const status = dbManager.getStatus();
    res.json({
      success: true,
      ...status,
      message: status.connected
        ? `Connected to MySQL database "${status.database}" on ${status.host}:${status.port}`
        : `MySQL database connection failed or disconnected.`,
      tables: [
        'solar_users', 'solar_customers', 'solar_leads', 'solar_projects',
        'solar_project_stages', 'solar_site_surveys', 'solar_quotations',
        'solar_payments', 'solar_expenses', 'solar_employees', 'solar_attendance',
        'solar_payslips', 'solar_holidays', 'solar_leave_requests', 'solar_leave_balances', 'solar_service_tickets', 'solar_amc_contracts',
        'solar_notifications', 'solar_products', 'solar_product_packages', 'solar_product_package_items', 'solar_vendors', 'solar_purchase_orders',
        'solar_boms', 'solar_sales_invoices', 'solar_vendor_sales_invoices', 'solar_vendor_sales_invoice_items', 'solar_vendor_sales_payments',
        'solar_sales_returns', 'solar_sales_return_items', 'solar_purchase_returns', 'solar_purchase_return_items',
        'solar_warehouses', 'solar_stock_movements',
        'solar_stock_audits', 'solar_acl_config', 'solar_acl_audit_logs',
        'solar_system_settings', 'solar_workforce_locations'
      ]
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get DB status' });
  }
});

// Test custom MySQL connection (Admin Only; never leaks env password to custom target)
apiRouter.post('/db/test-connection', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const { host, port, user, password, database } = req.body || {};
    const hasCustomTarget = Boolean(host || user || database);
    const envConfig = getDbConfigFromEnv();
    const result = await dbManager.testConnection(
      hasCustomTarget
        ? {
            host: String(host || '').trim(),
            port: Number(port) || 3306,
            user: String(user || '').trim(),
            password: password !== undefined ? String(password) : '',
            database: String(database || '').trim()
          }
        : envConfig
    );
    res.json(result);
  } catch (err: any) {
    sendApiError(res, err, 'Connection test error');
  }
});

// Push schema and migrate all existing data (Protected)
apiRouter.post('/db/migrate', checkAdminAuth, async (req: Request, res: Response) => {
  try {
    const customConfig = req.body || {};
    const result = await dbManager.runFullMigration(customConfig);
    res.json(result);
  } catch (err: any) {
    sendApiError(res, err, 'Migration error');
  }
});

// Secure ERP data wipe with automatic pre-wipe database backup (Protected)
apiRouter.post('/db/wipe', checkAdminAuth, async (req: Request, res: Response) => {
  try {
    const { confirmation } = req.body || {};
    if (confirmation !== 'CONFIRM_WIPE_ERP_DATA') {
      res.status(400).json({
        success: false,
        message: 'Explicit confirmation required. Send { confirmation: "CONFIRM_WIPE_ERP_DATA" }'
      });
      return;
    }
    const result = await dbManager.backupAndWipeData(confirmation);
    res.json(result);
  } catch (err: any) {
    sendApiError(res, err, 'Data wipe error');
  }
});

// Download standalone SQL database dump (Protected)
apiRouter.get(['/db/dump.sql', '/db/export-sql'], checkAdminAuth, (_req: Request, res: Response) => {
  const dumpPath = path.join(process.cwd(), 'database.sql');
  if (fs.existsSync(dumpPath)) {
    res.setHeader('Content-Type', 'application/sql');
    res.setHeader('Content-Disposition', 'attachment; filename="rejoy_solar_production_mysql.sql"');
    fs.createReadStream(dumpPath).pipe(res);
  } else {
    res.status(404).json({ success: false, error: 'Database dump file not found.' });
  }
});

// ==========================================================
// 2. MASTER BOOTSTRAP API (ONE ROUND-TRIP HYDRATION FROM MYSQL)
// ==========================================================

apiRouter.get('/bootstrap', async (req: Request, res: Response) => {
  const requestId = (req as any).requestId || String(res.getHeader('X-Request-Id') || '');
  const startedAt = Date.now();
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        requestId,
        error: 'Authentication required. Please log in to load workspace data.',
        message: 'Authentication required. Please log in to load workspace data.'
      });
    }

    const scopeParam = String(req.query.scope || '').trim().toLowerCase();
    const scope: 'full' | 'core' = scopeParam === 'core' ? 'core' : 'full';
    const rawCollections = typeof req.query.collections === 'string' ? req.query.collections : '';
    const collections = rawCollections
      ? rawCollections.split(',').map(s => s.trim()).filter(Boolean)
      : undefined;
    const summaryParam = String(req.query.summary || '').trim().toLowerCase();
    const summary = summaryParam === '1' || summaryParam === 'true' || scope === 'core';

    const data = await dbManager.getAllData({
      role: user?.role,
      user,
      scope,
      collections,
      summary
    });
    const role = String(user?.role || '').trim().toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER ADMIN' && Object.prototype.hasOwnProperty.call(data, 'vendor_sales_invoices')) {
      data.vendor_sales_invoices = [];
    }
    if (isCustomerUser(user) && Object.prototype.hasOwnProperty.call(data, 'warehouses')) {
      data.warehouses = [];
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.json({
      success: true,
      requestId,
      scope: collections ? 'selective' : scope,
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      data
    });
  } catch (err: any) {
    console.error(`[API /bootstrap][reqId=${requestId}] Failed after ${Date.now() - startedAt}ms:`, err?.code || err?.message || err);
    sendApiError(res, err, 'Bootstrap load error');
  }
});

// Bulk & Entity sync endpoint for data updates directly to MySQL
apiRouter.post('/sync/push', async (req: Request, res: Response) => {
  const { collection, item, items, action, payload } = req.body || {};
  let effectiveItem = item || payload;

  try {
    if (!collection) {
      res.status(400).json({ success: false, message: 'Collection name is required.' });
      return;
    }

    // Enforce authenticated MySQL session + collection-level RBAC
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required. Please log in with an active session.'
      });
    }

    const normalizedCollection = String(collection).toLowerCase();
    const adminOnlyCollections = [
      'users',
      'solar_users',
      'acl_config',
      'solar_acl_config',
      'settings',
      'solar_system_settings',
      'warehouses',
      'solar_warehouses',
      'vendor_sales_invoices',
      'solar_vendor_sales_invoices',
      'acl_audit_logs',
      'solar_acl_audit_logs'
    ];
    const hrCollections = ['employees', 'employee', 'solar_employees', 'solar_employee', 'holidays', 'solar_holidays'];
    const payrollCollections = ['payslips', 'solar_payslips'];

    if (isCustomerUser(user)) {
      const customerWritable = ['service_tickets', 'solar_service_tickets', 'notifications', 'solar_notifications'];
      if (!customerWritable.includes(normalizedCollection) || action === 'delete' || req.body.isDelete) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Customers have read-only access to project stages, progress, and system data.'
        });
      }
      if ((normalizedCollection === 'notifications' || normalizedCollection === 'solar_notifications') && effectiveItem) {
        effectiveItem = {
          ...effectiveItem,
          userId: user.id,
          customerId: user.customerId || user.linkedEntityId || effectiveItem.customerId
        };
      }
    } else if (adminOnlyCollections.includes(normalizedCollection)) {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (roleUpper !== 'ADMIN' && roleUpper !== 'SUPER ADMIN') {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only Administrators can modify users, permissions, settings, warehouses, audit logs, or vendor sales invoices.'
        });
      }
    } else if (hrCollections.includes(normalizedCollection)) {
      if (!['Admin', 'Super Admin', 'HR Manager'].includes(user.role)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only Administrators or HR Managers can modify employee directory or holiday records.'
        });
      }
    } else if (payrollCollections.includes(normalizedCollection)) {
      if (!['Admin', 'Super Admin', 'HR Manager', 'Accountant'].includes(user.role)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only Administrators, HR Managers, or Accountants can modify payslips.'
        });
      }
    } else if (normalizedCollection === 'customers' || normalizedCollection === 'solar_customers') {
      const allowed = await dbManager.hasCustomerPermission(user.role, 'crm.customers.manage');
      if (!allowed) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: You do not have permission to create, edit, or delete customer records.'
        });
      }
    } else if (normalizedCollection === 'attendance' || normalizedCollection === 'solar_attendance') {
      if ((action === 'delete' || req.body.isDelete) && !isAdminOrHrUser(user)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only Administrators or HR Managers can delete attendance records.'
        });
      }
      if (!isAdminOrHrUser(user)) {
        const canonicalAtt = await dbManager.resolveCanonicalAttendanceEmployee(user);
        const validateAndStampAtt = async (entry: any) => {
          if (!entry || typeof entry !== 'object') return entry;
          const reqEmpId = String(entry.employeeId || '').trim();
          if (reqEmpId && !canonicalAtt.aliasIds.includes(reqEmpId)) {
            const err: any = new Error('Forbidden: You can only modify your own attendance records.');
            err.statusCode = 403;
            throw err;
          }
          if (entry.id) {
            const existingRec = await dbManager.getAttendanceById(String(entry.id));
            if (existingRec && !dbManager.attendanceRecordMatchesCanonical(existingRec, canonicalAtt)) {
              const err: any = new Error('Forbidden: You can only modify your own attendance records.');
              err.statusCode = 403;
              throw err;
            }
          }
          return {
            ...entry,
            employeeId: canonicalAtt.employeeId,
            employeeName: canonicalAtt.employeeName,
            authUid: canonicalAtt.authUid,
            employeeCode: canonicalAtt.employeeCode,
            employeeEmail: canonicalAtt.employeeEmail
          };
        };
        if (effectiveItem) {
          effectiveItem = await validateAndStampAtt(effectiveItem);
        }
        if (items && Array.isArray(items)) {
          for (let i = 0; i < items.length; i++) {
            items[i] = await validateAndStampAtt(items[i]);
          }
        }
      }
    } else if (normalizedCollection === 'vendors' || normalizedCollection === 'solar_vendors') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'PROJECT MANAGER'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete vendor records.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify vendor records.' });
        }
      }
    } else if (normalizedCollection === 'purchase_orders' || normalizedCollection === 'solar_purchase_orders') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'PROJECT MANAGER'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete purchase orders.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, 'inventory.purchase_orders', ['Admin', 'Super Admin', 'Accountant', 'Project Manager']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify purchase orders.' });
        }
      }
    } else if (normalizedCollection === 'sales_invoices' || normalizedCollection === 'solar_sales_invoices') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete sales invoices.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, ['finance.invoices', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify sales invoices.' });
        }
      }
    } else if (normalizedCollection === 'payments' || normalizedCollection === 'solar_payments') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete payment records.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, ['finance.receipts'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to record payments.' });
        }
      }
    } else if (normalizedCollection === 'sales_returns' || normalizedCollection === 'solar_sales_returns') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Only Admin or Accountant can delete sales returns.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, ['finance.invoices', 'inventory.sales_returns'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify sales returns.' });
        }
      }
    } else if (normalizedCollection === 'purchase_returns' || normalizedCollection === 'solar_purchase_returns') {
      const isDelete = action === 'delete' || Boolean(req.body.isDelete);
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Only Admin or Accountant can delete purchase returns.' });
        }
      } else {
        const allowed = await dbManager.hasAclPermission(user.role, ['finance.vendors', 'inventory.purchase_returns', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']);
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify purchase returns.' });
        }
      }
    } else if (normalizedCollection === 'expenses' || normalizedCollection === 'solar_expenses') {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      const isFinancePriv = ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'HR MANAGER'].includes(roleUpper);
      if ((action === 'delete' || req.body.isDelete) && !['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Insufficient privileges to delete expense records.'
        });
      }
      if (!isFinancePriv) {
        const allExpenses = await dbManager.getExpenses();
        const enforceSelfExpense = (entry: any) => {
          if (!entry || typeof entry !== 'object') return entry;
          const reqStatusUpper = String(entry.status || '').trim().toUpperCase();
          if (reqStatusUpper === 'APPROVED' || reqStatusUpper === 'PAID') {
            const err: any = new Error('Forbidden: Admin, HR Manager, or Accountant authorization is required to approve or pay expenses.');
            err.statusCode = 403;
            throw err;
          }
          if (entry.id) {
            const existingExp = allExpenses.find((e: any) => String(e.id || '') === String(entry.id));
            if (existingExp && filterExpensesForActor([existingExp], user).length === 0) {
              const err: any = new Error('Forbidden: You can only modify your own expense records.');
              err.statusCode = 403;
              throw err;
            }
            if (existingExp && ['APPROVED', 'PAID'].includes(String(existingExp.status || '').toUpperCase())) {
              const err: any = new Error('Forbidden: Approved or disbursed expense records cannot be modified.');
              err.statusCode = 403;
              throw err;
            }
          }
          return {
            ...entry,
            status: reqStatusUpper === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL',
            employeeId: user.employeeId || user.id,
            employeeName: user.name || user.email || '',
            submittedBy: user.name || user.email || ''
          };
        };
        if (effectiveItem) effectiveItem = enforceSelfExpense(effectiveItem);
        if (items && Array.isArray(items)) {
          items.forEach((it, idx) => { items[idx] = enforceSelfExpense(it); });
        }
      }
    } else if (normalizedCollection === 'leads' || normalizedCollection === 'solar_leads') {
      const canLeadWrite = (action === 'delete' || req.body.isDelete)
        ? await dbManager.hasAclPermission(user.role, 'crm.leads.delete', ['Admin', 'Super Admin', 'Sales Manager'])
        : await dbManager.hasAclPermission(user.role, ['crm.leads.manage', 'crm.leads.view'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Site Survey Engineer']);
      if (!canLeadWrite) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Insufficient CRM lead privileges.'
        });
      }
    } else if (normalizedCollection === 'projects' || normalizedCollection === 'solar_projects') {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (action === 'delete' || req.body.isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Only Administrators or Project Managers can delete projects.' });
        }
      } else {
        const canProjWrite = await dbManager.hasAclPermission(
          user.role,
          ['projects.create', 'projects.edit_specs', 'projects.stage_checklist', 'projects.stage_photos', 'projects.stage_approve', 'projects.assign_team'],
          ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Sales Executive', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
        );
        if (!canProjWrite) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient project modification privileges.' });
        }
        const checkStageApproval = async (projEntry: any) => {
          if (!projEntry || typeof projEntry !== 'object' || !Array.isArray(projEntry.stages)) return;
          const requestsApproval = projEntry.stages.some((st: any) => String(st?.status || '').trim().toUpperCase() === 'APPROVED');
          if (requestsApproval) {
            const canApprove = await dbManager.hasAclPermission(user.role, 'projects.stage_approve', ['Admin', 'Super Admin', 'Project Manager', 'Site Inspector']);
            if (!canApprove) {
              const err: any = new Error('Forbidden: Stage approval privilege required to approve project stages.');
              err.statusCode = 403;
              throw err;
            }
          }
        };
        if (effectiveItem) await checkStageApproval(effectiveItem);
        if (Array.isArray(items)) {
          for (const it of items) await checkStageApproval(it);
        }
      }
    } else if (normalizedCollection === 'quotations' || normalizedCollection === 'solar_quotations') {
      const canQuote = (action === 'delete' || req.body.isDelete)
        ? await dbManager.hasAclPermission(user.role, 'crm.quotations.delete', ['Admin', 'Super Admin', 'Sales Manager'])
        : await dbManager.hasAclPermission(user.role, ['crm.quotations.create', 'crm.quotations.approve'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager']);
      if (!canQuote) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient quotation privileges.' });
      }
    } else if (normalizedCollection === 'surveys' || normalizedCollection === 'solar_site_surveys') {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (action === 'delete' || req.body.isDelete) {
        if (!['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER'].includes(roleUpper)) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete site surveys.' });
        }
      } else {
        const canSurvey = await dbManager.hasAclPermission(user.role, ['survey.submit', 'survey.approve'], ['Admin', 'Super Admin', 'Project Manager', 'Site Survey Engineer', 'Site Inspector']);
        if (!canSurvey) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient site survey privileges.' });
        }
      }
    } else if (normalizedCollection === 'boms' || normalizedCollection === 'solar_boms') {
      const canBom = (action === 'delete' || req.body.isDelete)
        ? await dbManager.hasAclPermission(user.role, 'inventory.bom_manage', ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager'])
        : await dbManager.hasAclPermission(user.role, ['inventory.bom_edit', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']);
      if (!canBom) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient Bill of Materials privileges.' });
      }
    } else if (
      normalizedCollection === 'products' ||
      normalizedCollection === 'solar_products' ||
      normalizedCollection === 'product_packages' ||
      normalizedCollection === 'solar_product_packages'
    ) {
      const canProd = await dbManager.hasAclPermission(user.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']);
      if (!canProd) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient inventory catalog privileges.' });
      }
    } else if (
      normalizedCollection === 'stock_movements' ||
      normalizedCollection === 'solar_stock_movements' ||
      normalizedCollection === 'stock_audits' ||
      normalizedCollection === 'solar_stock_audits'
    ) {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (action === 'delete' || req.body.isDelete) {
        const canDel = (normalizedCollection.includes('stock_audit')
          ? ['ADMIN', 'SUPER ADMIN']
          : ['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER', 'ACCOUNTANT']).includes(roleUpper);
        if (!canDel) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete stock records.' });
        }
      } else {
        const canStock = await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant']);
        if (!canStock) {
          return res.status(403).json({ success: false, error: 'Forbidden: Insufficient inventory movement or audit privileges.' });
        }
      }
    } else if (normalizedCollection === 'amc_contracts' || normalizedCollection === 'solar_amc_contracts') {
      const canAmc = await dbManager.hasAclPermission(user.role, 'service.amc_manage', ['Admin', 'Super Admin', 'Service Manager']);
      if (!canAmc) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient AMC contract privileges.' });
      }
    } else if (normalizedCollection === 'notifications' || normalizedCollection === 'solar_notifications') {
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if ((action === 'delete' || req.body.isDelete) && !['ADMIN', 'SUPER ADMIN'].includes(roleUpper)) {
        return res.status(403).json({ success: false, error: 'Forbidden: Only Administrators can delete notifications.' });
      }
      const canNotifyOthers = ['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER', 'HR MANAGER', 'SERVICE MANAGER', 'ACCOUNTANT', 'SALES MANAGER'].includes(roleUpper);
      if (!isCustomerUser(user) && !canNotifyOthers) {
        const guardNotif = (entry: any) => {
          if (!entry || typeof entry !== 'object') return entry;
          const targetUid = String(entry.userId || '').trim();
          const actorIds = new Set([user.id, user.userId, user.employeeId].filter(Boolean).map((v: any) => String(v).trim().toLowerCase()));
          if (!targetUid || !actorIds.has(targetUid.toLowerCase()) || entry.customerId) {
            const err: any = new Error('Forbidden: Insufficient privileges to broadcast or send notifications to other users.');
            err.statusCode = 403;
            throw err;
          }
          return entry;
        };
        if (effectiveItem) effectiveItem = guardNotif(effectiveItem);
        if (Array.isArray(items)) items.forEach(guardNotif);
      }
    } else if (normalizedCollection === 'service_tickets' || normalizedCollection === 'solar_service_tickets') {
      // Service ticket authorization enforced below for both staff and customers
    } else {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Unknown or unauthorized collection for direct sync push.'
      });
    }

    // For singleton stores like settings and acl_config, allow passing either directly or via items
    if (!effectiveItem && (collection === 'settings' || collection === 'acl_config')) {
      effectiveItem = items || req.body.settings || req.body.config || req.body;
    }

    // Enforce Admin-only updates on existing service tickets or technician assignments via /sync/push
    const enforceServiceTicketPolicy = async (entry: any) => {
      if (!entry || typeof entry !== 'object') return entry;
      const actorRoleUpper = String(user.role || '').trim().toUpperCase();
      const isActorAdmin = actorRoleUpper === 'ADMIN' || actorRoleUpper === 'SUPER ADMIN';
      if (isActorAdmin) return entry;
      if (action === 'delete' || req.body.isDelete) {
        const err: any = new Error('Forbidden: Only Administrators can delete service tickets.');
        err.statusCode = 403;
        throw err;
      }
      const existingRow = entry.id ? await dbManager.getServiceTicketRowByIdOrCode(entry.id) : null;
      if (existingRow) {
        const err: any = new Error('Forbidden: Only Administrators can modify service ticket status, priority, or technician assignment.');
        err.statusCode = 403;
        throw err;
      }
      return {
        ...entry,
        status: 'OPEN',
        assignedTechnicianId: '',
        assignedTechnicianName: '',
        assignedToName: 'Unassigned'
      };
    };

    if ((normalizedCollection === 'service_tickets' || normalizedCollection === 'solar_service_tickets')) {
      if (effectiveItem) {
        effectiveItem = await enforceServiceTicketPolicy(effectiveItem);
      }
      if (items && Array.isArray(items)) {
        for (let i = 0; i < items.length; i++) {
          items[i] = await enforceServiceTicketPolicy(items[i]);
        }
      }
    }

    // Handle delete action
    const deleteId = effectiveItem?.id || req.body?.id || (typeof effectiveItem === 'string' ? effectiveItem : null);
    if (deleteId && (action === 'delete' || req.body.isDelete)) {
      await dbManager.deleteItem(collection, deleteId, user);
      console.log(`[MySQL Write Success] Deleted record ${deleteId} from collection "${collection}"`);
      res.json({ success: true, message: `Deleted from ${collection}` });
      return;
    }

    // Handle single item save
    if (effectiveItem) {
      const saved =
        normalizedCollection === 'service_tickets' || normalizedCollection === 'solar_service_tickets'
          ? await dbManager.saveServiceTicket(effectiveItem, user)
          : normalizedCollection === 'vendor_sales_invoices' || normalizedCollection === 'solar_vendor_sales_invoices'
          ? await dbManager.saveVendorSalesInvoice(effectiveItem, user)
          : normalizedCollection === 'sales_invoices' || normalizedCollection === 'solar_sales_invoices'
          ? await dbManager.saveSalesInvoice(effectiveItem, user)
          : await dbManager.saveItem(collection, effectiveItem, user);
      console.log(`[MySQL Write Success] Committed record "${effectiveItem.id || 'singleton'}" to collection "${collection}"`);
      res.json({ success: true, data: saved, message: `Saved to ${collection}` });
      return;
    }

    // Handle array batch save
    if (items && Array.isArray(items)) {
      for (const it of items) {
        if (it && (it.id || collection === 'settings' || collection === 'acl_config')) {
          if (normalizedCollection === 'service_tickets' || normalizedCollection === 'solar_service_tickets') {
            await dbManager.saveServiceTicket(it, user);
          } else {
            await dbManager.saveItem(collection, it, user);
          }
        }
      }
      console.log(`[MySQL Write Success] Committed batch of ${items.length} records to collection "${collection}"`);
      res.json({ success: true, count: items.length, message: `Synced ${collection} to MySQL` });
      return;
    }

    res.status(400).json({ success: false, message: 'Invalid sync payload. Expected "item" or "items" array.' });
  } catch (err: any) {
    // Log detailed diagnostics server-side only; never expose SQL/table/stack diagnostics in HTTP responses
    console.error(`[MySQL Write Error] Write failure in collection "${collection}":`, {
      collection: collection || 'unknown',
      action: action || 'save',
      recordId: effectiveItem?.id || (Array.isArray(items) ? `batch_${items.length}` : undefined),
      errorMessage: err?.message || String(err),
      sqlState: err?.sqlState,
      sqlCode: err?.code,
      timestamp: new Date().toISOString()
    });
    const isUnavailable = err?.code === 'DB_UNAVAILABLE' || err?.statusCode === 503;
    const statusCode =
      typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : (isUnavailable ? 503 : 500);
    const safeMsg = scrubClientErrorMessage(err, 'Unable to save record to database. Please try again.', statusCode);
    res.status(statusCode).json({
      success: false,
      code: err?.code || (statusCode === 400 ? 'VALIDATION_ERROR' : isUnavailable ? 'DB_UNAVAILABLE' : 'SERVER_ERROR'),
      ...(err?.field ? { field: err.field } : {}),
      error: safeMsg,
      message: safeMsg
    });
  }
});

// ==========================================================
// 3. AUTHENTICATION & ADMIN REGISTRATION APIS (MYSQL BACKED)
// ==========================================================

apiRouter.get(['/auth/registration-status', '/auth/registration-status/'], async (_req: Request, res: Response) => {
  try {
    const status = await dbManager.getAdminRegistrationStatus();
    res.json({ success: true, ...status });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to check registration status');
  }
});


function isDbUnavailableError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return (
    code === 'DB_UNAVAILABLE' ||
    err?.statusCode === 503 ||
    name === 'DbConnectionError' ||
    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST', 'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR', 'ER_CON_COUNT_ERROR'].includes(code) ||
    /MySQL database.*is disconnected|Database environment variables are not configured|Connection lost|connect ECONNREFUSED|PROTOCOL_CONNECTION_LOST/i.test(msg)
  );
}

apiRouter.post(['/auth/register', '/auth/register/'], authRateLimiter, async (req: Request, res: Response) => {
  try {
    const { name, email, password, confirmPassword, phone, department, designation } = req.body || {};

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim() || !email.trim() || !password.trim()) {
      res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Name, email, and password are required.' });
      return;
    }

    if (confirmPassword && password !== confirmPassword) {
      res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Passwords do not match.' });
      return;
    }

    if (String(password).length < 6) {
      res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long.' });
      return;
    }

    await dbManager.ensureConnected().catch(() => false);

    // Check if caller has an active Admin session (never trust arbitrary non-empty tokens)
    const callerUser = (req as any).user;
    let isAuthorizedByAdmin = Boolean(
      callerUser && (callerUser.role === 'Admin' || callerUser.role === 'Super Admin')
    );
    if (!isAuthorizedByAdmin) {
      const adminKey = req.headers['x-admin-token'] || req.headers['x-admin-key'];
      const authPool = dbManager.getPool();
      if (adminKey && typeof adminKey === 'string' && authPool) {
        const keyCheck = await authService.validateSession(authPool, adminKey.trim()).catch(() => ({ valid: false, user: null }));
        if (keyCheck.valid && keyCheck.user && (keyCheck.user.role === 'Admin' || keyCheck.user.role === 'Super Admin')) {
          isAuthorizedByAdmin = true;
        }
      }
    }

    const user = await dbManager.registerAdmin(
      {
        name,
        email,
        password,
        phone,
        department,
        designation
      },
      isAuthorizedByAdmin
    );

    const pool = dbManager.getPool();
    let sessionToken = '';
    if (pool) {
      sessionToken = await authService.createSession(pool, {
        userId: user.id,
        email: user.email,
        role: user.role || 'Admin',
        accountType: 'ADMIN',
        linkedEntityId: user.id,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      });
      authService.setSessionCookie(res, req, sessionToken);
    } else {
      sessionToken = generateToken(user);
    }

    res.status(201).json({
      success: true,
      message: 'Admin account created successfully in MySQL.',
      user,
      token: sessionToken
    });
  } catch (err: any) {
    const rawMsg = String(err?.message || 'Registration failed');
    const isUnavailable = isDbUnavailableError(err);
    const isConflict = rawMsg.includes('already exists') || rawMsg.includes('already registered');
    const isForbidden = rawMsg.includes('registration is closed');
    const isBadInput = rawMsg.includes('is required') || rawMsg.includes('must be at least');
    const statusCode = isUnavailable ? 503 : isConflict ? 409 : isForbidden ? 403 : isBadInput ? 400 : 500;
    const safeMsg = isUnavailable
      ? 'Database service is temporarily unavailable. Please retry shortly.'
      : scrubClientErrorMessage(err, 'Registration failed. Please try again.', statusCode);
    res.status(statusCode).json({
      success: false,
      code: isUnavailable ? 'DB_UNAVAILABLE' : (err?.code || 'REGISTRATION_ERROR'),
      error: safeMsg,
      message: safeMsg
    });
  }
});

apiRouter.post(['/auth/login', '/auth/login/'], authRateLimiter, async (req: Request, res: Response) => {
  const requestId = (req as any).requestId || String(res.getHeader('X-Request-Id') || '');
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password.trim()) {
      res.status(400).json({ success: false, code: 'MISSING_CREDENTIALS', requestId, message: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();
    await dbManager.ensureConnected().catch(() => false);
    const pool = dbManager.getPool();

    let authResult: { user: any; sessionToken: string } | null = null;

    if (pool) {
      try {
        authResult = await authService.authenticate(pool, cleanEmail, cleanPass, {
          ip: req.ip,
          userAgent: req.headers['user-agent']
        });
      } catch (authErr: any) {
        if (String(authErr?.message || '').toLowerCase().includes('disabled')) {
          res.status(403).json({ success: false, code: 'ACCOUNT_DISABLED', requestId, message: authErr.message });
          return;
        }
        if (isDbUnavailableError(authErr)) {
          throw authErr;
        }
        console.warn(`[Login][reqId=${requestId}] Centralized auth check notice:`, authErr?.message || authErr);
      }
    }

    // Fallback authentication via dbManager if needed
    if (!authResult) {
      let legacyUser: any = null;
      try {
        legacyUser = await dbManager.authenticateUser(cleanEmail, cleanPass);
      } catch (legacyErr: any) {
        if (String(legacyErr?.message || '').toLowerCase().includes('disabled')) {
          res.status(403).json({ success: false, code: 'ACCOUNT_DISABLED', requestId, message: legacyErr.message });
          return;
        }
        throw legacyErr;
      }
      if (legacyUser) {
        const upperRole = String(legacyUser.role || '').trim().toUpperCase();
        const derivedAccountType =
          upperRole === 'CUSTOMER'
            ? 'CUSTOMER'
            : (upperRole === 'ADMIN' || upperRole === 'SUPER ADMIN' ? 'ADMIN' : 'EMPLOYEE');
        let sessToken = '';
        const activePool = dbManager.getPool();
        if (activePool) {
          sessToken = await authService.createSession(activePool, {
            userId: legacyUser.id,
            email: legacyUser.email,
            role: legacyUser.role || 'Admin',
            accountType: derivedAccountType,
            linkedEntityId: legacyUser.customerId || legacyUser.employeeId || legacyUser.id,
            ipAddress: req.ip,
            userAgent: req.headers['user-agent']
          });
        } else {
          sessToken = generateToken(legacyUser);
        }
        authResult = { user: legacyUser, sessionToken: sessToken };
      }
    }

    if (authResult) {
      // Set secure HttpOnly cookie on client response
      authService.setSessionCookie(res, req, authResult.sessionToken);

      // Return authenticated sanitized user (without sensitive credentials)
      res.json({
        success: true,
        user: authResult.user,
        token: authResult.sessionToken
      });
    } else {
      res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        requestId,
        message: 'Invalid credentials. Please verify your email and password in MySQL.'
      });
    }
  } catch (err: any) {
    console.error(`[Auth Login Error][reqId=${requestId}]:`, err?.message || err);
    const isUnavailable = isDbUnavailableError(err);
    const statusCode = isUnavailable ? 503 : 500;
    const safeMsg = isUnavailable
      ? 'Database service is temporarily unavailable. Please retry shortly.'
      : scrubClientErrorMessage(err, 'Authentication service encountered an unexpected error. Please try again.', statusCode);
    res.status(statusCode).json({
      success: false,
      code: isUnavailable ? 'DB_UNAVAILABLE' : (err?.code || 'AUTH_SERVER_ERROR'),
      requestId,
      message: safeMsg,
      error: safeMsg
    });
  }
});

// Session Verification & Current User Profile Endpoint (/api/auth/me & /api/auth/verify)
apiRouter.get(['/auth/me', '/auth/me/', '/auth/verify', '/auth/verify/'], async (req: Request, res: Response) => {
  const requestId = (req as any).requestId || String(res.getHeader('X-Request-Id') || '');
  try {
    const token = extractSessionToken(req);

    if (!token || isTokenRevoked(token)) {
      res.status(401).json({ success: false, code: 'AUTH_REQUIRED', requestId, message: 'Authentication required. No active session token provided.' });
      return;
    }

    await dbManager.ensureConnected().catch(() => false);
    const pool = dbManager.getPool();

    // 1. Authoritative check via solar_auth_sessions table in MySQL
    if (pool) {
      if (await authService.isTokenRevokedInDb(pool, token)) {
        res.status(401).json({ success: false, code: 'SESSION_REVOKED', requestId, message: 'Session has been logged out or revoked.' });
        return;
      }
      const sessVerification = await authService.validateSession(pool, token);
      if (sessVerification.valid && sessVerification.user) {
        // Touch cookie freshness and preserve session cookie in browser
        authService.setSessionCookie(res, req, token);
        res.json({
          success: true,
          user: sessVerification.user,
          token
        });
        return;
      }
      if (sessVerification.reason === 'DISABLED') {
        res.status(403).json({ success: false, code: 'ACCOUNT_DISABLED', requestId, message: sessVerification.error || 'Account has been disabled. Please contact system administrator.' });
        return;
      }
      if (sessVerification.reason === 'EXPIRED' || isOpaqueSessionToken(token)) {
        res.status(401).json({ success: false, code: 'SESSION_INVALID', requestId, message: sessVerification.error || 'Session expired or invalid.' });
        return;
      }
    }

    // 2. Fallback verification via HMAC token (only when non-revoked JWT and not rejected by MySQL session store)
    const verification = verifyToken(token);
    if (!verification.valid || !verification.payload) {
      res.status(401).json({ success: false, code: 'SESSION_INVALID', requestId, message: verification.error || 'Session expired or invalid.' });
      return;
    }

    if (pool && (await authService.isJwtIssuedBeforePasswordChange(pool, verification.payload))) {
      res.status(401).json({ success: false, code: 'SESSION_REVOKED', requestId, message: 'Session invalidated after password change. Please log in again.' });
      return;
    }

    const user = await dbManager.findUserByIdOrEmail(verification.payload.sub || verification.payload.email);
    if (!user) {
      res.status(401).json({ success: false, code: 'SESSION_INVALID', requestId, message: 'User account not found or has been removed from database.' });
      return;
    }

    if (['DISABLED', 'INACTIVE', 'TERMINATED', 'SUSPENDED'].includes(String(user.status || 'ACTIVE').trim().toUpperCase())) {
      res.status(403).json({ success: false, code: 'ACCOUNT_DISABLED', requestId, message: 'Account has been disabled. Please contact system administrator.' });
      return;
    }

    res.json({
      success: true,
      user,
      token
    });
  } catch (err: any) {
    console.error(`[Auth Verify Error][reqId=${requestId}]:`, err?.message || err);
    const isUnavailable = isDbUnavailableError(err);
    const statusCode = isUnavailable ? 503 : 500;
    const safeMsg = isUnavailable
      ? 'Database service is temporarily unavailable. Session preserved in browser.'
      : scrubClientErrorMessage(err, 'Session verification failed. Please retry shortly.', statusCode);
    res.status(statusCode).json({
      success: false,
      code: isUnavailable ? 'DB_UNAVAILABLE' : (err?.code || 'SESSION_VERIFY_ERROR'),
      requestId,
      message: safeMsg,
      error: safeMsg
    });
  }
});

// Explicit Logout Endpoint (/api/auth/logout)
apiRouter.post(['/auth/logout', '/auth/logout/'], async (req: Request, res: Response) => {
  try {
    const token = extractSessionToken(req);
    if (token) {
      revokeToken(token);
    }
    const pool = dbManager.getPool();
    if (token && pool) {
      await authService.revokeTokenInDb(pool, token).catch(() => {});
      await authService.destroySession(pool, token).catch(() => {});
    }
    authService.clearSessionCookie(res, req);
    res.json({
      success: true,
      message: 'Session cleared and logged out successfully.'
    });
  } catch (err: any) {
    console.warn('[Auth Logout Notice]:', err?.message || err);
    res.status(200).json({
      success: true,
      message: 'Session cleared and logged out.'
    });
  }
});

// Password Change Endpoint (/api/auth/change-password)
apiRouter.post(['/auth/change-password', '/auth/change-password/'], authRateLimiter, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
      return;
    }
    const { userId, oldPassword, newPassword } = req.body || {};
    if (!userId || !oldPassword || !newPassword) {
      res.status(400).json({ success: false, message: 'User ID, current password, and new password are required.' });
      return;
    }
    const actorRoleUpper = String(actor.role || '').trim().toUpperCase();
    const isAdmin = actorRoleUpper === 'ADMIN' || actorRoleUpper === 'SUPER ADMIN';
    const isSelf =
      String(actor.id || '') === String(userId) ||
      String(actor.linkedEntityId || '') === String(userId) ||
      String(actor.customerId || '') === String(userId);
    if (!isAdmin && !isSelf) {
      res.status(403).json({ success: false, message: 'Forbidden: You can only change your own password.' });
      return;
    }
    const result = await dbManager.changeUserPassword(userId, oldPassword, newPassword);
    res.json(result);
  } catch (err: any) {
    const isUnavailable = err?.code === 'DB_UNAVAILABLE' || err?.statusCode === 503 || err?.name === 'DbConnectionError';
    res.status(isUnavailable ? 503 : 400).json({ success: false, code: err?.code, message: err?.message || 'Password change failed.' });
  }
});

// Password Reset Endpoint (/api/auth/reset-password - Admin / Super Admin only)
apiRouter.post(['/auth/reset-password', '/auth/reset-password/'], requireRole(['Admin', 'Super Admin']), async (req: Request, res: Response) => {
  try {
    const { email, newPassword } = req.body || {};
    if (!email) {
      res.status(400).json({ success: false, message: 'Email address is required.' });
      return;
    }
    const result = await dbManager.resetUserPassword(email, newPassword);
    res.json(result);
  } catch (err: any) {
    const isUnavailable = err?.code === 'DB_UNAVAILABLE' || err?.statusCode === 503 || err?.name === 'DbConnectionError';
    res.status(isUnavailable ? 503 : 400).json({ success: false, code: err?.code, message: err?.message || 'Password reset failed.' });
  }
});

// ==========================================================
// 3B. USERS MODULE API (MYSQL USER MANAGEMENT)
// ==========================================================

apiRouter.get('/users', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (_req: Request, res: Response) => {
  try {
    const users = await dbManager.getUsers();
    res.json({ success: true, count: users.length, data: users });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch users');
  }
});

apiRouter.post('/users', requireRole(['Admin', 'Super Admin']), async (req: Request, res: Response) => {
  try {
    const payload = req.body || {};
    if (!payload.name || !payload.email) {
      res.status(400).json({ success: false, message: 'User name and email are required.' });
      return;
    }
    const id = payload.id || `usr-${Date.now()}`;
    const saved = await dbManager.saveUser({ ...payload, id });
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create user');
  }
});

apiRouter.put('/users/:id', requireRole(['Admin', 'Super Admin']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    const updated = await dbManager.saveUser({ ...payload, id }, { updateOnly: true });
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update user');
  }
});

apiRouter.put('/users/:id/password', requireRole(['Admin', 'Super Admin']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { password } = req.body || {};
    if (!password || String(password).trim().length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
      return;
    }
    const ok = await dbManager.updateUserPassword(id, String(password).trim());
    res.json({ success: ok, message: ok ? 'User password securely updated in MySQL.' : 'User account not found.' });
  } catch (err: any) {
    sendApiError(res, err, 'Password update failed');
  }
});

apiRouter.delete('/users/:id', requireRole(['Admin', 'Super Admin']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await dbManager.deleteUser(id);
    res.json({ success: true, message: 'User deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete user');
  }
});

// ==========================================================
// 4. CUSTOMERS MODULE API
// ==========================================================

async function requireCustomerReadAccess(req: Request, res: Response): Promise<any | null> {
  const actor = (req as any).user;
  if (!actor) {
    res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    return null;
  }
  if (isCustomerUser(actor)) {
    res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
    return null;
  }
  const canView =
    (await dbManager.hasCustomerPermission(actor.role, 'crm.customers.view')) ||
    (await dbManager.hasCustomerCreateFromFinancePermission(actor.role));
  if (!canView) {
    res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges to view customer directory.' });
    return null;
  }
  return actor;
}

async function requireCustomerManageAccess(req: Request, res: Response): Promise<any | null> {
  const actor = (req as any).user;
  if (!actor) {
    res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    return null;
  }
  if (isCustomerUser(actor)) {
    res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
    return null;
  }
  const allowed = await dbManager.hasCustomerPermission(actor.role, 'crm.customers.manage');
  if (!allowed) {
    res.status(403).json({ success: false, message: 'Access denied: You do not have permission to manage customer records.' });
    return null;
  }
  return actor;
}

async function requireCustomerCreateAccess(req: Request, res: Response): Promise<any | null> {
  const actor = (req as any).user;
  if (!actor) {
    res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    return null;
  }
  if (isCustomerUser(actor)) {
    res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
    return null;
  }
  const roleUpper = String(actor.role || '').trim().toUpperCase();
  if (['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
    return actor;
  }
  const canManage = await dbManager.hasCustomerPermission(actor.role, 'crm.customers.manage');
  if (canManage) return actor;
  const canReceiptOrInvoice = await dbManager.hasCustomerCreateFromFinancePermission(actor.role);
  if (canReceiptOrInvoice) return actor;
  res.status(403).json({ success: false, message: 'Access denied: You do not have permission to create customer records.' });
  return null;
}

apiRouter.put('/customers/:id/password', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    const { password } = req.body || {};
    if (!password) {
      res.status(400).json({ success: false, message: 'Password is required' });
      return;
    }
    const success = await dbManager.updateCustomerPassword(id, String(password).trim(), actor);
    res.json({ success, message: success ? 'Customer password updated in MySQL.' : 'Failed to update password.' });
  } catch (err: any) {
    sendApiError(res, err, 'Password update error');
  }
});

apiRouter.get('/customers', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerReadAccess(req, res);
    if (!actor) return;
    const customers = await dbManager.getCustomers();
    res.json({ success: true, count: customers.length, data: customers });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch customers');
  }
});

apiRouter.get(['/customers/search', '/customers/search/'], async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerReadAccess(req, res);
    if (!actor) return;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const activeOnly = req.query.activeOnly === 'true' || req.query.activeOnly === '1';
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const result = await dbManager.searchCustomers({ q, page, limit, activeOnly, status });
    res.json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search customers');
  }
});

apiRouter.get('/customers/:id/dependencies', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerReadAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    const deps = await dbManager.getCustomerDependencies(id);
    if (!deps.exists) {
      res.status(404).json({ success: false, code: 'CUSTOMER_NOT_FOUND', message: 'Customer record not found.' });
      return;
    }
    res.json({ success: true, data: deps });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to check linked customer records');
  }
});

apiRouter.post('/customers', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerCreateAccess(req, res);
    if (!actor) return;
    const payload = req.body;
    if (!payload || !String(payload.name || '').trim()) {
      res.status(400).json({ success: false, message: 'Customer name is required.' });
      return;
    }
    const newCust = {
      ...payload,
      name: String(payload.name).trim(),
      phone: String(payload.phone || '').trim(),
      id: payload.id || `cust-${Date.now()}`,
      customerCode: payload.customerCode || `CUST-2026-${Math.floor(100 + Math.random() * 900)}`,
      password: payload.password || `Cust@${Date.now().toString().slice(-6)}`,
      createdAt: new Date().toISOString()
    };
    const saved = await dbManager.saveCustomer(newCust, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save customer');
  }
});

// Batch Customer Import (Excel / CSV Hub)
apiRouter.post(['/customers/import', '/customers/import/'], async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { customers, rows } = req.body || {};
    const list = Array.isArray(customers) ? customers : (Array.isArray(rows) ? rows : []);
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No customer records provided for import.' });
      return;
    }
    const result = await dbManager.importCustomers(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Customer Import Error]:', err);
    sendApiError(res, err, 'Database error during customer import.', { total: 0, imported: 0, skipped: 0, failed: 0 });
  }
});

apiRouter.put('/customers/:id', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    const payload = req.body || {};
    const updated = await dbManager.saveCustomer({ ...payload, id }, actor, { requireExisting: true });
    res.json({ success: true, data: updated, message: 'Customer details updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update customer');
  }
});

apiRouter.patch('/customers/:id/status', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    const nextStatus = req.body?.status;
    if (!nextStatus) {
      res.status(400).json({ success: false, message: 'Status is required.' });
      return;
    }
    const updated = await dbManager.updateCustomerStatus(id, String(nextStatus), actor);
    res.json({
      success: true,
      data: updated,
      message: `Customer status updated to ${updated.status} in MySQL.`
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update customer status');
  }
});

apiRouter.post('/customers/:id/deactivate', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    const updated = await dbManager.updateCustomerStatus(id, 'INACTIVE', actor);
    res.json({
      success: true,
      data: updated,
      message: 'Customer safely deactivated in MySQL. Historical records preserved.'
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to deactivate customer');
  }
});

apiRouter.delete('/customers/:id', async (req: Request, res: Response) => {
  try {
    const actor = await requireCustomerManageAccess(req, res);
    if (!actor) return;
    const { id } = req.params;
    await dbManager.deleteCustomer(id, actor);
    res.json({ success: true, message: 'Customer permanently deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete customer');
  }
});

// ==========================================================
// 5. LEADS MODULE API (CRM)
// ==========================================================
const ALLOWED_LEAD_STATUSES = new Set([
  'NEW', 'CONTACTED', 'QUALIFIED', 'SITE SURVEY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'
]);

apiRouter.get('/leads', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (isCustomerUser(actor)) {
      res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
      return;
    }
    const allowed = await dbManager.hasAclPermission(
      actor.role,
      ['crm.leads.view', 'crm.leads.manage'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Sales Executive', 'Accountant', 'Site Survey Engineer']
    );
    if (!allowed) {
      res.status(403).json({ success: false, message: 'Access denied: You do not have permission to view leads.' });
      return;
    }
    const leads = await dbManager.getLeads();
    res.json({ success: true, count: leads.length, data: leads });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch leads');
  }
});

apiRouter.post('/leads', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (isCustomerUser(actor)) {
      res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
      return;
    }
    const allowed = await dbManager.hasAclPermission(
      actor.role,
      ['crm.leads.manage', 'crm.leads.view'],
      ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Site Survey Engineer']
    );
    if (!allowed) {
      res.status(403).json({ success: false, message: 'Access denied: You do not have permission to create leads.' });
      return;
    }
    const payload = req.body || {};
    const customerName = String(payload.customerName ?? payload.customer_name ?? '').trim();
    const phone = String(payload.phone ?? '').trim();
    if (!customerName || !phone) {
      res.status(400).json({ success: false, message: 'Lead customerName and phone required.' });
      return;
    }
    if (payload.status !== undefined && !ALLOWED_LEAD_STATUSES.has(String(payload.status))) {
      res.status(400).json({ success: false, message: 'Invalid lead status.' });
      return;
    }
    const newLead = {
      ...payload,
      customerName,
      phone,
      id: payload.id || `lead-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    const saved = await dbManager.saveLead(newLead);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save lead');
  }
});

// Batch Lead Import (Excel / CSV Hub)
apiRouter.post(['/leads/import', '/leads/import/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (isCustomerUser(actor)) {
      res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
      return;
    }
    const allowed = await dbManager.hasAclPermission(
      actor.role,
      ['crm.leads.manage'],
      ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive']
    );
    if (!allowed) {
      res.status(403).json({ success: false, message: 'Access denied: You do not have permission to import leads.' });
      return;
    }
    const { leads, rows } = req.body || {};
    const list = Array.isArray(leads) ? leads : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No lead records provided for import.' });
      return;
    }
    const result = await dbManager.importLeads(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Lead Import Error]:', err);
    sendApiError(res, err, 'Database error during lead import.', { total: 0, imported: 0, skipped: 0, failed: 0 });
  }
});

apiRouter.put('/leads/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (isCustomerUser(actor)) {
      res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
      return;
    }
    const allowed = await dbManager.hasAclPermission(
      actor.role,
      ['crm.leads.manage', 'crm.leads.view'],
      ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Site Survey Engineer']
    );
    if (!allowed) {
      res.status(403).json({ success: false, message: 'Access denied: You do not have permission to update leads.' });
      return;
    }
    const { id } = req.params;
    const existing = await dbManager.getLeadById(id);
    if (!existing) {
      res.status(404).json({ success: false, message: 'Lead not found.' });
      return;
    }
    const payload = req.body || {};
    const customerName = payload.customerName !== undefined
      ? String(payload.customerName).trim()
      : (payload.customer_name !== undefined ? String(payload.customer_name).trim() : String(existing.customerName || '').trim());
    const phone = payload.phone !== undefined
      ? String(payload.phone).trim()
      : String(existing.phone || '').trim();
    if (!customerName || !phone) {
      res.status(400).json({ success: false, message: 'Lead customerName and phone required.' });
      return;
    }
    if (payload.status !== undefined && !ALLOWED_LEAD_STATUSES.has(String(payload.status))) {
      res.status(400).json({ success: false, message: 'Invalid lead status.' });
      return;
    }
    const updated = await dbManager.saveLead({ ...payload, customerName, phone, id });
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update lead');
  }
});

apiRouter.delete('/leads/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (isCustomerUser(actor)) {
      res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges.' });
      return;
    }
    const allowed = await dbManager.hasAclPermission(
      actor.role,
      'crm.leads.delete',
      ['Admin', 'Super Admin', 'Sales Manager']
    );
    if (!allowed) {
      res.status(403).json({ success: false, message: 'Access denied: You do not have permission to delete leads.' });
      return;
    }
    const { id } = req.params;
    await dbManager.deleteLead(id);
    res.json({ success: true, message: 'Lead deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete lead');
  }
});

// ==========================================================
// 6. PROJECTS MODULE API
// ==========================================================

apiRouter.get(['/projects', '/projects/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    const summaryParam = String(req.query.summary || '').trim().toLowerCase();
    const summary = summaryParam === '1' || summaryParam === 'true';
    let projects = await dbManager.getProjects({ summary });
    if (isCustomerUser(actor)) {
      const scope = await getCustomerScopeContextNode(actor);
      projects = projects.filter((p: any) => recordMatchesCustomerScopeNode(p, scope));
    } else {
      const canViewFin = await dbManager.hasAclPermission(
        actor.role,
        ['finance.view', 'projects.edit_specs', 'projects.create', 'crm.customers.view'],
        ['Admin', 'Super Admin', 'Project Manager', 'Accountant', 'Sales Manager', 'Sales Executive']
      );
      projects = sanitizeProjectsForActor(projects, canViewFin, false);
    }
    res.json({ success: true, count: projects.length, data: projects });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch projects');
  }
});

apiRouter.get(['/projects/search', '/projects/search/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Customers cannot search internal projects.' });
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
    const result = await dbManager.searchProjects({ q, page, limit });
    const canViewFin = await dbManager.hasAclPermission(
      actor.role,
      ['finance.view', 'projects.edit_specs', 'projects.create', 'crm.customers.view'],
      ['Admin', 'Super Admin', 'Project Manager', 'Accountant', 'Sales Manager', 'Sales Executive']
    );
    const data = sanitizeProjectsForActor(result.data, canViewFin, false);
    res.json({
      success: true,
      count: data.length,
      data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search projects');
  }
});

apiRouter.get(['/projects/:id', '/projects/:id/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    const { id } = req.params;
    let proj = await dbManager.getProjectById(id);
    if (!proj) {
      return res.status(404).json({ success: false, error: `Project "${id}" not found.` });
    }
    if (isCustomerUser(actor)) {
      const scope = await getCustomerScopeContextNode(actor);
      if (!recordMatchesCustomerScopeNode(proj, scope)) {
        return res.status(403).json({ success: false, error: 'Forbidden: You do not have permission to view this project.' });
      }
    } else {
      const canViewFin = await dbManager.hasAclPermission(
        actor.role,
        ['finance.view', 'projects.edit_specs', 'projects.create', 'crm.customers.view'],
        ['Admin', 'Super Admin', 'Project Manager', 'Accountant', 'Sales Manager', 'Sales Executive']
      );
      proj = sanitizeProjectsForActor([proj], canViewFin, false)[0];
    }
    res.json({ success: true, data: proj });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch project');
  }
});

apiRouter.post(['/projects', '/projects/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to projects and stages.'
      });
    }
    const canCreateProj = await dbManager.hasAclPermission(
      user.role,
      ['projects.create', 'projects.edit_specs'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']
    );
    if (!canCreateProj) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Insufficient permissions to create projects.'
      });
    }

    const payload = req.body;
    const newProj = {
      ...payload,
      id: payload.id || `proj-${Date.now()}`,
      projectCode: payload.projectCode || `SOL-2026-${Math.floor(100 + Math.random() * 900)}`,
      createdAt: new Date().toISOString()
    };
    const saved = await dbManager.saveProject(newProj);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save project');
  }
});

// Batch Project Import (Excel / CSV Hub)
apiRouter.post(['/projects/import', '/projects/import/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to projects.'
      });
    }
    const canImportProj = await dbManager.hasAclPermission(
      user.role,
      ['projects.create'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']
    );
    if (!canImportProj) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Insufficient permissions to import projects.'
      });
    }

    const { projects, rows } = req.body || {};
    const list = Array.isArray(projects) ? projects : (Array.isArray(rows) ? rows : []);
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No project records provided for import.' });
      return;
    }
    const result = await dbManager.importProjects(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Project Import Error]:', err);
    sendApiError(res, err, 'Database error during project import.', { total: 0, imported: 0, skipped: 0, failed: 0 });
  }
});

apiRouter.put(['/projects/:id', '/projects/:id/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to project stages and progress.'
      });
    }
    const canEditProj = await dbManager.hasAclPermission(
      user.role,
      ['projects.edit_specs', 'projects.create', 'projects.assign_team', 'projects.stage_approve'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']
    );
    if (!canEditProj) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Insufficient permissions to modify project specifications or financials.'
      });
    }

    const { id } = req.params;
    const payload = req.body || {};
    if (payload.capacityKw !== undefined && (!Number.isFinite(Number(payload.capacityKw)) || Number(payload.capacityKw) <= 0)) {
      return res.status(400).json({ success: false, error: 'Project capacity must be greater than 0 kW.' });
    }
    if (payload.totalValue !== undefined && (!Number.isFinite(Number(payload.totalValue)) || Number(payload.totalValue) < 0)) {
      return res.status(400).json({ success: false, error: 'Total project value cannot be negative.' });
    }
    const updated = await dbManager.saveProject({ ...payload, id });
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update project');
  }
});

apiRouter.put(
  ['/projects/:id/control-center', '/projects/:id/control-center/', '/projects/:id/overview', '/projects/:id/overview/'],
  async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      if (!user) {
        return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
      }
      if (isCustomerUser(user)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Customers have read-only access to project financials and site details.'
        });
      }
      const allowedRoles = ['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER', 'ACCOUNTANT', 'SALES MANAGER', 'SALES EXECUTIVE'];
      const roleUpper = String(user.role || '').trim().toUpperCase();
      if (!allowedRoles.includes(roleUpper)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Insufficient permissions to modify project capacity, contract value, inflow, or site location.'
        });
      }

      const { id } = req.params;
      const result = await dbManager.updateProjectControlCenter(id, req.body || {}, user);
      res.json({ success: true, data: result });
    } catch (err: any) {
      const status = Number(err?.statusCode) || 500;
      if (status < 500) {
        return res.status(status).json({ success: false, error: err.message, message: err.message });
      }
      sendApiError(res, err, 'Failed to update project overview in MySQL');
    }
  }
);

apiRouter.delete(['/projects/:id', '/projects/:id/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to projects.'
      });
    }
    const roleUpper = String(user.role || '').trim().toUpperCase();
    if (!['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER'].includes(roleUpper)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Administrators or Project Managers can delete projects.'
      });
    }

    const { id } = req.params;
    await dbManager.deleteProject(id);
    res.json({ success: true, message: 'Project deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete project');
  }
});

// Dedicated Project Stage Update API (Protected: Read-only for Customers; Stage ACL for Staff)
apiRouter.put(['/projects/:id/stages/:stageKey', '/projects/:id/stages/:stageKey/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to project stages and progress.'
      });
    }
    const canEditStage = await dbManager.hasAclPermission(
      user.role,
      ['projects.stage_checklist', 'projects.stage_approve', 'projects.edit_specs', 'projects.assign_team'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
    );
    if (!canEditStage) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to update project stages.' });
    }

    const { id: projectId, stageKey } = req.params;
    const updates = req.body || {};
    if (String(updates?.status || '').trim().toUpperCase() === 'APPROVED') {
      const canApproveStage = await dbManager.hasAclPermission(user.role, 'projects.stage_approve', ['Admin', 'Super Admin', 'Project Manager', 'Site Inspector']);
      if (!canApproveStage) {
        return res.status(403).json({ success: false, error: 'Forbidden: Stage approval privilege required to approve project stages.' });
      }
    }
    const updated = await dbManager.updateStageInProject(
      projectId,
      stageKey,
      updates,
      user?.name || 'Administrator',
      user?.role || 'Admin'
    );
    if (!updated) {
      return res.status(404).json({ success: false, error: `Project "${projectId}" or stage "${stageKey}" not found.` });
    }
    res.json({ success: true, data: updated, message: `Stage "${stageKey}" updated successfully in MySQL.` });
  } catch (err: any) {
    console.error('[Update Stage Error]:', err);
    sendApiError(res, err, 'Failed to update stage in MySQL');
  }
});

apiRouter.patch(['/projects/:id/stages/:stageKey', '/projects/:id/stages/:stageKey/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to project stages and progress.'
      });
    }
    const canEditStage = await dbManager.hasAclPermission(
      user.role,
      ['projects.stage_checklist', 'projects.stage_approve', 'projects.edit_specs', 'projects.assign_team'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
    );
    if (!canEditStage) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to update project stages.' });
    }

    const { id: projectId, stageKey } = req.params;
    const updates = req.body || {};
    if (String(updates?.status || '').trim().toUpperCase() === 'APPROVED') {
      const canApproveStage = await dbManager.hasAclPermission(user.role, 'projects.stage_approve', ['Admin', 'Super Admin', 'Project Manager', 'Site Inspector']);
      if (!canApproveStage) {
        return res.status(403).json({ success: false, error: 'Forbidden: Stage approval privilege required to approve project stages.' });
      }
    }
    const updated = await dbManager.updateStageInProject(
      projectId,
      stageKey,
      updates,
      user?.name || 'Administrator',
      user?.role || 'Admin'
    );
    if (!updated) {
      return res.status(404).json({ success: false, error: `Project "${projectId}" or stage "${stageKey}" not found.` });
    }
    res.json({ success: true, data: updated, message: `Stage "${stageKey}" updated successfully in MySQL.` });
  } catch (err: any) {
    console.error('[Patch Stage Error]:', err);
    sendApiError(res, err, 'Failed to update stage in MySQL');
  }
});

function validateAndDecodeUploadNode(
  rawFileName: string,
  fileData: string,
  mode: 'image' | 'bill'
): { buffer: Buffer; ext: string; mimeType: string; safeFileName: string; fileSize: number } {
  if (!rawFileName || !fileData || typeof fileData !== 'string') {
    throw Object.assign(new Error('Valid file name and file payload are required.'), { statusCode: 400 });
  }
  const base64Data = fileData.includes(',') ? fileData.split(',')[1] : fileData;
  const buffer = Buffer.from(base64Data.replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) {
    throw Object.assign(new Error('Invalid or empty file payload.'), { statusCode: 400 });
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw Object.assign(new Error('Uploaded file exceeds the 10 MB size limit.'), { statusCode: 400 });
  }

  let safeFileName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeFileName || safeFileName === '.' || safeFileName === '..') {
    safeFileName = 'attachment';
  }
  const ext = path.extname(safeFileName).toLowerCase().replace('.', '');

  let detectedExt: string | null = null;
  let detectedMime: string | null = null;
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedExt = 'jpg';
    detectedMime = 'image/jpeg';
  } else if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detectedExt = 'png';
    detectedMime = 'image/png';
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detectedExt = 'webp';
    detectedMime = 'image/webp';
  } else if (/^\s*%PDF-/.test(buffer.subarray(0, 16).toString('latin1'))) {
    detectedExt = 'pdf';
    detectedMime = 'application/pdf';
  }

  if (mode === 'image') {
    const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];
    if (!detectedExt || !['jpg', 'png', 'webp'].includes(detectedExt)) {
      throw Object.assign(new Error('Unsupported or invalid image file. Only JPG, JPEG, PNG, and WebP images are allowed.'), { statusCode: 400 });
    }
    if (ext && !allowedExts.includes(ext)) {
      throw Object.assign(new Error('Unsupported file extension. Only JPG, JPEG, PNG, and WebP images are allowed.'), { statusCode: 400 });
    }
  } else {
    const allowedExts = ['pdf', 'jpg', 'jpeg', 'png'];
    if (!detectedExt || !['pdf', 'jpg', 'png'].includes(detectedExt)) {
      throw Object.assign(new Error('Unsupported file format. Only valid PDF, JPG, JPEG, or PNG vendor bills are allowed.'), { statusCode: 400 });
    }
    if (ext && !allowedExts.includes(ext)) {
      throw Object.assign(new Error('Unsupported file extension. Only PDF, JPG, JPEG, and PNG files are allowed.'), { statusCode: 400 });
    }
  }

  if (!ext) safeFileName += `.${detectedExt}`;
  return {
    buffer,
    ext: detectedExt,
    mimeType: detectedMime,
    safeFileName,
    fileSize: buffer.length
  };
}

// POST /api/projects/:id/stages/:stageKey/photos - Persistent Stage Workflow Image Upload
apiRouter.post(['/projects/:id/stages/:stageKey/photos', '/projects/:id/stages/:stageKey/photos/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Customers have read-only access to project stages and photos.' });
    }
    const canUploadStagePhoto = await dbManager.hasAclPermission(
      actor.role,
      ['projects.stage_photos', 'projects.stage_checklist', 'projects.edit_specs'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
    );
    if (!canUploadStagePhoto) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to upload project stage photos.' });
    }

    const { id: projectId, stageKey } = req.params;
    const { fileName, fileData, photoData, caption, gpsCoordinates } = req.body || {};
    const decoded = validateAndDecodeUploadNode(
      String(fileName || 'stage-photo.jpg'),
      String(fileData || photoData || ''),
      'image'
    );

    const safeProjId = path.basename(projectId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeStageKey = path.basename(stageKey).replace(/[^a-zA-Z0-9_-]/g, '_');
    const photoId = `photo-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const diskFileName = `${photoId}.${decoded.ext}`;

    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    const stageDir = path.resolve(uploadsBase, 'projects', safeProjId, safeStageKey);
    if (!stageDir.startsWith(uploadsBase + path.sep)) {
      return res.status(400).json({ success: false, error: 'Invalid upload directory path.' });
    }
    fs.mkdirSync(stageDir, { recursive: true });
    const fullPath = path.resolve(stageDir, diskFileName);
    fs.writeFileSync(fullPath, decoded.buffer);

    const relativePath = `projects/${safeProjId}/${safeStageKey}/${diskFileName}`;
    const fileUrl = `/api/uploads/projects/${encodeURIComponent(safeProjId)}/${encodeURIComponent(safeStageKey)}/${encodeURIComponent(diskFileName)}`;

    const newPhoto = {
      id: photoId,
      url: fileUrl,
      fileName: decoded.safeFileName,
      filePath: relativePath,
      mimeType: decoded.mimeType,
      fileSize: decoded.fileSize,
      caption: String(caption || '').trim() || decoded.safeFileName.replace(/\.[^/.]+$/, '') || 'Site Photo',
      uploadedBy: actor?.name || 'Field Engineer',
      uploadedAt: new Date().toISOString(),
      gpsCoordinates: String(gpsCoordinates || '').trim()
    };

    const result = await dbManager.addStagePhotoToProject(projectId, stageKey, newPhoto);
    if (!result) {
      try { if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath); } catch {}
      return res.status(404).json({ success: false, error: 'Project not found in MySQL.' });
    }

    res.json({
      success: true,
      message: 'Stage workflow image uploaded and saved to MySQL.',
      photo: result.photo,
      photos: result.photos
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to upload stage photo');
  }
});

// DELETE /api/projects/:id/stages/:stageKey/photos/:photoId
apiRouter.delete(['/projects/:id/stages/:stageKey/photos/:photoId', '/projects/:id/stages/:stageKey/photos/:photoId/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Customers have read-only access to project stages and photos.' });
    }
    const canDelStagePhoto = await dbManager.hasAclPermission(
      actor.role,
      ['projects.stage_photos', 'projects.stage_checklist', 'projects.edit_specs'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
    );
    if (!canDelStagePhoto) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete project stage photos.' });
    }
    const { id: projectId, stageKey, photoId } = req.params;
    const result = await dbManager.removeStagePhotoFromProject(projectId, stageKey, photoId);
    if (!result) {
      return res.status(404).json({ success: false, error: 'Stage not found.' });
    }
    if (result.removedPhoto?.filePath) {
      const uploadsBase = path.resolve(process.cwd(), 'uploads');
      const fp = path.resolve(uploadsBase, result.removedPhoto.filePath);
      if (fp.startsWith(uploadsBase + path.sep) && fs.existsSync(fp)) {
        try { fs.unlinkSync(fp); } catch {}
      }
    }
    res.json({ success: true, photos: result.photos, message: 'Stage photo removed from server and MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete stage photo');
  }
});

// Authenticated streaming endpoint for project stage workflow images
apiRouter.get('/uploads/projects/:projectId/:stageKey/:filename', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required.' });

    const { projectId, stageKey, filename } = req.params;
    if (projectId.includes('..') || stageKey.includes('..') || filename.includes('..')) {
      return res.status(400).json({ success: false, error: 'Invalid file path access request.' });
    }

    const safeProjId = path.basename(projectId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeStageKey = path.basename(stageKey).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = path.basename(filename);

    if (isCustomerUser(actor)) {
      const projects = await dbManager.getProjects();
      const proj = projects.find((p: any) => p.id === projectId || p.id === safeProjId);
      const linkedCustId = String(actor.linkedEntityId || actor.customerId || '').trim();
      const actorEmail = String(actor.email || '').trim().toLowerCase();
      let owns = Boolean(proj && linkedCustId && proj.customerId === linkedCustId);
      if (!owns && proj && actorEmail) {
        const custs = await dbManager.getCustomers();
        const c = custs.find((x: any) => x.id === proj.customerId);
        if (c && String(c.email || '').trim().toLowerCase() === actorEmail) owns = true;
      }
      if (!owns) {
        return res.status(403).json({ success: false, error: 'Forbidden: You do not have permission to view this project photo.' });
      }
    }

    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    const fullPath = path.resolve(uploadsBase, 'projects', safeProjId, safeStageKey, safeName);
    if (!fullPath.startsWith(uploadsBase + path.sep) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return res.status(404).json({ success: false, error: 'Stage photo not found on server.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${safeName.replace(/"/g, '')}"`);
    res.sendFile(fullPath);
  } catch (err: any) {
    sendApiError(res, err, 'Failed to deliver stage photo');
  }
});

// Dedicated Project Progress Update API
apiRouter.put(['/projects/:id/progress', '/projects/:id/progress/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Customers have read-only access to project stages and progress.'
      });
    }
    const canEditProg = await dbManager.hasAclPermission(
      user.role,
      ['projects.stage_checklist', 'projects.stage_approve', 'projects.edit_specs'],
      ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Site Survey Engineer', 'Site Inspector', 'Civil Team', 'Structure Team', 'Installation Team', 'Electrical Team', 'Technician']
    );
    if (!canEditProg) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to update project progress.' });
    }

    const { id: projectId } = req.params;
    const { progressPercentage, status } = req.body || {};
    const updated = await dbManager.updateProjectProgress(
      projectId,
      Number(progressPercentage),
      status
    );
    if (!updated) {
      return res.status(404).json({ success: false, error: `Project "${projectId}" not found.` });
    }
    res.json({ success: true, data: updated, message: 'Project progress updated successfully in MySQL.' });
  } catch (err: any) {
    console.error('[Update Progress Error]:', err);
    sendApiError(res, err, 'Failed to update project progress in MySQL');
  }
});

// ==========================================================
// 7. HRMS & WORKFORCE APIS
// ==========================================================

apiRouter.get(['/employees', '/employee'], async (req: Request, res: Response) => {
  const requestId = (req as any).requestId || String(res.getHeader('X-Request-Id') || '');
  const startedAt = Date.now();
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        requestId,
        error: 'Authentication required. Please log in to view employee records.',
        message: 'Authentication required. Please log in to view employee records.'
      });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        requestId,
        error: 'Access denied: Customer accounts cannot access internal employee directory records.',
        message: 'Access denied: Customer accounts cannot access internal employee directory records.'
      });
    }

    const rawItems = await dbManager.getEmployees();
    const items = sanitizeEmployeesForActor(rawItems, user);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      success: true,
      requestId,
      timestamp: new Date().toISOString(),
      count: items.length,
      data: items
    });
  } catch (err: any) {
    console.error(`[API /employees][reqId=${requestId}] Failed after ${Date.now() - startedAt}ms:`, {
      code: err?.code,
      name: err?.name,
      message: err?.message
    });
    sendApiError(res, err, 'Failed to fetch employee records from MySQL.');
  }
});

apiRouter.post(['/employees', '/employee'], requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const payload = req.body;
    const emp = {
      ...payload,
      id: payload.id || `emp-${Date.now()}`,
      employeeCode: payload.employeeCode || `EMP${Math.floor(100 + Math.random() * 900)}`,
      createdAt: payload.createdAt || new Date().toISOString()
    };
    const saved = await dbManager.saveEmployee(emp, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save employee');
  }
});

// Batch Employee Import (Excel / CSV Hub)
apiRouter.post(['/employees/import', '/employees/import/', '/employee/import', '/employee/import/'], requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const { employees, rows } = req.body || {};
    const list = Array.isArray(employees) ? employees : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No employee records provided for import.' });
      return;
    }
    const actorRoleUpper = String(actor?.role || '').trim().toUpperCase();
    if (actorRoleUpper !== 'ADMIN' && actorRoleUpper !== 'SUPER ADMIN') {
      const hasAdminRow = list.some((e: any) =>
        ['ADMIN', 'SUPER ADMIN'].includes(String(e?.systemRole ?? e?.system_role ?? e?.role ?? '').trim().toUpperCase())
      );
      if (hasAdminRow) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: Only Administrators can import employees with Admin or Super Admin roles.'
        });
      }
    }
    const result = await dbManager.importEmployees(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Employee Import Error]:', err);
    sendApiError(res, err, 'Database error during employee import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.put(['/employees/:id', '/employee/:id'], requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const { id } = req.params;
    const payload = req.body;
    const updated = await dbManager.saveEmployee({ ...payload, id }, actor);
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update employee');
  }
});

apiRouter.delete(['/employees/:id', '/employee/:id'], requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const { id } = req.params;
    await dbManager.deleteEmployee(id, actor);
    res.json({ success: true, message: 'Employee deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete employee');
  }
});

// Employee Documents: List documents for employee
apiRouter.get('/employees/:id/documents', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Customer accounts cannot access employee documents.' });
    }
    const { id } = req.params;
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    const isPrivileged = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER'].includes(roleUpper);
    const isSelf = String(actor.id || '') === id || String(actor.employeeId || '') === id;
    if (!isPrivileged && !isSelf) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to view employee documents.' });
    }
    const documents = await dbManager.getEmployeeDocuments(id);
    res.json({ success: true, count: documents.length, data: documents });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch employee documents');
  }
});

// Employee Documents: Upload single or multiple documents persistently
apiRouter.post('/employees/:id/documents/upload', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, category, fileName, mimeType, fileData, notes, uploadedBy } = req.body || {};

    if (!fileName || !fileData || typeof fileData !== 'string') {
      return res.status(400).json({ success: false, error: 'File name and fileData (base64) are required.', message: 'File name and fileData (base64) are required.' });
    }

    const safeEmpId = path.basename(id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFileName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(safeFileName).toLowerCase();
    const allowedDocExts = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png', '.webp'];
    if (!allowedDocExts.includes(ext)) {
      return res.status(400).json({ success: false, error: 'Unsupported file format. Only PDF, DOC, DOCX, JPG, PNG, and WebP files are allowed.', message: 'Unsupported file format. Only PDF, DOC, DOCX, JPG, PNG, and WebP files are allowed.' });
    }
    const docId = `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const diskFileName = `${docId}_${safeFileName}`;

    const empDocsDir = path.join(process.cwd(), 'uploads', 'employees', safeEmpId, 'documents');
    if (!fs.existsSync(empDocsDir)) {
      fs.mkdirSync(empDocsDir, { recursive: true });
    }

    // Extract raw base64 data if data URI
    const base64Data = fileData.includes(',') ? fileData.split(',')[1] : fileData;
    const fileBuffer = Buffer.from(base64Data, 'base64');

    if (fileBuffer.length === 0) {
      return res.status(400).json({ success: false, error: 'Invalid or empty document payload.', message: 'Invalid or empty document payload.' });
    }
    if (fileBuffer.length > 20 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: 'Document file size exceeds 20 MB limit.', message: 'Document file size exceeds 20 MB limit.' });
    }

    const filePath = path.join(empDocsDir, diskFileName);
    fs.writeFileSync(filePath, fileBuffer);

    const relativePath = path.join('uploads', 'employees', safeEmpId, 'documents', diskFileName);
    const fileUrl = `/uploads/employees/${safeEmpId}/documents/${diskFileName}`;

    const savedDoc = await dbManager.saveEmployeeDocument({
      id: docId,
      employeeId: id,
      category: category || 'Other',
      name: name || fileName.replace(/\.[^/.]+$/, ''),
      fileName: safeFileName,
      filePath: relativePath,
      fileUrl,
      mimeType: mimeType || 'application/octet-stream',
      fileSize: fileBuffer.length,
      uploadedBy: uploadedBy || (req as any).user?.name || 'HR Administrator',
      notes: notes || undefined
    });

    res.json({
      success: true,
      message: `Document "${safeFileName}" uploaded and stored persistently on production server.`,
      document: savedDoc
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to upload document');
  }
});

// Employee Documents: Delete document persistently
apiRouter.delete('/employees/:id/documents/:docId', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { id, docId } = req.params;
    await dbManager.deleteEmployeeDocument(id, docId);
    res.json({ success: true, message: 'Document removed from server and database.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete document');
  }
});

// Employee Profile Photo Upload
apiRouter.post('/employees/:id/photo/upload', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { photoData, fileName } = req.body || {};

    if (!photoData || typeof photoData !== 'string') {
      return res.status(400).json({ success: false, error: 'Photo data (base64) is required.', message: 'Photo data (base64) is required.' });
    }

    const decodedPhoto = validateAndDecodeUploadNode(fileName || 'profile.jpg', photoData, 'image');
    if (decodedPhoto.buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: 'Profile photo exceeds 5 MB limit.', message: 'Profile photo exceeds 5 MB limit.' });
    }

    const safeEmpId = path.basename(id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const diskFileName = `photo-${Date.now()}.${decodedPhoto.ext}`;

    const empProfileDir = path.join(process.cwd(), 'uploads', 'employees', safeEmpId, 'profile');
    if (!fs.existsSync(empProfileDir)) {
      fs.mkdirSync(empProfileDir, { recursive: true });
    }

    const filePath = path.join(empProfileDir, diskFileName);
    fs.writeFileSync(filePath, decodedPhoto.buffer);

    const fileUrl = `/uploads/employees/${safeEmpId}/profile/${diskFileName}`;

    // Update photo_url in solar_employees and solar_users
    await dbManager.updateEmployeePhoto(id, fileUrl);

    res.json({
      success: true,
      message: 'Employee profile photo uploaded and saved successfully.',
      photoUrl: fileUrl
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to upload photo');
  }
});

// Secure streaming fallback endpoint for employee uploads with auth & path traversal protection
apiRouter.get('/uploads/employees/:employeeId/:category/:filename', (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Customer accounts cannot access employee uploads.' });
    }
    const { employeeId, category, filename } = req.params;
    if (employeeId.includes('..') || category.includes('..') || filename.includes('..')) {
      return res.status(400).send('Invalid file path access request.');
    }

    const safeEmpId = path.basename(employeeId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCat = path.basename(category).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = path.basename(filename);

    if (safeCat.toLowerCase() === 'documents') {
      const roleUpper = String(actor.role || '').trim().toUpperCase();
      const isPriv = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER'].includes(roleUpper);
      const actorCandidates = [actor.id, actor.userId, actor.employeeId]
        .filter(Boolean)
        .flatMap((v) => {
          const raw = String(v).trim();
          const san = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
          return raw === san ? [raw] : [raw, san];
        });
      if (!isPriv && !actorCandidates.includes(safeEmpId) && !actorCandidates.includes(employeeId)) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to access employee documents.' });
      }
    }

    const uploadsBase = path.resolve(process.cwd(), 'uploads', 'employees');
    const fullPath = path.resolve(uploadsBase, safeEmpId, safeCat, safeName);
    if (!fullPath.startsWith(uploadsBase + path.sep) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return res.status(404).json({ success: false, error: 'File not found on server.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(fullPath);
  } catch (err: any) {
    sendApiError(res, err, 'Failed to deliver file');
  }
});

// Attendance
apiRouter.get('/attendance/my-status', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot track employee work sessions.' });
    }
    const requestedDate = typeof req.query?.date === 'string' ? req.query.date : undefined;
    const status = await dbManager.getMyWorkStatus(user, requestedDate);
    res.json({ success: true, data: status });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch current work status');
  }
});

apiRouter.post('/attendance/start-work', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot start work sessions.' });
    }
    const result = await dbManager.startWorkSession(user, req.body || {});
    res.status(201).json({
      success: true,
      message: 'Work session started.',
      data: result
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to start work session');
  }
});

apiRouter.post('/attendance/stop-work', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot stop work sessions.' });
    }
    const result = await dbManager.stopWorkSession(user, req.body || {});
    res.json({
      success: true,
      message: 'Work session stopped.',
      data: result
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to stop work session');
  }
});

apiRouter.get('/attendance/filter-options', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access attendance records.' });
    }
    const restrictedEmployee = isAdminOrHrUser(user)
      ? undefined
      : await dbManager.resolveCanonicalAttendanceEmployee(user);
    const options = await dbManager.getAttendanceFilterOptions(restrictedEmployee);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: options });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch attendance filter options');
  }
});

apiRouter.get('/attendance/daily', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access attendance records.' });
    }
    const restrictedEmployee = isAdminOrHrUser(user)
      ? undefined
      : await dbManager.resolveCanonicalAttendanceEmployee(user);
    const result = await dbManager.getDailyAttendancePage({
      date: typeof req.query?.date === 'string' ? req.query.date : undefined,
      dateFrom: typeof req.query?.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query?.dateTo === 'string' ? req.query.dateTo : undefined,
      employeeId: restrictedEmployee
        ? restrictedEmployee.employeeId
        : (typeof req.query?.employeeId === 'string' ? req.query.employeeId : undefined),
      department: restrictedEmployee
        ? restrictedEmployee.department
        : (typeof req.query?.department === 'string' ? req.query.department : undefined),
      status: typeof req.query?.status === 'string' ? req.query.status : undefined,
      search: typeof req.query?.search === 'string' ? req.query.search : undefined,
      sortBy: typeof req.query?.sortBy === 'string' ? req.query.sortBy : undefined,
      sortDir: typeof req.query?.sortDir === 'string' ? req.query.sortDir : undefined,
      page: req.query?.page !== undefined ? Number(req.query.page) : undefined,
      limit: req.query?.limit !== undefined ? Number(req.query.limit) : undefined,
      restrictedEmployee
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      count: result.items.length,
      data: result.items,
      pagination: result.pagination,
      summary: result.summary,
      appliedFilters: result.appliedFilters,
      queryTimeMs: result.queryTimeMs
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch daily attendance');
  }
});

apiRouter.get('/attendance', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access attendance records.' });
    }
    const restrictedEmployee = isAdminOrHrUser(user)
      ? undefined
      : await dbManager.resolveCanonicalAttendanceEmployee(user);
    const hasFilterQuery = Boolean(
      req.query?.paginated === '1' ||
      req.query?.date !== undefined ||
      req.query?.page !== undefined ||
      req.query?.limit !== undefined ||
      req.query?.employeeId !== undefined ||
      req.query?.department !== undefined ||
      req.query?.status !== undefined ||
      req.query?.search !== undefined
    );
    if (hasFilterQuery) {
      const result = await dbManager.getDailyAttendancePage({
        date: typeof req.query?.date === 'string' ? req.query.date : undefined,
        dateFrom: typeof req.query?.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query?.dateTo === 'string' ? req.query.dateTo : undefined,
        employeeId: restrictedEmployee
          ? restrictedEmployee.employeeId
          : (typeof req.query?.employeeId === 'string' ? req.query.employeeId : undefined),
        department: restrictedEmployee
          ? restrictedEmployee.department
          : (typeof req.query?.department === 'string' ? req.query.department : undefined),
        status: typeof req.query?.status === 'string' ? req.query.status : undefined,
        search: typeof req.query?.search === 'string' ? req.query.search : undefined,
        sortBy: typeof req.query?.sortBy === 'string' ? req.query.sortBy : undefined,
        sortDir: typeof req.query?.sortDir === 'string' ? req.query.sortDir : undefined,
        page: req.query?.page !== undefined ? Number(req.query.page) : undefined,
        limit: req.query?.limit !== undefined ? Number(req.query.limit) : undefined,
        restrictedEmployee
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        success: true,
        count: result.items.length,
        data: result.items,
        pagination: result.pagination,
        summary: result.summary,
        appliedFilters: result.appliedFilters,
        queryTimeMs: result.queryTimeMs
      });
    }
    const items = await dbManager.getAttendance({
      summaryOnly: req.query?.summary === '1',
      restrictedEmployee
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch attendance');
  }
});

apiRouter.get('/attendance/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access attendance records.' });
    }
    const record = await dbManager.getAttendanceById(req.params.id);
    if (!record) {
      return res.status(404).json({ success: false, message: 'Attendance record not found.' });
    }
    if (!isAdminOrHrUser(user)) {
      const canonical = await dbManager.resolveCanonicalAttendanceEmployee(user);
      if (!dbManager.attendanceRecordMatchesCanonical(record, canonical)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You can only view your own attendance records.' });
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: record });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch attendance record');
  }
});

apiRouter.post('/attendance', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customers cannot modify attendance.' });
    }
    let payload: any = { ...(req.body || {}), id: req.body?.id || `att-${Date.now()}` };
    if (!isAdminOrHrUser(user)) {
      const canonical = await dbManager.resolveCanonicalAttendanceEmployee(user);
      const requestedEmpId = String(payload.employeeId || '').trim();
      if (requestedEmpId && !canonical.aliasIds.includes(requestedEmpId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You can only log attendance for your own account.' });
      }
      if (req.body?.id) {
        const existingRec = await dbManager.getAttendanceById(String(req.body.id));
        if (existingRec && !dbManager.attendanceRecordMatchesCanonical(existingRec, canonical)) {
          return res.status(403).json({ success: false, message: 'Forbidden: You can only modify your own attendance records.' });
        }
      }
      payload = {
        ...payload,
        employeeId: canonical.employeeId,
        employeeName: canonical.employeeName,
        authUid: canonical.authUid,
        employeeCode: canonical.employeeCode,
        employeeEmail: canonical.employeeEmail
      };
    }
    const saved = await dbManager.saveAttendance(payload);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save attendance');
  }
});

// Batch Attendance Import (Excel / CSV Hub)
apiRouter.post(['/attendance/import', '/attendance/import/'], requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { attendance, rows } = req.body || {};
    const list = Array.isArray(attendance) ? attendance : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No attendance records provided for import.' });
      return;
    }
    const result = await dbManager.importAttendance(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Attendance Import Error]:', err);
    sendApiError(res, err, 'Database error during attendance import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.put('/attendance/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customers cannot modify attendance.' });
    }
    const { id } = req.params;
    let payload: any = { ...(req.body || {}), id };
    if (!isAdminOrHrUser(user)) {
      const canonical = await dbManager.resolveCanonicalAttendanceEmployee(user);
      const existingRec = await dbManager.getAttendanceById(id);
      if (existingRec && !dbManager.attendanceRecordMatchesCanonical(existingRec, canonical)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You can only modify your own attendance records.' });
      }
      const requestedEmpId = String(payload.employeeId || '').trim();
      if (requestedEmpId && !canonical.aliasIds.includes(requestedEmpId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You cannot reassign attendance to another employee.' });
      }
      payload = {
        ...payload,
        employeeId: canonical.employeeId,
        employeeName: canonical.employeeName,
        authUid: canonical.authUid,
        employeeCode: canonical.employeeCode,
        employeeEmail: canonical.employeeEmail
      };
    }
    const saved = await dbManager.saveAttendance(payload);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update attendance');
  }
});

apiRouter.put('/attendance/:id/fuel-approval', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const actor = (req as any).user;
    const { approvalStatus, status, rejectionReason, notes, reason } = req.body || {};
    const resolvedDecision = String(approvalStatus || status || '').trim().toUpperCase();

    if (resolvedDecision !== 'APPROVED' && resolvedDecision !== 'REJECTED') {
      return res.status(400).json({
        success: false,
        message: 'A valid fuel approval decision ("APPROVED" or "REJECTED") is required.'
      });
    }

    const cleanReason = String(rejectionReason ?? notes ?? reason ?? '').trim();
    if (resolvedDecision === 'REJECTED' && !cleanReason) {
      return res.status(400).json({
        success: false,
        message: 'A rejection reason is required when rejecting a fuel claim.'
      });
    }

    const saved = await dbManager.updateAttendanceFuelApproval(
      id,
      resolvedDecision as 'APPROVED' | 'REJECTED',
      { id: String(actor?.id || ''), name: String(actor?.name || 'HR Manager') },
      cleanReason || undefined
    );

    res.json({
      success: true,
      data: saved,
      message: `Fuel claim marked as ${resolvedDecision === 'APPROVED' ? 'Approved' : 'Rejected'}.`
    });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode);
    if (statusCode === 400 || statusCode === 404 || statusCode === 409) {
      return res.status(statusCode).json({
        success: false,
        message: err?.message || 'Failed to update fuel approval status.'
      });
    }
    sendApiError(res, err, 'Failed to update fuel approval status');
  }
});

apiRouter.delete('/attendance/:id', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    await dbManager.deleteAttendance(req.params.id);
    res.json({ success: true, message: 'Attendance record deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete attendance');
  }
});

// Payslips / Payroll
apiRouter.get('/payslips', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access payroll records.' });
    }
    let items = await dbManager.getPayslips();
    const roleUpper = String(user.role || '').trim().toUpperCase();
    if (!['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper)) {
      const uid = String(user.id || '').trim();
      const eid = String(user.employeeId || '').trim();
      const email = String(user.email || '').trim().toLowerCase();
      items = items.filter((p: any) =>
        (uid && String(p.employeeId || '') === uid) ||
        (eid && String(p.employeeId || '') === eid) ||
        (email && String(p.employeeEmail || p.email || '').trim().toLowerCase() === email)
      );
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch payslips');
  }
});

apiRouter.post('/payslips', requireRole(['Admin', 'Super Admin', 'HR Manager', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const ps = { ...req.body, id: req.body.id || `pay-${Date.now()}` };
    const saved = await dbManager.savePayslip(ps, (req as any).user);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save payslip');
  }
});

apiRouter.put('/payslips/:id', requireRole(['Admin', 'Super Admin', 'HR Manager', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const saved = await dbManager.savePayslip({ ...req.body, id }, (req as any).user);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update payslip');
  }
});

apiRouter.delete('/payslips/:id', requireRole(['Admin', 'Super Admin', 'HR Manager', 'Accountant']), async (req: Request, res: Response) => {
  try {
    await dbManager.deletePayslip(req.params.id, (req as any).user);
    res.json({ success: true, message: 'Payslip deleted and linked claims/journals reversed in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete payslip');
  }
});

// Holidays
apiRouter.get('/holidays', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    const items = await dbManager.getHolidays();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch holidays');
  }
});

apiRouter.post('/holidays', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const h = { ...req.body, id: req.body.id || `hol-${Date.now()}` };
    const saved = await dbManager.saveHoliday(h);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save holiday');
  }
});

apiRouter.put('/holidays/:id', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const saved = await dbManager.saveHoliday({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update holiday');
  }
});

apiRouter.delete('/holidays/:id', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    await dbManager.deleteHoliday(req.params.id);
    res.json({ success: true, message: 'Holiday deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete holiday');
  }
});

// ==========================================================
// 7B. EMPLOYEE LEAVE MANAGEMENT APIS
// ==========================================================
apiRouter.get('/leaves', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Leave management is only available for staff members.' });
    }
    const yearParam = req.query.year ? Number(req.query.year) : undefined;
    const data = await dbManager.getLeaveData(user, yearParam);
    res.json({ success: true, data });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch leave records');
  }
});

apiRouter.post('/leaves', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customers cannot apply for employee leave.' });
    }
    const saved = await dbManager.applyLeave(user, req.body || {});
    res.status(201).json({ success: true, data: saved, message: 'Leave application submitted successfully.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to submit leave application');
  }
});

apiRouter.put('/leaves/:id/review', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const action = req.body?.action || req.body?.status;
    const remarks = req.body?.remarks ?? req.body?.adminRemarks ?? '';
    const updated = await dbManager.reviewLeave(user, req.params.id, action, remarks);
    res.json({
      success: true,
      data: updated,
      message: `Leave application ${updated.status === 'APPROVED' ? 'approved' : 'rejected'} successfully.`
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to review leave application');
  }
});

apiRouter.post('/leaves/:id/review', requireRole(['Admin', 'Super Admin', 'HR Manager']), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const action = req.body?.action || req.body?.status;
    const remarks = req.body?.remarks ?? req.body?.adminRemarks ?? '';
    const updated = await dbManager.reviewLeave(user, req.params.id, action, remarks);
    res.json({
      success: true,
      data: updated,
      message: `Leave application ${updated.status === 'APPROVED' ? 'approved' : 'rejected'} successfully.`
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to review leave application');
  }
});

apiRouter.post('/leaves/:id/cancel', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    const updated = await dbManager.cancelLeave(user, req.params.id, req.body?.remarks ?? req.body?.adminRemarks);
    res.json({ success: true, data: updated, message: 'Leave application cancelled.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to cancel leave application');
  }
});

apiRouter.delete('/leaves/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    const updated = await dbManager.cancelLeave(user, req.params.id, req.body?.remarks ?? req.body?.adminRemarks);
    res.json({ success: true, data: updated, message: 'Leave application cancelled.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to cancel leave application');
  }
});

// ==========================================================
// 8. INVENTORY & PROCUREMENT APIS
// ==========================================================

// Products (Catalog)
apiRouter.get('/products', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    const items = await dbManager.getProducts();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch products');
  }
});

apiRouter.get(['/products/search', '/products/search/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Customer accounts cannot search internal catalog.' });
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await dbManager.searchProducts({ q, page, limit });
    res.json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search products');
  }
});

apiRouter.post('/products', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to create products.' });
    }
    if (!req.body || !String(req.body.name || '').trim()) {
      return res.status(400).json({ success: false, field: 'name', message: 'Product name is required.' });
    }
    if (!String(req.body.sku || req.body.itemCode || '').trim()) {
      return res.status(400).json({ success: false, field: 'sku', message: 'Product SKU / code is required.' });
    }
    const prod = { ...req.body, id: req.body.id || `prod-${Date.now()}`, updatedBy: user?.name || user?.email || req.body?.updatedBy || 'Admin' };
    const saved = await dbManager.saveProduct(prod);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save product');
  }
});

// Batch Product Import (Excel / CSV Hub)
apiRouter.post(['/products/import', '/products/import/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to import products.' });
    }
    const { products, rows } = req.body || {};
    const list = Array.isArray(products) ? products : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No product records provided for import.' });
      return;
    }
    const result = await dbManager.importProducts(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Product Import Error]:', err);
    sendApiError(res, err, 'Database error during product import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.put('/products/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to update products.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveProduct({ ...req.body, id, updatedBy: user?.name || user?.email || req.body?.updatedBy || 'Admin' });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update product');
  }
});

apiRouter.delete('/products/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to delete products.' });
    }
    await dbManager.deleteProduct(req.params.id);
    res.json({ success: true, message: 'Product deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete product');
  }
});

// Product Packages / Bundles
apiRouter.get(['/product-packages', '/product-packages/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Customers cannot access internal product packages.' });
    }
    const items = await dbManager.getProductPackages();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch product packages');
  }
});

apiRouter.post(['/product-packages', '/product-packages/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to create product packages.' });
    }
    const pkg = { ...(req.body || {}), id: req.body?.id || `pkg-${Date.now()}` };
    const saved = await dbManager.saveProductPackage(pkg, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save product package');
  }
});

apiRouter.put(['/product-packages/:id', '/product-packages/:id/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to update product packages.' });
    }
    const saved = await dbManager.saveProductPackage({ ...(req.body || {}), id: req.params.id }, actor);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update product package');
  }
});

const handlePackageStatusToggle = async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to modify product packages.' });
    }
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true;
    const updated = await dbManager.toggleProductPackageStatus(req.params.id, isActive, actor);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Product package not found.' });
    }
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to toggle product package status');
  }
};
apiRouter.patch(['/product-packages/:id/status', '/product-packages/:id/status/'], handlePackageStatusToggle);
apiRouter.post(['/product-packages/:id/status', '/product-packages/:id/status/'], handlePackageStatusToggle);

apiRouter.delete(['/product-packages/:id', '/product-packages/:id/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.products_manage', ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to delete product packages.' });
    }
    await dbManager.deleteProductPackage(req.params.id);
    res.json({ success: true, message: 'Product package deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete product package');
  }
});

// Vendors
apiRouter.get('/vendors', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders', 'finance.vendors', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to view vendor records.' });
    }
    const items = await dbManager.getVendors();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch vendors');
  }
});

apiRouter.get(['/vendors/search', '/vendors/search/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders', 'finance.vendors', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to search vendor records.' });
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await dbManager.searchVendors({ q, page, limit });
    res.json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search vendors');
  }
});

apiRouter.post('/vendors', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to create vendors.' });
    }
    if (!req.body || !String(req.body.name || '').trim()) {
      return res.status(400).json({ success: false, message: 'Vendor / Company Name is required.' });
    }
    const v = { ...req.body, id: req.body.id || `vnd-${Date.now()}` };
    const saved = await dbManager.saveVendor(v);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save vendor');
  }
});

// Batch Vendor Import (Excel / CSV Hub)
apiRouter.post(['/vendors/import', '/vendors/import/'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to import vendors.' });
    }
    const { vendors, rows } = req.body || {};
    const list = Array.isArray(vendors) ? vendors : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No vendor records provided for import.' });
      return;
    }
    const result = await dbManager.importVendors(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Vendor Import Error]:', err);
    sendApiError(res, err, 'Database error during vendor import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.put('/vendors/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.vendors_manage', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to update vendors.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveVendor({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update vendor');
  }
});

apiRouter.delete('/vendors/:id', requireRole(['Admin', 'Super Admin', 'Accountant', 'Project Manager']), async (req: Request, res: Response) => {
  try {
    await dbManager.deleteVendor(req.params.id);
    res.json({ success: true, message: 'Vendor deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete vendor');
  }
});

// Purchase Orders
apiRouter.get(['/purchase-orders', '/purchase-orders/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.purchase_orders', 'finance.vendors', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to view purchase orders.' });
    }
    const isPaginated =
      req.query.page !== undefined ||
      req.query.limit !== undefined ||
      req.query.paginated === '1' ||
      req.query.export === '1' ||
      req.query.eligibleForReturn === '1';

    if (isPaginated) {
      const result = await dbManager.getPurchaseOrdersPaginated({
        page: req.query.page !== undefined ? Number(req.query.page) : 1,
        limit: req.query.limit !== undefined ? Number(req.query.limit) : 10,
        q: typeof req.query.q === 'string' ? req.query.q : '',
        status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : '',
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : '',
        warehouseId: typeof req.query.warehouseId === 'string' ? req.query.warehouseId : 'ALL',
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt',
        sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : 'DESC',
        forExport: req.query.export === '1',
        eligibleForReturn: req.query.eligibleForReturn === '1' || req.query.eligibleForReturn === 'true'
      });
      return res.json({
        success: true,
        count: result.data.length,
        data: result.data,
        pagination: result.pagination,
        summary: result.summary
      });
    }

    const items = await dbManager.getPurchaseOrders();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch purchase orders');
  }
});

apiRouter.post('/purchase-orders', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.purchase_orders', ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to manage purchase orders.' });
    }
    const po = { ...req.body, id: req.body.id || `po-${Date.now()}` };
    const saved = await dbManager.savePurchaseOrder(po, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save purchase order');
  }
});

apiRouter.put('/purchase-orders/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.purchase_orders', ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to manage purchase orders.' });
    }
    const { id } = req.params;
    const saved = await dbManager.savePurchaseOrder({ ...req.body, id }, actor);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update purchase order');
  }
});

apiRouter.post('/purchase-orders/:id/bills', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.purchase_orders', 'finance.vendors'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to upload vendor bills.' });
    }

    const { id: poId } = req.params;
    const { fileName, fileData } = req.body || {};
    const decoded = validateAndDecodeUploadNode(
      String(fileName || 'vendor-bill.pdf'),
      String(fileData || ''),
      'bill'
    );

    const safePoId = path.basename(poId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const billId = `bill-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const diskFileName = `${billId}_${decoded.safeFileName}`;

    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    const billsDir = path.resolve(uploadsBase, 'purchase-bills', safePoId);
    if (!billsDir.startsWith(uploadsBase + path.sep)) {
      return res.status(400).json({ success: false, error: 'Invalid upload directory path.' });
    }
    fs.mkdirSync(billsDir, { recursive: true });
    const fullPath = path.resolve(billsDir, diskFileName);
    fs.writeFileSync(fullPath, decoded.buffer);

    const relativePath = `purchase-bills/${safePoId}/${diskFileName}`;
    const fileUrl = `/api/uploads/purchase-bills/${encodeURIComponent(safePoId)}/${encodeURIComponent(diskFileName)}`;

    const billRecord = {
      id: billId,
      fileName: decoded.safeFileName,
      fileUrl,
      filePath: relativePath,
      mimeType: decoded.mimeType,
      fileSize: decoded.fileSize,
      uploadedAt: new Date().toISOString(),
      uploadedBy: actor?.name || 'Purchase Manager'
    };

    const vendorBills = await dbManager.attachBillToPurchaseOrder(poId, billRecord);
    res.json({
      success: true,
      message: 'Vendor bill uploaded and attached successfully.',
      bill: billRecord,
      vendorBills
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to upload vendor bill');
  }
});

apiRouter.delete('/purchase-orders/:id/bills/:billId', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.purchase_orders', 'finance.vendors'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to delete vendor bills.' });
    }

    const { id: poId, billId } = req.params;
    const { removedBill, vendorBills } = await dbManager.removeBillFromPurchaseOrder(poId, billId);
    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    if (removedBill?.filePath) {
      const fp = path.resolve(uploadsBase, removedBill.filePath);
      if (fp.startsWith(uploadsBase + path.sep) && fs.existsSync(fp)) {
        try { fs.unlinkSync(fp); } catch {}
      }
    } else {
      const safePoId = path.basename(poId).replace(/[^a-zA-Z0-9_-]/g, '_');
      const dir = path.resolve(uploadsBase, 'purchase-bills', safePoId);
      const safePrefix = billId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (dir.startsWith(uploadsBase + path.sep) && fs.existsSync(dir) && safePrefix) {
        for (const f of fs.readdirSync(dir)) {
          if (f.startsWith(`${safePrefix}_`)) {
            try { fs.unlinkSync(path.resolve(dir, f)); } catch {}
          }
        }
      }
    }
    res.json({ success: true, vendorBills, message: 'Vendor bill deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete vendor bill');
  }
});

// Authenticated streaming endpoint for Purchase Order Vendor Bills
apiRouter.get('/uploads/purchase-bills/:poId/:filename', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.purchase_orders', 'finance.vendors', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to access vendor purchase bills.' });
    }

    const { poId, filename } = req.params;
    if (poId.includes('..') || filename.includes('..')) {
      return res.status(400).json({ success: false, error: 'Invalid file path access request.' });
    }

    const safePoId = path.basename(poId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = path.basename(filename);
    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    const fullPath = path.resolve(uploadsBase, 'purchase-bills', safePoId, safeName);
    if (!fullPath.startsWith(uploadsBase + path.sep) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return res.status(404).json({ success: false, error: 'Vendor bill not found on server.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${safeName.replace(/"/g, '')}"`);
    res.sendFile(fullPath);
  } catch (err: any) {
    sendApiError(res, err, 'Failed to deliver vendor bill');
  }
});

apiRouter.post('/purchase-orders/:id/payments', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.vendors', 'finance.banking'], ['Admin', 'Super Admin', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Finance payment privileges required to record vendor payments.' });
    }
    const pool = getRequiredPool();
    const result = await accountingService.recordPurchaseOrderPayment(pool, req.params.id, req.body || {}, actor);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record purchase order payment');
  }
});

apiRouter.delete('/purchase-orders/:id', requireRole(['Admin', 'Super Admin', 'Accountant', 'Project Manager']), async (req: Request, res: Response) => {
  try {
    await dbManager.deletePurchaseOrder(req.params.id);
    res.json({ success: true, message: 'Purchase order deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete purchase order');
  }
});

// Bill of Materials (BOM)
apiRouter.get('/boms', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    let items = await dbManager.getBOMs();
    if (isCustomerUser(actor)) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((b: any) => recordMatchesCustomerScopeNode(b, scope));
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch BOMs');
  }
});

apiRouter.post('/boms', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.bom_edit', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to create or edit Bill of Materials.' });
    }
    const bom = { ...req.body, id: req.body?.id || `bom-${Date.now()}` };
    const saved = await dbManager.saveBOM(bom);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save BOM');
  }
});

apiRouter.put('/boms/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['inventory.bom_edit', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to update Bill of Materials.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveBOM({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update BOM');
  }
});

apiRouter.delete('/boms/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'inventory.bom_manage', ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to delete Bill of Materials.' });
    }
    await dbManager.deleteBOM(req.params.id);
    res.json({ success: true, message: 'BOM deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete BOM');
  }
});

// Sales Invoices
apiRouter.get('/sales-invoices/bom-lookup', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.invoices', 'finance.view', 'inventory.bom_edit', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to look up customer BOM invoices.' });
    }
    const result = await dbManager.resolveCustomerInvoiceBom({
      customerId: typeof req.query.customerId === 'string' ? req.query.customerId : '',
      customerName: typeof req.query.customerName === 'string' ? req.query.customerName : '',
      projectId: typeof req.query.projectId === 'string' ? req.query.projectId : '',
      bomId: typeof req.query.bomId === 'string' ? req.query.bomId : '',
      quotationId: typeof req.query.quotationId === 'string' ? req.query.quotationId : ''
    });
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to resolve customer BOM for invoice');
  }
});

apiRouter.get('/sales-invoices', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }

    const isCust = isCustomerUser(actor);
    if (!isCust) {
      const canViewInv = await dbManager.hasAclPermission(
        actor.role,
        ['finance.invoices', 'finance.view', 'finance.reports', 'inventory.sales_returns'],
        ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']
      );
      if (!canViewInv) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to view sales invoices.' });
      }
    }

    const isPaginated =
      req.query.page !== undefined ||
      req.query.limit !== undefined ||
      req.query.paginated === '1' ||
      req.query.eligibleForReturn === '1' ||
      req.query.excludeDraftCancelled === '1' ||
      req.query.q !== undefined;

    if (isPaginated) {
      if (isCust) {
        return res.status(403).json({ success: false, error: 'Forbidden: Customers cannot access internal sales invoice search.' });
      }
      const result = await dbManager.getSalesInvoicesPaginated({
        page: req.query.page !== undefined ? Number(req.query.page) : 1,
        limit: req.query.limit !== undefined ? Number(req.query.limit) : 20,
        q: typeof req.query.q === 'string' ? req.query.q : '',
        eligibleForReturn: req.query.eligibleForReturn === '1' || req.query.eligibleForReturn === 'true',
        excludeDraftCancelled: req.query.excludeDraftCancelled === '1' || req.query.excludeDraftCancelled === 'true'
      });
      return res.json({
        success: true,
        count: result.data.length,
        data: result.data,
        pagination: result.pagination
      });
    }

    let items = await dbManager.getSalesInvoices();
    if (isCust) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((inv: any) => recordMatchesCustomerScopeNode(inv, scope));
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch sales invoices');
  }
});

apiRouter.post('/sales-invoices', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.invoices', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to create sales invoices.' });
    }
    const inv = { ...req.body, id: req.body?.id || `inv-${Date.now()}` };
    const saved = await dbManager.saveSalesInvoice(inv, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save sales invoice');
  }
});

apiRouter.put('/sales-invoices/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.invoices', 'finance.view'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to update sales invoices.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveSalesInvoice({ ...req.body, id }, actor);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update sales invoice');
  }
});

apiRouter.post('/sales-invoices/:id/payments', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.receipts', 'finance.banking'], ['Admin', 'Super Admin', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Finance receipt privileges required to record payments.' });
    }
    const pool = getRequiredPool();
    const result = await accountingService.recordSalesInvoicePayment(pool, req.params.id, req.body || {}, actor);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record sales invoice payment');
  }
});

apiRouter.delete('/sales-invoices/:id', requireRole(['Admin', 'Super Admin', 'Accountant']), async (req: Request, res: Response) => {
  try {
    await dbManager.deleteSalesInvoice(req.params.id);
    res.json({ success: true, message: 'Sales invoice deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete sales invoice');
  }
});

// Sales Returns (Credit Notes + Inventory Restock + Bank Refund + GL)
apiRouter.get(['/sales-returns', '/sales-returns/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.view', 'finance.invoices', 'inventory.sales_returns'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to view sales returns.' });
    }
    const pool = getRequiredPool();
    const items = await accountingService.getSalesReturns(pool);
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch sales returns');
  }
});

apiRouter.post(['/sales-returns', '/sales-returns/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.invoices', 'inventory.sales_returns'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'Sales Executive']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to create sales returns.' });
    }
    const pool = getRequiredPool();
    const result = await accountingService.createSalesReturn(pool, req.body || {}, actor);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create sales return');
  }
});

apiRouter.delete(['/sales-returns/:id', '/sales-returns/:id/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    if (isCustomerUser(actor) || !['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Only Admin or Accountant can delete sales returns.' });
    }
    const pool = getRequiredPool();
    await accountingService.deleteSalesReturn(pool, req.params.id, actor);
    res.json({ success: true, message: 'Sales return reversed and deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete sales return');
  }
});

// Purchase Returns (Debit Notes + Inventory Deduction + Vendor Refund + GL)
apiRouter.get(['/purchase-returns', '/purchase-returns/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.vendors', 'inventory.purchase_returns', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to view purchase returns.' });
    }
    const pool = getRequiredPool();
    const items = await accountingService.getPurchaseReturns(pool);
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch purchase returns');
  }
});

apiRouter.post(['/purchase-returns', '/purchase-returns/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['finance.vendors', 'inventory.purchase_returns', 'inventory.purchase_orders'], ['Admin', 'Super Admin', 'Accountant', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to create purchase returns.' });
    }
    const pool = getRequiredPool();
    const result = await accountingService.createPurchaseReturn(pool, req.body || {}, actor);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create purchase return');
  }
});

apiRouter.delete(['/purchase-returns/:id', '/purchase-returns/:id/'], async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    if (isCustomerUser(actor) || !['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Only Admin or Accountant can delete purchase returns.' });
    }
    const pool = getRequiredPool();
    await accountingService.deletePurchaseReturn(pool, req.params.id, actor);
    res.json({ success: true, message: 'Purchase return reversed and deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete purchase return');
  }
});

// Vendor Sales Invoices (Strict Admin-Only APIs)
apiRouter.get(['/vendor-sales-invoices', '/vendor-sales-invoices/'], requireVendorSalesInvoiceAdmin, async (req: Request, res: Response) => {
  try {
    const isPaginated =
      req.query.page !== undefined ||
      req.query.limit !== undefined ||
      req.query.paginated === '1' ||
      req.query.eligibleForReturn === '1' ||
      req.query.q !== undefined;

    if (isPaginated) {
      const result = await dbManager.getVendorSalesInvoicesPaginated({
        page: req.query.page !== undefined ? Number(req.query.page) : 1,
        limit: req.query.limit !== undefined ? Number(req.query.limit) : 20,
        q: typeof req.query.q === 'string' ? req.query.q : '',
        eligibleForReturn: req.query.eligibleForReturn === '1' || req.query.eligibleForReturn === 'true'
      });
      return res.json({
        success: true,
        count: result.data.length,
        data: result.data,
        pagination: result.pagination
      });
    }

    const items = await dbManager.getVendorSalesInvoices();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch vendor sales invoices');
  }
});

apiRouter.get(['/vendor-sales-invoices/next-number', '/vendor-sales-invoices/next-number/'], requireVendorSalesInvoiceAdmin, async (_req: Request, res: Response) => {
  try {
    const nextNumber = await dbManager.getNextVendorSalesInvoiceNumber();
    res.json({ success: true, data: { invoiceNumber: nextNumber } });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to generate next vendor sales invoice number');
  }
});

apiRouter.get(['/vendor-sales-invoices/:id', '/vendor-sales-invoices/:id/'], requireVendorSalesInvoiceAdmin, async (req: Request, res: Response) => {
  try {
    const invoice = await dbManager.getVendorSalesInvoiceById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Vendor sales invoice not found.' });
    }
    res.json({ success: true, data: invoice });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch vendor sales invoice details');
  }
});

apiRouter.post(['/vendor-sales-invoices', '/vendor-sales-invoices/'], requireVendorSalesInvoiceAdmin, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const payload = { ...(req.body || {}), id: req.body?.id || `vsi-${Date.now()}` };
    const saved = await dbManager.saveVendorSalesInvoice(payload, actor);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create vendor sales invoice');
  }
});

const handleVendorSalesInvoiceUpdate = async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const saved = await dbManager.saveVendorSalesInvoice({ ...(req.body || {}), id: req.params.id }, actor);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update vendor sales invoice');
  }
};

apiRouter.put(['/vendor-sales-invoices/:id', '/vendor-sales-invoices/:id/'], requireVendorSalesInvoiceAdmin, handleVendorSalesInvoiceUpdate);
apiRouter.post(['/vendor-sales-invoices/:id', '/vendor-sales-invoices/:id/'], requireVendorSalesInvoiceAdmin, handleVendorSalesInvoiceUpdate);

apiRouter.post(['/vendor-sales-invoices/:id/payments', '/vendor-sales-invoices/:id/payments/'], requireVendorSalesInvoiceAdmin, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.recordVendorSalesPayment(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record payment on vendor sales invoice');
  }
});

apiRouter.delete(['/vendor-sales-invoices/:id', '/vendor-sales-invoices/:id/'], requireVendorSalesInvoiceAdmin, async (req: Request, res: Response) => {
  try {
    await dbManager.deleteVendorSalesInvoice(req.params.id);
    res.json({ success: true, message: 'Vendor sales invoice deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete vendor sales invoice');
  }
});

// Warehouses
apiRouter.get('/warehouses', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage', 'inventory.view', 'projects.stage_checklist'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant', 'Sales Manager', 'Site Inspector']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to access warehouse records.' });
    }
    const items = await dbManager.getWarehouses();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch warehouses');
  }
});

apiRouter.post('/warehouses', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const wh = { ...req.body, id: req.body.id || `wh-${Date.now()}` };
    const saved = await dbManager.saveWarehouse(wh);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save warehouse');
  }
});

apiRouter.put('/warehouses/:id', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const saved = await dbManager.saveWarehouse({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update warehouse');
  }
});

apiRouter.delete('/warehouses/:id', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    await dbManager.deleteWarehouse(req.params.id);
    res.json({ success: true, message: 'Warehouse deleted from MySQL.' });
  } catch (err: any) {
    if (String(err?.message || '').includes('Primary/Default warehouse')) {
      res.status(400).json({ success: false, error: err.message });
      return;
    }
    sendApiError(res, err, 'Failed to delete warehouse');
  }
});

// Stock Movements
apiRouter.get('/stock-movements', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage', 'inventory.view', 'projects.stage_checklist'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant', 'Sales Manager', 'Site Inspector']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to access stock movements.' });
    }
    const items = await dbManager.getStockMovements();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch stock movements');
  }
});

apiRouter.post('/stock-movements', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to record stock movements.' });
    }
    const sm = { ...req.body, id: req.body.id || `sm-${Date.now()}` };
    const saved = await dbManager.saveStockMovement(sm);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save stock movement');
  }
});

// Stock Audits
apiRouter.get('/stock-audits', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage', 'finance.audit'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to access stock audits.' });
    }
    const items = await dbManager.getStockAudits();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch stock audits');
  }
});

apiRouter.post('/stock-audits', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['inventory.products_manage', 'inventory.purchase_orders', 'inventory.bom_manage'], ['Admin', 'Super Admin', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to create stock audits.' });
    }
    const sa = { ...req.body, id: req.body.id || `audit-${Date.now()}` };
    const saved = await dbManager.saveStockAudit(sa);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save stock audit');
  }
});

apiRouter.delete('/stock-audits/:id', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    await dbManager.deleteStockAudit(req.params.id);
    res.json({ success: true, message: 'Stock audit deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete stock audit');
  }
});

// ==========================================================
// 9. QUOTATIONS & SITE SURVEYS APIS
// ==========================================================

apiRouter.get('/quotations', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const isCust = isCustomerUser(actor);
    if (!isCust && !(await dbManager.hasAclPermission(actor.role, ['crm.quotations.view', 'crm.quotations.create', 'crm.quotations.approve', 'crm.customers.view', 'finance.view', 'finance.invoices'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Accountant']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to view quotations.' });
    }
    let items = await dbManager.getQuotations();
    if (isCust) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((q: any) => recordMatchesCustomerScopeNode(q, scope));
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch quotations');
  }
});

apiRouter.post('/quotations', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['crm.quotations.create', 'crm.quotations.approve'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to create quotations.' });
    }
    const q = { ...req.body, id: req.body.id || `quote-${Date.now()}` };
    const saved = await dbManager.saveQuotation(q);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save quotation');
  }
});

apiRouter.put('/quotations/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['crm.quotations.create', 'crm.quotations.approve'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to update quotations.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveQuotation({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update quotation');
  }
});

apiRouter.delete('/quotations/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'crm.quotations.delete', ['Admin', 'Super Admin', 'Sales Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to delete quotations.' });
    }
    await dbManager.deleteQuotation(req.params.id);
    res.json({ success: true, message: 'Quotation deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete quotation');
  }
});

// Site Surveys
apiRouter.get('/surveys', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const isCust = isCustomerUser(actor);
    if (!isCust && !(await dbManager.hasAclPermission(actor.role, ['survey.submit', 'survey.approve', 'survey.view', 'projects.create', 'projects.edit_specs'], ['Admin', 'Super Admin', 'Project Manager', 'Sales Manager', 'Sales Executive', 'Site Survey Engineer', 'Site Inspector']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to view site surveys.' });
    }
    let items = await dbManager.getSurveys();
    if (isCust) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((s: any) => recordMatchesCustomerScopeNode(s, scope));
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch surveys');
  }
});

apiRouter.post('/surveys', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['survey.submit', 'survey.approve'], ['Admin', 'Super Admin', 'Project Manager', 'Site Survey Engineer', 'Site Inspector']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to create site surveys.' });
    }
    const s = { ...req.body, id: req.body.id || `surv-${Date.now()}` };
    const saved = await dbManager.saveSurvey(s);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save survey');
  }
});

apiRouter.put('/surveys/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, ['survey.submit', 'survey.approve'], ['Admin', 'Super Admin', 'Project Manager', 'Site Survey Engineer', 'Site Inspector']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to update site surveys.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveSurvey({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update survey');
  }
});

apiRouter.delete('/surveys/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    if (isCustomerUser(actor) || !['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER'].includes(roleUpper)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Only Administrators or Project Managers can delete site surveys.' });
    }
    await dbManager.deleteSurvey(req.params.id);
    res.json({ success: true, message: 'Survey deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete survey');
  }
});

// ==========================================================
// 10. FINANCE (PAYMENTS & EXPENSES)
// ==========================================================

apiRouter.get('/payments', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) {
      const scope = await getCustomerScopeContextNode(actor);
      const items = (await dbManager.getPayments()).filter((p: any) => recordMatchesCustomerScopeNode(p, scope));
      return res.json({ success: true, count: items.length, data: items });
    }
    const canViewPayments = await dbManager.hasAclPermission(
      actor.role,
      ['finance.view', 'finance.receipts', 'finance.reports', 'reports.customer_ledger'],
      ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager']
    );
    if (!canViewPayments) {
      return res.status(403).json({ success: false, error: 'Access denied: Finance viewing privileges required.' });
    }
    const items = await dbManager.getPayments();
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch payments');
  }
});

apiRouter.post('/payments', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, error: 'Forbidden: Customers cannot record payments.' });
    const canCreateReceipt = await dbManager.hasAclPermission(
      actor.role,
      ['finance.receipts'],
      ['Admin', 'Super Admin', 'Accountant', 'Project Manager']
    );
    if (!canCreateReceipt) {
      return res.status(403).json({ success: false, error: 'Access denied: Receipt recording privileges required.' });
    }
    const pay = { ...req.body, id: req.body.id || `pay-${Date.now()}` };
    const saved = await dbManager.savePayment(pay);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save payment');
  }
});

// Batch Payment Import (Excel / CSV Hub)
apiRouter.post(['/payments/import', '/payments/import/'], requireRole(['Admin', 'Super Admin', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const { payments, rows } = req.body || {};
    const list = Array.isArray(payments) ? payments : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No payment records provided for import.' });
      return;
    }
    const result = await dbManager.importPayments(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Payment Import Error]:', err);
    sendApiError(res, err, 'Database error during payment import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.delete('/payments/:id', requireRole(['Admin', 'Super Admin', 'Accountant']), async (req: Request, res: Response) => {
  try {
    await dbManager.deletePayment(req.params.id);
    res.json({ success: true, message: 'Payment deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete payment');
  }
});

apiRouter.get('/expenses', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, error: 'Forbidden: Customer accounts cannot access internal expenses.' });
    const rawItems = await dbManager.getExpenses();
    const items = filterExpensesForActor(rawItems, actor);
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch expenses');
  }
});

apiRouter.post('/expenses', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, error: 'Forbidden: Customer accounts cannot submit internal expenses.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    const isFinancePriv = ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'HR MANAGER'].includes(roleUpper);
    const reqStatusUpper = String(req.body?.status || '').trim().toUpperCase();
    if (!isFinancePriv && (reqStatusUpper === 'APPROVED' || reqStatusUpper === 'PAID')) {
      return res.status(403).json({ success: false, error: 'Forbidden: Admin, HR Manager, or Accountant authorization is required to approve or pay expenses.' });
    }
    const ex = {
      ...req.body,
      id: req.body?.id || `exp-${Date.now()}`,
      ...(isFinancePriv
        ? {}
        : {
            status: reqStatusUpper === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL',
            employeeId: actor.employeeId || actor.id,
            employeeName: actor.name || actor.email || '',
            submittedBy: actor.name || actor.email || ''
          })
    };
    const saved = await dbManager.saveExpense(ex);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save expense');
  }
});

apiRouter.put('/expenses/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, error: 'Forbidden: Customer accounts cannot update internal expenses.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    const isFinancePriv = ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'HR MANAGER'].includes(roleUpper);
    const reqStatusUpper = String(req.body?.status || '').trim().toUpperCase();
    if (!isFinancePriv && (reqStatusUpper === 'APPROVED' || reqStatusUpper === 'PAID')) {
      return res.status(403).json({ success: false, error: 'Forbidden: Admin, HR Manager, or Accountant authorization is required to approve or pay expenses.' });
    }
    if (!isFinancePriv) {
      const allExpenses = await dbManager.getExpenses();
      const target = allExpenses.find((e: any) => String(e.id || '') === String(req.params.id));
      if (target && filterExpensesForActor([target], actor).length === 0) {
        return res.status(403).json({ success: false, error: 'Forbidden: You can only edit your own expense claims.' });
      }
      if (target && ['APPROVED', 'PAID'].includes(String(target.status || '').toUpperCase())) {
        return res.status(403).json({ success: false, error: 'Forbidden: Approved or disbursed expenses cannot be modified.' });
      }
    }
    const ex = {
      ...(req.body || {}),
      id: req.params.id,
      ...(isFinancePriv ? {} : { status: reqStatusUpper === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL' })
    };
    const saved = await dbManager.saveExpense(ex);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update expense');
  }
});

// Batch Expense Import (Excel / CSV Hub)
apiRouter.post(['/expenses/import', '/expenses/import/'], requireRole(['Admin', 'Super Admin', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const { expenses, rows } = req.body || {};
    const list = Array.isArray(expenses) ? expenses : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : []));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No expense records provided for import.' });
      return;
    }
    const result = await dbManager.importExpenses(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Expense Import Error]:', err);
    sendApiError(res, err, 'Database error during expense import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

apiRouter.delete('/expenses/:id', requireRole(['Admin', 'Super Admin', 'Accountant']), async (req: Request, res: Response) => {
  try {
    await dbManager.deleteExpense(req.params.id);
    res.json({ success: true, message: 'Expense deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete expense');
  }
});

// ==========================================================
// 11. SERVICE TICKETS & AMC CONTRACTS
// ==========================================================

// Eligible Active Field Workers / Technicians for Service Assignment (Admin Only)
apiRouter.get('/service-tickets/technicians', requireAdminOnly, async (_req: Request, res: Response) => {
  try {
    const technicians = await dbManager.getEligibleServiceTechnicians();
    res.json({ success: true, count: technicians.length, data: technicians });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch eligible service technicians');
  }
});

apiRouter.get('/service-tickets', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    let items = await dbManager.getServiceTickets();
    if (isCustomerUser(user)) {
      const scope = await getCustomerScopeContextNode(user);
      items = items.filter((t: any) => recordMatchesCustomerScopeNode(t, scope));
    } else {
      const hasGlobalServiceView = await dbManager.hasAclPermission(
        user.role,
        ['service.view', 'service.amc_manage', 'service.manage'],
        ['Admin', 'Super Admin', 'Service Manager', 'Project Manager']
      );
      items = filterServiceTicketsForActor(items, user, hasGlobalServiceView);
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch service tickets');
  }
});

apiRouter.get(['/service-tickets/:id/details', '/service-tickets/:id'], async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    const details = await dbManager.getServiceTicketDetails(req.params.id);
    if (!details) {
      return res.status(404).json({ success: false, message: 'Service ticket not found.' });
    }
    if (isCustomerUser(user)) {
      const scope = await getCustomerScopeContextNode(user);
      if (!recordMatchesCustomerScopeNode(details, scope)) {
        return res.status(403).json({ success: false, message: 'Access denied: You can only view your own service tickets.' });
      }
    } else {
      const hasGlobalServiceView = await dbManager.hasAclPermission(
        user.role,
        ['service.view', 'service.amc_manage', 'service.manage'],
        ['Admin', 'Super Admin', 'Service Manager', 'Project Manager']
      );
      if (!hasGlobalServiceView && !isAssignedServiceTicket(details, user)) {
        return res.status(403).json({ success: false, message: 'Access denied: You can only view service tickets assigned to you.' });
      }
    }
    res.json({ success: true, data: details });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch service ticket details');
  }
});

apiRouter.post('/service-tickets', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    const roleUpper = String(user.role || '').trim().toUpperCase();
    const isActorAdmin = roleUpper === 'ADMIN' || roleUpper === 'SUPER ADMIN';
    const body = req.body || {};

    let tk: any = {
      ...body,
      id: body.id || `srv-${Date.now()}`
    };

    if (!isActorAdmin) {
      tk = {
        ...tk,
        status: 'OPEN',
        assignedTechnicianId: '',
        assignedTechnicianName: '',
        assignedToName: 'Unassigned'
      };
      if (isCustomerUser(user)) {
        const custId = user.customerId || user.linkedEntityId;
        if (custId) tk.customerId = custId;
        tk.customerName = user.name || 'Customer';
      }
    } else if (tk.assignedTechnicianId) {
      const eligible = await dbManager.getEligibleServiceTechnicians();
      const matched = eligible.find(t => t.id === tk.assignedTechnicianId);
      if (!matched) {
        return res.status(400).json({
          success: false,
          message: 'Selected technician is not an active eligible Field Worker / Technician.'
        });
      }
      tk.assignedTechnicianId = matched.id;
      tk.assignedTechnicianName = matched.name;
      if (!tk.status || tk.status === 'OPEN') {
        tk.status = 'ASSIGNED';
      }
    }

    const saved = await dbManager.saveServiceTicket(tk, user);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save service ticket');
  }
});

// Batch Service Tickets Import (Excel / CSV Hub)
apiRouter.post(['/service-tickets/import', '/service/import', '/service-tickets/import/', '/service/import/'], requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const { tickets, service, rows } = req.body || {};
    const list = Array.isArray(tickets) ? tickets : (Array.isArray(service) ? service : (Array.isArray(rows) ? rows : (Array.isArray(req.body) ? req.body : [])));
    if (!list || list.length === 0) {
      res.status(400).json({ success: false, message: 'No service ticket records provided for import.' });
      return;
    }
    const result = await dbManager.importServiceTickets(list);
    res.json(result);
  } catch (err: any) {
    console.error('[MySQL Service Ticket Import Error]:', err);
    sendApiError(res, err, 'Database error during service tickets import.', {
      total: 0,
      imported: 0,
      skipped: 0,
      failed: 0
    });
  }
});

// Admin-only: Assign, Reassign, or Unassign Technician
apiRouter.put('/service-tickets/:id/assign', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.assignServiceTicketTechnician(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated, message: 'Technician assignment updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update technician assignment');
  }
});

apiRouter.post('/service-tickets/:id/assign', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.assignServiceTicketTechnician(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated, message: 'Technician assignment updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update technician assignment');
  }
});

// Admin-only: Update Status, Priority, Technician, Scheduled Date, Remarks & Resolution Details
apiRouter.put('/service-tickets/:id/admin-update', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.adminUpdateServiceTicket(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated, message: 'Service ticket updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update service ticket');
  }
});

apiRouter.patch('/service-tickets/:id/admin-update', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.adminUpdateServiceTicket(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated, message: 'Service ticket updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update service ticket');
  }
});

apiRouter.put('/service-tickets/:id', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const updated = await dbManager.adminUpdateServiceTicket(req.params.id, req.body || {}, actor);
    res.json({ success: true, data: updated, message: 'Service ticket updated in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update service ticket');
  }
});

apiRouter.delete('/service-tickets/:id', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    await dbManager.deleteServiceTicket(req.params.id);
    res.json({ success: true, message: 'Service ticket deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete service ticket');
  }
});

apiRouter.get('/amc-contracts', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const isCust = isCustomerUser(actor);
    if (!isCust && !(await dbManager.hasAclPermission(actor.role, ['service.amc_manage', 'service.view', 'crm.customers.view', 'finance.view'], ['Admin', 'Super Admin', 'Service Manager', 'Accountant', 'Sales Manager', 'Project Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient permissions to view AMC contracts.' });
    }
    let items = await dbManager.getAMCContracts();
    if (isCust) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((a: any) => recordMatchesCustomerScopeNode(a, scope));
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch AMC contracts');
  }
});

apiRouter.post('/amc-contracts', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'service.amc_manage', ['Admin', 'Super Admin', 'Service Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to create AMC contracts.' });
    }
    const amc = { ...req.body, id: req.body.id || `amc-${Date.now()}` };
    const saved = await dbManager.saveAMCContract(amc);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save AMC contract');
  }
});

apiRouter.put('/amc-contracts/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'service.amc_manage', ['Admin', 'Super Admin', 'Service Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to modify AMC contracts.' });
    }
    const { id } = req.params;
    const saved = await dbManager.saveAMCContract({ ...req.body, id });
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update AMC contract');
  }
});

apiRouter.delete('/amc-contracts/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor) || !(await dbManager.hasAclPermission(actor.role, 'service.amc_manage', ['Admin', 'Super Admin', 'Service Manager']))) {
      return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to delete AMC contracts.' });
    }
    await dbManager.deleteAMCContract(req.params.id);
    res.json({ success: true, message: 'AMC contract deleted from MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete AMC contract');
  }
});

// ==========================================================
// 12. NOTIFICATIONS & SYSTEM SETTINGS
// ==========================================================

apiRouter.get('/notifications', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    let items = await dbManager.getNotifications();
    if (isCustomerUser(actor)) {
      const scope = await getCustomerScopeContextNode(actor);
      items = items.filter((n: any) => {
        const uid = String(n?.userId || '').trim();
        if (scope.userId && uid === scope.userId) return true;
        return recordMatchesCustomerScopeNode(n, scope);
      });
    } else {
      items = filterNotificationsForActor(items, actor);
    }
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch notifications');
  }
});

apiRouter.post('/notifications', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, error: 'Forbidden: Customers cannot broadcast notifications.' });
    const roleUpper = String(actor.role || '').trim().toUpperCase();
    const canBroadcastOrTargetOthers = ['ADMIN', 'SUPER ADMIN', 'PROJECT MANAGER', 'HR MANAGER', 'SERVICE MANAGER', 'ACCOUNTANT', 'SALES MANAGER'].includes(roleUpper);
    if (!canBroadcastOrTargetOthers) {
      const targetUid = String(req.body?.userId || '').trim().toLowerCase();
      const actorIds = new Set([actor.id, actor.userId, actor.employeeId].filter(Boolean).map((v: any) => String(v).trim().toLowerCase()));
      if (!targetUid || !actorIds.has(targetUid) || req.body?.customerId) {
        return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges to broadcast or send notifications to other users.' });
      }
    }
    const n = { ...req.body, id: req.body.id || `notif-${Date.now()}` };
    const saved = await dbManager.saveNotification(n);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save notification');
  }
});

apiRouter.put('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const items = await dbManager.getNotifications();
    const target = items.find((n: any) => n.id === req.params.id);
    if (target) {
      if (isCustomerUser(actor)) {
        const scope = await getCustomerScopeContextNode(actor);
        const uid = String(target?.userId || '').trim();
        const owns = (scope.userId && uid === scope.userId) || recordMatchesCustomerScopeNode(target, scope);
        if (!owns) {
          return res.status(403).json({ success: false, error: 'Forbidden: Cannot modify another user notification.' });
        }
      } else if (filterNotificationsForActor([target], actor).length === 0) {
        return res.status(403).json({ success: false, error: 'Forbidden: Cannot modify another user notification.' });
      }
      target.isRead = true;
      await dbManager.saveNotification(target);
    }
    res.json({ success: true, message: 'Notification marked read in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update notification');
  }
});

apiRouter.put('/notifications/mark-all-read', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const items = await dbManager.getNotifications();
    const isCust = isCustomerUser(actor);
    const scope = isCust ? await getCustomerScopeContextNode(actor) : null;
    for (const n of items) {
      if (scope) {
        const uid = String(n?.userId || '').trim();
        const owns = (scope.userId && uid === scope.userId) || recordMatchesCustomerScopeNode(n, scope);
        if (!owns) continue;
      } else if (filterNotificationsForActor([n], actor).length === 0) {
        continue;
      }
      if (!n.isRead) {
        n.isRead = true;
        await dbManager.saveNotification(n);
      }
    }
    res.json({ success: true, message: 'All notifications marked read in MySQL.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to mark all read');
  }
});

// System Settings
apiRouter.get('/settings', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    const s = await dbManager.getSettings();
    res.json({ success: true, data: isCustomerUser(actor) ? sanitizeSettingsForCustomer(s) : s });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch settings');
  }
});

apiRouter.post('/settings', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const s = req.body || {};
    const saved = await dbManager.saveSettings(s);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save settings');
  }
});

// ==========================================================
// GMAIL SMTP CONFIGURATION (STRICT ADMIN ONLY) & APP EMAIL
// ==========================================================
apiRouter.get('/settings/email', requireAdminOnly, async (_req: Request, res: Response) => {
  try {
    const data = await dbManager.getSanitizedEmailSettings();
    res.json({ success: true, data });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load Gmail email configuration');
  }
});

const handleSaveEmailSettings = async (req: Request, res: Response) => {
  try {
    const existing = await dbManager.getEmailSettingsInternal();
    const hasExistingPassword = Boolean(existing?.encrypted_app_password && existing?.iv && existing?.auth_tag);

    const validation = validateEmailConfigInput(req.body, hasExistingPassword);
    if (validation.valid === false) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    let encryptedAppPassword = existing?.encrypted_app_password || '';
    let iv = existing?.iv || '';
    let authTag = existing?.auth_tag || '';

    if (validation.data.appPassword) {
      const enc = encryptSecret(validation.data.appPassword);
      encryptedAppPassword = enc.ciphertext;
      iv = enc.iv;
      authTag = enc.authTag;
    }

    const user = (req as any).user;
    const updatedBy = String(user?.email || user?.name || user?.id || 'Admin');

    const saved = await dbManager.saveEmailSettings({
      gmailAddress: validation.data.gmailAddress,
      smtpHost: validation.data.smtpHost,
      smtpPort: validation.data.smtpPort,
      smtpSecurity: validation.data.smtpSecurity,
      senderName: validation.data.senderName,
      encryptedAppPassword,
      iv,
      authTag,
      enabled: validation.data.enabled,
      updatedBy
    });

    res.json({
      success: true,
      message: 'Gmail SMTP configuration saved securely to MySQL.',
      data: saved
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save Gmail email configuration');
  }
};

apiRouter.post('/settings/email', requireAdminOnly, handleSaveEmailSettings);
apiRouter.put('/settings/email', requireAdminOnly, handleSaveEmailSettings);

apiRouter.delete('/settings/email', requireAdminOnly, async (_req: Request, res: Response) => {
  try {
    await dbManager.deleteEmailSettings();
    const data = await dbManager.getSanitizedEmailSettings();
    res.json({
      success: true,
      message: 'Gmail SMTP credentials removed from MySQL.',
      data
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete Gmail email configuration');
  }
});

apiRouter.post('/settings/email/test', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const stored = await dbManager.getEmailSettingsInternal();
    const body = req.body || {};

    const gmailAddress = String(body.gmailAddress || stored?.gmail_address || '').trim().toLowerCase();
    const smtpSecurity: SmtpSecurity =
      String(body.smtpSecurity || stored?.smtp_security || 'TLS').toUpperCase() === 'SSL' ? 'SSL' : 'TLS';
    const smtpHost = String(body.smtpHost || stored?.smtp_host || 'smtp.gmail.com').trim();
    const smtpPort = Number(body.smtpPort || stored?.smtp_port || (smtpSecurity === 'SSL' ? 465 : 587));
    const senderName = String(body.senderName || stored?.sender_name || 'Rejoy Solar ERP').trim();
    const recipientEmail = String(body.testRecipient || gmailAddress || user?.email || '').trim();

    if (!isValidEmailAddress(gmailAddress)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid Gmail email address before testing.' });
    }
    if (!isValidEmailAddress(recipientEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid test recipient email address.' });
    }

    let decryptedPassword = body.appPassword ? normalizeAppPassword(body.appPassword) : '';
    if (!decryptedPassword && stored?.encrypted_app_password && stored?.iv && stored?.auth_tag) {
      decryptedPassword = decryptSecret(stored.encrypted_app_password, stored.iv, stored.auth_tag);
    }

    if (!decryptedPassword) {
      return res.status(400).json({
        success: false,
        message: 'Gmail App Password is required to send a test email.'
      });
    }

    try {
      const result = await verifyAndSendTestEmail({
        config: { gmailAddress, smtpHost, smtpPort, smtpSecurity, senderName },
        decryptedPassword,
        recipientEmail,
        requestedBy: String(user?.name || user?.email || 'Admin')
      });

      let latestSanitized = null;
      if (stored) {
        latestSanitized = await dbManager.updateEmailTestStatus(
          'SUCCESS',
          `Test email delivered to ${recipientEmail} (Message ID: ${result.messageId})`,
          result.sentAt
        );
      }

      return res.json({
        success: true,
        message: `Test email sent successfully to ${recipientEmail}.`,
        data: {
          messageId: result.messageId,
          sentAt: result.sentAt,
          recipientEmail,
          settings: latestSanitized
        }
      });
    } catch (smtpErr: any) {
      const cleanMessage = formatSmtpError(smtpErr);
      let latestSanitized = null;
      if (stored) {
        latestSanitized = await dbManager.updateEmailTestStatus('FAILED', cleanMessage).catch(() => null);
      }
      return res.status(400).json({
        success: false,
        message: cleanMessage,
        data: latestSanitized ? { settings: latestSanitized } : undefined
      });
    }
  } catch (err: any) {
    sendApiError(res, err, 'Failed to run Gmail SMTP test');
  }
});

// Safe status endpoint for authenticated ERP staff workflows (never exposes secrets)
apiRouter.get('/email/status', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['crm.quotations.create', 'finance.invoices', 'finance.receipts', 'settings.manage'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Accountant', 'Service Manager', 'HR Manager']))) {
      return res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges to inspect email configuration status.' });
    }
    const sanitized = await dbManager.getSanitizedEmailSettings();
    res.json({
      success: true,
      data: {
        configured: sanitized.configured,
        enabled: sanitized.enabled,
        senderName: sanitized.senderName,
        gmailAddress: sanitized.configured ? sanitized.gmailAddress : ''
      }
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to check email configuration status');
  }
});

// Application email sending endpoint for authenticated ERP workflows
apiRouter.post('/email/send', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required to send emails.' });
    }
    if (isCustomerUser(user) || !(await dbManager.hasAclPermission(user.role, ['crm.quotations.create', 'finance.invoices', 'finance.receipts', 'settings.manage'], ['Admin', 'Super Admin', 'Sales Manager', 'Sales Executive', 'Project Manager', 'Accountant', 'Service Manager', 'HR Manager']))) {
      return res.status(403).json({ success: false, message: 'Access denied: Insufficient privileges to send ERP emails.' });
    }

    const row = await dbManager.getEmailSettingsInternal();
    try {
      const result = await sendConfiguredEmail(row, {
        to: req.body?.to,
        cc: req.body?.cc,
        bcc: req.body?.bcc,
        replyTo: req.body?.replyTo,
        subject: req.body?.subject,
        text: req.body?.text,
        html: req.body?.html,
        attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : undefined
      });
      res.json({
        success: true,
        message: `Email sent successfully to ${result.accepted.join(', ')}.`,
        data: result
      });
    } catch (sendErr: any) {
      const status = typeof sendErr?.statusCode === 'number' ? sendErr.statusCode : 400;
      const msg = sendErr?.statusCode === 400 ? sendErr.message : formatSmtpError(sendErr);
      res.status(status).json({
        success: false,
        message: msg
      });
    }
  } catch (err: any) {
    sendApiError(res, err, 'Failed to send email');
  }
});

// ACL Config & Audit Logs
apiRouter.get('/acl/config', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden: Customer accounts cannot access internal role permissions.' });
    }
    const cfg = await dbManager.getAclConfig();
    res.json({ success: true, data: sanitizeAclConfigForActor(cfg, actor) });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch ACL config');
  }
});

apiRouter.post('/acl/config', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const cfg = req.body || {};
    const saved = await dbManager.saveAclConfig(cfg);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save ACL config');
  }
});

apiRouter.get('/acl/audit-logs', requireAdminOnly, async (_req: Request, res: Response) => {
  try {
    const logs = await dbManager.getAclAuditLogs();
    res.json({ success: true, data: logs });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch ACL audit logs');
  }
});

apiRouter.post('/acl/audit-logs', requireAdminOnly, async (req: Request, res: Response) => {
  try {
    const log = req.body || {};
    const saved = await dbManager.addAclAuditLog(log);
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to add ACL audit log');
  }
});

// ==========================================================
// ACCOUNTING & FINANCE MODULE ROUTES (/api/accounting/*)
// ==========================================================

const requireFinanceViewer = async (req: Request, res: Response, next: () => void) => {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  }
  if (isCustomerUser(user)) {
    return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access internal accounting.' });
  }
  const allowed = await dbManager.hasAclPermission(
    user.role,
    ['finance.view', 'finance.banking', 'finance.receipts', 'finance.vendors', 'finance.ledger', 'finance.audit', 'finance.expenses', 'finance.reports'],
    ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'HR Manager']
  );
  if (allowed) {
    return next();
  }
  return res.status(403).json({ success: false, message: 'Access denied: Finance module privileges required.' });
};

const requireFinanceManager = (req: Request, res: Response, next: () => void) => {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  }
  if (isCustomerUser(user)) {
    return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot modify accounting records.' });
  }
  const role = String(user.role || '').trim().toUpperCase();
  if (['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(role)) {
    return next();
  }
  return res.status(403).json({ success: false, message: 'Access denied: Admin or Accountant authorization required.' });
};

const getRequiredPool = () => {
  const pool = dbManager.getPool();
  if (!pool) {
    throw new Error('MySQL database connection is unavailable.');
  }
  return pool;
};

apiRouter.get('/accounting/bank-accounts/search', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await accountingService.searchBankAccounts(pool, { q, page, limit });
    res.json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search cash/bank accounts');
  }
});

apiRouter.get('/accounting/bank-accounts', requireFinanceViewer, async (_req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const accounts = await accountingService.getBankAccounts(pool);
    res.json({ success: true, count: accounts.length, data: accounts });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch cash/bank accounts');
  }
});

apiRouter.get('/accounting/workspace', requireFinanceViewer, async (_req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const data = await accountingService.getWorkspace(pool);
    res.json({ success: true, data });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load Accounting & Finance workspace');
  }
});

apiRouter.get('/accounting/bank-register', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const bankAccountId = typeof req.query.bankAccountId === 'string' ? req.query.bankAccountId : 'ALL';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const source = typeof req.query.source === 'string' ? req.query.source : undefined;
    const data = await accountingService.getBankRegister(pool, {
      bankAccountId,
      startDate,
      endDate,
      search,
      source
    });
    res.json({ success: true, data });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch cash & bank register');
  }
});

// Master Options (Account Types, Register Types, Expense Entry Types, Asset Categories)
apiRouter.get('/accounting/master-options', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const optionGroup = typeof req.query.group === 'string' ? req.query.group : undefined;
    const data = await accountingService.getMasterOptions(pool, optionGroup);
    res.json({ success: true, count: data.length, data });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to fetch finance master options');
  }
});

apiRouter.post('/accounting/master-options', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const optionGroup = String(req.body?.optionGroup || '').trim().toUpperCase();
    const role = String(user?.role || '').trim();
    if (optionGroup !== 'ENTRY_TYPE' && !['Admin', 'Super Admin', 'Accountant'].includes(role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Admin or Accountant authorization required to create this master option.'
      });
    }
    const pool = getRequiredPool();
    const created = await accountingService.createMasterOption(pool, req.body || {}, user);
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create finance master option');
  }
});

// Chart of Accounts
apiRouter.post('/accounting/accounts', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const saved = await accountingService.saveAccount(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: saved });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save ledger account');
  }
});

apiRouter.delete('/accounting/accounts/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteAccount(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Ledger account deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete ledger account');
  }
});

// Journal Entries
apiRouter.post('/accounting/journals', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveJournalEntry(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save journal entry');
  }
});

apiRouter.post('/accounting/journals/:id/post', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.postJournalEntry(pool, req.params.id, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to post journal entry');
  }
});

apiRouter.post('/accounting/journals/:id/reverse', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.reverseJournalEntry(pool, req.params.id, (req as any).user, req.body?.reason);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to reverse journal entry');
  }
});

apiRouter.delete('/accounting/journals/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteJournalEntry(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Draft journal entry deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete draft journal entry');
  }
});

// Customer Receipts
apiRouter.post('/accounting/customer-receipts', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.recordCustomerReceipt(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record customer receipt');
  }
});

apiRouter.put('/accounting/customer-receipts/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.recordCustomerReceipt(pool, { ...(req.body || {}), id: req.params.id }, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update customer receipt');
  }
});

apiRouter.delete('/accounting/customer-receipts/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteCustomerReceipt(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Customer receipt deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete customer receipt');
  }
});

// Vendor Bills & Payments
apiRouter.post('/accounting/vendor-bills', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveVendorBill(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save vendor bill');
  }
});

apiRouter.delete('/accounting/vendor-bills/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteVendorBill(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Unpaid vendor bill deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete vendor bill');
  }
});

apiRouter.post('/accounting/vendor-payments', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.recordVendorPayment(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record vendor payment');
  }
});

apiRouter.delete('/accounting/vendor-payments/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteVendorPayment(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Vendor payment reversed and deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete vendor payment');
  }
});

// Cash & Bank
apiRouter.post('/accounting/bank-accounts', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveBankAccount(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save bank account');
  }
});

apiRouter.delete('/accounting/bank-accounts/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteBankAccount(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Cash/Bank register deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete cash/bank register');
  }
});

apiRouter.post('/accounting/bank-transfers', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.recordBankTransfer(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record bank transfer');
  }
});

apiRouter.delete('/accounting/bank-transfers/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteBankTransfer(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Contra transfer reversed and deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete contra transfer');
  }
});

// Suspense Account Register & Bank Transfers
apiRouter.get('/accounting/suspense', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const items = await accountingService.getSuspenseEntries(pool, status);
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load suspense entries');
  }
});

apiRouter.post('/accounting/suspense', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const created = await accountingService.recordSuspenseReceipt(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record unidentified suspense receipt');
  }
});

apiRouter.post('/accounting/suspense/:id/transfer', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.transferSuspenseToBank(pool, req.params.id, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to verify and transfer suspense amount');
  }
});

apiRouter.post('/accounting/bank-reconciliations', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveBankReconciliation(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save bank reconciliation');
  }
});

apiRouter.delete('/accounting/bank-reconciliations/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteBankReconciliation(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Draft bank reconciliation deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete bank reconciliation');
  }
});

// Creditors Master (Payees for Expenses & Reimbursements)
apiRouter.get('/accounting/creditors/search', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await accountingService.searchCreditors(pool, { q, page, limit });
    res.json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to search creditors');
  }
});

apiRouter.get('/accounting/creditors', requireFinanceViewer, async (_req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const creditors = await accountingService.getCreditors(pool);
    res.json({ success: true, count: creditors.length, data: creditors });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load creditors');
  }
});

apiRouter.post('/accounting/creditors', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const created = await accountingService.createCreditor(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to create creditor');
  }
});

// Expenses & Reimbursements Workflow
apiRouter.get('/accounting/expenses', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    const rawItems = await dbManager.getExpenses();
    const items = filterExpensesForActor(rawItems, actor);
    res.json({ success: true, count: items.length, data: items });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load expenses');
  }
});

apiRouter.post('/accounting/expenses', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveExpenseWithWorkflow(pool, req.body || {}, (req as any).user);
    res.status(201).json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to submit expense');
  }
});

apiRouter.put('/accounting/expenses/:id', requireFinanceViewer, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveExpenseWithWorkflow(pool, { ...(req.body || {}), id: req.params.id }, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update expense');
  }
});

apiRouter.delete('/accounting/expenses/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteExpense(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Expense deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete expense');
  }
});

apiRouter.post('/accounting/expenses/:id/approve', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const decision = req.body?.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    const result = await accountingService.approveOrRejectExpense(pool, req.params.id, decision, req.body?.reason || '', (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update expense approval status');
  }
});

apiRouter.post('/accounting/expenses/:id/pay', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.payExpense(pool, req.params.id, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to pay expense');
  }
});

// GST & TDS & E-Invoicing
apiRouter.post('/accounting/tds/:id/deposit', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.depositTdsEntry(pool, req.params.id, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to record TDS deposit challan');
  }
});

apiRouter.post('/accounting/einvoice/:invoiceId/generate', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.generateEinvoiceIrn(pool, req.params.invoiceId, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to generate E-Invoice IRN');
  }
});

// Budgets
apiRouter.post('/accounting/budgets', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveBudget(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save budget');
  }
});

apiRouter.delete('/accounting/budgets/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteBudget(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Budget deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete budget');
  }
});

// Fixed Assets
apiRouter.post('/accounting/assets', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.saveFixedAsset(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to save fixed asset');
  }
});

apiRouter.delete('/accounting/assets/:id', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    await accountingService.deleteFixedAsset(pool, req.params.id, (req as any).user);
    res.json({ success: true, message: 'Fixed asset deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete fixed asset');
  }
});

apiRouter.post('/accounting/assets/:id/depreciate', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.runAssetDepreciation(pool, req.params.id, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to run asset depreciation');
  }
});

apiRouter.post('/accounting/assets/:id/dispose', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.disposeAsset(pool, req.params.id, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to dispose fixed asset');
  }
});

// Settings & ERP Sync
const handleUpdateAccountingSettings = async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.updateSettings(pool, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to update finance settings');
  }
};
apiRouter.put('/accounting/settings', requireFinanceManager, handleUpdateAccountingSettings);
apiRouter.post('/accounting/settings', requireFinanceManager, handleUpdateAccountingSettings);

apiRouter.post('/accounting/sync-erp-vouchers', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.syncErpVouchers(pool, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to sync ERP vouchers into ledger');
  }
});

// ==========================================================
// EMPLOYEE EXPENSE CLAIMS, APPROVALS & BILL ATTACHMENTS
// ==========================================================
const saveUploadedBillFilesForClaim = (
  claimId: string,
  rawAttachments: any[],
  actorName: string
): Array<{
  writtenFullPath: string;
  record: {
    id: string;
    fileName: string;
    fileUrl: string;
    filePath: string;
    mimeType: string;
    fileSize: number;
    uploadedAt: string;
    uploadedBy: string;
  };
}> => {
  if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) return [];
  if (rawAttachments.length > 10) {
    throw Object.assign(new Error('Maximum 10 bill attachments per request.'), { statusCode: 400 });
  }
  const safeClaimId = path.basename(claimId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const uploadsBase = path.resolve(process.cwd(), 'uploads');
  const claimDir = path.resolve(uploadsBase, 'expense-claims', safeClaimId);
  if (!claimDir.startsWith(uploadsBase + path.sep)) {
    throw Object.assign(new Error('Invalid attachment directory path.'), { statusCode: 400 });
  }
  const written: Array<any> = [];
  try {
    for (const item of rawAttachments) {
      if (!item || !item.fileData) continue;
      const decoded = validateAndDecodeUploadNode(
        String(item.fileName || 'receipt.pdf'),
        String(item.fileData || ''),
        'bill'
      );
      fs.mkdirSync(claimDir, { recursive: true });
      const attId = `att-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      const diskFileName = `${attId}.${decoded.ext}`;
      const fullPath = path.resolve(claimDir, diskFileName);
      if (!fullPath.startsWith(claimDir + path.sep)) {
        throw Object.assign(new Error('Invalid attachment filename path.'), { statusCode: 400 });
      }
      fs.writeFileSync(fullPath, decoded.buffer);
      written.push({
        writtenFullPath: fullPath,
        record: {
          id: attId,
          fileName: decoded.safeFileName,
          fileUrl: `/api/uploads/expense-claims/${encodeURIComponent(safeClaimId)}/${encodeURIComponent(diskFileName)}`,
          filePath: `expense-claims/${safeClaimId}/${diskFileName}`,
          mimeType: decoded.mimeType,
          fileSize: decoded.fileSize,
          uploadedAt: new Date().toISOString(),
          uploadedBy: actorName
        }
      });
    }
    return written;
  } catch (err) {
    for (const w of written) {
      try { if (fs.existsSync(w.writtenFullPath)) fs.unlinkSync(w.writtenFullPath); } catch {}
    }
    throw err;
  }
};

apiRouter.get('/expense-claims', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot access employee expense claims.' });
    }
    const pool = getRequiredPool();
    const data = await accountingService.getEmployeeExpenseClaims(pool, actor, {
      scope: typeof req.query?.scope === 'string' ? req.query.scope : undefined,
      status: typeof req.query?.status === 'string' ? req.query.status : undefined,
      month: typeof req.query?.month === 'string' ? req.query.month : undefined,
      employeeId: typeof req.query?.employeeId === 'string' ? req.query.employeeId : undefined
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data, count: data.claims.length });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to load employee expense claims');
  }
});

apiRouter.post('/expense-claims', async (req: Request, res: Response) => {
  const actor = (req as any).user;
  if (!actor) return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  if (isCustomerUser(actor)) {
    return res.status(403).json({ success: false, message: 'Access denied: Customer accounts cannot submit expense claims.' });
  }
  const claimId = String(req.body?.id || '').trim() || `exp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  let uploaded: any[] = [];
  try {
    const pool = getRequiredPool();
    const rawFiles = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    uploaded = saveUploadedBillFilesForClaim(claimId, rawFiles, String(actor?.name || actor?.email || 'Employee'));
    const saved = await accountingService.saveEmployeeExpenseClaim(
      pool,
      { ...(req.body || {}), id: claimId },
      actor,
      uploaded.map(u => u.record)
    );
    res.status(201).json({ success: true, data: saved });
  } catch (err: any) {
    for (const u of uploaded) {
      try { if (fs.existsSync(u.writtenFullPath)) fs.unlinkSync(u.writtenFullPath); } catch {}
    }
    sendApiError(res, err, 'Failed to submit employee expense claim');
  }
});

apiRouter.put('/expense-claims/:id', async (req: Request, res: Response) => {
  const actor = (req as any).user;
  if (!actor) return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  if (isCustomerUser(actor)) {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }
  const claimId = req.params.id;
  let uploaded: any[] = [];
  try {
    const pool = getRequiredPool();
    await accountingService.assertCanAccessExpenseClaim(pool, claimId, actor, true);
    const rawFiles = Array.isArray(req.body?.newAttachments)
      ? req.body.newAttachments
      : (Array.isArray(req.body?.attachments) ? req.body.attachments.filter((a: any) => a?.fileData) : []);
    uploaded = saveUploadedBillFilesForClaim(claimId, rawFiles, String(actor?.name || actor?.email || 'Employee'));
    const saved = await accountingService.saveEmployeeExpenseClaim(
      pool,
      { ...(req.body || {}), id: claimId },
      actor,
      uploaded.map(u => u.record)
    );
    res.json({ success: true, data: saved });
  } catch (err: any) {
    for (const u of uploaded) {
      try { if (fs.existsSync(u.writtenFullPath)) fs.unlinkSync(u.writtenFullPath); } catch {}
    }
    sendApiError(res, err, 'Failed to update employee expense claim');
  }
});

apiRouter.post('/expense-claims/:id/attachments', async (req: Request, res: Response) => {
  const actor = (req as any).user;
  if (!actor) return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  if (isCustomerUser(actor)) {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }
  const claimId = req.params.id;
  let uploaded: any[] = [];
  try {
    const pool = getRequiredPool();
    await accountingService.assertCanAccessExpenseClaim(pool, claimId, actor, true);
    const rawList = Array.isArray(req.body?.files)
      ? req.body.files
      : (req.body?.fileData ? [{ fileName: req.body.fileName, fileData: req.body.fileData }] : []);
    if (rawList.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one bill attachment file is required.' });
    }
    uploaded = saveUploadedBillFilesForClaim(claimId, rawList, String(actor?.name || actor?.email || 'Employee'));
    let updatedAttachments: any[] = [];
    for (const u of uploaded) {
      updatedAttachments = await accountingService.addAttachmentToExpenseClaim(pool, claimId, u.record, actor);
    }
    res.status(201).json({ success: true, attachments: updatedAttachments, data: updatedAttachments });
  } catch (err: any) {
    for (const u of uploaded) {
      try { if (fs.existsSync(u.writtenFullPath)) fs.unlinkSync(u.writtenFullPath); } catch {}
    }
    sendApiError(res, err, 'Failed to upload expense bill attachment');
  }
});

apiRouter.delete('/expense-claims/:id/attachments/:attId', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, message: 'Authentication required.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, message: 'Access denied.' });
    const pool = getRequiredPool();
    const result = await accountingService.removeAttachmentFromExpenseClaim(pool, req.params.id, req.params.attId, actor);
    if (result?.removed?.file_path) {
      const uploadsBase = path.resolve(process.cwd(), 'uploads');
      const fp = path.resolve(uploadsBase, result.removed.file_path);
      if (fp.startsWith(uploadsBase + path.sep) && fs.existsSync(fp)) {
        try { fs.unlinkSync(fp); } catch {}
      }
    }
    res.json({ success: true, attachments: result.attachments });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete expense attachment');
  }
});

apiRouter.post('/expense-claims/:id/approve', requireRole(['Admin', 'Super Admin', 'HR Manager', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const remarks = String(req.body?.remarks || req.body?.reason || '').trim();
    const result = await accountingService.approveOrRejectExpense(pool, req.params.id, 'APPROVED', remarks, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to approve expense claim');
  }
});

apiRouter.post('/expense-claims/:id/reject', requireRole(['Admin', 'Super Admin', 'HR Manager', 'Accountant']), async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const reason = String(req.body?.reason || req.body?.remarks || '').trim();
    const result = await accountingService.approveOrRejectExpense(pool, req.params.id, 'REJECTED', reason, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to reject expense claim');
  }
});

apiRouter.post('/expense-claims/:id/pay', requireFinanceManager, async (req: Request, res: Response) => {
  try {
    const pool = getRequiredPool();
    const result = await accountingService.payExpense(pool, req.params.id, req.body || {}, (req as any).user);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to disburse expense claim reimbursement');
  }
});

apiRouter.delete('/expense-claims/:id', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, message: 'Authentication required.' });
    if (isCustomerUser(actor)) return res.status(403).json({ success: false, message: 'Access denied.' });
    const pool = getRequiredPool();
    await accountingService.deleteExpense(pool, req.params.id, actor);
    res.json({ success: true, message: 'Expense claim deleted.' });
  } catch (err: any) {
    sendApiError(res, err, 'Failed to delete expense claim');
  }
});

apiRouter.get('/uploads/expense-claims/:claimId/:filename', async (req: Request, res: Response) => {
  try {
    const actor = (req as any).user;
    if (!actor) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (isCustomerUser(actor)) {
      return res.status(403).json({ success: false, error: 'Forbidden.' });
    }
    const { claimId, filename } = req.params;
    if (!claimId || !filename || claimId.includes('..') || filename.includes('..')) {
      return res.status(400).json({ success: false, error: 'Invalid file access path.' });
    }
    const pool = getRequiredPool();
    await accountingService.assertCanAccessExpenseClaim(pool, claimId, actor, false);

    const safeClaimId = path.basename(claimId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = path.basename(filename);
    const uploadsBase = path.resolve(process.cwd(), 'uploads');
    const fullPath = path.resolve(uploadsBase, 'expense-claims', safeClaimId, safeName);
    if (!fullPath.startsWith(uploadsBase + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ success: false, error: 'Expense attachment file not found.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(fullPath);
  } catch (err: any) {
    sendApiError(res, err, 'Failed to stream expense attachment');
  }
});

// Fail-closed catch-all for any unrecognized /api/uploads/* paths
apiRouter.all(['/uploads', '/uploads/*'], (_req: Request, res: Response) => {
  res.status(403).json({
    success: false,
    error: 'Forbidden: Direct access to upload directories is denied.'
  });
});

// Explicit JSON 404 for unknown /api/accounting/* endpoints so sub-route typos fail deterministically
apiRouter.all(['/accounting', '/accounting/*'], (req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'Accounting API endpoint not found',
    path: req.originalUrl,
    method: req.method
  });
});
