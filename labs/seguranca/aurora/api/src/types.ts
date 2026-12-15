export type Role = 'owner' | 'manager' | 'seller' | 'viewer';

export interface AuthContext {
  kind: 'user' | 'apikey';
  userId: string | null;
  email: string;
  tenantId: string;
  role: Role;
  flags: Record<string, unknown>;
}

export interface CustomerContext {
  customerId: string;
  tenantId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      customer?: CustomerContext;
    }
  }
}
