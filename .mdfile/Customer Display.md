Act as a Senior React Developer and POS System Architect.

Implement the Al-Shifa Pharmacy Customer Display screen based on the approved thank-you design.

### Technical Requirements
- React frontend.
- Full HD resolution: 1920×1080.
- Responsive layout for different customer display sizes.
- Arabic RTL and English LTR support.
- Professional blue and green pharmacy branding.
- Full-screen display without browser navigation.

### Display States

1. WELCOME
   - Show Al-Shifa Pharmacy branding.
   - Display a welcome message in Arabic and English.

2. TRANSACTION
   - Show the current transaction information according to existing POS display requirements.
   - Do not expose sensitive customer information.

3. PAYMENT SUCCESS
   - Trigger only after successful payment and confirmed invoice saving.
   - Show the approved Al-Shifa Pharmacy thank-you screen.
   - Display Arabic and English messages.
   - Show a success animation.

4. RETURN TO WELCOME
   - Automatically return to the welcome screen after 10 seconds.
   - Cancel previous timers when a new transaction starts.

### Integration Requirements
- Inspect the existing POS payment and invoice completion workflow first.
- Reuse existing transaction events and API responses.
- Never trigger the success screen before payment and invoice persistence are confirmed.
- Prevent duplicate success events.
- Handle payment failures and cancelled transactions correctly.
- Keep the customer display synchronized with the cashier POS.
- Use a separate display route or window if appropriate.

### Architecture
Create reusable components:
- CustomerDisplay.jsx
- WelcomeScreen.jsx
- TransactionScreen.jsx
- PaymentSuccessScreen.jsx

Create centralized display configuration:
- Pharmacy name: Al-Shifa Pharmacy
- Arabic name: صيدلية الشفاء
- Success duration: 10 seconds
- Resolution: 1920×1080

### Important
Do not modify existing POS business logic, payment calculations, invoice processing, or database structures.

First inspect the project and identify the correct payment completion event. Then implement and test the integration.