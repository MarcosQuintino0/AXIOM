import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query, withTx } from '../db.js';
import { HttpError, parse, requireUuid, wrap } from '../lib/errors.js';
import { parseCsv } from '../lib/csv.js';
import { own } from '../lib/lookup.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const productsRouter = Router();
productsRouter.use(requireAuth);

const SORTS: Record<string, string> = {
  name: 'p.name ASC',
  price_asc: 'p.price_cents ASC, p.name ASC',
  price_desc: 'p.price_cents DESC, p.name ASC',
  stock: 'p.stock ASC, p.name ASC',
  newest: 'p.created_at DESC',
};

export interface ProductListOptions {
  tenantId: string;
  search?: string;
  sort?: string;
  activeOnly?: boolean;
  limit?: number;
}

const IMAGE_SUBQUERY = `(SELECT '/media/' || i.tenant_id || '/' || i.file_name FROM product_images i
                         WHERE i.product_id = p.id ORDER BY i.created_at LIMIT 1) AS image_url`;

export async function listProducts(options: ProductListOptions): Promise<unknown[]> {
  const orderBy = own(SORTS, options.sort) ?? SORTS.name!;
  const params: unknown[] = [options.tenantId];
  let where = 'p.tenant_id = $1';
  if (options.search) {
    params.push(`%${options.search.replace(/[%_\\]/g, '\\$&')}%`);
    where += ` AND (p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`;
  }
  if (options.activeOnly) where += ' AND p.active';
  params.push(Math.min(options.limit ?? 100, 200));
  return query(
    `SELECT p.id, p.sku, p.name, p.price_cents, p.stock, p.active, ${IMAGE_SUBQUERY}
     FROM products p WHERE ${where} ORDER BY ${orderBy} LIMIT $${params.length}`,
    params,
  );
}

productsRouter.get('/', wrap(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 80) : undefined;
  const sort = typeof req.query.sort === 'string' ? req.query.sort : undefined;
  res.json({ items: await listProducts({ tenantId: req.auth!.tenantId, search, sort }) });
}));

const productSchema = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  descriptionMd: z.string().max(5000).default(''),
  priceCents: z.number().int().min(0).max(100_000_00),
  stock: z.number().int().min(0).max(100000),
  active: z.boolean().default(true),
});

productsRouter.get('/:id', wrap(async (req, res) => {
  const id = requireUuid(req.params.id);
  const product = await one(
    `SELECT p.id, p.sku, p.name, p.description_md, p.price_cents, p.stock, p.active FROM products p
     WHERE p.id = $1 AND p.tenant_id = $2`,
    [id, req.auth!.tenantId],
  );
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  const images = await query(
    "SELECT id, mime, '/media/' || tenant_id || '/' || file_name AS url FROM product_images WHERE product_id = $1 ORDER BY created_at",
    [id],
  );
  res.json({ ...product, images });
}));

productsRouter.post('/', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const input = parse(productSchema, req.body);
  const duplicate = await one('SELECT 1 FROM products WHERE tenant_id = $1 AND sku = $2', [req.auth!.tenantId, input.sku]);
  if (duplicate) throw new HttpError(409, 'Já existe um produto com este SKU', 'duplicate_sku');
  const [row] = await query<{ id: string }>(
    `INSERT INTO products (tenant_id, sku, name, description_md, price_cents, stock, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [req.auth!.tenantId, input.sku, input.name, input.descriptionMd, input.priceCents, input.stock, input.active],
  );
  res.status(201).json({ id: row!.id });
}));

productsRouter.patch('/:id', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const id = requireUuid(req.params.id);
  const input = parse(productSchema.partial(), req.body);
  const rows = await query(
    `UPDATE products SET
       sku = COALESCE($3, sku), name = COALESCE($4, name), description_md = COALESCE($5, description_md),
       price_cents = COALESCE($6, price_cents), stock = COALESCE($7, stock), active = COALESCE($8, active)
     WHERE id = $1 AND tenant_id = $2 RETURNING id`,
    [id, req.auth!.tenantId, input.sku ?? null, input.name ?? null, input.descriptionMd ?? null, input.priceCents ?? null, input.stock ?? null, input.active ?? null],
  );
  if (rows.length === 0) throw new HttpError(404, 'Produto não encontrado');
  res.status(204).end();
}));

productsRouter.delete('/:id', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const rows = await query('UPDATE products SET active = false WHERE id = $1 AND tenant_id = $2 RETURNING id', [requireUuid(req.params.id), req.auth!.tenantId]);
  if (rows.length === 0) throw new HttpError(404, 'Produto não encontrado');
  res.status(204).end();
}));

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });

productsRouter.post('/:id/images', requireRole('owner', 'manager'), upload.single('file'), wrap(async (req, res) => {
  const id = requireUuid(req.params.id);
  const file = req.file;
  if (!file) throw new HttpError(400, 'Envie um arquivo no campo "file"');
  const extension = own(IMAGE_EXTENSIONS, file.mimetype);
  if (!extension) throw new HttpError(415, 'Formato de imagem não suportado');
  const product = await one('SELECT 1 FROM products WHERE id = $1 AND tenant_id = $2', [id, req.auth!.tenantId]);
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  const dir = path.join(config.mediaDir, req.auth!.tenantId);
  await fs.mkdir(dir, { recursive: true });
  const fileName = `${randomUUID()}.${extension}`;
  await fs.writeFile(path.join(dir, fileName), file.buffer);
  const [row] = await query<{ id: string }>(
    'INSERT INTO product_images (product_id, tenant_id, file_name, mime) VALUES ($1,$2,$3,$4) RETURNING id',
    [id, req.auth!.tenantId, fileName, file.mimetype],
  );
  res.status(201).json({ id: row!.id, url: `/media/${req.auth!.tenantId}/${fileName}` });
}));

productsRouter.delete('/:id/images/:imageId', requireRole('owner', 'manager'), wrap(async (req, res) => {
  const rows = await query<{ file_name: string }>(
    'DELETE FROM product_images WHERE id = $1 AND product_id = $2 AND tenant_id = $3 RETURNING file_name',
    [requireUuid(req.params.imageId), requireUuid(req.params.id), req.auth!.tenantId],
  );
  const removed = rows[0];
  if (!removed) throw new HttpError(404, 'Imagem não encontrada');
  await fs.rm(path.join(config.mediaDir, req.auth!.tenantId, removed.file_name), { force: true });
  res.status(204).end();
}));

productsRouter.post('/import', requireRole('owner', 'manager'), express.text({ type: 'text/csv', limit: '1mb' }), wrap(async (req, res) => {
  if (typeof req.body !== 'string') throw new HttpError(415, 'Envie o arquivo como text/csv');
  const rows = parseCsv(req.body);
  const header = rows.shift()?.map((h) => h.trim().toLowerCase());
  if (!header || !['sku', 'name', 'price', 'stock'].every((c) => header.includes(c))) {
    throw new HttpError(400, 'Cabeçalho esperado: sku,name,price,stock[,description]');
  }
  if (rows.length > 500) throw new HttpError(400, 'Limite de 500 linhas por importação');
  const col = (row: string[], name: string): string => row[header.indexOf(name)]?.trim() ?? '';
  let created = 0;
  let updated = 0;
  const errors: string[] = [];
  await withTx(async (client) => {
    for (const [index, row] of rows.entries()) {
      const price = Math.round(Number(col(row, 'price').replace(',', '.')) * 100);
      const stock = Number(col(row, 'stock'));
      if (!col(row, 'sku') || !col(row, 'name') || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
        errors.push(`Linha ${index + 2}: dados inválidos`);
        continue;
      }
      const result = await client.query<{ inserted: boolean }>(
        `INSERT INTO products (tenant_id, sku, name, description_md, price_cents, stock)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id, sku) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents,
           stock = EXCLUDED.stock, description_md = CASE WHEN EXCLUDED.description_md = '' THEN products.description_md ELSE EXCLUDED.description_md END
         RETURNING (xmax = 0) AS inserted`,
        [req.auth!.tenantId, col(row, 'sku').slice(0, 40), col(row, 'name').slice(0, 120), col(row, 'description').slice(0, 5000), price, stock],
      );
      if (result.rows[0]!.inserted) created += 1; else updated += 1;
    }
  });
  res.json({ created, updated, errors });
}));
