/**
 * SolarPulse EPC ERP & CRM - MySQL Backend API Client
 * Provides unified async communication with /api/* endpoints
 */

import type {
  CustomerInvoiceBomLookupResult,
  Creditor,
  BankAccount,
  SuspenseEntry,
  AttendanceRecord,
  DailyAttendanceQuery,
  DailyAttendanceResponse,
  AttendanceFilterOptionsResponse
} from '../types/solar';
import type { BankRegisterResult } from '../components/finance/accountingUtils';

export type ApiErrorCategory = 'AUTH' | 'DB' | 'NETWORK' | 'TIMEOUT' | 'SERVER';

export interface DbStatusResponse {
  success: boolean;
  connected: boolean;
  host: string;
  database: string;
  port: number;
  mode: string;
  dumpAvailable: boolean;
  dumpPath: string;
  message: string;
  tables?: string[];
}

export interface BatchImportResult {
  success: boolean;
  total: number;
  imported: number;
  skipped: number;
  failed: number;
  importedRecords?: any[];
  skippedRecords?: { row: number; name: string; reason: string }[];
  failedRecords?: { row: number; reason: string }[];
  errors?: string[];
}

class ApiClient {
  private baseUrl: string = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL)
    ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '')
    : '/api';
  private token: string | null = null;

  constructor() {
    this.token = null;
    // Purge any legacy browser storage tokens to guarantee MySQL as sole source of truth
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('rejoysolar_auth_token');
        localStorage.removeItem('rejoysolar_active_session');
        sessionStorage.removeItem('rejoysolar_auth_token');
        sessionStorage.removeItem('rejoysolar_active_session');
      } catch {}
    }
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public setToken(token: string | null): void {
    this.token = token;
  }

  public getToken(): string | null {
    return this.token;
  }

  public getAuthHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...extraHeaders };
    const t = this.getToken();
    if (t) {
      headers['Authorization'] = t.startsWith('Bearer ') ? t : `Bearer ${t}`;
      headers['x-auth-token'] = t;
    }
    return headers;
  }

  public generateRequestId(): string {
    return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  private buildApiError(
    message: string,
    opts: { status?: number; code?: string; requestId?: string; category?: ApiErrorCategory } = {}
  ): Error {
    const err = new Error(message);
    (err as any).status = opts.status;
    (err as any).code = opts.code;
    (err as any).requestId = opts.requestId;
    (err as any).category = opts.category || (
      opts.status === 401 || opts.status === 403
        ? 'AUTH'
        : (opts.status === 503 || opts.code === 'DB_UNAVAILABLE')
          ? 'DB'
          : 'SERVER'
    );
    return err;
  }

  /**
   * Unified fetch wrapper ensuring HttpOnly cookies, credentials, anti-cache mode,
   * and request correlation IDs are sent across all environments
   */
  public async request(url: string, init: RequestInit = {}): Promise<Response> {
    const customHeaders = (init.headers as Record<string, string>) || {};
    const headers = this.getAuthHeaders(customHeaders);
    if (!headers['X-Request-Id'] && !headers['x-request-id']) {
      headers['X-Request-Id'] = this.generateRequestId();
    }
    return fetch(url, {
      ...init,
      cache: init.cache || 'no-store',
      headers,
      credentials: 'include'
    });
  }

  // --- Database Management & Migration ---

  async getDbStatus(): Promise<DbStatusResponse> {
    try {
      const res = await this.request(`${this.baseUrl}/db/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e: any) {
      return {
        success: false,
        connected: false,
        host: '',
        database: '',
        port: 3306,
        mode: 'DISCONNECTED',
        dumpAvailable: false,
        dumpPath: '/database.sql',
        message: 'Could not contact backend API: ' + e.message
      };
    }
  }

  async testDbConnection(config: { host: string; port?: number; user: string; password?: string; database: string }): Promise<{ success: boolean; message: string }> {
    try {
      const res = await this.request(`${this.baseUrl}/db/test-connection`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'Connection test failed.' };
    }
  }

  async runMigration(config?: any): Promise<{ success: boolean; message: string; tablesCount?: number }> {
    try {
      const res = await this.request(`${this.baseUrl}/db/migrate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config || {})
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'Migration request failed.' };
    }
  }

  getSqlDumpDownloadUrl(): string {
    return `${this.baseUrl}/db/dump.sql`;
  }

  private async parseAuthJsonSafe(res: Response): Promise<{ okJson: boolean; data: any }> {
    try {
      const text = await res.text();
      if (!text || !text.trim()) {
        return { okJson: false, data: {} };
      }
      const parsed = JSON.parse(text);
      return { okJson: parsed !== null && typeof parsed === 'object', data: parsed || {} };
    } catch {
      return { okJson: false, data: {} };
    }
  }

  async getRegistrationStatus(): Promise<{ success: boolean; allowPublicRegistration: boolean; adminCount: number }> {
    try {
      const res = await this.request(`${this.baseUrl}/auth/registration-status`);
      const { okJson, data } = await this.parseAuthJsonSafe(res);
      if (!okJson) {
        return { success: false, allowPublicRegistration: false, adminCount: 0 };
      }
      return data;
    } catch {
      return { success: false, allowPublicRegistration: false, adminCount: 0 };
    }
  }

  async registerAdmin(
    data: {
      name: string;
      email: string;
      password: string;
      confirmPassword?: string;
      phone?: string;
      department?: string;
      designation?: string;
    },
    adminAuthToken?: string
  ): Promise<any> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminAuthToken) {
      headers['Authorization'] = adminAuthToken.startsWith('Bearer ') ? adminAuthToken : `Bearer ${adminAuthToken}`;
    }
    const res = await this.request(`${this.baseUrl}/auth/register`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data)
    });
    const { okJson, data: json } = await this.parseAuthJsonSafe(res);
    if (!okJson) {
      throw new Error(`Server returned HTTP ${res.status} (${res.statusText || 'Non-JSON response'}). Please ensure the API backend is running.`);
    }
    if (!res.ok || !json.success) {
      throw new Error(json.message || json.error || `Registration failed (HTTP ${res.status})`);
    }
    return json;
  }

  async wipeDatabase(confirmation: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/db/wipe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.message || json.error || 'Database wipe failed');
    }
    return json;
  }

  // --- Master or Scoped Bootstrap Data ---
  async getBootstrapData(options?: {
    scope?: 'full' | 'core';
    collections?: string[];
    summary?: boolean;
  }): Promise<Record<string, any>> {
    const requestId = this.generateRequestId();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    const params = new URLSearchParams();
    if (options?.scope) params.set('scope', options.scope);
    if (options?.collections && options.collections.length > 0) {
      params.set('collections', options.collections.join(','));
    }
    if (options?.summary) {
      params.set('summary', '1');
    }
    const qs = params.toString();
    const url = `${this.baseUrl}/bootstrap${qs ? `?${qs}` : ''}`;
    try {
      const res = await this.request(url, {
        cache: 'no-store',
        headers: { 'X-Request-Id': requestId },
        signal: controller.signal
      });
      const respReqId = res.headers.get('X-Request-Id') || requestId;
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.success === false) {
        const msg = json?.error || json?.message || `MySQL bootstrap failed (HTTP ${res.status})`;
        console.error(`[ApiClient][reqId=${respReqId}] /bootstrap failed (HTTP ${res.status}):`, msg);
        throw this.buildApiError(msg, {
          status: res.status,
          code: json?.code,
          requestId: json?.requestId || respReqId
        });
      }
      return json.data || {};
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        console.error(`[ApiClient][reqId=${requestId}] /bootstrap timed out after 25s`);
        throw this.buildApiError('Request timed out while loading ERP workspace data from MySQL.', {
          status: 504,
          code: 'TIMEOUT',
          requestId,
          category: 'TIMEOUT'
        });
      }
      if (!e?.category) {
        console.error(`[ApiClient][reqId=${requestId}] /bootstrap network error:`, e?.message || e);
        throw this.buildApiError(e?.message || 'Network error while connecting to ERP server.', {
          code: 'NETWORK_ERROR',
          requestId,
          category: 'NETWORK'
        });
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async handleResponse<T = any>(res: Response): Promise<T> {
    const respReqId = res.headers.get('X-Request-Id') || undefined;
    let data: any = {};
    try {
      data = await res.json();
    } catch {
      if (!res.ok) {
        throw this.buildApiError(`HTTP ${res.status}: ${res.statusText || 'Server error'}`, {
          status: res.status,
          requestId: respReqId
        });
      }
    }
    if (!res.ok || data.success === false) {
      const err = this.buildApiError(data.error || data.message || `Request failed with HTTP ${res.status}`, {
        status: res.status,
        code: data?.code,
        requestId: data?.requestId || respReqId
      });
      if (data?.field) (err as any).field = data.field;
      throw err;
    }
    return data.data !== undefined ? data.data : data;
  }

  async syncPush(collection: string, payload: { item?: any; items?: any[]; action?: string }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/sync/push`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ collection, ...payload })
    });
    return this.handleResponse(res);
  }

  // --- Auth & Customer Portal ---

  async login(email: string, pass: string): Promise<{ success: boolean; user?: any; token?: string; message?: string; status?: number }> {
    try {
      let res = await this.request(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password: pass })
      });
      if (res.status === 404 && this.baseUrl === '/api') {
        try {
          res = await this.request('/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, password: pass })
          });
        } catch {}
      }
      const { okJson, data } = await this.parseAuthJsonSafe(res);
      if (!okJson) {
        const msg =
          res.status === 404
            ? `Authentication API endpoint not found (HTTP 404). Please verify backend routing for ${this.baseUrl}/auth/login.`
            : `Authentication server returned HTTP ${res.status} (${res.statusText || 'Non-JSON response'}).`;
        return { success: false, message: msg, status: res.status };
      }
      if (res.ok && data.success && data.token) {
        this.setToken(data.token);
      }
      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || data.error || `Authentication failed (HTTP ${res.status}).`,
          status: res.status
        };
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e?.message || 'Unable to reach authentication server.' };
    }
  }

  async verifySession(customToken?: string): Promise<{ success: boolean; user?: any; token?: string; message?: string; status?: number; requestId?: string }> {
    const t = customToken || this.getToken();
    const requestId = this.generateRequestId();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Request-Id': requestId
    };
    if (t) {
      headers['Authorization'] = t.startsWith('Bearer ') ? t : `Bearer ${t}`;
      headers['x-auth-token'] = t;
    }

    try {
      let res = await this.request(`${this.baseUrl}/auth/me`, {
        method: 'GET',
        cache: 'no-store',
        headers,
        credentials: 'include'
      });
      if (res.status === 404 && this.baseUrl === '/api') {
        try {
          res = await this.request('/auth/me', {
            method: 'GET',
            cache: 'no-store',
            headers,
            credentials: 'include'
          });
        } catch {}
      }
      const respReqId = res.headers.get('X-Request-Id') || requestId;
      const { okJson, data } = await this.parseAuthJsonSafe(res);
      if (!okJson) {
        return { success: false, status: res.status, requestId: respReqId, message: `HTTP ${res.status}: Non-JSON response` };
      }

      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setToken(data.token);
        }
        return { success: true, user: data.user, token: data.token || t || '', status: res.status, requestId: data.requestId || respReqId };
      }
      return { success: false, status: res.status, requestId: data.requestId || respReqId, message: data.message || data.error || `HTTP ${res.status}` };
    } catch (e: any) {
      return { success: false, status: 0, requestId, message: e.message || 'Session verification network error' };
    }
  }

  async logout(): Promise<{ success: boolean; message?: string }> {
    try {
      const t = this.getToken();
      this.setToken(null);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (t) headers['Authorization'] = t.startsWith('Bearer ') ? t : `Bearer ${t}`;
      const res = await this.request(`${this.baseUrl}/auth/logout`, {
        method: 'POST',
        headers,
        credentials: 'include'
      });
      const { okJson, data } = await this.parseAuthJsonSafe(res);
      return okJson ? data : { success: res.ok };
    } catch {
      return { success: true };
    }
  }

  async updateCustomerPassword(customerId: string, newPassword: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/customers/${encodeURIComponent(customerId)}/password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: newPassword })
    });
    await this.handleResponse(res);
    return true;
  }

  async receivePurchaseOrderGoods(orderId: string, receiptInput: any): Promise<{ order: any; stockMovements?: any[] }> {
    const res = await this.request(`${this.baseUrl}/purchase-orders/${encodeURIComponent(orderId)}/receive`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(receiptInput)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record purchase goods receipt');
    return {
      order: data?.data || data?.order || data,
      stockMovements: Array.isArray(data?.stockMovements) ? data.stockMovements : undefined
    };
  }

  // --- Customers ---
  async getCustomers(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/customers`);
    return (await this.handleResponse(res)) || [];
  }

  async searchCustomers(params: {
    q?: string;
    page?: number;
    limit?: number;
    activeOnly?: boolean;
    status?: string;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    if (params.q !== undefined && params.q !== '') qs.set('q', params.q);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.activeOnly) qs.set('activeOnly', 'true');
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    const queryStr = qs.toString();
    const url = `${this.baseUrl}/customers/search${queryStr ? `?${queryStr}` : ''}`;
    const res = await this.request(url, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Customer search failed (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pg = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination: pg };
  }

  async getCustomerDependencies(id: string): Promise<{
    customerId: string;
    exists: boolean;
    totalLinked: number;
    hasLinks: boolean;
    links: {
      projects: number;
      quotations: number;
      invoices: number;
      receipts: number;
      boms: number;
      salesReturns: number;
      serviceTickets: number;
      amcContracts: number;
      siteSurveys: number;
      journalEntries: number;
    };
    summaryText: string;
  }> {
    const res = await this.request(`${this.baseUrl}/customers/${encodeURIComponent(id)}/dependencies`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to check linked customer records');
    return data?.data || data;
  }

  async saveCustomer(cust: any, isEdit = false): Promise<any> {
    const usePut = isEdit && Boolean(cust?.id);
    const url = usePut
      ? `${this.baseUrl}/customers/${encodeURIComponent(cust.id)}`
      : `${this.baseUrl}/customers`;
    const res = await this.request(url, {
      method: usePut ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(cust)
    });
    const parsed = await this.parseJsonResponse(res, usePut ? 'Failed to update customer' : 'Failed to create customer');
    return parsed?.data || parsed;
  }

  async updateCustomerStatus(id: string, status: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/customers/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status })
    });
    const parsed = await this.parseJsonResponse(res, 'Failed to update customer status');
    return parsed?.data || parsed;
  }

  async importCustomers(customers: any[]): Promise<{
    success: boolean;
    total: number;
    imported: number;
    skipped: number;
    failed: number;
    importedRecords?: any[];
    skippedRecords?: { row: number; name: string; reason: string }[];
    failedRecords?: { row: number; reason: string }[];
    errors?: string[];
  }> {
    const res = await this.request(`${this.baseUrl}/customers/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ customers })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Customer import failed with status ${res.status}`);
    }
    return data;
  }

  async deleteCustomer(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/customers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok || data?.success === false) {
      const err: any = new Error(data?.message || data?.error || `Failed to delete customer (HTTP ${res.status})`);
      err.status = res.status;
      if (data?.code) err.code = data.code;
      if (data?.links) err.links = data.links;
      if (typeof data?.totalLinked === 'number') err.totalLinked = data.totalLinked;
      throw err;
    }
    return true;
  }

  // --- Leads ---
  async getLeads(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/leads`);
    return (await this.handleResponse(res)) || [];
  }

  async saveLead(lead: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead)
    });
    return await this.handleResponse(res);
  }

  async updateLead(id: string, lead: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/leads/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead)
    });
    return await this.handleResponse(res);
  }

  async deleteLead(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/leads/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.handleResponse(res);
    return true;
  }

  async importLeads(leads: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/leads/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ leads })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Lead import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Projects ---
  async getProjects(options?: { summary?: boolean }): Promise<any[]> {
    const qs = options?.summary ? '?summary=1' : '';
    const res = await this.request(`${this.baseUrl}/projects${qs}`);
    return (await this.handleResponse(res)) || [];
  }

  async getProjectById(id: string): Promise<any | null> {
    const res = await this.request(`${this.baseUrl}/projects/${encodeURIComponent(id)}`);
    return (await this.handleResponse(res)) || null;
  }

  async saveProject(proj: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/projects`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(proj)
    });
    return await this.handleResponse(res);
  }

  async updateProject(id: string, proj: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(proj)
    });
    return await this.handleResponse(res);
  }

  async updateProjectControlCenter(
    id: string,
    payload: {
      capacityKw?: number;
      totalValue?: number;
      receivedInflow?: number;
      city?: string;
      siteAddress?: string;
      location?: string;
    }
  ): Promise<{ project: any; customer: any | null; payments: any[] }> {
    const res = await this.request(`${this.baseUrl}/projects/${encodeURIComponent(id)}/control-center`, {
      method: 'PUT',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async deleteProject(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.handleResponse(res);
    return true;
  }

  async importProjects(projects: any[]): Promise<{
    success: boolean;
    total: number;
    imported: number;
    skipped: number;
    failed: number;
    importedRecords?: any[];
    skippedRecords?: { row: number; name: string; reason: string }[];
    failedRecords?: { row: number; reason: string }[];
    errors?: string[];
  }> {
    const res = await this.request(`${this.baseUrl}/projects/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ projects })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Project import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Employees ---
  async getEmployeesWithMeta(options: { signal?: AbortSignal; requestId?: string; timeoutMs?: number } = {}): Promise<{
    data: any[];
    requestId: string;
    timestamp?: string;
  }> {
    const requestId = options.requestId || this.generateRequestId();
    const controller = new AbortController();
    let timedOut = false;
    const timeoutMs = options.timeoutMs ?? 15000;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutId);
        controller.abort();
      } else {
        options.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const res = await this.request(`${this.baseUrl}/employees`, {
        method: 'GET',
        cache: 'no-store',
        headers: this.getAuthHeaders({ 'X-Request-Id': requestId }),
        signal: controller.signal
      });
      const respReqId = res.headers.get('X-Request-Id') || requestId;
      let json: any = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      if (!res.ok || !json || json.success === false || !Array.isArray(json.data)) {
        const msg =
          json?.error ||
          json?.message ||
          (!res.ok ? `Failed to load employees (HTTP ${res.status})` : 'Invalid employee directory response received from server.');
        console.error(`[ApiClient][reqId=${respReqId}] GET /employees failed (HTTP ${res.status}):`, msg);
        throw this.buildApiError(msg, {
          status: res.status,
          code: json?.code,
          requestId: json?.requestId || respReqId
        });
      }
      return {
        data: json.data,
        requestId: json.requestId || respReqId,
        timestamp: json.timestamp
      };
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        if (timedOut && !options.signal?.aborted) {
          console.error(`[ApiClient][reqId=${requestId}] GET /employees timed out after ${timeoutMs}ms`);
          throw this.buildApiError('Employee directory request timed out. Please retry.', {
            status: 504,
            code: 'TIMEOUT',
            requestId,
            category: 'TIMEOUT'
          });
        }
        throw e;
      }
      if (!e?.category) {
        console.error(`[ApiClient][reqId=${requestId}] GET /employees network error:`, e?.message || e);
        throw this.buildApiError(e?.message || 'Network error while fetching employees from server.', {
          code: 'NETWORK_ERROR',
          requestId,
          category: 'NETWORK'
        });
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
      if (options.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async getEmployees(options: { signal?: AbortSignal; requestId?: string; timeoutMs?: number } = {}): Promise<any[]> {
    const result = await this.getEmployeesWithMeta(options);
    return result.data;
  }

  async saveEmployee(emp: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(emp)
    });
    return await this.handleResponse(res);
  }

  async deleteEmployee(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/employees/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.handleResponse(res);
    return true;
  }

  async importEmployees(employees: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/employees/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ employees })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Employee import failed with status ${res.status}`);
    }
    return data;
  }

  async uploadEmployeeDocument(employeeId: string, docData: {
    name?: string;
    category?: string;
    fileName: string;
    mimeType?: string;
    fileData: string;
    notes?: string;
    uploadedBy?: string;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/employees/${encodeURIComponent(employeeId)}/documents/upload`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(docData)
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok || data?.success === false || !data?.document?.fileUrl) {
      throw new Error(data?.error || data?.message || `Document upload failed with status ${res.status}`);
    }
    return data.document;
  }

  async deleteEmployeeDocument(employeeId: string, docId: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/employees/${encodeURIComponent(employeeId)}/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return Boolean(res.ok && data?.success !== false);
  }

  async getEmployeeDocuments(employeeId: string): Promise<any[]> {
    try {
      const res = await this.request(`${this.baseUrl}/employees/${encodeURIComponent(employeeId)}/documents`, {
        headers: this.getAuthHeaders()
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : null;
      return data?.data || [];
    } catch {
      return [];
    }
  }

  async uploadEmployeePhoto(employeeId: string, photoData: string, fileName?: string): Promise<string> {
    const res = await this.request(`${this.baseUrl}/employees/${encodeURIComponent(employeeId)}/photo/upload`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ photoData, fileName })
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok || data?.success === false || !data?.photoUrl) {
      throw new Error(data?.error || data?.message || `Photo upload failed with status ${res.status}`);
    }
    return data.photoUrl;
  }

  // --- Attendance ---
  async getAttendanceFilterOptions(signal?: AbortSignal): Promise<AttendanceFilterOptionsResponse> {
    const res = await this.request(`${this.baseUrl}/attendance/filter-options`, {
      headers: this.getAuthHeaders(),
      signal
    });
    const data = await this.handleResponse<AttendanceFilterOptionsResponse>(res);
    return {
      employees: Array.isArray(data?.employees) ? data.employees : [],
      departments: Array.isArray(data?.departments) ? data.departments : []
    };
  }

  async getDailyAttendance(
    query: DailyAttendanceQuery = {},
    signal?: AbortSignal
  ): Promise<DailyAttendanceResponse> {
    const params = new URLSearchParams();
    if (query.date) params.set('date', query.date);
    if (query.dateFrom) params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params.set('dateTo', query.dateTo);
    if (query.employeeId && query.employeeId !== 'ALL') params.set('employeeId', query.employeeId);
    if (query.department && query.department !== 'ALL') params.set('department', query.department);
    if (query.status && query.status !== 'ALL') params.set('status', query.status);
    if (query.search) params.set('search', query.search);
    if (query.sortBy) params.set('sortBy', query.sortBy);
    if (query.sortDir) params.set('sortDir', query.sortDir);
    if (query.page) params.set('page', String(query.page));
    if (query.limit) params.set('limit', String(query.limit));

    const qs = params.toString();
    const res = await this.request(`${this.baseUrl}/attendance/daily${qs ? `?${qs}` : ''}`, {
      headers: this.getAuthHeaders(),
      signal
    });
    const respReqId = res.headers.get('X-Request-Id') || undefined;
    let json: any = {};
    try {
      json = await res.json();
    } catch {
      if (!res.ok) {
        throw this.buildApiError(`HTTP ${res.status}: ${res.statusText || 'Server error'}`, {
          status: res.status,
          requestId: respReqId
        });
      }
    }
    if (!res.ok || json?.success === false) {
      throw this.buildApiError(json?.error || json?.message || `Failed to load daily attendance (HTTP ${res.status})`, {
        status: res.status,
        code: json?.code,
        requestId: json?.requestId || respReqId
      });
    }
    const items: AttendanceRecord[] = Array.isArray(json?.data) ? json.data : [];
    const limit = Number(json?.pagination?.limit) || query.limit || 20;
    const totalCount = Number(json?.pagination?.totalCount) || items.length;
    return {
      items,
      pagination: {
        page: Number(json?.pagination?.page) || query.page || 1,
        limit,
        totalCount,
        totalPages: Number(json?.pagination?.totalPages) || Math.max(1, Math.ceil(totalCount / Math.max(1, limit)))
      },
      summary: json?.summary || {
        totalForFilter: totalCount,
        presentCount: 0,
        fieldVisitCount: 0,
        lateCount: 0,
        halfDayCount: 0,
        absentCount: 0,
        activeInFieldCount: 0,
        verifiedGpsCount: 0,
        fuelClaimsCount: 0,
        latestAttendanceDate: null
      },
      appliedFilters: json?.appliedFilters || {
        date: query.date || '',
        employeeId: query.employeeId || '',
        department: query.department || '',
        status: query.status || '',
        search: query.search || '',
        sortBy: query.sortBy || 'check_in_time',
        sortDir: query.sortDir || 'DESC'
      },
      queryTimeMs: Number(json?.queryTimeMs || 0)
    };
  }

  async getAttendanceById(id: string, signal?: AbortSignal): Promise<AttendanceRecord> {
    const res = await this.request(`${this.baseUrl}/attendance/${encodeURIComponent(id)}`, {
      headers: this.getAuthHeaders(),
      signal
    });
    return await this.handleResponse<AttendanceRecord>(res);
  }

  async getAttendance(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/attendance`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async saveAttendance(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/attendance`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async getMyWorkStatus(workDate?: string): Promise<any> {
    const qs = workDate ? `?date=${encodeURIComponent(workDate)}` : '';
    const res = await this.request(`${this.baseUrl}/attendance/my-status${qs}`, {
      headers: this.getAuthHeaders()
    });
    return await this.handleResponse(res);
  }

  async startWork(payload: {
    workDate: string;
    startTime?: string;
    startTimestamp?: string;
    gps?: { latitude: number; longitude: number; locationName: string } | null;
    siteLocation?: string;
    siteProjectId?: string;
    siteProjectTitle?: string;
    fuelExpense?: any;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/attendance/start-work`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async stopWork(payload: {
    workDate: string;
    sessionId?: string;
    endTime?: string;
    endTimestamp?: string;
    gps?: { latitude: number; longitude: number; locationName: string } | null;
    siteLocation?: string;
    fuelExpense?: any;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/attendance/stop-work`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async updateFuelApproval(
    attendanceId: string,
    approvalStatus: 'APPROVED' | 'REJECTED',
    reviewedBy: string,
    notes?: string
  ): Promise<any> {
    const res = await this.request(`${this.baseUrl}/attendance/${encodeURIComponent(attendanceId)}/fuel-approval`, {
      method: 'PUT',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        approvalStatus,
        approvedBy: reviewedBy,
        status: approvalStatus,
        reviewedBy,
        rejectionReason: notes,
        notes
      })
    });
    return await this.handleResponse(res);
  }

  async deleteAttendance(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/attendance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  async importAttendance(attendance: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/attendance/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ attendance })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Attendance import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Payroll / Payslips ---
  async getPayslips(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/payslips`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async savePayslip(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/payslips`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deletePayslip(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/payslips/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Holidays ---
  async getHolidays(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/holidays`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async saveHoliday(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/holidays`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteHoliday(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/holidays/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Employee Leave Management ---
  async getLeaves(year?: number): Promise<{
    leaveYear: number;
    canReview: boolean;
    myEmployee: {
      employeeId: string;
      employeeCode: string;
      employeeName: string;
      department: string;
      designation: string;
    };
    leaves: any[];
    balances: any[];
  }> {
    const query = year ? `?year=${encodeURIComponent(String(year))}` : '';
    const res = await this.request(`${this.baseUrl}/leaves${query}`, {
      headers: this.getAuthHeaders()
    });
    return await this.handleResponse(res);
  }

  async applyLeave(payload: {
    employeeId?: string;
    leaveType: 'CASUAL' | 'SICK' | 'EARNED' | 'UNPAID';
    startDate: string;
    endDate: string;
    isHalfDay?: boolean;
    halfDaySession?: 'FIRST_HALF' | 'SECOND_HALF';
    reason: string;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/leaves`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async reviewLeave(id: string, action: 'APPROVE' | 'REJECT', remarks?: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/leaves/${encodeURIComponent(id)}/review`, {
      method: 'PUT',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action, remarks })
    });
    return await this.handleResponse(res);
  }

  async cancelLeave(id: string, remarks?: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/leaves/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ remarks })
    });
    return await this.handleResponse(res);
  }

  // --- Products ---
  async getProducts(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/products`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async searchProducts(params: {
    q?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    if (params.q !== undefined && params.q !== '') qs.set('q', params.q);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const url = `${this.baseUrl}/products/search${queryStr ? `?${queryStr}` : ''}`;
    const res = await this.request(url, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Product search failed (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pg = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination: pg };
  }

  async saveProduct(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/products`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteProduct(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  async importProducts(products: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/products/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ products })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Product import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Product Packages & Bundles ---
  async getProductPackages(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/product-packages`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async saveProductPackage(pkg: any): Promise<any> {
    const isEdit = Boolean(pkg?.id && pkg?._isEdit);
    const payload = { ...pkg };
    delete payload._isEdit;
    const url = isEdit
      ? `${this.baseUrl}/product-packages/${encodeURIComponent(payload.id)}`
      : `${this.baseUrl}/product-packages`;
    const res = await this.request(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async toggleProductPackageStatus(id: string, isActive: boolean): Promise<any> {
    const res = await this.request(`${this.baseUrl}/product-packages/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ isActive })
    });
    return await this.handleResponse(res);
  }

  async deleteProductPackage(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/product-packages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Vendors ---
  async getVendors(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/vendors`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async searchVendors(params: {
    q?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    if (params.q !== undefined && params.q !== '') qs.set('q', params.q);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const url = `${this.baseUrl}/vendors/search${queryStr ? `?${queryStr}` : ''}`;
    const res = await this.request(url, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Vendor search failed (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pg = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination: pg };
  }

  async searchProjects(params: {
    q?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    if (params.q !== undefined && params.q !== '') qs.set('q', params.q);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const url = `${this.baseUrl}/projects/search${queryStr ? `?${queryStr}` : ''}`;
    const res = await this.request(url, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Project search failed (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pg = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination: pg };
  }

  async saveVendor(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/vendors`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteVendor(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/vendors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  async importVendors(vendors: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/vendors/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ vendors })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Vendor import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Purchase Orders ---
  async getPurchaseOrders(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/purchase-orders`);
    return (await this.handleResponse(res)) || [];
  }

  async getPurchaseOrdersPaginated(params: {
    page?: number;
    limit?: number;
    q?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
    warehouseId?: string;
    sortBy?: string;
    sortDir?: 'ASC' | 'DESC';
    forExport?: boolean;
    eligibleForReturn?: boolean;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
    summary: {
      overallTotal: number;
      totalPurchases: number;
      filteredTotalPurchases: number;
      totalTaxAmount: number;
      pendingDeliveries: number;
      partialDeliveries: number;
      receivedOrders: number;
      pendingInbound: number;
      totalPendingPayment: number;
      vendorSpendShare: { name: string; value: number }[];
    };
  }> {
    const qs = new URLSearchParams();
    qs.set('paginated', '1');
    qs.set('page', String(params.page ?? 1));
    qs.set('limit', String(params.limit ?? 10));
    if (params.q !== undefined && params.q.trim() !== '') qs.set('q', params.q.trim());
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params.fromDate) qs.set('fromDate', params.fromDate);
    if (params.toDate) qs.set('toDate', params.toDate);
    if (params.warehouseId && params.warehouseId !== 'ALL') qs.set('warehouseId', params.warehouseId);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.forExport) qs.set('export', '1');
    if (params.eligibleForReturn) qs.set('eligibleForReturn', '1');

    const res = await this.request(`${this.baseUrl}/purchase-orders?${qs.toString()}`, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Failed to load purchase orders (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }

    const rows = Array.isArray(json?.data) ? json.data : [];
    const pg = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 10),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    const summary = json?.summary || {
      overallTotal: pg.total,
      totalPurchases: 0,
      filteredTotalPurchases: 0,
      totalTaxAmount: 0,
      pendingDeliveries: 0,
      partialDeliveries: 0,
      receivedOrders: 0,
      pendingInbound: 0,
      totalPendingPayment: 0,
      vendorSpendShare: []
    };
    return { data: rows, pagination: pg, summary };
  }

  async savePurchaseOrder(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/purchase-orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deletePurchaseOrder(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/purchase-orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Bill of Materials (BOM) ---
  async getBOMs(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/boms`, { headers: this.getAuthHeaders() });
    return (await this.handleResponse(res)) || [];
  }

  async saveBOM(item: any): Promise<any> {
    const isUpdate = Boolean(item?.id);
    const url = isUpdate ? `${this.baseUrl}/boms/${encodeURIComponent(item.id)}` : `${this.baseUrl}/boms`;
    const res = await this.request(url, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteBOM(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/boms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Sales Invoices ---
  async getSalesInvoices(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/sales-invoices`, { headers: this.getAuthHeaders() });
    return (await this.handleResponse(res)) || [];
  }

  async getSalesInvoicesPaginated(params: {
    page?: number;
    limit?: number;
    q?: string;
    eligibleForReturn?: boolean;
    excludeDraftCancelled?: boolean;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    qs.set('paginated', '1');
    qs.set('page', String(params.page ?? 1));
    qs.set('limit', String(params.limit ?? 20));
    if (params.q !== undefined && params.q.trim() !== '') qs.set('q', params.q.trim());
    if (params.eligibleForReturn) qs.set('eligibleForReturn', '1');
    if (params.excludeDraftCancelled) qs.set('excludeDraftCancelled', '1');

    const res = await this.request(`${this.baseUrl}/sales-invoices?${qs.toString()}`, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Failed to search sales invoices (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pagination = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination };
  }

  async lookupCustomerInvoiceBom(params: {
    customerId?: string;
    customerName?: string;
    projectId?: string;
    bomId?: string;
    quotationId?: string;
  }): Promise<CustomerInvoiceBomLookupResult> {
    const qs = new URLSearchParams();
    if (params.customerId) qs.set('customerId', params.customerId);
    if (params.customerName) qs.set('customerName', params.customerName);
    if (params.projectId) qs.set('projectId', params.projectId);
    if (params.bomId) qs.set('bomId', params.bomId);
    if (params.quotationId) qs.set('quotationId', params.quotationId);
    const queryStr = qs.toString();
    const res = await this.request(
      `${this.baseUrl}/sales-invoices/bom-lookup${queryStr ? `?${queryStr}` : ''}`,
      { headers: this.getAuthHeaders() }
    );
    return await this.handleResponse<CustomerInvoiceBomLookupResult>(res);
  }

  async saveSalesInvoice(item: any): Promise<any> {
    const isUpdate = Boolean(item?.id);
    const url = isUpdate ? `${this.baseUrl}/sales-invoices/${encodeURIComponent(item.id)}` : `${this.baseUrl}/sales-invoices`;
    const res = await this.request(url, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteSalesInvoice(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/sales-invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Vendor Sales Invoices (Admin-Only) ---
  async getVendorSalesInvoices(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/vendor-sales-invoices`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async getVendorSalesInvoicesPaginated(params: {
    page?: number;
    limit?: number;
    q?: string;
    eligibleForReturn?: boolean;
  } = {}): Promise<{
    data: any[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasMore: boolean;
    };
  }> {
    const qs = new URLSearchParams();
    qs.set('paginated', '1');
    qs.set('page', String(params.page ?? 1));
    qs.set('limit', String(params.limit ?? 20));
    if (params.q !== undefined && params.q.trim() !== '') qs.set('q', params.q.trim());
    if (params.eligibleForReturn) qs.set('eligibleForReturn', '1');

    const res = await this.request(`${this.baseUrl}/vendor-sales-invoices?${qs.toString()}`, {
      headers: this.getAuthHeaders()
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      const err = new Error(json?.error || json?.message || `Failed to search vendor sales invoices (HTTP ${res.status})`);
      (err as any).status = res.status;
      throw err;
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pagination = json?.pagination || {
      page: Number(params.page || 1),
      limit: Number(params.limit || 20),
      total: rows.length,
      totalPages: 1,
      hasMore: false
    };
    return { data: rows, pagination };
  }

  async getNextVendorSalesInvoiceNumber(): Promise<string> {
    const res = await this.request(`${this.baseUrl}/vendor-sales-invoices/next-number`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.handleResponse<{ invoiceNumber: string }>(res);
    return data?.invoiceNumber || `VSI-${new Date().getFullYear()}-001`;
  }

  async getVendorSalesInvoiceById(id: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/vendor-sales-invoices/${encodeURIComponent(id)}`, {
      headers: this.getAuthHeaders()
    });
    return await this.handleResponse(res);
  }

  async saveVendorSalesInvoice(item: any, isEdit: boolean = false): Promise<any> {
    const url = isEdit && item?.id
      ? `${this.baseUrl}/vendor-sales-invoices/${encodeURIComponent(item.id)}`
      : `${this.baseUrl}/vendor-sales-invoices`;
    const res = await this.request(url, {
      method: isEdit && item?.id ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async recordVendorSalesPayment(
    invoiceId: string,
    payment: { amount: number; paymentDate?: string; paymentMode?: string; bankAccountId?: string; referenceNo?: string; notes?: string }
  ): Promise<any> {
    const res = await this.request(
      `${this.baseUrl}/vendor-sales-invoices/${encodeURIComponent(invoiceId)}/payments`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payment)
      }
    );
    return await this.handleResponse(res);
  }

  async recordPurchaseOrderPayment(
    poId: string,
    payment: {
      amount: number;
      tdsDeducted?: number;
      tdsSection?: string;
      paymentDate?: string;
      paymentMode?: string;
      bankAccountId: string;
      referenceNo?: string;
      notes?: string;
    }
  ): Promise<any> {
    const res = await this.request(
      `${this.baseUrl}/purchase-orders/${encodeURIComponent(poId)}/payments`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payment)
      }
    );
    return await this.handleResponse(res);
  }

  async recordSalesInvoicePayment(
    invoiceId: string,
    payment: {
      amount: number;
      paymentDate?: string;
      paymentMode?: string;
      bankAccountId: string;
      referenceNo?: string;
      notes?: string;
    }
  ): Promise<any> {
    const res = await this.request(
      `${this.baseUrl}/sales-invoices/${encodeURIComponent(invoiceId)}/payments`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payment)
      }
    );
    return await this.handleResponse(res);
  }

  // --- Sales & Purchase Returns ---
  async getSalesReturns(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/sales-returns`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async createSalesReturn(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/sales-returns`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async deleteSalesReturn(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/sales-returns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  async getPurchaseReturns(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/purchase-returns`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async createPurchaseReturn(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/purchase-returns`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async deletePurchaseReturn(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/purchase-returns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  async deleteVendorSalesInvoice(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/vendor-sales-invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  // --- Warehouses ---
  async getWarehouses(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/warehouses`);
    return (await this.handleResponse(res)) || [];
  }

  async saveWarehouse(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/warehouses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteWarehouse(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/warehouses/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Stock Movements ---
  async getStockMovements(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/stock-movements`);
    return (await this.handleResponse(res)) || [];
  }

  async saveStockMovement(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/stock-movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  // --- Stock Audits ---
  async getStockAudits(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/stock-audits`);
    return (await this.handleResponse(res)) || [];
  }

  async saveStockAudit(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/stock-audits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteStockAudit(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/stock-audits/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Quotations ---
  async getQuotations(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/quotations`);
    return (await this.handleResponse(res)) || [];
  }

  async saveQuotation(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/quotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteQuotation(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/quotations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Site Surveys ---
  async getSurveys(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/surveys`);
    return (await this.handleResponse(res)) || [];
  }

  async saveSurvey(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/surveys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteSurvey(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/surveys/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Payments ---
  async getPayments(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/payments`);
    return (await this.handleResponse(res)) || [];
  }

  async savePayment(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deletePayment(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/payments/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  async importPayments(payments: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/payments/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ payments })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Payment import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Expenses ---
  async getExpenses(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/expenses`);
    return (await this.handleResponse(res)) || [];
  }

  async saveExpense(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteExpense(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  async importExpenses(expenses: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/expenses/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expenses })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Expense import failed with status ${res.status}`);
    }
    return data;
  }

  // --- Service Tickets ---
  async getServiceTickets(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/service-tickets`);
    return (await this.handleResponse(res)) || [];
  }

  async getEligibleServiceTechnicians(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/service-tickets/technicians`);
    return (await this.handleResponse(res)) || [];
  }

  async getServiceTicketDetails(id: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/service-tickets/${encodeURIComponent(id)}/details`);
    return await this.handleResponse(res);
  }

  async assignServiceTicketTechnician(
    id: string,
    payload: { technicianId: string | null; scheduledDate?: string | null; remarks?: string | null }
  ): Promise<any> {
    const res = await this.request(`${this.baseUrl}/service-tickets/${encodeURIComponent(id)}/assign`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async adminUpdateServiceTicket(
    id: string,
    payload: {
      status?: string;
      priority?: string;
      assignedTechnicianId?: string | null;
      scheduledDate?: string | null;
      technicianRemarks?: string;
      resolutionDetails?: string;
      notes?: string;
      resolvedDate?: string | null;
    }
  ): Promise<any> {
    const res = await this.request(`${this.baseUrl}/service-tickets/${encodeURIComponent(id)}/admin-update`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await this.handleResponse(res);
  }

  async saveServiceTicket(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/service-tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteServiceTicket(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/service-tickets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  async importServiceTickets(tickets: any[]): Promise<BatchImportResult> {
    const res = await this.request(`${this.baseUrl}/service-tickets/import`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ tickets })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Service tickets import failed with status ${res.status}`);
    }
    return data;
  }

  // --- AMC Contracts ---
  async getAMCContracts(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/amc-contracts`);
    return (await this.handleResponse(res)) || [];
  }

  async saveAMCContract(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/amc-contracts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async deleteAMCContract(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/amc-contracts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await this.handleResponse(res);
    return true;
  }

  // --- Notifications ---
  async getNotifications(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/notifications`);
    return (await this.handleResponse(res)) || [];
  }

  async saveNotification(item: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/notifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    return await this.handleResponse(res);
  }

  async markNotificationRead(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/notifications/${encodeURIComponent(id)}/read`, { method: 'PUT' });
    await this.handleResponse(res);
    return true;
  }

  async markAllNotificationsRead(): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/notifications/mark-all-read`, { method: 'PUT' });
    await this.handleResponse(res);
    return true;
  }

  // --- Settings ---
  async getSettings(): Promise<any> {
    const res = await this.request(`${this.baseUrl}/settings`);
    return await this.handleResponse(res);
  }

  async saveSettings(settings: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    return await this.handleResponse(res);
  }

  // --- Users & Passwords ---
  async getUsers(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/users`, {
      headers: this.getAuthHeaders()
    });
    return (await this.handleResponse(res)) || [];
  }

  async saveUser(user: any): Promise<any> {
    try {
      const res = await this.request(`${this.baseUrl}/users`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(user)
      });
      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || data?.error || `Failed to save user (HTTP ${res.status})`);
      }
      return data?.data || user;
    } catch (e: any) {
      console.error('[apiClient] saveUser error:', e);
      throw e;
    }
  }

  async updateUser(id: string, updates: any): Promise<any> {
    try {
      const res = await this.request(`${this.baseUrl}/users/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(updates)
      });
      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || data?.error || `Failed to update user (HTTP ${res.status})`);
      }
      return data?.data || updates;
    } catch (e: any) {
      console.error('[apiClient] updateUser error:', e);
      throw e;
    }
  }

  async updateUserPassword(id: string, password: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await this.request(`${this.baseUrl}/users/${encodeURIComponent(id)}/password`, {
        method: 'PUT',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.message || data.error || 'Failed to update password');
      }
      return data;
    } catch (e: any) {
      console.error('[apiClient] updateUserPassword error:', e);
      throw e;
    }
  }

  async changePassword(userId: string, oldPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await this.request(`${this.baseUrl}/auth/change-password`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ userId, oldPassword, newPassword })
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.message || data.error || 'Failed to change password');
      }
      return data;
    } catch (e: any) {
      console.error('[apiClient] changePassword error:', e);
      throw e;
    }
  }

  async resetPassword(email: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await this.request(`${this.baseUrl}/auth/reset-password`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email, newPassword })
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.message || data.error || 'Failed to reset password');
      }
      return data;
    } catch (e: any) {
      console.error('[apiClient] resetPassword error:', e);
      throw e;
    }
  }

  async deleteUser(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.handleResponse(res);
    return true;
  }

  private async parseJsonResponse(res: Response, fallbackMessage: string): Promise<any> {
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
    }
    if (!res.ok || !data || data.success === false) {
      const msg =
        data?.message ||
        data?.error ||
        (res.status === 404
          ? 'API endpoint not found'
          : `${fallbackMessage} (HTTP ${res.status})`);
      const err = new Error(msg);
      (err as any).status = res.status;
      if (data?.code) (err as any).code = data.code;
      throw err;
    }
    return data;
  }

  // --- Gmail Email SMTP Configuration (Admin Only) & App Email ---
  async getEmailSettings(): Promise<EmailSettingsInfo> {
    const res = await this.request(`${this.baseUrl}/settings/email`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to load Gmail settings');
    return data.data;
  }

  async saveEmailSettings(payload: EmailConfigSavePayload): Promise<{ data: EmailSettingsInfo; message: string }> {
    const res = await this.request(`${this.baseUrl}/settings/email`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save Gmail settings');
    return {
      data: data.data,
      message: data.message || 'Gmail SMTP configuration saved securely.'
    };
  }

  async deleteEmailSettings(): Promise<{ data: EmailSettingsInfo; message: string }> {
    const res = await this.request(`${this.baseUrl}/settings/email`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to remove Gmail settings');
    return {
      data: data.data,
      message: data.message || 'Gmail SMTP credentials removed.'
    };
  }

  async testEmailSettings(payload: {
    testRecipient: string;
    gmailAddress?: string;
    appPassword?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpSecurity?: 'TLS' | 'SSL';
    senderName?: string;
  }): Promise<{ message: string; data?: any }> {
    const res = await this.request(`${this.baseUrl}/settings/email/test`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'SMTP verification failed');
    return {
      message: data.message || 'Test email sent successfully.',
      data: data.data
    };
  }

  async getEmailStatus(): Promise<{
    configured: boolean;
    enabled: boolean;
    senderName: string;
    gmailAddress: string;
  }> {
    const res = await this.request(`${this.baseUrl}/email/status`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to check email gateway status');
    return data.data;
  }

  async sendEmail(payload: {
    to: string | string[];
    cc?: string | string[];
    replyTo?: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<{ message: string; data: { messageId: string; accepted: string[]; sentAt: string } }> {
    const res = await this.request(`${this.baseUrl}/email/send`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to send email');
    return {
      message: data.message || 'Email sent successfully.',
      data: data.data
    };
  }

  // --- Accounting & Finance Module API ---
  async getAccountingBankAccounts(): Promise<any[]> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-accounts`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to load active Cash & Bank accounts');
    return Array.isArray(data?.data) ? data.data : [];
  }

  async searchAccountingBankAccounts(params?: {
    q?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    data: BankAccount[];
    pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
  }> {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    const res = await this.request(`${this.baseUrl}/accounting/bank-accounts/search${qs ? `?${qs}` : ''}`, {
      headers: this.getAuthHeaders()
    });
    const json = await this.parseJsonResponse(res, 'Failed to search Cash & Bank accounts');
    return {
      data: Array.isArray(json?.data) ? json.data : [],
      pagination: json?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1, hasMore: false }
    };
  }

  async getAccountingWorkspace(): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/workspace`);
    const data = await this.parseJsonResponse(res, 'Failed to load Accounting & Finance workspace');
    return data.data;
  }

  async getAccountingBankRegister(params: {
    bankAccountId: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    source?: string;
  }): Promise<BankRegisterResult> {
    const sp = new URLSearchParams();
    sp.set('bankAccountId', params.bankAccountId || 'ALL');
    if (params.startDate) sp.set('startDate', params.startDate);
    if (params.endDate) sp.set('endDate', params.endDate);
    if (params.search) sp.set('search', params.search);
    if (params.source) sp.set('source', params.source);
    const res = await this.request(`${this.baseUrl}/accounting/bank-register?${sp.toString()}`);
    const data = await this.parseJsonResponse(res, 'Failed to load Cash & Bank ledger register');
    return data.data;
  }

  async getAccountingMasterOptions(group?: string): Promise<any[]> {
    const qs = group ? `?group=${encodeURIComponent(group)}` : '';
    const res = await this.request(`${this.baseUrl}/accounting/master-options${qs}`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to load finance master options');
    return Array.isArray(data?.data) ? data.data : [];
  }

  async createAccountingMasterOption(payload: {
    optionGroup: 'ACCOUNT_TYPE' | 'REGISTER_TYPE' | 'ENTRY_TYPE' | 'ASSET_CATEGORY';
    label: string;
    code?: string;
    metadata?: Record<string, any>;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/master-options`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to create finance master option');
    return data.data;
  }

  async saveAccountingAccount(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save ledger account');
    return data.data;
  }

  async deleteAccountingAccount(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete ledger account');
  }

  async saveJournalEntry(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/journals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save journal entry');
    return data.data;
  }

  async postJournalEntry(id: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/journals/${encodeURIComponent(id)}/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await this.parseJsonResponse(res, 'Failed to post journal entry');
    return data.data;
  }

  async reverseJournalEntry(id: string, reason?: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/journals/${encodeURIComponent(id)}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason || '' })
    });
    const data = await this.parseJsonResponse(res, 'Failed to reverse journal entry');
    return data.data;
  }

  async deleteJournalEntry(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/journals/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete draft journal entry');
  }

  async recordCustomerReceipt(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/customer-receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record customer receipt');
    return data.data;
  }

  async updateCustomerReceipt(id: string, payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/customer-receipts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to update customer receipt');
    return data.data;
  }

  async deleteCustomerReceipt(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/customer-receipts/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete customer receipt');
  }

  async saveVendorBill(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/vendor-bills`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save vendor bill');
    return data.data;
  }

  async deleteVendorBill(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/vendor-bills/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete vendor bill');
  }

  async recordVendorPayment(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/vendor-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record vendor payment');
    return data.data;
  }

  async deleteVendorPayment(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/vendor-payments/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to reverse vendor payment');
  }

  async saveBankAccount(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save cash/bank account');
    return data.data;
  }

  async deleteBankAccount(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete bank/cash account');
  }

  async recordBankTransfer(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record fund transfer');
    return data.data;
  }

  async deleteBankTransfer(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-transfers/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to reverse fund transfer');
  }

  async getSuspenseEntries(status?: string): Promise<SuspenseEntry[]> {
    const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request(`${this.baseUrl}/accounting/suspense${qs}`);
    const data = await this.parseJsonResponse(res, 'Failed to load suspense register');
    return Array.isArray(data?.data) ? data.data : [];
  }

  async recordSuspenseReceipt(payload: {
    transactionDate: string;
    amount: number;
    paymentReference?: string;
    senderInfo?: string;
    partyType?: 'UNKNOWN' | 'CUSTOMER' | 'CREDITOR' | 'OTHER';
    partyId?: string;
    partyName?: string;
    remarks?: string;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/suspense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record unidentified suspense receipt');
    return data.data;
  }

  async transferSuspenseToBank(
    suspenseId: string,
    payload: {
      bankAccountId: string;
      transferDate: string;
      amount: number;
      verifiedPartyType?: 'CUSTOMER' | 'CREDITOR' | 'VENDOR' | 'OTHER';
      verifiedPartyId?: string;
      verifiedPartyName: string;
      settlementAccountId?: string;
      transactionReference?: string;
      remarks?: string;
    }
  ): Promise<any> {
    const res = await this.request(
      `${this.baseUrl}/accounting/suspense/${encodeURIComponent(suspenseId)}/transfer`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to verify and transfer suspense amount');
    return data.data;
  }

  async saveBankReconciliation(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-reconciliations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save bank reconciliation');
    return data.data;
  }

  async deleteBankReconciliation(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/bank-reconciliations/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete bank reconciliation draft');
  }

  async searchAccountingCreditors(params?: {
    q?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    data: Creditor[];
    pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
  }> {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    const res = await this.request(`${this.baseUrl}/accounting/creditors/search${qs ? `?${qs}` : ''}`, {
      headers: this.getAuthHeaders()
    });
    const json = await this.parseJsonResponse(res, 'Failed to search creditors');
    return {
      data: Array.isArray(json?.data) ? json.data : [],
      pagination: json?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1, hasMore: false }
    };
  }

  async getAccountingCreditors(): Promise<Creditor[]> {
    const res = await this.request(`${this.baseUrl}/accounting/creditors`, {
      headers: this.getAuthHeaders()
    });
    const json = await this.parseJsonResponse(res, 'Failed to load creditors');
    return Array.isArray(json?.data) ? json.data : [];
  }

  async createAccountingCreditor(payload: {
    name: string;
    companyName?: string;
    creditorType?: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    panNumber?: string;
    gstNumber?: string;
    address?: string;
    notes?: string;
  }): Promise<Creditor> {
    const res = await this.request(`${this.baseUrl}/accounting/creditors`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const json = await this.parseJsonResponse(res, 'Failed to create creditor');
    return json.data;
  }

  async saveAccountingExpense(payload: {
    id?: string;
    expenseDate?: string;
    paidDate?: string;
    expenseType?: string;
    vendorId?: string;
    vendorName?: string;
    creditorId?: string;
    creditorName?: string;
    employeeId?: string;
    employeeName?: string;
    projectId?: string;
    projectCode?: string;
    amount: number;
    tdsPercentage?: number;
    tdsAmount?: number;
    netPayable?: number;
    gstAmount?: number;
    itcEligible?: boolean;
    bankAccountId?: string;
    markAsPaid?: boolean;
    paymentMode?: string;
    referenceNo?: string;
    expenseAccountId?: string;
    notes?: string;
    status?: string;
    [key: string]: any;
  }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to submit expense');
    return data.data;
  }

  async deleteAccountingExpense(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete expense');
  }

  async approveAccountingExpense(id: string, decision: 'APPROVED' | 'REJECTED', reason?: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/expenses/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason: reason || '' })
    });
    const data = await this.parseJsonResponse(res, 'Failed to update expense approval');
    return data.data;
  }

  async payAccountingExpense(
    id: string,
    payload: { bankAccountId: string; paidDate?: string; paymentMode?: string; referenceNo?: string }
  ): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/expenses/${encodeURIComponent(id)}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to disburse expense payment');
    return data.data;
  }

  async depositTdsEntry(id: string, payload: { challanNo: string; bsrCode?: string; depositDate: string; bankAccountId: string }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/tds/${encodeURIComponent(id)}/deposit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record TDS deposit');
    return data.data;
  }

  async generateEinvoiceIrn(invoiceId: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/einvoice/${encodeURIComponent(invoiceId)}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await this.parseJsonResponse(res, 'Failed to generate E-Invoice IRN');
    return data.data;
  }

  async saveBudget(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/budgets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save budget');
    return data.data;
  }

  async deleteBudget(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/budgets/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete budget');
  }

  async saveFixedAsset(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save fixed asset');
    return data.data;
  }

  async deleteFixedAsset(id: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/accounting/assets/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.parseJsonResponse(res, 'Failed to delete fixed asset');
  }

  async runAssetDepreciation(id: string, payload: { runDate: string; months?: number; periodLabel?: string; customAmount?: number }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/assets/${encodeURIComponent(id)}/depreciate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to post asset depreciation');
    return data.data;
  }

  async disposeAsset(id: string, payload: { disposalDate: string; disposalProceeds: number; bankAccountId?: string }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/assets/${encodeURIComponent(id)}/dispose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to dispose fixed asset');
    return data.data;
  }

  async updateAccountingSettings(payload: any): Promise<any> {
    const res = await this.request(`${this.baseUrl}/accounting/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to save finance settings');
    return data.data;
  }

  async syncErpVouchersToLedger(): Promise<{ syncedCount: number; breakdown: Record<string, number> }> {
    const res = await this.request(`${this.baseUrl}/accounting/sync-erp-vouchers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await this.parseJsonResponse(res, 'Failed to sync ERP vouchers into General Ledger');
    return data.data;
  }

  // --- Stage Workflow Photos & Vendor Bill Attachments ---
  resolveMediaUrl(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (raw.startsWith('data:') || raw.startsWith('blob:') || /^https?:\/\//i.test(raw)) {
      return raw;
    }
    if (raw.startsWith('/api/') && this.baseUrl !== '/api') {
      return `${this.baseUrl}${raw.slice(4)}`;
    }
    return raw;
  }

  async fetchAuthorizedBlobUrl(url: string): Promise<{ blobUrl: string; mimeType: string }> {
    const resolved = this.resolveMediaUrl(url);
    if (!resolved) {
      throw new Error('Attachment URL is empty.');
    }
    if (resolved.startsWith('data:') || resolved.startsWith('blob:')) {
      const mimeMatch = resolved.match(/^data:([^;]+);/);
      return {
        blobUrl: resolved,
        mimeType: mimeMatch ? mimeMatch[1] : 'application/octet-stream'
      };
    }

    const res = await this.request(resolved, { method: 'GET' });
    if (!res.ok) {
      let msg = `Failed to load attachment (HTTP ${res.status})`;
      try {
        const errData = await res.json();
        msg = errData?.error || errData?.message || msg;
      } catch {}
      throw new Error(msg);
    }

    const blob = await res.blob();
    const mimeType = blob.type || res.headers.get('Content-Type') || 'application/octet-stream';
    const blobUrl = URL.createObjectURL(blob);
    return { blobUrl, mimeType };
  }

  async uploadStagePhoto(
    projectId: string,
    stageKey: string,
    payload: {
      fileName: string;
      fileData: string;
      caption?: string;
      gpsCoordinates?: string;
    }
  ): Promise<{ photo: any; photos: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageKey)}/photos`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to upload stage workflow photo');
    return {
      photo: data.photo,
      photos: Array.isArray(data.photos) ? data.photos : []
    };
  }

  async deleteStagePhoto(
    projectId: string,
    stageKey: string,
    photoId: string
  ): Promise<{ photos: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageKey)}/photos/${encodeURIComponent(photoId)}`,
      {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to delete stage workflow photo');
    return {
      photos: Array.isArray(data.photos) ? data.photos : []
    };
  }

  async uploadPurchaseOrderBill(
    poId: string,
    payload: {
      fileName: string;
      fileData: string;
    }
  ): Promise<{ bill: any; vendorBills: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/purchase-orders/${encodeURIComponent(poId)}/bills`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to upload vendor bill');
    return {
      bill: data.bill,
      vendorBills: Array.isArray(data.vendorBills) ? data.vendorBills : []
    };
  }

  async deletePurchaseOrderBill(
    poId: string,
    billId: string
  ): Promise<{ vendorBills: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/purchase-orders/${encodeURIComponent(poId)}/bills/${encodeURIComponent(billId)}`,
      {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to delete vendor bill');
    return {
      vendorBills: Array.isArray(data.vendorBills) ? data.vendorBills : []
    };
  }

  // --- Employee Expense Claims & Approval Workflow ---
  async getEmployeeExpenseClaimsWorkspace(params: {
    scope?: 'all' | 'mine';
    employeeId?: string;
    status?: string;
    month?: string;
  } = {}): Promise<{
    canReview: boolean;
    canPay: boolean;
    myEmployee: {
      employeeId: string;
      authUid?: string;
      employeeCode?: string;
      employeeName?: string;
      department?: string;
      designation?: string;
      email?: string;
      aliasIds?: string[];
    } | null;
    claims: any[];
    summary: any;
    employeeLedger: any[];
  }> {
    const qs = new URLSearchParams();
    if (params.scope) qs.set('scope', params.scope);
    if (params.employeeId) qs.set('employeeId', params.employeeId);
    if (params.status) qs.set('status', params.status);
    if (params.month) qs.set('month', params.month);
    const q = qs.toString();
    const res = await this.request(`${this.baseUrl}/expense-claims${q ? `?${q}` : ''}`, {
      headers: this.getAuthHeaders()
    });
    const data = await this.parseJsonResponse(res, 'Failed to fetch employee expense claims');
    const payload = data?.data;
    if (payload && !Array.isArray(payload) && typeof payload === 'object') {
      return {
        canReview: Boolean(payload.canReview),
        canPay: Boolean(payload.canPay),
        myEmployee: payload.myEmployee || null,
        claims: Array.isArray(payload.claims) ? payload.claims : [],
        summary: payload.summary || null,
        employeeLedger: Array.isArray(payload.employeeLedger) ? payload.employeeLedger : []
      };
    }
    const claimsList = Array.isArray(payload) ? payload : (Array.isArray(data) ? data : []);
    return {
      canReview: false,
      canPay: false,
      myEmployee: null,
      claims: claimsList,
      summary: null,
      employeeLedger: []
    };
  }

  async getEmployeeExpenseClaims(params: {
    scope?: 'all' | 'mine';
    employeeId?: string;
    status?: string;
    month?: string;
  } = {}): Promise<any[]> {
    const workspace = await this.getEmployeeExpenseClaimsWorkspace(params);
    return workspace.claims;
  }

  async saveEmployeeExpenseClaim(payload: any): Promise<any> {
    const isEdit = Boolean(payload?.id);
    const url = isEdit
      ? `${this.baseUrl}/expense-claims/${encodeURIComponent(payload.id)}`
      : `${this.baseUrl}/expense-claims`;
    const res = await this.request(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, isEdit ? 'Failed to update expense claim' : 'Failed to submit expense claim');
    return data.data || data;
  }

  async uploadExpenseClaimAttachment(
    claimId: string,
    payload: { fileName: string; fileData: string; mimeType?: string }
  ): Promise<{ attachment: any; attachments: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/expense-claims/${encodeURIComponent(claimId)}/attachments`,
      {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to upload expense claim attachment');
    return {
      attachment: data.attachment,
      attachments: Array.isArray(data.attachments) ? data.attachments : []
    };
  }

  async deleteExpenseClaimAttachment(
    claimId: string,
    attachmentId: string
  ): Promise<{ attachments: any[] }> {
    const res = await this.request(
      `${this.baseUrl}/expense-claims/${encodeURIComponent(claimId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      }
    );
    const data = await this.parseJsonResponse(res, 'Failed to delete expense claim attachment');
    return {
      attachments: Array.isArray(data.attachments) ? data.attachments : []
    };
  }

  async approveEmployeeExpenseClaim(id: string, remarks?: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/expense-claims/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ remarks: remarks || '' })
    });
    const data = await this.parseJsonResponse(res, 'Failed to approve expense claim');
    return data.data || data;
  }

  async rejectEmployeeExpenseClaim(id: string, reason: string): Promise<any> {
    const res = await this.request(`${this.baseUrl}/expense-claims/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason })
    });
    const data = await this.parseJsonResponse(res, 'Failed to reject expense claim');
    return data.data || data;
  }

  async payEmployeeExpenseClaim(id: string, payload: { bankAccountId: string; paidDate?: string; remarks?: string }): Promise<any> {
    const res = await this.request(`${this.baseUrl}/expense-claims/${encodeURIComponent(id)}/pay`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await this.parseJsonResponse(res, 'Failed to record direct reimbursement payout');
    return data.data || data;
  }

  async deleteEmployeeExpenseClaim(id: string): Promise<boolean> {
    const res = await this.request(`${this.baseUrl}/expense-claims/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders()
    });
    await this.parseJsonResponse(res, 'Failed to delete expense claim');
    return true;
  }
}

export interface EmailSettingsInfo {
  configured: boolean;
  hasAppPassword: boolean;
  gmailAddress: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'TLS' | 'SSL';
  senderName: string;
  enabled: boolean;
  lastTestedAt: string | null;
  lastTestStatus: 'SUCCESS' | 'FAILED' | null;
  lastTestMessage: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface EmailConfigSavePayload {
  gmailAddress: string;
  appPassword?: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'TLS' | 'SSL';
  senderName: string;
  enabled: boolean;
}

export const apiClient = new ApiClient();
