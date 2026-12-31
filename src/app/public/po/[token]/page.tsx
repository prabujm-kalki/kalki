"use client";

import { useEffect, useState, use } from 'react';
import { notFound } from 'next/navigation';

export default function PublicPurchaseOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const resolvedParams = use(params);
  const token = resolvedParams.token;
  const [po, setPo] = useState<any>(null);
  const [lines, setLines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [ackNote, setAckNote] = useState('');
  const [ackSubmitting, setAckSubmitting] = useState(false);
  const [ackFeedback, setAckFeedback] = useState<string | null>(null);

  const handleAcknowledge = async (action: 'confirm' | 'changes_requested') => {
    setAckSubmitting(true);
    setAckFeedback(null);
    try {
      const res = await fetch('/api/public/po', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, note: ackNote }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAckFeedback(data.error || 'Could not save acknowledgment.');
      } else {
        setPo((prev: any) =>
          prev
            ? {
                ...prev,
                vendorAckStatus: data.vendorAckStatus,
                vendorAckAt: data.vendorAckAt,
                vendorAckNote: data.vendorAckNote,
                vendorAckSource: data.vendorAckSource,
              }
            : prev
        );
        setAckNote('');
      }
    } catch {
      setAckFeedback('Network error. Please try again.');
    } finally {
      setAckSubmitting(false);
    }
  };

  useEffect(() => {
    fetch(`/api/public/po?token=${token}`)
      .then(res => {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then(data => {
        setPo(data.po);
        setLines(data.lines);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }, [token]);

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center' }}>Loading Purchase Order...</div>;
  if (error || !po) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>Purchase Order not found or link has expired.</div>;

  return (
    <div style={{ padding: '2rem', maxWidth: '800px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #ccc', paddingBottom: '1rem', marginBottom: '2rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '24px' }}>{po.orgName}</h1>
          <p style={{ margin: '4px 0', color: '#666' }}>Purchase Order</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <h2 style={{ margin: 0, fontSize: '18px' }}>PO #: {po.poNumber || (po.id.split('-')[0].toUpperCase() + '-' + po.id.substring(1, 5))}</h2>
          <p style={{ margin: '4px 0', color: '#666' }}>Date: {new Date(po.createdAt).toLocaleDateString()}</p>
        </div>
      </div>

      <div style={{ marginBottom: '2rem' }}>
        <h3 style={{ margin: '0 0 8px 0', fontSize: '16px' }}>Vendor Details:</h3>
        <p style={{ margin: 0, fontSize: '18px', fontWeight: 'bold' }}>{po.vendorName}</p>
      </div>

      {!['cancelled', 'rejected'].includes((po.status || '').toLowerCase()) && (
        <div
          className="no-print"
          style={{
            marginBottom: '2rem',
            padding: '1rem 1.25rem',
            borderRadius: '8px',
            border: po.vendorAckStatus === 'CONFIRMED' ? '1px solid #86efac' : po.vendorAckStatus === 'CHANGES_REQUESTED' ? '1px solid #fcd34d' : '1px solid #cbd5e1',
            backgroundColor: po.vendorAckStatus === 'CONFIRMED' ? '#f0fdf4' : po.vendorAckStatus === 'CHANGES_REQUESTED' ? '#fffbeb' : '#f8fafc',
          }}
        >
          {po.vendorAckStatus === 'CONFIRMED' ? (
            <div>
              <div style={{ fontWeight: 'bold', color: '#166534', fontSize: '15px' }}>
                Order Confirmed
              </div>
              <div style={{ fontSize: '13px', color: '#15803d', marginTop: '4px' }}>
                Confirmed {po.vendorAckAt ? `on ${new Date(po.vendorAckAt).toLocaleString()}` : ''}
                {po.vendorAckNote ? ` — "${po.vendorAckNote}"` : ''}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontWeight: 'bold', color: '#0f172a', fontSize: '15px', marginBottom: '6px' }}>
                {po.vendorAckStatus === 'CHANGES_REQUESTED' ? 'Changes Requested (Update or Confirm Below)' : 'Vendor Order Acknowledgment'}
              </div>
              <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#475569' }}>
                Please confirm receipt of this Purchase Order so the buyer knows it is scheduled for supply.
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  value={ackNote}
                  onChange={(e) => setAckNote(e.target.value)}
                  placeholder="Optional note / delivery time (e.g. Tomorrow 7 AM)"
                  style={{
                    flex: '1 1 240px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                  }}
                />
                <button
                  type="button"
                  disabled={ackSubmitting}
                  onClick={() => handleAcknowledge('confirm')}
                  style={{
                    padding: '9px 18px',
                    backgroundColor: '#16a34a',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: ackSubmitting ? 'not-allowed' : 'pointer',
                    fontWeight: 'bold',
                    fontSize: '14px',
                  }}
                >
                  {ackSubmitting ? 'Saving...' : 'Confirm Order'}
                </button>
                <button
                  type="button"
                  disabled={ackSubmitting}
                  onClick={() => handleAcknowledge('changes_requested')}
                  style={{
                    padding: '9px 14px',
                    backgroundColor: '#ffffff',
                    color: '#b45309',
                    border: '1px solid #f59e0b',
                    borderRadius: '6px',
                    cursor: ackSubmitting ? 'not-allowed' : 'pointer',
                    fontWeight: '600',
                    fontSize: '13px',
                  }}
                >
                  Need Changes
                </button>
              </div>
              {ackFeedback && (
                <div style={{ marginTop: '8px', fontSize: '13px', color: '#dc2626' }}>{ackFeedback}</div>
              )}
            </div>
          )}
        </div>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '2rem' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #ccc' }}>
            <th style={{ textAlign: 'left', padding: '8px' }}>Item</th>
            <th style={{ textAlign: 'right', padding: '8px' }}>Quantity</th>
            {['audited', 'completed', 'paid'].includes(po.status) && (
              <>
                <th style={{ textAlign: 'right', padding: '8px' }}>Unit Rate</th>
                <th style={{ textAlign: 'right', padding: '8px' }}>Line Total</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, idx) => {
            const displayQty = (po.status === 'received' || po.status === 'completed' || po.status === 'audited' || po.status === 'paid') && line.receivedQuantity !== null 
              ? line.receivedQuantity 
              : line.orderedQuantity;
            const lineTotal = Number(displayQty || 0) * Number(line.unitRate || 0);
            return (
              <tr key={idx} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '8px' }}>{line.itemName}</td>
                <td style={{ textAlign: 'right', padding: '8px' }}>{displayQty} {line.unitOfMeasure}</td>
                {['audited', 'completed', 'paid'].includes(po.status) && (
                  <>
                    <td style={{ textAlign: 'right', padding: '8px' }}>₹{Number(line.unitRate || 0).toFixed(2)}</td>
                    <td style={{ textAlign: 'right', padding: '8px' }}>₹{lineTotal.toFixed(2)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
        {['audited', 'completed', 'paid'].includes(po.status) && (
          <tfoot>
            <tr>
              <td colSpan={3} style={{ textAlign: 'right', padding: '16px 8px', fontWeight: 'bold' }}>Total Billed Amount:</td>
              <td style={{ textAlign: 'right', padding: '16px 8px', fontWeight: 'bold' }}>
                ₹{Number(po.cashierBillAmount || po.totalAmount || 0).toFixed(2)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>

      <div style={{ marginBottom: '2rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        {/* Legacy Note Attachment */}
        {['audited', 'completed', 'paid'].includes(po.status) && po.notes && po.notes.includes('Bill: /uploads') && (
          <div>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '16px' }}>Legacy Bill Attachment:</h3>
            <a 
              href={po.notes.match(/Bill: (\/uploads\/[^\s]+)/)?.[1] || '#'} 
              target="_blank" 
              style={{ color: '#2563eb', textDecoration: 'underline' }}
            >
              View Uploaded Bill
            </a>
          </div>
        )}

        {/* Cashier Attachments */}
        {['audited', 'completed', 'paid'].includes(po.status) && po.cashierAttachments && po.cashierAttachments.length > 0 && (
          <div>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '16px' }}>Cashier Bill Attachment:</h3>
            {po.cashierAttachments.map((url: string, i: number) => (
              <a 
                key={i}
                href={url} 
                target="_blank" 
                style={{ color: '#2563eb', textDecoration: 'underline', display: 'block' }}
              >
                View Cashier Bill {i + 1}
              </a>
            ))}
          </div>
        )}

        {/* Process Owner Attachments */}
        {['received', 'audited', 'completed', 'paid'].includes(po.status) && po.processOwnerAttachments && po.processOwnerAttachments.length > 0 && (
          <div>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '16px' }}>Proof of Delivery:</h3>
            {po.processOwnerAttachments.map((url: string, i: number) => (
              <a 
                key={i}
                href={url} 
                target="_blank" 
                style={{ color: '#2563eb', textDecoration: 'underline', display: 'block' }}
              >
                View Delivery Proof {i + 1}
              </a>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'center' }} className="no-print">
        <button 
          onClick={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          style={{ padding: '10px 24px', backgroundColor: '#2563eb', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '16px' }}
        >
          Download PDF / Print
        </button>
      </div>
      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
        }
      `}} />
    </div>
  );
}
