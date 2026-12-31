import { NextResponse } from 'next/server';
import { db } from '@/db';
import { purchaseOrders, purchaseOrderLines, items, vendors, organizations, vendorItems } from '@/db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { getLocalizedItemName } from '@/lib/whatsapp-po';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    
    if (!token) {
      return NextResponse.json({ error: 'Token is required' }, { status: 400 });
    }

    console.log("vendorItems is:", !!vendorItems);

    const [po] = await db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        status: purchaseOrders.status,
        totalAmount: purchaseOrders.totalAmount,
        createdAt: purchaseOrders.createdAt,
        vendorId: purchaseOrders.vendorId,
        vendorName: vendors.name,
        vendorPreferredLanguage: vendors.preferredLanguage,
        orgName: organizations.name,
        paymentMethod: purchaseOrders.paymentMethod,
        cashierBillAmount: purchaseOrders.cashierBillAmount,
        cashierAttachments: purchaseOrders.cashierAttachments,
        processOwnerAttachments: purchaseOrders.processOwnerAttachments,
        vendorAckStatus: purchaseOrders.vendorAckStatus,
        vendorAckAt: purchaseOrders.vendorAckAt,
        vendorAckNote: purchaseOrders.vendorAckNote,
        vendorAckSource: purchaseOrders.vendorAckSource,
        whatsappReadAt: purchaseOrders.whatsappReadAt,
      })
      .from(purchaseOrders)
      .innerJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .innerJoin(organizations, eq(purchaseOrders.organizationId, organizations.id))
      .where(eq(purchaseOrders.publicToken, token));

    if (!po) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const lines = await db
      .select({
        id: purchaseOrderLines.id,
        orderedQuantity: purchaseOrderLines.orderedQuantity,
        receivedQuantity: purchaseOrderLines.receivedQuantity,
        unitRate: purchaseOrderLines.unitRate,
        itemName: items.nameEn,
        nameEn: items.nameEn,
        nameTa: items.nameTa,
        nameHi: items.nameHi,
        itemId: items.id,
        purchaseUnit: items.purchaseUnit,
        baseUnit: items.unit,
        lastRate: vendorItems.lastRate,
        tierPrices: items.tierPrices,
        currentPrice: items.currentPrice,
      })
      .from(purchaseOrderLines)
      .innerJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .leftJoin(vendorItems, and(eq(vendorItems.itemId, purchaseOrderLines.itemId), eq(vendorItems.vendorId, po.vendorId)))
      .where(eq(purchaseOrderLines.poId, po.id));

    const mappedLines = lines.map(l => ({
      ...l,
      itemName: getLocalizedItemName(l, po.vendorPreferredLanguage),
      unitOfMeasure: l.purchaseUnit || l.baseUnit
    }));

    return NextResponse.json({ po, lines: mappedLines });
  } catch (error: any) {
    console.error('Error fetching public PO:', error);
    return NextResponse.json({ error: 'Internal Server Error', message: error.message, stack: error.stack }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const action = body.action === 'changes_requested' ? 'changes_requested' : 'confirm';
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';

    if (!token) {
      return NextResponse.json({ error: 'Token is required' }, { status: 400 });
    }

    const [po] = await db
      .select({ id: purchaseOrders.id, status: purchaseOrders.status })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.publicToken, token))
      .limit(1);

    if (!po) {
      return NextResponse.json({ error: 'Purchase Order not found' }, { status: 404 });
    }

    if (['cancelled', 'rejected'].includes((po.status || '').toLowerCase())) {
      return NextResponse.json({ error: 'This Purchase Order is no longer active.' }, { status: 400 });
    }

    const now = new Date();
    const nextAckStatus = action === 'confirm' ? 'CONFIRMED' : 'CHANGES_REQUESTED';
    const defaultNote =
      action === 'confirm'
        ? 'Confirmed via Purchase Order link'
        : 'Vendor requested changes via Purchase Order link';

    const [updated] = await db
      .update(purchaseOrders)
      .set({
        vendorAckStatus: nextAckStatus,
        vendorAckAt: now,
        vendorAckNote: note || defaultNote,
        vendorAckSource: 'PUBLIC_LINK',
        whatsappReadAt: sql`COALESCE(${purchaseOrders.whatsappReadAt}, ${now})`,
        updatedAt: now,
      })
      .where(eq(purchaseOrders.id, po.id))
      .returning({
        vendorAckStatus: purchaseOrders.vendorAckStatus,
        vendorAckAt: purchaseOrders.vendorAckAt,
        vendorAckNote: purchaseOrders.vendorAckNote,
        vendorAckSource: purchaseOrders.vendorAckSource,
      });

    return NextResponse.json({ success: true, ...updated });
  } catch (error: any) {
    console.error('Error acknowledging public PO:', error);
    return NextResponse.json({ error: 'Internal Server Error', message: error.message }, { status: 500 });
  }
}
