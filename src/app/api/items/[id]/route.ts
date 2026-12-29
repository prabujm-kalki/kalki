import { NextRequest, NextResponse } from 'next/server';
import { eq, and, inArray, asc } from 'drizzle-orm';
import { db } from '@/db';
import { items, vendorItems, itemBarcodes } from '@/db/schema';
import { requireAuthenticatedUser } from '@/lib/authorization';
import { z } from 'zod';

const itemSchema = z.object({
  nameEn: z.string().min(1, 'English name is required'),
  nameTa: z.string().optional().default(''),
  nameHi: z.string().optional().default(''),
  imageUrl: z.string().optional().nullable(),
  currentPrice: z.number().positive(),
  maxPrice: z.number().positive(),
  unit: z.string().min(1),
  purchaseUnit: z.string().optional().nullable(),
  purchaseUnitConversion: z.number().positive().optional().nullable(),
  prepUnit: z.string().optional().nullable(),
  prepUnitConversion: z.number().positive().optional().nullable(),
  roundToWhole: z.boolean().optional().default(false),
  baseMinStock: z.number().nonnegative(),
  targetStock: z.number().nonnegative().optional(),
  replenishmentStrategy: z.string().optional().default('top_up'),
  reorderQuantity: z.number().nonnegative().optional(),
  orderFrequency: z.object({
    daily: z.boolean().optional(),
    mon: z.boolean().optional(),
    tue: z.boolean().optional(),
    wed: z.boolean().optional(),
    thu: z.boolean().optional(),
    fri: z.boolean().optional(),
    sat: z.boolean().optional(),
    sun: z.boolean().optional(),
    customIntervalDays: z.number().int().positive().optional(),
  }),
  fridaySurge: z.number().nonnegative().optional(),
  saturdaySurge: z.number().nonnegative().optional(),
  isActive: z.boolean(),
  isTrackable: z.boolean().optional().default(true),
  vendorIds: z.array(z.string().uuid()).min(1, 'At least one vendor is required'),
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
  itemType: z.string().min(1).optional().default('PRODUCT'),
  categoryId: z.string().uuid().optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: itemId } = await params;
    const user = await requireAuthenticatedUser(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get('organizationId');
    const locationId = searchParams.get('locationId');
    if (!organizationId || !locationId) {
      return NextResponse.json({ error: 'Missing organizationId or locationId' }, { status: 400 });
    }

    const [item] = await db.select()
      .from(items)
      .where(and(
        eq(items.id, itemId),
        eq(items.organizationId, organizationId),
        eq(items.locationId, locationId)
      ));

    if (!item) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    const [linkedVendors, barcodes] = await Promise.all([
      db.select({ vendorId: vendorItems.vendorId })
        .from(vendorItems)
        .where(and(
          eq(vendorItems.itemId, item.id),
          eq(vendorItems.organizationId, organizationId),
          eq(vendorItems.locationId, locationId)
        )),
      db.select({
        id: itemBarcodes.id,
        barcode: itemBarcodes.barcode,
        label: itemBarcodes.label,
        createdAt: itemBarcodes.createdAt,
      })
        .from(itemBarcodes)
        .where(and(
          eq(itemBarcodes.itemId, item.id),
          eq(itemBarcodes.organizationId, organizationId),
          eq(itemBarcodes.locationId, locationId)
        ))
        .orderBy(asc(itemBarcodes.createdAt)),
    ]);

    return NextResponse.json({ item, vendorIds: linkedVendors.map(v => v.vendorId), barcodes });
  } catch (error) {
    console.error('Error fetching item:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: itemId } = await params;
    const user = await requireAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = itemSchema.parse(body);

    const organizationId = parsed.organizationId;
    const locationId = parsed.locationId;

    await db.transaction(async (tx) => {
      await tx.update(items)
        .set({
          nameEn: parsed.nameEn,
          nameTa: parsed.nameTa,
          nameHi: parsed.nameHi,
          imageUrl: parsed.imageUrl || null,
          currentPrice: parsed.currentPrice.toString(),
          maxPrice: parsed.maxPrice.toString(),
          unit: parsed.unit,
          purchaseUnit: parsed.purchaseUnit,
          purchaseUnitConversion: parsed.purchaseUnitConversion?.toString() ?? null,
          prepUnit: parsed.prepUnit,
          prepUnitConversion: parsed.prepUnitConversion?.toString() ?? null,
          roundToWhole: parsed.roundToWhole,
          baseMinStock: parsed.baseMinStock.toString(),
          targetStock: parsed.targetStock?.toString() ?? null,
          replenishmentStrategy: parsed.replenishmentStrategy,
          reorderQuantity: parsed.reorderQuantity?.toString() ?? null,
          orderFrequency: parsed.orderFrequency,
          fridaySurge: parsed.fridaySurge?.toString() || '0',
          saturdaySurge: parsed.saturdaySurge?.toString() || '0',
          isActive: parsed.isActive,
          isTrackable: parsed.itemType === 'EXPENSE' ? false : parsed.isTrackable,
          isInventoryTracked: parsed.itemType === 'EXPENSE' ? false : parsed.isTrackable,
          itemType: parsed.itemType || 'RAW_MATERIAL',
          categoryId: parsed.categoryId || null,
          subcategoryId: parsed.subcategoryId || null,
          updatedAt: new Date(),
        })
        .where(and(
          eq(items.id, itemId),
          eq(items.organizationId, organizationId),
          eq(items.locationId, locationId)
        ));

      // Re-link vendors gracefully without deleting referenced records:
      // 1. Fetch current vendor links for this item
      const existingVendorItems = await tx.select({ id: vendorItems.id, vendorId: vendorItems.vendorId })
        .from(vendorItems)
        .where(eq(vendorItems.itemId, itemId));

      const validVendorIds = parsed.vendorIds.filter(
        id => id && id !== '00000000-0000-0000-0000-000000000000'
      );
      const existingVendorIds = new Set(existingVendorItems.map(v => v.vendorId));
      const targetVendorIds = new Set(validVendorIds);

      // 2. Identify vendor links to remove (that are no longer selected)
      const toRemove = existingVendorItems.filter(v => !targetVendorIds.has(v.vendorId));
      for (const vi of toRemove) {
        // Use a savepoint (nested transaction) so a FK constraint failure doesn't abort the outer Postgres transaction
        try {
          await tx.transaction(async (sp) => {
            await sp.delete(vendorItems).where(eq(vendorItems.id, vi.id));
          });
        } catch {
          await tx.update(vendorItems)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(vendorItems.id, vi.id));
        }
      }

      // 3. Update existing retained vendor items with latest name, unit, and item isActive status
      if (validVendorIds.length > 0) {
        await tx.update(vendorItems)
          .set({
            itemName: parsed.nameEn,
            unitOfMeasure: parsed.unit,
            isActive: parsed.isActive,
            updatedAt: new Date(),
          })
          .where(and(
            eq(vendorItems.itemId, itemId),
            inArray(vendorItems.vendorId, validVendorIds)
          ));
      }

      // 4. Insert only new vendor links that didn't exist before
      const newVendorIds = validVendorIds.filter(vid => !existingVendorIds.has(vid));
      if (newVendorIds.length > 0) {
        const vendorLinks = newVendorIds.map(vendorId => ({
          organizationId,
          locationId,
          vendorId,
          itemId: itemId,
          itemName: parsed.nameEn,
          unitOfMeasure: parsed.unit,
          isActive: true,
        }));
        await tx.insert(vendorItems).values(vendorLinks);
      }
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error('Error updating item:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
