import React from "react";
import { fetchAllOrders } from "@/app/sales/actions";
import { Activity } from "lucide-react";
import SearchFilterBar from "@/components/sales/SearchFilterBar";
import Pagination from "@/components/sales/Pagination";

export default async function OrderStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string; locationId?: string; q?: string; page?: string; startDate?: string; endDate?: string; paymentMode?: string; status?: string }>;
}) {
  const params = await searchParams;
  const { organizationId, locationId, q: searchQuery, page, startDate: queryStartDate, endDate: queryEndDate, paymentMode, status } = params;
  const currentPage = page ? parseInt(page, 10) : 1;

  let startStr = queryStartDate;
  let endStr = queryEndDate;
  
  if (!startStr || !endStr) {
    const defaultEndDate = new Date();
    const defaultStartDate = new Date();
    defaultStartDate.setDate(defaultEndDate.getDate() - 15);
    startStr = startStr || defaultStartDate.toISOString().split('T')[0];
    endStr = endStr || defaultEndDate.toISOString().split('T')[0];
  }

  if (!organizationId || !locationId) {
    return (
      <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
        <h2 style={{ fontSize: "20px", fontWeight: "600", marginBottom: "8px", color: "#0f172a" }}>Missing Context</h2>
        <p>Please select an organization and location to view order status.</p>
      </div>
    );
  }

  const { data: orders, total } = await fetchAllOrders(organizationId, locationId, searchQuery, currentPage, 10, startStr as any, endStr as any, paymentMode, status);
  const totalPages = Math.ceil(total / 10);

  const getStatusBadge = (status: string, paymentStatus: string) => {
    if (status === 'CANCELLED') {
      return <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "#dc2626", fontSize: "12px", fontWeight: "600" }}><Activity size={14} /> CANCELLED</span>;
    }
    if (paymentStatus === 'PAID') {
      return <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "#16a34a", fontSize: "12px", fontWeight: "600" }}><Activity size={14} /> PAID</span>;
    }
    if (paymentStatus === 'PARTIAL') {
      return <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "#d97706", fontSize: "12px", fontWeight: "600" }}><Activity size={14} /> PARTIAL</span>;
    }
    return <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "#ea580c", fontSize: "12px", fontWeight: "600" }}><Activity size={14} /> PENDING</span>;
  };

  return (
    <div style={{ padding: "24px", maxWidth: "1200px", margin: "0 auto", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: "700", color: "#0f172a", margin: "0 0 8px 0" }}>Order Status</h1>
          <p style={{ color: "#64748b", margin: 0, fontSize: "14px" }}>View status and history of all orders.</p>
        </div>
        <SearchFilterBar showDateFilter={true} showStatusFilter={true} showPaymentModeFilter={true} />
      </div>

      <div style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)", overflow: "hidden" }}>
        {orders.length === 0 ? (
          <div style={{ padding: "60px 24px", textAlign: "center" }}>
            <h3 style={{ fontSize: "18px", fontWeight: "600", color: "#334155", margin: "0 0 8px 0" }}>No orders found.</h3>
            <p style={{ color: "#64748b", margin: 0, fontSize: "14px" }}>Orders will appear here once they are created.</p>
          </div>
        ) : (
          <>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "14px" }}>
              <thead style={{ backgroundColor: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                <tr>
                  <th style={{ padding: "16px 24px", color: "#64748b", fontWeight: "600", textTransform: "uppercase", fontSize: "12px", letterSpacing: "0.05em" }}>Date</th>
                  <th style={{ padding: "16px 24px", color: "#64748b", fontWeight: "600", textTransform: "uppercase", fontSize: "12px", letterSpacing: "0.05em" }}>Customer Name</th>
                  <th style={{ padding: "16px 24px", color: "#64748b", fontWeight: "600", textTransform: "uppercase", fontSize: "12px", letterSpacing: "0.05em" }}>Payment Mode</th>
                  <th style={{ padding: "16px 24px", color: "#64748b", fontWeight: "600", textTransform: "uppercase", fontSize: "12px", letterSpacing: "0.05em" }}>Status</th>
                  <th style={{ padding: "16px 24px", color: "#64748b", fontWeight: "600", textTransform: "uppercase", fontSize: "12px", letterSpacing: "0.05em", textAlign: "right" }}>Grand Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} style={{ borderBottom: "1px solid #f1f5f9", transition: "background-color 0.2s" }}>
                    <td style={{ padding: "16px 24px", color: "#334155" }}>
                      {order.invoiceDate ? new Date(order.invoiceDate).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }) : "-"}
                    </td>
                    <td style={{ padding: "16px 24px", fontWeight: "500", color: "#0f172a" }}>
                      {order.customerName || "Walk-in Customer"}
                      <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>{order.customerPhone || "-"}</div>
                      <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "4px" }}>{order.invoiceNumber}</div>
                    </td>
                    <td style={{ padding: "16px 24px" }}>
                      <span style={{ display: "inline-block", backgroundColor: "#f1f5f9", color: "#475569", padding: "4px 8px", borderRadius: "9999px", fontSize: "12px", fontWeight: "500" }}>
                        {order.paymentMode || "CREDIT"}
                      </span>
                    </td>
                    <td style={{ padding: "16px 24px" }}>
                      {getStatusBadge(order.status || '', order.paymentStatus || '')}
                    </td>
                    <td style={{ padding: "16px 24px", textAlign: "right", fontWeight: "600", color: "#0f172a" }}>
                      ₹ {Number(order.grandTotal).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination totalPages={totalPages} currentPage={currentPage} />
          </>
        )}
      </div>
    </div>
  );
}