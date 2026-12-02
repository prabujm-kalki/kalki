"use server";

import { db } from "@/db";
import { salesInvoices } from "@/db/schema";
import { sql } from "drizzle-orm";

export async function fetchSalesDashboardMetrics(organizationId: string, locationId: string, filters: { startDate: string, endDate: string, prevStartDate?: string, prevEndDate?: string, viewType: 'Daily' | 'Weekly' | 'Monthly' | 'This Year' | string }) {
  try {
    // Build common filter fragments
    const locFilterB2B = locationId === "ALL" ? sql`${salesInvoices.organizationId} = ${organizationId}` : sql`${salesInvoices.organizationId} = ${organizationId} AND ${salesInvoices.locationId} = ${locationId}`;
    const dateFilterB2B = sql`${salesInvoices.issueDate} >= ${new Date(filters.startDate).toISOString()} AND ${salesInvoices.issueDate} <= ${new Date(filters.endDate + 'T23:59:59Z').toISOString()}`;

    // Create the unified CTE
    const unifiedSql = sql`
      SELECT 
        id as id,
        invoice_number as identifier,
        issue_date as date,
        grand_total as amount,
        customer_name as customer,
        payment_status as status,
        CASE WHEN tmbill_raw_data IS NOT NULL THEN 'TMBILL_IMPORT' ELSE 'KALKI_B2B' END as source
      FROM b2b_sales_invoices
      WHERE ${locFilterB2B} AND ${dateFilterB2B}
    `;

    const unifiedQuery = sql`WITH unified_sales AS (${unifiedSql})`;

    let dateFormat = "YYYY-MM"; // Monthly / This Year
    if (filters.viewType === 'Daily') dateFormat = "YYYY-MM-DD";
    else if (filters.viewType === 'Weekly') dateFormat = "IYYY-\"W\"IW"; // e.g. 2026-W41

    const hasPrevPeriod = Boolean(filters.prevStartDate && filters.prevEndDate);
    const dateFilterPrev = hasPrevPeriod
      ? sql`${salesInvoices.issueDate} >= ${new Date(filters.prevStartDate!).toISOString()} AND ${salesInvoices.issueDate} <= ${new Date(filters.prevEndDate! + 'T23:59:59Z').toISOString()}`
      : null;

    // Run all independent aggregations and queries in parallel
    const [kpiRes, recentSalesDb, topCustomersDb, trendDb, categoryDb, prevKpiRes] = await Promise.all([
      db.execute(sql`
        SELECT
          COALESCE(SUM(grand_total), 0) as total_sales,
          COUNT(*) as total_invoices,
          COALESCE(SUM(CASE WHEN payment_status != 'PAID' THEN grand_total ELSE 0 END), 0) as receivables,
          COALESCE(SUM(CASE WHEN payment_status != 'PAID' AND due_date < NOW() THEN grand_total ELSE 0 END), 0) as overdue
        FROM b2b_sales_invoices
        WHERE ${locFilterB2B} AND ${dateFilterB2B}
      `),
      db.execute(sql`${unifiedQuery} SELECT * FROM unified_sales ORDER BY date DESC LIMIT 5`),
      db.execute(sql`${unifiedQuery} SELECT customer as name, SUM(amount) as total_sales, COUNT(*) as orders FROM unified_sales GROUP BY customer ORDER BY total_sales DESC LIMIT 5`),
      db.execute(sql`
        ${unifiedQuery} 
        SELECT 
          to_char(date, ${dateFormat}) as label,
          SUM(amount) as sales,
          COUNT(*) as orders
        FROM unified_sales
        GROUP BY 1
        ORDER BY 1
      `),
      db.execute(sql`${unifiedQuery} SELECT source, SUM(amount) as val FROM unified_sales GROUP BY source`),
      dateFilterPrev
        ? db.execute(sql`
            SELECT
              COALESCE(SUM(grand_total), 0) as total_sales,
              COUNT(*) as total_invoices,
              COALESCE(SUM(CASE WHEN payment_status != 'PAID' THEN grand_total ELSE 0 END), 0) as receivables,
              COALESCE(SUM(CASE WHEN payment_status != 'PAID' AND issue_date < NOW() THEN grand_total ELSE 0 END), 0) as overdue
            FROM b2b_sales_invoices
            WHERE ${locFilterB2B} AND ${dateFilterPrev}
          `)
        : Promise.resolve(null),
    ]);

    const kpiRow = kpiRes.rows[0] as any;
    const totalSales = Number(kpiRow?.total_sales || 0);
    const totalInvoices = Number(kpiRow?.total_invoices || 0);
    const receivables = Number(kpiRow?.receivables || 0);
    const overdue = Number(kpiRow?.overdue || 0);
    const avgOrderValue = totalInvoices > 0 ? totalSales / totalInvoices : 0;

    const recentSales = (recentSalesDb.rows as any[]).map(inv => ({
      id: inv.identifier,
      date: new Date(inv.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      customer: inv.customer,
      type: inv.source === 'KALKI_B2B' ? "B2B Invoice" : "POS Import",
      amount: Number(inv.amount).toLocaleString('en-IN'),
      status: inv.status === 'PAID' ? "Paid" : (inv.status === 'PARTIAL' ? "Partially Paid" : "Unpaid")
    }));

    const topCustomers = (topCustomersDb.rows as any[]).map(c => {
      const names = (c.name || 'W').split(' ');
      const initials = names.length > 1 ? `${names[0][0]}${names[1][0]}` : c.name.substring(0, 2);
      return {
        initials: initials.toUpperCase(),
        name: c.name || 'Walk-in',
        amount: Number(c.total_sales).toLocaleString('en-IN'),
        orders: Number(c.orders),
        bg: "#e8f0fe",
        color: "#1a73e8"
      };
    });

    let trendData: any[] = [];
    if (filters.viewType === 'Daily') {
      const map = new Map((trendDb.rows as any[]).map(t => [String(t.label), t]));
      let curr = new Date(filters.startDate);
      const end = new Date(filters.endDate);
      while (curr <= end) {
        const dStr = curr.toISOString().split('T')[0];
        const row = map.get(dStr);
        trendData.push({
          name: dStr,
          sales: row ? Number(row.sales) : 0,
          orders: row ? Number(row.orders) : 0
        });
        curr.setDate(curr.getDate() + 1);
      }
    } else {
      trendData = (trendDb.rows as any[]).map(t => ({
        name: String(t.label),
        sales: Number(t.sales),
        orders: Number(t.orders)
      }));
    }

    const categoryData = (categoryDb.rows as any[]).map(c => {
      const isPos = c.source === 'TMBILL_IMPORT';
      return {
        name: isPos ? 'POS Sales' : 'B2B Sales',
        value: Number(c.val),
        color: isPos ? '#3b82f6' : '#22c55e'
      };
    });

    // Previous Period Comparison
    let deltas = { totalSales: 0, totalInvoices: 0, receivables: 0, overdue: 0, avgOrderValue: 0 };
    if (prevKpiRes) {
      const prevRow = prevKpiRes.rows[0] as any;
      const prevTotalSales = Number(prevRow?.total_sales || 0);
      const prevTotalInvoices = Number(prevRow?.total_invoices || 0);
      const prevReceivables = Number(prevRow?.receivables || 0);
      const prevOverdue = Number(prevRow?.overdue || 0);
      const prevAvgOrderValue = prevTotalInvoices > 0 ? prevTotalSales / prevTotalInvoices : 0;

      const calcDelta = (curr: number, prev: number) => {
        if (prev === 0) return curr > 0 ? 100 : 0;
        return ((curr - prev) / prev) * 100;
      };

      deltas = {
        totalSales: calcDelta(totalSales, prevTotalSales),
        totalInvoices: calcDelta(totalInvoices, prevTotalInvoices),
        receivables: calcDelta(receivables, prevReceivables),
        overdue: calcDelta(overdue, prevOverdue),
        avgOrderValue: calcDelta(avgOrderValue, prevAvgOrderValue),
      };
    }

    const responseData = {
      totalSales,
      totalInvoices,
      receivables,
      overdue,
      avgOrderValue,
      recentSales,
      topCustomers,
      trendData,
      categoryData,
      deltas,
    };
    
    return {
      success: true,
      data: responseData
    };
  } catch (error: any) {
    console.error("Dashboard fetch error:", error);
    return { success: false, error: error.message };
  }
}
