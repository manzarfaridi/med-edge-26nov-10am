# Going live: backend/.env keys

This preview runs two test fallbacks. **Remove both lines before you publish:**
```
OTP_DEV_MODE=1          # shows the login OTP on screen (no SMS sent)
RAZORPAY_SIMULATION=1   # Simulated Test Checkout (no real payment)
```
If you add real keys, the matching fallback switches itself off. Even so, delete both lines on the live site.

## Mobile SMS OTP
| Provider | Keys |
|---|---|
| Fast2SMS | `SMS_PROVIDER=fast2sms`, `SMS_API_KEY=<API key>`; for the DLT route also `SMS_SENDER_ID=<6-letter header>`, `SMS_DLT_TEMPLATE_ID=<Fast2SMS message id>` |
| MSG91 | `SMS_PROVIDER=msg91`, `SMS_API_KEY=<authkey>`, `SMS_DLT_TEMPLATE_ID=<MSG91 OTP template id>` |
| Twilio | `SMS_PROVIDER=twilio`, `SMS_API_KEY=<ACCOUNT_SID>:<AUTH_TOKEN>`, `SMS_SENDER_ID=<Twilio number, e.g. +1...>` |

Indian SMS needs a DLT-registered sender and template. Example: "{#var#} is your Med-Edge login OTP. It is valid for 5 minutes."

## Google sign-in
`GOOGLE_CLIENT_ID=<...apps.googleusercontent.com>`. In Google Cloud Console, add your live domain as an Authorised JavaScript origin.

## Razorpay (UPI, cards, netbanking, wallets)
`RAZORPAY_KEY_ID=rzp_live_xxx`, `RAZORPAY_KEY_SECRET=xxx` (use `rzp_test_` keys for Test Mode).
Turn the payment methods on in Razorpay Dashboard > Account & Settings > Payment methods. International cards and Amex must be activated by Razorpay.

## Optional: automatic WhatsApp KYC alerts (Meta WhatsApp Cloud API)
`WHATSAPP_CLOUD_TOKEN=<permanent token>`, `WHATSAPP_PHONE_NUMBER_ID=<id>`. The one-click wa.me buttons work without these.

## Also set
`CORS_ORIGINS=https://your-domain`
