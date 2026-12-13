import React from 'react';

export default function CookiesPolicyPage() {
  return (
    <div style={{ maxWidth: '900px', margin: '48px auto', padding: '0 20px', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#0f172a', lineHeight: 1.7 }}>
      <div style={{ background: '#ffffff', borderRadius: '12px', padding: '36px', boxShadow: '0 4px 20px rgba(15, 23, 42, 0.08)', border: '1px solid #e2e8f0' }}>
        <h1 style={{ fontSize: '1.9rem', fontWeight: 700, margin: '0 0 8px' }}>Cookies Policy</h1>
        <p style={{ color: '#64748b', fontSize: '0.9rem', margin: '0 0 28px' }}>Last Updated: December 2026 | Med-Edge Solutions Private Limited</p>

        <section style={{ marginBottom: '22px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>1. What Are Cookies?</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            Cookies are small text files stored on your browser or device when you visit the Med-Edge Solutions portal. They help the platform remember your login session, selected surgical products in your order matrix, and display preferences.
          </p>
        </section>

        <section style={{ marginBottom: '22px' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>2. Types of Cookies We Use</h2>
          <ul style={{ color: '#334155', paddingLeft: '20px', margin: 0 }}>
            <li style={{ marginBottom: '8px' }}><strong>Essential Session Cookies:</strong> Required for account authentication, KYC verification status, and maintaining items in your order cart.</li>
            <li style={{ marginBottom: '8px' }}><strong>Preference &amp; Filter Storage:</strong> Remembers your category selections, suture comparison filters, and search preferences during browsing.</li>
            <li><strong>Performance &amp; Security Analytics:</strong> Helps us monitor portal load speeds, detect errors, and protect against unauthorized access.</li>
          </ul>
        </section>

        <section>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '8px' }}>3. Managing Your Cookie Preferences</h2>
          <p style={{ color: '#334155', margin: 0 }}>
            You can clear or disable cookies anytime through your browser settings. Please note that disabling essential cookies may prevent login sessions or order cart selections from working properly. For assistance, contact <strong>info@med-edge.in</strong>.
          </p>
        </section>
      </div>
    </div>
  );
}
