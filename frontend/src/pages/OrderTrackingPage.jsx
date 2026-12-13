import React, { useState } from 'react';

export default function OrderTrackingPage() {
  const [orderId, setOrderId] = useState('');
  const [phone, setPhone] = useState('');
  const [statusData, setStatusData] = useState(null);
  const [error, setError] = useState('');

  const handleTrack = (e) => {
    e.preventDefault();
    if (!orderId.trim() || !phone.trim()) {
      setError('Please enter both Order ID and Registered Phone Number.');
      setStatusData(null);
      return;
    }
    setError('');
    setStatusData({
      id: orderId.trim().toUpperCase(),
      currentStep: 2,
      estimatedDelivery: 'Within 24–48 Hours',
      courier: 'Med-Edge Direct Cold-Chain & Express Logistics',
      steps: [
        { title: 'Order Confirmed', desc: 'Your surgical/pharma order has been verified.', done: true },
        { title: 'Quality Check & Packed', desc: 'Batch & expiry verified at Gaya warehouse.', done: true },
        { title: 'Dispatched / In Transit', desc: 'Out for delivery via authorized medical courier.', done: false },
        { title: 'Delivered', desc: 'Handed over at hospital/clinic/pharmacy.', done: false },
      ],
    });
  };

  return (
    <div style={{ maxWidth: '820px', margin: '48px auto', padding: '0 20px', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#0f172a' }}>
      <div style={{ background: '#ffffff', borderRadius: '12px', padding: '32px', boxShadow: '0 4px 20px rgba(15, 23, 42, 0.08)', border: '1px solid #e2e8f0' }}>
        <span style={{ display: 'inline-block', background: 'rgba(0, 191, 179, 0.12)', color: '#008f86', fontWeight: 700, fontSize: '0.8rem', padding: '4px 12px', borderRadius: '20px', marginBottom: '10px' }}>
          LIVE SHIPMENT STATUS
        </span>
        <h1 style={{ fontSize: '1.85rem', fontWeight: 700, margin: '0 0 8px' }}>Track Your Order</h1>
        <p style={{ color: '#475569', margin: '0 0 24px', lineHeight: 1.5 }}>
          Enter your Med-Edge Order ID and registered mobile number to check real-time dispatch and delivery status.
        </p>

        <form onSubmit={handleTrack} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '20px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, marginBottom: '6px' }}>Order ID *</label>
            <input
              type="text"
              placeholder="e.g. ME-2026-1042"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem', boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, marginBottom: '6px' }}>Registered Phone Number *</label>
            <input
              type="tel"
              placeholder="e.g. 9892361177"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem', boxSizing: 'border-box' }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button
              type="submit"
              style={{ width: '100%', padding: '11px 20px', background: '#0f172a', color: '#ffffff', border: 'none', borderRadius: '8px', fontWeight: 600, fontSize: '0.95rem', cursor: 'pointer' }}
            >
              Track Shipment
            </button>
          </div>
        </form>

        {error && (
          <div style={{ padding: '12px 16px', background: '#fef2f2', color: '#b91c1c', borderRadius: '8px', fontSize: '0.9rem', marginBottom: '16px' }}>
            {error}
          </div>
        )}

        {statusData && (
          <div style={{ marginTop: '28px', paddingTop: '24px', borderTop: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '12px', background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '24px' }}>
              <div>
                <div style={{ fontSize: '0.8rem', color: '#64748b' }}>ORDER REFERENCE</div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{statusData.id}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.8rem', color: '#64748b' }}>LOGISTICS PARTNER</div>
                <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{statusData.courier}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.8rem', color: '#64748b' }}>ESTIMATED DELIVERY</div>
                <div style={{ fontWeight: 700, color: '#008f86', fontSize: '0.95rem' }}>{statusData.estimatedDelivery}</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {statusData.steps.map((step, idx) => (
                <div key={idx} style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '50%', flexShrink: 0,
                    background: step.done ? '#00bfb3' : '#e2e8f0',
                    color: step.done ? '#0f172a' : '#64748b',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.82rem'
                  }}>
                    {step.done ? '✓' : idx + 1}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: step.done ? '#0f172a' : '#64748b' }}>{step.title}</div>
                    <div style={{ fontSize: '0.88rem', color: '#475569' }}>{step.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ marginTop: '28px', padding: '16px', background: '#f1f5f9', borderRadius: '8px', fontSize: '0.9rem', color: '#334155' }}>
          Need urgent dispatch support? Call us at <strong>09892361177</strong> or email <strong>info@med-edge.in</strong>.
        </div>
      </div>
    </div>
  );
}
