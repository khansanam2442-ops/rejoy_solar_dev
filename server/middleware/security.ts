import { NextFunction, Request, Response } from 'express';

const PUBLIC_API_ROUTES = new Set([
  'GET /health',
  'GET /status',
  'GET /status.php',
  'GET /auth/registration-status',
  'POST /auth/login',
  'POST /auth/register',
  'POST /auth/logout',
  'GET /auth/me',
  'GET /auth/verify'
]);

const PRIV_HR_PAYROLL_ROLES = new Set(['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT']);
const PRIV_HR_DOCUMENT_ROLES = new Set(['ADMIN', 'SUPER ADMIN', 'HR MANAGER']);
const PRIV_EXPENSE_VIEW_ROLES = new Set([
  'ADMIN',
  'SUPER ADMIN',
  'ACCOUNTANT',
  'HR MANAGER'
]);
const PRIV_WORKFORCE_HISTORY_ROLES = new Set([
  'ADMIN',
  'SUPER ADMIN',
  'HR MANAGER',
  'SERVICE MANAGER',
  'PROJECT MANAGER'
]);

function normalizeRoutePath(rawPath: string): string {
  const withoutQuery = String(rawPath || '/').split('?')[0].replace(/\/+/g, '/');
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

export function isPublicApiRoute(method: string, path: string): boolean {
  const m = String(method || 'GET').toUpperCase();
  const p = normalizeRoutePath(path);
  return PUBLIC_API_ROUTES.has(`${m} ${p}`);
}

/**
 * Global deny-by-default authentication guard for /api/* and stripped mounts.
 * Ensures unauthenticated visitors NEVER reach private ERP data routes.
 */
export function requireGlobalApiAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }

  if (isPublicApiRoute(req.method, req.path)) {
    next();
    return;
  }

  const user = (req as any).user;
  if (!user) {
    const reason = (req as any).authFailureReason;
    const requestId = (req as any).requestId || String(res.getHeader('X-Request-Id') || '');
    if (reason === 'DISABLED') {
      res.status(403).json({
        success: false,
        code: 'ACCOUNT_DISABLED',
        ...(requestId ? { requestId } : {}),
        error: 'Account has been disabled. Please contact system administrator.',
        message: 'Account has been disabled. Please contact system administrator.'
      });
      return;
    }
    res.status(401).json({
      success: false,
      code: 'AUTH_REQUIRED',
      ...(requestId ? { requestId } : {}),
      error: 'Authentication required. Please log in with an active session.',
      message: 'Authentication required. Please log in with an active session.'
    });
    return;
  }

  next();
}

export function scrubClientErrorMessage(err: any, fallbackMessage: string, statusCode = 500): string {
  const raw = String(err?.message || '').trim();
  if (!raw) return fallbackMessage;
  const looksLikeSqlOrInternal =
    /SQLSTATE|ER_[A-Z0-9_]+|You have an error in your SQL|SELECT\s+|INSERT\s+INTO|UPDATE\s+`|DELETE\s+FROM|SHOW\s+COLUMNS|ALTER\s+TABLE|CREATE\s+TABLE|Access denied for user|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|PROTOCOL_|`solar_[a-z0-9_]+`|\/app\/|[A-Za-z]:\\\\/i.test(
      raw
    );
  if (statusCode >= 500 || looksLikeSqlOrInternal) {
    return fallbackMessage;
  }
  return raw;
}

interface RateBucket {
  timestamps: number[];
}

export interface SlidingRateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message: string;
  perPath?: boolean;
}

export function createSlidingRateLimiter(opts: SlidingRateLimiterOptions) {
  const buckets = new Map<string, RateBucket>();
  let opsSincePrune = 0;

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const rawIp =
      String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const pathPart = opts.perPath ? `:${normalizeRoutePath(req.path)}` : '';
    const key = `${opts.keyPrefix}:${rawIp}${pathPart}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter(ts => ts > cutoff);

    if (bucket.timestamps.length >= opts.maxRequests) {
      const oldest = bucket.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        retryAfterSeconds: retryAfterSec,
        error: opts.message,
        message: opts.message
      });
      return;
    }

    bucket.timestamps.push(now);
    opsSincePrune++;
    if (opsSincePrune >= 250 || buckets.size > 5000) {
      opsSincePrune = 0;
      for (const [k, b] of buckets.entries()) {
        b.timestamps = b.timestamps.filter(ts => ts > cutoff);
        if (b.timestamps.length === 0) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}

export const authRateLimiter = createSlidingRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'auth',
  perPath: true,
  message: 'Too many authentication attempts. Please wait a few minutes before retrying.'
});

export const apiRateLimiter = createSlidingRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 600,
  keyPrefix: 'api',
  perPath: false,
  message: 'Too many API requests from this address. Please slow down and try again shortly.'
});

function buildActorIdSet(actor: any): Set<string> {
  const ids = new Set<string>();
  const rawIds = [actor?.id, actor?.userId, actor?.employeeId, actor?.authUid];
  for (const v of rawIds) {
    const clean = String(v || '').trim();
    if (clean) {
      ids.add(clean);
      ids.add(clean.toLowerCase());
    }
  }
  return ids;
}

export function matchesEmployeeActor(record: any, actor: any): boolean {
  if (!record || !actor) return false;
  const actorIds = buildActorIdSet(actor);
  const actorEmail = String(actor?.email || '').trim().toLowerCase();

  const recIds = [record.id, record.authUid, record.employeeId, record.employeeCode, record.userId];
  for (const v of recIds) {
    const clean = String(v || '').trim();
    if (clean && (actorIds.has(clean) || actorIds.has(clean.toLowerCase()))) {
      return true;
    }
  }
  const recEmail = String(record.email || record.employeeEmail || '').trim().toLowerCase();
  if (actorEmail && recEmail && actorEmail === recEmail) {
    return true;
  }
  return false;
}

/**
 * Strip salary, bank account, ESIC, emergency contact, and private HR documents from
 * coworkers' employee rows for regular non-HR / non-Accountant / non-Admin staff.
 */
export function sanitizeEmployeesForActor(items: any[], actor: any): any[] {
  if (!Array.isArray(items)) return [];
  const roleUpper = String(actor?.role || '').trim().toUpperCase();
  if (PRIV_HR_DOCUMENT_ROLES.has(roleUpper)) {
    return items;
  }
  const isAccountant = roleUpper === 'ACCOUNTANT';

  return items.map((emp: any) => {
    if (!emp || matchesEmployeeActor(emp, actor)) {
      return emp;
    }
    return {
      ...emp,
      salaryMonthly: isAccountant ? Number(emp.salaryMonthly || 0) : 0,
      bankAccountNumber: isAccountant ? (emp.bankAccountNumber || '') : '',
      bankName: isAccountant ? (emp.bankName || '') : '',
      ifscCode: isAccountant ? (emp.ifscCode || '') : '',
      esicNumber: '',
      emergencyContactPerson: '',
      emergencyContactNumber: '',
      documents: []
    };
  });
}

export function filterPayslipsForActor(items: any[], actor: any): any[] {
  if (!Array.isArray(items)) return [];
  const roleUpper = String(actor?.role || '').trim().toUpperCase();
  if (PRIV_HR_PAYROLL_ROLES.has(roleUpper)) {
    return items;
  }
  const acctType = String(actor?.accountType || '').trim().toUpperCase();
  if (acctType === 'CUSTOMER' || roleUpper === 'CUSTOMER' || roleUpper === 'CLIENT') {
    return [];
  }
  const actorIds = buildActorIdSet(actor);
  const actorEmail = String(actor?.email || '').trim().toLowerCase();
  return items.filter((p: any) => {
    const pid = String(p?.employeeId || '').trim();
    const pcode = String(p?.employeeCode || '').trim();
    const pemail = String(p?.employeeEmail || p?.email || '').trim().toLowerCase();
    return (
      (pid && (actorIds.has(pid) || actorIds.has(pid.toLowerCase()))) ||
      (pcode && (actorIds.has(pcode) || actorIds.has(pcode.toLowerCase()))) ||
      (actorEmail && pemail && actorEmail === pemail)
    );
  });
}

export function filterExpensesForActor(items: any[], actor: any): any[] {
  if (!Array.isArray(items)) return [];
  const roleUpper = String(actor?.role || '').trim().toUpperCase();
  if (PRIV_EXPENSE_VIEW_ROLES.has(roleUpper)) {
    return items;
  }
  const acctType = String(actor?.accountType || '').trim().toUpperCase();
  if (acctType === 'CUSTOMER' || roleUpper === 'CUSTOMER' || roleUpper === 'CLIENT') {
    return [];
  }
  const actorIds = buildActorIdSet(actor);
  const actorName = String(actor?.name || '').trim().toLowerCase();
  const actorEmail = String(actor?.email || '').trim().toLowerCase();

  return items.filter((ex: any) => {
    const empId = String(ex?.employeeId || '').trim();
    const subBy = String(ex?.submittedBy || '').trim().toLowerCase();
    const empName = String(ex?.employeeName || '').trim().toLowerCase();
    if (empId && (actorIds.has(empId) || actorIds.has(empId.toLowerCase()))) return true;
    if (actorName && (subBy === actorName || empName === actorName)) return true;
    if (actorEmail && subBy === actorEmail) return true;
    return false;
  });
}

export function sanitizeSettingsForCustomer(settings: any): Record<string, any> {
  if (!settings || typeof settings !== 'object') return {};
  return {
    companyName: settings.companyName || 'REJOY SOLAR POWER PVT. LTD',
    companyAddress: settings.companyAddress || '',
    companyPhone: settings.companyPhone || '',
    companyEmail: settings.companyEmail || '',
    companyGst: settings.companyGst || '',
    currencySymbol: settings.currencySymbol || '₹',
    taxRatePercent: Number(settings.taxRatePercent ?? 18)
  };
}

export function isSelfWorkforceTarget(actor: any, targetId: string): boolean {
  if (!actor) return false;
  const roleUpper = String(actor.role || '').trim().toUpperCase();
  if (PRIV_WORKFORCE_HISTORY_ROLES.has(roleUpper)) return true;
  const cleanTarget = String(targetId || '').trim().toLowerCase();
  if (!cleanTarget) return false;
  const ids = buildActorIdSet(actor);
  return ids.has(cleanTarget);
}

/**
 * Scrub project financial figures (totalValue, receivedInflow) for non-finance field staff
 * who lack finance/sales/specification read privileges. Customers still see their own contract totals.
 */
export function sanitizeProjectsForActor(items: any[], canViewFinancials: boolean, isCustomer = false): any[] {
  if (!Array.isArray(items)) return [];
  if (canViewFinancials || isCustomer) {
    return items;
  }
  return items.map((p: any) => {
    if (!p || typeof p !== 'object') return p;
    return {
      ...p,
      totalValue: null,
      receivedInflow: null
    };
  });
}

export function isAssignedServiceTicket(ticket: any, actor: any): boolean {
  if (!ticket || !actor) return false;
  const actorIds = buildActorIdSet(actor);
  const techId = String(ticket?.assignedTechnicianId || ticket?.assigned_technician_id || '').trim();
  if (techId && (actorIds.has(techId) || actorIds.has(techId.toLowerCase()))) {
    return true;
  }
  const actorName = String(actor?.name || '').trim().toLowerCase();
  const techName = String(ticket?.assignedTechnicianName || ticket?.assigned_technician_name || '').trim().toLowerCase();
  if (actorName && techName && actorName === techName) {
    return true;
  }
  return false;
}

export function filterServiceTicketsForActor(items: any[], actor: any, hasGlobalServiceView: boolean): any[] {
  if (!Array.isArray(items)) return [];
  if (hasGlobalServiceView) return items;
  return items.filter(t => isAssignedServiceTicket(t, actor));
}

export function filterNotificationsForActor(items: any[], actor: any): any[] {
  if (!Array.isArray(items)) return [];
  if (!actor) return [];
  const roleUpper = String(actor.role || '').trim().toUpperCase();
  if (roleUpper === 'ADMIN' || roleUpper === 'SUPER ADMIN') {
    return items;
  }
  const actorIds = buildActorIdSet(actor);
  const actorEmail = String(actor?.email || '').trim().toLowerCase();
  return items.filter((n: any) => {
    const uid = String(n?.userId || n?.user_id || '').trim();
    const cid = String(n?.customerId || n?.customer_id || '').trim();
    if (!uid && !cid) {
      // System-wide internal broadcast (no customer/user target)
      return true;
    }
    if (uid && (actorIds.has(uid) || actorIds.has(uid.toLowerCase()) || (actorEmail && uid.toLowerCase() === actorEmail))) {
      return true;
    }
    return false;
  });
}

/**
 * Admins receive the full ACL override matrix; non-Admin staff receive only their own role's entry.
 */
export function sanitizeAclConfigForActor(items: any[], actor: any): any[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const roleUpper = String(actor?.role || '').trim().toUpperCase();
  if (roleUpper === 'ADMIN' || roleUpper === 'SUPER ADMIN') {
    return items;
  }
  if (!roleUpper || roleUpper === 'CUSTOMER' || roleUpper === 'CLIENT') {
    return [];
  }
  const first = items[0];
  if (!first || typeof first !== 'object' || Array.isArray(first)) {
    return [];
  }
  const matchedKey = Object.keys(first).find(k => k.trim().toUpperCase() === roleUpper);
  if (!matchedKey) {
    return [{}];
  }
  return [{ [matchedKey]: first[matchedKey] }];
}

