import { db } from "@/db";
import { 
  tmbillSyncLogs,
  tmbillOrders, 
  tmbillOrderItems,
  tmbillConfigs,
  salesImportBatches,
  salesTransactions,
  salesTransactionLines,
  salesChannels,
  salesOrders,
  salesOrderLines,
  salesInvoices,
  salesInvoiceLines,
  customers,
  crmCustomerProfiles,
  salesReceipts,
  items,
  itemCategories
} from "@/db/schema";
import { eq, and, sql, inArray, gte, lte } from "drizzle-orm";
import { posChannelMappings } from "@/db/schema";
import { randomUUID } from "crypto";
import { evaluateSalesConversionForCustomer } from "@/domains/marketing/attributionService";
import { enqueueInvoiceForFeedback } from "@/domains/crm/feedback-sync.service";

const TMBILL_BASE_URL = "https://api.tmbill.com/tp/v1";

export class TMBillService {
  private organizationId: string;
  private locationId: string | null;
  
  constructor(organizationId: string, locationId: string | null = null) {
    this.organizationId = organizationId;
    this.locationId = locationId;
  }

  private async getConfig() {
    let config = null;

    if (this.locationId && this.locationId !== "all") {
      const [locConfig] = await db
        .select()
        .from(tmbillConfigs)
        .where(
          and(
            eq(tmbillConfigs.organizationId, this.organizationId),
            eq(tmbillConfigs.locationId, this.locationId)
          )
        )
        .limit(1);

      if (locConfig) {
        config = locConfig;
      }
    }

    if (!config) {
      const [orgConfig] = await db
        .select()
        .from(tmbillConfigs)
        .where(
          and(
            eq(tmbillConfigs.organizationId, this.organizationId),
            sql`(${tmbillConfigs.locationId} IS NULL OR ${tmbillConfigs.locationId} = ${this.locationId || ''})`
          )
        )
        .limit(1);

      config = orgConfig;
    }
    
    return {
      apiUrl: config?.apiUrl || TMBILL_BASE_URL,
      username: config?.username || process.env.TMBILL_USERNAME,
      password: config?.password || process.env.TMBILL_PASSWORD,
      storeId: config?.storeId || process.env.TMBILL_STORE_ID,
      tmposId: config?.tmposId || process.env.TMBILL_TMPOS_ID,
      businessDayStartTime: config?.businessDayStartTime || "06:00",
    };
  }

  async authenticate(config: any): Promise<string | null> {
    if (!config.username || !config.password) {
      throw new Error("Missing TMBill credentials in configuration.");
    }

    try {
      const res = await fetch(`${config.apiUrl}/store/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          username: config.username, 
          password: config.password 
        })
      });

      const data = await res.json();
      if (data.access_token) {
        return data.access_token;
      }
      throw new Error(data.message || "Failed to authenticate with TMBill.");
    } catch (error: any) {
      console.error("TMBill Auth Error:", error);
      throw error;
    }
  }

  async syncOrders(fromDate: string, toDate: string): Promise<any> {
    const syncLogId = randomUUID();
    
    // Create initial sync log
    await db.insert(tmbillSyncLogs).values({
      id: syncLogId,
      organizationId: this.organizationId,
      locationId: this.locationId,
      syncType: "ORDERS",
      status: "STARTED",
      startedAt: new Date(),
    });

    try {
      const config = await this.getConfig();
      const token = await this.authenticate(config);
      
      let offset = 0;
      const limit = 50;
      let hasMore = true;
      let totalProcessed = 0;
      let totalFailed = 0;

      while (hasMore) {
        const payload = {
          store_id: config.storeId,
          from: fromDate, // format: "YYYY-MM-DD 00:00:00"
          to: toDate, // format: "YYYY-MM-DD 23:59:59"
          offset: offset,
          limit: limit,
          order_id: ""
        };

        const res = await fetch(`${config.apiUrl}/order/list`, {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            "tmbill-key": token as string
          },
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        
        if (!data || !data.data || !Array.isArray(data.data) || data.data.length === 0) {
          hasMore = false;
          break;
        }

        const orders = data.data;

        for (const order of orders) {
          try {
            await this.processOrder(order);
            totalProcessed++;
          } catch (e: any) {
            console.error(`Error processing TMBill order ${order.order_id}:`, e);
            totalFailed++;
          }
        }

        offset += 1;
      }

      await db.update(tmbillSyncLogs)
        .set({ 
          status: totalFailed > 0 ? "PARTIAL" : "SUCCESS",
          completedAt: new Date(),
          recordsProcessed: totalProcessed,
          recordsFailed: totalFailed
        })
        .where(eq(tmbillSyncLogs.id, syncLogId));

      return { totalProcessed, totalFailed };

    } catch (error: any) {
      console.error("Sync Orders Error:", error);
      await db.update(tmbillSyncLogs)
        .set({ 
          status: "FAILED",
          completedAt: new Date(),
          errorDetails: error.message || String(error)
        })
        .where(eq(tmbillSyncLogs.id, syncLogId));
      throw error;
    }
  }

  private async processOrder(order: any) {
    // Check if order exists
    const existingOrder = await db.select().from(tmbillOrders)
      .where(and(
        eq(tmbillOrders.tmbillOrderId, order.order_id),
        eq(tmbillOrders.organizationId, this.organizationId)
      ))
      .limit(1);

    if (existingOrder.length > 0) {
      // Order exists, check if its settlement or state was updated in TMBill
      const newPaymentMode = order.order_payments?.[0]?.payment_option || null;
      const newOrderState = order.order_state;
      const isSettled = (newOrderState === "fulfilled" || Boolean(newPaymentMode));

      await db.update(tmbillOrders)
        .set({
          orderState: newOrderState,
          orderSubtotal: String(order.order_subtotal || 0),
          orderTotal: String(order.order_total || 0),
          paymentMode: newPaymentMode,
          rawData: order,
          updatedAt: new Date()
        })
        .where(eq(tmbillOrders.id, existingOrder[0].id));

      // Back-propagate to salesInvoices if it was previously created as PENDING/CREDIT (not yet PAID)
      const invNumber = "TM-" + String(order.order_id);
      const [existingInvoice] = await db.select().from(salesInvoices)
        .where(and(
          eq(salesInvoices.organizationId, this.organizationId),
          eq(salesInvoices.invoiceNumber, invNumber)
        ))
        .limit(1);

      if (existingInvoice && existingInvoice.paymentStatus !== "PAID") {
        const discountVal = Number(order.order_level_discount || 0);
        const subtotalVal = Number(order.order_subtotal || 0);
        const taxVal = Number(order.order_level_total_taxes || 0) + Number(order.charges_level_total_tax || 0);
        const roundOffVal = Number(order.extra_details?.roundedAmount || 0);
        const totalVal = Number(order.order_total || 0);

        const updatePayload: Record<string, any> = {
          subtotalAmount: subtotalVal.toFixed(2),
          discountAmount: discountVal.toFixed(2),
          taxableAmount: Math.max(0, subtotalVal - discountVal).toFixed(2),
          taxAmount: taxVal.toFixed(2),
          roundOffAmount: roundOffVal.toFixed(2),
          grandTotal: totalVal.toFixed(2),
          totalAmount: totalVal.toFixed(2),
          tmbillRawData: order,
        };

        if (isSettled) {
          const resolvedMode = newPaymentMode || "PAID";
          updatePayload.paymentStatus = "PAID";
          updatePayload.paymentMode = resolvedMode;

          // Ensure corresponding salesReceipt is generated
          const receiptNum = "REC-TM-" + String(order.order_id);
          const [existingReceipt] = await db.select().from(salesReceipts)
            .where(and(
              eq(salesReceipts.organizationId, this.organizationId),
              eq(salesReceipts.receiptNumber, receiptNum)
            ))
            .limit(1);

          if (!existingReceipt) {
            await db.insert(salesReceipts).values({
              organizationId: this.organizationId,
              locationId: existingInvoice.locationId,
              customerId: existingInvoice.customerId,
              receiptNumber: receiptNum,
              receiptDate: existingInvoice.invoiceDate || new Date(),
              amount: totalVal.toFixed(2),
              paymentMethod: resolvedMode
            });
          }
        }

        await db.update(salesInvoices)
          .set(updatePayload)
          .where(eq(salesInvoices.id, existingInvoice.id));
      }

      return;
    }

    // Insert new order
    const newOrderId = randomUUID();
    const orderDate = order.orderDateTime ? new Date(order.orderDateTime) : null;

    await db.insert(tmbillOrders).values({
      id: newOrderId,
      organizationId: this.organizationId,
      locationId: this.locationId,
      tmbillOrderId: order.order_id,
      tmbillOrderDisplayId: String(order.bill_number),
      tableName: order.table_name,
      customerName: order.cust_name,
      customerPhone: order.phone,
      orderState: order.order_state,
      orderSubtotal: String(order.order_subtotal || 0),
      orderTotal: String(order.order_total || 0),
      orderDateTime: orderDate,
      paymentMode: order.order_payments?.[0]?.payment_option || null,
      rawData: order
    });

    // Insert items
    if (order.order_items && Array.isArray(order.order_items)) {
      for (const item of order.order_items) {
        await db.insert(tmbillOrderItems).values({
          organizationId: this.organizationId,
          orderId: newOrderId,
          tmbillItemId: String(item.item_id),
          title: item.title,
          quantity: String(item.quantity || 0),
          price: String(item.price || 0),
          totalWithTax: String(item.total_with_tax || 0),
          totalTax: String(item.total_tax || 0),
          productGroupName: item.product_group_name,
          rawData: item
        });
      }
    }
  }

  async pushToSalesInvoices(userId: string, fromDate?: string, toDate?: string): Promise<number> {
    const conditions = [
      eq(tmbillOrders.organizationId, this.organizationId),
      eq(tmbillOrders.isSyncedToFinance, false)
    ];

    if (this.locationId) {
      conditions.push(eq(tmbillOrders.locationId, this.locationId));
    }

    if (fromDate) {
      conditions.push(gte(tmbillOrders.orderDateTime, new Date(fromDate)));
    }

    if (toDate) {
      conditions.push(lte(tmbillOrders.orderDateTime, new Date(toDate)));
    }

    const unsyncedOrders = await db.select().from(tmbillOrders).where(and(...conditions));
    if (unsyncedOrders.length === 0) return 0;

    const ordersToProcess = unsyncedOrders;

    return await db.transaction(async (tx) => {
      let insertedCount = 0; 

      for (const order of ordersToProcess) {
        const expectedInvoiceNumber = "TM-" + String(order.tmbillOrderId);
        const existingInv = await tx
          .select({ id: salesInvoices.id })
          .from(salesInvoices)
          .where(
            and(
              eq(salesInvoices.organizationId, this.organizationId),
              eq(salesInvoices.invoiceNumber, expectedInvoiceNumber)
            )
          )
          .limit(1);

        if (existingInv.length > 0) {
          await tx
            .update(tmbillOrders)
            .set({ isSyncedToFinance: true })
            .where(eq(tmbillOrders.id, order.id));
          continue;
        }

        // Step 1: Find or Create Customer
        let customerId = "";
        const customerName = order.customerName || "Walk-in Customer";
        const customerPhone = order.customerPhone || "0000000000";
        
        const existingCustomers = await tx.select().from(customers).where(and(eq(customers.organizationId, this.organizationId), eq(customers.phone, customerPhone))).limit(1);
        if (existingCustomers.length > 0) {
          customerId = existingCustomers[0].id;
        } else {
          customerId = randomUUID();
          await tx.insert(customers).values({
            id: customerId,
            organizationId: this.organizationId,
            name: customerName,
            phone: customerPhone
          });
        }

        // Ensure CRM profile exists with a preferredLocationId
        const existingProfile = await tx
          .select({ id: crmCustomerProfiles.id, preferredLocationId: crmCustomerProfiles.preferredLocationId })
          .from(crmCustomerProfiles)
          .where(eq(crmCustomerProfiles.customerId, customerId))
          .limit(1);

        if (existingProfile.length === 0) {
          await tx.insert(crmCustomerProfiles).values({
            organizationId: this.organizationId,
            customerId,
            preferredLocationId: this.locationId,
          });
        } else if (!existingProfile[0].preferredLocationId) {
          await tx
            .update(crmCustomerProfiles)
            .set({ preferredLocationId: this.locationId })
            .where(eq(crmCustomerProfiles.id, existingProfile[0].id));
        }

        // Step 2: Insert into salesInvoices
        const invoiceId = randomUUID();
        const hasPayment = Boolean(order.paymentMode && order.paymentMode.toLowerCase() !== "credit" && order.paymentMode.toLowerCase() !== "unpaid");
        const isOrderFulfilled = (order.orderState === "fulfilled");
        const paymentStatus = (hasPayment || isOrderFulfilled) ? "PAID" : "PENDING";
        const paymentModeResolved = order.paymentMode || (isOrderFulfilled ? "PAID" : "CREDIT");
        
        // Find channel mapping
        
        // Find or create 'Unassigned' channel
        const unassignedChannels = await tx.select().from(salesChannels).where(
          and(
            eq(salesChannels.organizationId, this.organizationId),
            eq(salesChannels.name, 'Unassigned')
          )
        ).limit(1);
        
        let unassignedChannelId;
        if (unassignedChannels.length > 0) {
          unassignedChannelId = unassignedChannels[0].id;
        } else {
          unassignedChannelId = randomUUID();
          await tx.insert(salesChannels).values({
            id: unassignedChannelId,
            organizationId: this.organizationId,
            name: 'Unassigned',
            type: 'B2C',
            isActive: true
          });
        }
        
        let channelId = unassignedChannelId;
        if (order.rawData && typeof order.rawData === 'object' && (order.rawData as any).table_name) {
           const extStr = (order.rawData as any).table_name;
           const mappings = await tx.select().from(posChannelMappings).where(
             and(
               eq(posChannelMappings.organizationId, this.organizationId),
               sql`(${posChannelMappings.locationId} IS NULL OR ${posChannelMappings.locationId} = ${order.locationId || this.locationId || ''})`,
               sql`(UPPER(${posChannelMappings.providerName}) = 'TMBILL' OR UPPER(${posChannelMappings.providerName}) LIKE 'TMBILL%')`,
               eq(posChannelMappings.externalString, extStr)
             )
           ).limit(1);
           if (mappings.length > 0) {
             channelId = mappings[0].internalChannelId;
           }
        }

        const raw = (order.rawData as any) || {};
        const subtotalVal = Number(order.orderSubtotal || 0);
        const discountVal = Number(raw.order_level_discount || 0);
        const taxVal = Number(raw.order_level_total_taxes || 0) + Number(raw.charges_level_total_tax || 0);
        const roundOffVal = Number(raw.extra_details?.roundedAmount || 0);
        const totalVal = Number(order.orderTotal || 0);

        try {
          await tx.insert(salesInvoices).values({
          channelId,
          id: invoiceId,
          organizationId: this.organizationId,
          locationId: order.locationId || this.organizationId,
          invoiceNumber: "TM-" + String(order.tmbillOrderId),
          invoiceDate: order.orderDateTime || new Date(),
          issueDate: order.orderDateTime || new Date(),
          customerId: customerId,
          customerName: customerName,
          subtotalAmount: subtotalVal.toFixed(2),
          discountAmount: discountVal.toFixed(2),
          taxableAmount: Math.max(0, subtotalVal - discountVal).toFixed(2),
          cgstAmount: "0.00",
          sgstAmount: "0.00",
          igstAmount: "0.00",
          taxAmount: taxVal.toFixed(2),
          roundOffAmount: roundOffVal.toFixed(2),
          grandTotal: totalVal.toFixed(2),
          totalAmount: totalVal.toFixed(2),
          paymentStatus: paymentStatus,
          paymentMode: paymentModeResolved,
          tmbillRawData: order.rawData,
          createdUserId: userId
        });

        try {
          await enqueueInvoiceForFeedback(
            {
              organizationId: this.organizationId,
              locationId: order.locationId || this.organizationId,
              salesInvoiceId: invoiceId,
              customerId,
              customerName,
              customerPhone,
              invoiceDate: order.orderDateTime || new Date(),
              invoiceNumber: "TM-" + String(order.tmbillOrderId),
              orderCategory: "DINE_IN",
              grandTotal: order.orderTotal || 0,
            },
            tx
          );
        } catch (feedbackErr) {
          console.error("Feedback auto-enqueue failed for invoice", invoiceId, feedbackErr);
        }

        // Generate receipt if PAID
        if (paymentStatus === "PAID") {
          await tx.insert(salesReceipts).values({
            organizationId: this.organizationId,
            locationId: order.locationId || this.organizationId,
            customerId: customerId,
            receiptNumber: "REC-TM-" + String(order.tmbillOrderId),
            receiptDate: order.orderDateTime || new Date(),
            amount: String(order.orderTotal || 0),
            paymentMethod: paymentModeResolved
          });
        }
        
        } catch (e: any) {
          console.error("POSTGRES INSERT ERROR DETAILS:", e, e.detail, e.code);
          throw new Error("PG_ERROR: " + (e.detail || e.message));
        }

        // Step 3: Insert line items
        const tmbillItems = await tx.select().from(tmbillOrderItems).where(eq(tmbillOrderItems.orderId, order.id));
        if (tmbillItems.length > 0) {
          const invoiceLinesToInsert = [];
          
          for (const i of tmbillItems) {
            // Find or Create Category
            let catId = null;
            const categoryName = i.productGroupName || "POS Menu";
            const existingCat = await tx.select().from(itemCategories).where(and(
              eq(itemCategories.organizationId, this.organizationId),
              eq(itemCategories.name, categoryName)
            )).limit(1);

            if (existingCat.length > 0) {
              catId = existingCat[0].id;
            } else {
              catId = randomUUID();
              await tx.insert(itemCategories).values({
                id: catId,
                organizationId: this.organizationId,
                name: categoryName,
                code: categoryName.substring(0, 5).toUpperCase(),
                categoryType: "MENU"
              });
            }

            // Find or Create Item
            let actualItemId = null;
            const itemName = i.title || "TMBill Item";
            const existingItem = await tx.select().from(items).where(and(
              eq(items.organizationId, this.organizationId),
              eq(items.nameEn, itemName)
            )).limit(1);

            if (existingItem.length > 0) {
              actualItemId = existingItem[0].id;
              // Optionally update category if it's currently unassigned? 
              // We'll leave it as is to respect manual master updates.
            } else {
              actualItemId = randomUUID();
              await tx.insert(items).values({
                id: actualItemId,
                organizationId: this.organizationId,
                locationId: order.locationId || this.locationId || 'd7f7131b-58e4-4e28-b83f-95a9b2e111a3', // Fallback location
                categoryId: catId,
                nameEn: itemName,
                nameTa: itemName,
                nameHi: itemName,
                currentPrice: String(i.price || 0),
                maxPrice: String(i.price || 0),
                unit: "NOS",
                baseMinStock: "0"
              } as any); // using any for missing strictly typed fields
            }

            invoiceLinesToInsert.push({
              id: randomUUID(),
              invoiceId: invoiceId,
              itemId: actualItemId,
              description: itemName,
              itemDescription: itemName,
              uom: "NOS",
              quantity: String(i.quantity || 1),
              unitPrice: String(i.price || 0),
              unitRate: String(i.price || 0),
              discountPercent: "0",
              discountAmount: "0",
              taxableAmount: String(Number(i.quantity || 1) * Number(i.price || 0)),
              gstRate: "0",
              totalAmount: String(i.totalWithTax || 0),
              lineTotal: String(i.totalWithTax || 0)
            });
          }

          if (invoiceLinesToInsert.length > 0) {
            await tx.insert(salesInvoiceLines).values(invoiceLinesToInsert);
          }
        }

        // Mark as synced
        await tx.update(tmbillOrders)
          .set({ isSyncedToFinance: true })
          .where(eq(tmbillOrders.id, order.id));

        // Closed-Loop Marketing Campaign Attribution Hook
        try {
          await evaluateSalesConversionForCustomer(
            customerId,
            invoiceId,
            Number(order.orderTotal || 0),
            order.orderDateTime || new Date(),
            customerPhone
          );
        } catch (attrErr) {
          console.error("[Marketing Attribution Hook Error]:", attrErr);
        }

        insertedCount++;
      }

      return insertedCount;
    });
  }
}
