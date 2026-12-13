import React from 'react';

export default function DisclaimerPage() {
  return (
    <div style={{ maxWidth: '900px', margin: '48px auto', padding: '0 20px', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#0f172a', lineHeight: 1.7 }}>
      <div style={{ background: '#ffffff', borderRadius: '12px', padding: '36px', boxShadow: '0 4px 20px rgba(15, 23, 42, 0.08)', border: '1px solid #e2e8f0' }}>
        <h1 style={{ fontSize: '1.9rem', fontWeight: 700, margin: '0 0 8px' }}>Medical &amp; Commercial Disclaimer</h1>
        <p style={{ color: '#64748b', fontSize: '0.9rem', margin: '0 0 28px' }}>Last Updated: December 2026 | Med-Edge Solutions Private Limited</p>

        <section style={{ marginBottom: '22px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>1. B2B Medical &amp; Surgical Supply Platform</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            Med-Edge Solutions Private Limited operates strictly as a business-to-business (B2B) pharmaceutical and surgical products distribution portal. All surgical sutures, medical devices, and healthcare supplies listed on this platform are intended exclusively for licensed hospitals, nursing homes, clinics, registered medical practitioners, and authorized pharmacies.
          </p>
        </section>

        <section style={{ marginBottom: '22px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>2. No Clinical or Medical Advice</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            Product specifications, suture matrix comparisons, technical descriptions, and catalog materials provided on this website are for informational and procurement reference only. They do not constitute clinical advice, surgical guidance, or a substitute for independent professional medical judgment.
          </p>
        </section>

        <section style={{ marginBottom: '22px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>3. Manufacturer Trademarks &amp; Product Details</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            All brand names, product codes, and trademarks belong to their respective pharmaceutical and medical device manufacturers. While we strive to maintain accurate MRP, supply pricing, and packaging specifications, manufacturers may update packaging or batch details without prior notice.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>4. Regulatory Compliance</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            Orders are fulfilled subject to valid Drug License / GST / KYC verification as required under applicable Indian pharmaceutical and medical device regulations. For queries, contact <strong>info@med-edge.in</strong>.
          </p>
        </section>
      </div>
    </div>
  );
}
