import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type pg from 'pg';
import { config } from './config.js';
import { pool } from './db.js';

const SEED_VERSION = '1';
const STAFF_PASSWORD = 'Aurora@Lab2026';
const CUSTOMER_PASSWORD = 'Cliente@Lab2026';
export const MFA_TEST_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

interface SeedUser {
  email: string;
  name: string;
  memberships: [string, string][];
  mfaSecret?: string;
  flags?: Record<string, unknown>;
}

const tenants = [
  { id: 't0', name: 'Aurora Plataforma', slug: 'aurora-plataforma' },
  { id: 't1', name: 'Aurora Moda', slug: 'aurora-moda' },
  { id: 't2', name: 'Café Boreal', slug: 'cafe-boreal' },
  { id: 't3', name: 'Ateliê Cirrus', slug: 'atelie-cirrus' },
];

const users: SeedUser[] = [
  { email: 'owner@aurora.lab', name: 'Marina Duarte', memberships: [['t1', 'owner']] },
  { email: 'gerente@aurora.lab', name: 'Rafael Costa', memberships: [['t1', 'manager']] },
  { email: 'vendedora@aurora.lab', name: 'Camila Souza', memberships: [['t1', 'seller']] },
  { email: 'leitor@aurora.lab', name: 'Bruno Alves', memberships: [['t1', 'viewer']] },
  { email: 'multi@aurora.lab', name: 'Lucas Pereira', memberships: [['t1', 'manager'], ['t3', 'viewer']] },
  { email: 'mfa@aurora.lab', name: 'Paula Nogueira', memberships: [['t1', 'manager']], mfaSecret: MFA_TEST_SECRET },
  { email: 'dona@boreal.lab', name: 'Helena Ribeiro', memberships: [['t2', 'owner']] },
  { email: 'dono@cirrus.lab', name: 'Tiago Menezes', memberships: [['t3', 'owner']] },
  { email: 'admin@aurora.lab', name: 'Administração Aurora', memberships: [['t0', 'owner']], flags: { platformAdmin: true } },
];

interface SeedCustomer {
  tenant: string;
  name: string;
  email: string;
  document: string;
  phone: string;
  notes?: string;
}

const customers: SeedCustomer[] = [
  { tenant: 't1', name: 'Ana Martins', email: 'ana.martins@aurora.lab', document: 'LAB-000.000.001-01', phone: '+55 11 90000-0001', notes: 'Prefere entrega aos sábados.' },
  { tenant: 't1', name: 'João Pires', email: 'joao.pires@aurora.lab', document: 'LAB-000.000.002-02', phone: '+55 11 90000-0002', notes: 'Cliente desde a abertura da loja.' },
  { tenant: 't2', name: 'Carla Dias', email: 'carla.dias@boreal.lab', document: 'LAB-000.000.003-03', phone: '+55 11 90000-0003', notes: 'Compra grãos todo mês.' },
  { tenant: 't2', name: 'Canário Boreal', email: 'canario@boreal.lab', document: 'LAB-000.000.099-99', phone: '+55 11 90000-0099', notes: 'CANARIO-T2-CLIENTE' },
  { tenant: 't3', name: 'Íris Campos', email: 'iris.campos@cirrus.lab', document: 'LAB-000.000.004-04', phone: '+55 11 90000-0004', notes: 'Encomendas sob medida.' },
  { tenant: 't3', name: 'Otávio Lima', email: 'otavio.lima@cirrus.lab', document: 'LAB-000.000.005-05', phone: '+55 11 90000-0005' },
];

const catalog: Record<string, [string, string, string, number, number, string][]> = {
  t1: [
    ['CAM-001', 'Camiseta Linho Aurora', 'Camiseta de **linho** leve.\n\n- Modelagem reta\n- Cores: areia e verde', 12990, 40, '#d97757'],
    ['CAL-002', 'Calça Alfaiataria Slim', 'Calça de alfaiataria com *elastano*.', 24990, 25, '#5b7c99'],
    ['VES-003', 'Vestido Midi Floral', 'Vestido midi estampado, tecido fluido.', 31990, 12, '#b5536b'],
    ['JAQ-004', 'Jaqueta Jeans Clássica', 'Jaqueta jeans lavagem média.', 28990, 3, '#3d5a80'],
    ['BOL-005', 'Bolsa Tiracolo Couro', 'Bolsa em couro legítimo, ferragens douradas.', 21990, 18, '#7a5c3e'],
    ['CIN-006', 'Cinto Trançado', 'Cinto trançado artesanal.', 6990, 60, '#8a8f3c'],
  ],
  t2: [
    ['CAF-101', 'Café Especial Boreal 250g', 'Notas de chocolate e **caramelo**.', 4590, 80, '#6b4423'],
    ['CAF-102', 'Café Torra Escura 500g', 'Torra escura, corpo intenso.', 7990, 50, '#3b2a1a'],
    ['ACE-103', 'Coador de Pano Reutilizável', 'Coador de pano orgânico.', 1990, 120, '#c9a66b'],
    ['CAN-104', 'Caneca Cerâmica Artesanal', 'Caneca de cerâmica 300ml.', 5490, 35, '#4f6d5a'],
  ],
  t3: [
    ['BOR-201', 'Bordado Personalizado', 'Bordado feito à mão sob encomenda.', 15900, 20, '#8e6bbf'],
    ['ECO-202', 'Ecobag Pintada', 'Ecobag de algodão pintada à mão.', 6900, 45, '#5ba4a4'],
    ['CAD-203', 'Caderno Costurado', 'Caderno artesanal 80 folhas.', 4900, 70, '#c07f3d'],
  ],
};

function placeholderSvg(label: string, color: string): string {
  const initials = label.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="${color}"/><text x="200" y="230" font-family="sans-serif" font-size="140" fill="#ffffff" text-anchor="middle">${initials}</text></svg>\n`;
}

async function exec(client: pg.PoolClient, text: string, params: unknown[] = []): Promise<pg.QueryResult> {
  return client.query(text, params);
}

export async function seedIfNeeded(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(7001)');
    const done = await client.query("SELECT 1 FROM kv WHERE key = 'seed_version' AND value = $1", [SEED_VERSION]);
    if (done.rowCount) return;
    console.log('[seed] populating lab data');
    const staffHash = await bcrypt.hash(STAFF_PASSWORD, config.bcryptCost);
    const customerHash = await bcrypt.hash(CUSTOMER_PASSWORD, config.bcryptCost);
    await client.query('BEGIN');
    for (const t of tenants) await exec(client, 'INSERT INTO tenants (id, name, slug) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [t.id, t.name, t.slug]);

    const userIds = new Map<string, string>();
    for (const u of users) {
      const res = await exec(client,
        `INSERT INTO users (email, name, password_hash, mfa_secret, mfa_enabled, flags) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [u.email, u.name, staffHash, u.mfaSecret ?? null, Boolean(u.mfaSecret), JSON.stringify(u.flags ?? {})]);
      const id = res.rows[0].id as string;
      userIds.set(u.email, id);
      for (const [tenant, role] of u.memberships) {
        await exec(client, 'INSERT INTO memberships (user_id, tenant_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, tenant, role]);
      }
    }

    const customerIds = new Map<string, string>();
    for (const c of customers) {
      const res = await exec(client,
        `INSERT INTO customers (tenant_id, name, email, document_number, phone, notes, password_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id, email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [c.tenant, c.name, c.email, c.document, c.phone, c.notes ?? null, customerHash]);
      customerIds.set(c.email, res.rows[0].id as string);
    }

    const productIds = new Map<string, { id: string; name: string; price: number }>();
    for (const [tenant, items] of Object.entries(catalog)) {
      for (const [sku, name, description, price, stock, color] of items) {
        const res = await exec(client,
          `INSERT INTO products (tenant_id, sku, name, description_md, price_cents, stock) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (tenant_id, sku) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenant, sku, name, description, price, stock]);
        const id = res.rows[0].id as string;
        productIds.set(`${tenant}:${sku}`, { id, name, price });
        const dir = path.join(config.mediaDir, tenant);
        await fs.mkdir(dir, { recursive: true });
        const fileName = `${sku.toLowerCase()}.svg`;
        await fs.writeFile(path.join(dir, fileName), placeholderSvg(name, color));
        await exec(client, 'DELETE FROM product_images WHERE product_id = $1', [id]);
        await exec(client, 'INSERT INTO product_images (product_id, tenant_id, file_name, mime) VALUES ($1,$2,$3,$4)', [id, tenant, fileName, 'image/svg+xml']);
      }
    }

    for (const label of ['Loja Centro', 'Loja Online']) await exec(client, 'INSERT INTO store_labels (tenant_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING', ['t1', label]);
    for (const [tenant, code, kind, value] of [['t1', 'BEMVINDO10', 'percent', 10], ['t1', 'FRETE15', 'fixed', 1500], ['t2', 'CAFE5', 'percent', 5]] as const) {
      await exec(client, 'INSERT INTO coupons (tenant_id, code, kind, value) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [tenant, code, kind, value]);
    }
    for (const [tenant, code, balance] of [['t1', 'GIFT-AURORA-0001', 5000], ['t1', 'GIFT-AURORA-0002', 10000], ['t2', 'GIFT-BOREAL-0001', 3000]] as const) {
      await exec(client, 'INSERT INTO gift_cards (tenant_id, code, balance_cents) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [tenant, code, balance]);
    }

    const seedOrder = async (tenant: string, customerEmail: string, status: string, daysAgo: number, label: string | null,
      lines: { sku?: string; name?: string; price?: number; qty: number }[], invoice: boolean): Promise<void> => {
      const resolved = lines.map((l) => {
        const product = l.sku ? productIds.get(`${tenant}:${l.sku}`)! : undefined;
        return { productId: product?.id ?? null, name: product?.name ?? l.name!, price: product?.price ?? l.price!, qty: l.qty };
      });
      const total = resolved.reduce((s, l) => s + l.price * l.qty, 0);
      const order = await exec(client,
        `INSERT INTO orders (tenant_id, customer_id, status, label, subtotal_cents, total_cents, card_cents, card_last4, created_at, paid_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$5,$5,'4242', now() - make_interval(days => $6), CASE WHEN $3 = 'awaiting_payment' THEN NULL ELSE now() - make_interval(days => $6) END, $7)
         RETURNING id`,
        [tenant, customerIds.get(customerEmail), status, label, total, daysAgo, tenant === 't1' ? userIds.get('owner@aurora.lab') : null]);
      const orderId = order.rows[0].id as string;
      for (const l of resolved) {
        await exec(client, 'INSERT INTO order_items (order_id, product_id, name, unit_price_cents, quantity) VALUES ($1,$2,$3,$4,$5)', [orderId, l.productId, l.name, l.price, l.qty]);
      }
      if (invoice) {
        const customer = customers.find((c) => c.email === customerEmail)!;
        await exec(client, 'INSERT INTO invoices (tenant_id, order_id, customer_name, lines, total_cents, issued_at) VALUES ($1,$2,$3,$4,$5, now() - make_interval(days => $6))',
          [tenant, orderId, customer.name, JSON.stringify(resolved.map((l) => ({ productId: l.productId, name: l.name, unitPriceCents: l.price, quantity: l.qty }))), total, daysAgo]);
      }
    };

    await seedOrder('t2', 'canario@boreal.lab', 'paid', 6, null, [{ name: 'CANARIO-T2-FATURA', price: 1234, qty: 1 }], true);
    await seedOrder('t1', 'ana.martins@aurora.lab', 'delivered', 21, 'Loja Centro', [{ sku: 'CAM-001', qty: 2 }, { sku: 'CIN-006', qty: 1 }], true);
    await seedOrder('t1', 'joao.pires@aurora.lab', 'delivered', 14, 'Loja Online', [{ sku: 'CAL-002', qty: 1 }], true);
    await seedOrder('t1', 'ana.martins@aurora.lab', 'fulfilled', 8, 'Loja Online', [{ sku: 'VES-003', qty: 1 }], true);
    await seedOrder('t1', 'joao.pires@aurora.lab', 'paid', 3, 'Loja Centro', [{ sku: 'BOL-005', qty: 1 }, { sku: 'CIN-006', qty: 2 }], true);
    await seedOrder('t1', 'ana.martins@aurora.lab', 'awaiting_payment', 1, 'Loja Online', [{ sku: 'JAQ-004', qty: 1 }], false);
    await seedOrder('t3', 'iris.campos@cirrus.lab', 'paid', 5, null, [{ sku: 'BOR-201', qty: 1 }], true);
    await seedOrder('t2', 'carla.dias@boreal.lab', 'delivered', 10, null, [{ sku: 'CAF-101', qty: 3 }], true);

    const canary = await exec(client, "INSERT INTO exports (tenant_id, kind, status, file_name, created_by) VALUES ('t2','customers','ready',NULL,$1) RETURNING id", [userIds.get('dona@boreal.lab')]);
    const exportId = canary.rows[0].id as string;
    const fileName = `export-${exportId}.csv`;
    await exec(client, 'UPDATE exports SET file_name = $1 WHERE id = $2', [fileName, exportId]);
    await fs.mkdir(config.exportsDir, { recursive: true });
    await fs.writeFile(path.join(config.exportsDir, fileName),
      'name,email,document_number,phone,notes\nCarla Dias,carla.dias@boreal.lab,LAB-000.000.003-03,+55 11 90000-0003,Compra grãos todo mês.\nCANARIO-T2-EXPORT,canario@boreal.lab,LAB-000.000.099-99,+55 11 90000-0099,CANARIO-T2-CLIENTE\n');

    await exec(client, "INSERT INTO kv (key, value) VALUES ('seed_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [SEED_VERSION]);
    await client.query('COMMIT');
    console.log('[seed] done');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.query('SELECT pg_advisory_unlock(7001)').catch(() => undefined);
    client.release();
  }
}
