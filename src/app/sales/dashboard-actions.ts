"use server";

import { db } from "@/db";
import { salesInvoices } from "@/db/schema";
import { sql } from "drizzle-orm";

export async function fetchSalesDashboardMetrics(organizationId: string, locationId: string, filters: { startDate: string, endDate: string, prevStartDate?: string, prevEndDate?: string, viewType: 'Daily' | 'Weekly' | 'Monthly' | 'This Year' | string }) {
  try {
    const locFilterB2B = locationId === "ALL"
      ? sql`${salesInvoices.organizationId} = ${organizationId}`
      : sql`${salesInvoices.organizationId} = ${organizationId} AND ${salesInvoices.locationId} = ${locationId}`;

    const startIso = new Date(filters.startDate).toISOString();
    const endIso = new Date(filters.endDate + 'T23:59:59Z').toISOString();
    const dateFilterB2B = sql`${salesInvoices.issueDate} >= ${startIso} AND ${salesInvoices.issueDate} <= ${endIso}`;

    let dateFormat = "YYYY-MM"; // Monthly / This Year
    if (filters.viewType === 'Daily') dateFormat = "YYYY-MM-DD";
    else if (filters.viewType === 'Weekly') dateFormat = "IYYY-\"W\"IW";

    const hasPrevPeriod = Boolean(filters.prevStartDate && filters.prevEndDate);
    const prevStartIso = hasPrevPeriod ? new Date(filters.prevStartDate!).toISOString() : startIso;
    const prevEndIso = hasPrevPeriod ? new Date(filters.prevEndDate! + 'T23:59:59Z').toISOString() : endIso;

    // Single-roundtrip PostgreSQL query: scans index once for current period + once for prev period,
    // and aggregates KPIs, channel split, recent sales, top customers, and trend in one DB call.
    const singleResult = await db.execute(sql`
      WITH curr_rows AS (
        SELECT
          invoice_number AS identifier,
          issue_date AS date,
          due_date,
          grand_total AS amount,
          customer_name AS customer,
          payment_status AS status,
          CASE WHEN tmbill_raw_data IS NOT NULL THEN 'TMBILL_IMPORT' ELSE 'KALKI_B2B' END AS source
        FROM b2b_sales_invoices
        WHERE ${locFilterB2B} AND ${dateFilterB2B}
      ),
      curr_kpi AS (
        SELECT
          COALESCE(SUM(amount), 0) AS total_sales,
          COUNT(*) AS total_invoices,
          COALESCE(SUM(CASE WHEN status != 'PAID' THEN amount ELSE 0 END), 0) AS receivables,
          COALESCE(SUM(CASE WHEN status != 'PAID' AND due_date < NOW() THEN amount ELSE 0 END), 0) AS overdue,
          COALESCE(SUM(CASE WHEN source = 'TMBILL_IMPORT' THEN amount ELSE 0 END), 0) AS pos_sales,
          COALESCE(SUM(CASE WHEN source != 'TMBILL_IMPORT' THEN amount ELSE 0 END), 0) AS b2b_sales
        FROM curr_rows
      ),
      prev_kpi AS (
        SELECT
          COALESCE(SUM(grand_total), 0) AS total_sales,
          COUNT(*) AS total_invoices,
          COALESCE(SUM(CASE WHEN payment_status != 'PAID' THEN grand_total ELSE 0 END), 0) AS receivables,
          COALESCE(SUM(CASE WHEN payment_status != 'PAID' AND due_date < NOW() THEN grand_total ELSE 0 END), 0) AS overdue
        FROM b2b_sales_invoices
        WHERE ${hasPrevPeriod ? sql`TRUE` : sql`FALSE`}
          AND ${locFilterB2B}
          AND ${salesInvoices.issueDate} >= ${prevStartIso}
          AND ${salesInvoices.issueDate} <= ${prevEndIso}
      ),
      recent_sales AS (
        SELECT identifier, date, customer, status, source, amount
        FROM curr_rows
        ORDER BY date DESC
        LIMIT 5
      ),
      top_customers AS (
        SELECT customer AS name, SUM(amount) AS total_sales, COUNT(*) AS orders
        FROM curr_rows
        GROUP BY customer
        ORDER BY total_sales DESC
        LIMIT 5
      ),
      trend AS (
        SELECT
          to_char(date, ${dateFormat}) AS label,
          SUM(amount) AS sales,
          COUNT(*) AS orders
        FROM curr_rows
        GROUP BY 1
        ORDER BY 1
      )
      SELECT json_build_object(
        'currKpi', (SELECT row_to_json(curr_kpi) FROM curr_kpi),
        'prevKpi', (SELECT row_to_json(prev_kpi) FROM prev_kpi),
        'recentSales', COALESCE((SELECT json_agg(row_to_json(recent_sales)) FROM recent_sales), '[]'::json),
        'topCustomers', COALESCE((SELECT json_agg(row_to_json(top_customers)) FROM top_customers), '[]'::json),
        'trend', COALESCE((SELECT json_agg(row_to_json(trend)) FROM trend), '[]'::json)
      ) AS payload
    `);

    const payload = (singleResult.rows[0] as any)?.payload || {};
    const kpiRow = payload.currKpi || {};
    const totalSales = Number(kpiRow.total_sales || 0);
    const totalInvoices = Number(kpiRow.total_invoices || 0);
    const receivables = Number(kpiRow.receivables || 0);
    const overdue = Number(kpiRow.overdue || 0);
    const avgOrderValue = totalInvoices > 0 ? totalSales / totalInvoices : 0;

    const recentSales = ((payload.recentSales as any[]) || []).map(inv => ({
      id: inv.identifier,
      date: new Date(inv.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      customer: inv.customer,
      type: inv.source === 'KALKI_B2B' ? "B2B Invoice" : "POS Import",
      amount: Number(inv.amount).toLocaleString('en-IN'),
      status: inv.status === 'PAID' ? "Paid" : (inv.status === 'PARTIAL' ? "Partially Paid" : "Unpaid")
    }));

    const topCustomers = ((payload.topCustomers as any[]) || []).map(c => {
      const names = (c.name || 'W').split(' ');
      const initials = names.length > 1 ? `${names[0][0]}${names[1][0]}` : (c.name || 'W').substring(0, 2);
      return {
        initials: initials.toUpperCase(),
        name: c.name || 'Walk-in',
        amount: Number(c.total_sales).toLocaleString('en-IN'),
        orders: Number(c.orders),
        bg: "#e8f0fe",
        color: "#1a73e8"
      };
    });

    const trendRows = (payload.trend as any[]) || [];
    let trendData: any[] = [];
    if (filters.viewType === 'Daily') {
      const map = new Map(trendRows.map(t => [String(t.label), t]));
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
      trendData = trendRows.map(t => ({
        name: String(t.label),
        sales: Number(t.sales),
        orders: Number(t.orders)
      }));
    }

    const posSales = Number(kpiRow.pos_sales || 0);
    const b2bSales = Number(kpiRow.b2b_sales || 0);
    const categoryData: { name: string; value: number; color: string }[] = [];
    if (posSales > 0) categoryData.push({ name: 'POS Sales', value: posSales, color: '#3b82f6' });
    if (b2bSales > 0) categoryData.push({ name: 'B2B Sales', value: b2bSales, color: '#22c55e' });

    // Previous Period Comparison
    let deltas = { totalSales: 0, totalInvoices: 0, receivables: 0, overdue: 0, avgOrderValue: 0 };
    if (hasPrevPeriod && payload.prevKpi) {
      const prevRow = payload.prevKpi;
      const prevTotalSales = Number(prevRow.total_sales || 0);
      const prevTotalInvoices = Number(prevRow.total_invoices || 0);
      const prevReceivables = Number(prevRow.receivables || 0);
      const prevOverdue = Number(prevRow.overdue || 0);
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
