Act as a Senior React UI/UX Engineer and Frontend Architect.

Implement a centralized Professional Enterprise ERP Design System for my existing React Pharmacy/POS application.

### Design Direction
Use a modern enterprise blue theme with optional dark mode.

### Requirements

1. Create centralized design tokens using CSS variables.
2. Standardize all button types:
   - Primary / Save
   - Success / Add
   - Warning / Edit
   - Danger / Delete
   - Secondary / Cancel
   - Info / Print and Export
3. Standardize:
   - Page backgrounds
   - Headers and sidebars
   - Cards and panels
   - Forms and input fields
   - Tables and grids
   - Modals and dialogs
   - Dropdowns and menus
   - Alerts and notifications
4. Implement consistent hover, focus, active, disabled and loading states.
5. Support responsive layouts.
6. Implement light and dark themes.
7. Ensure accessible color contrast.
8. Use reusable React components and shared CSS classes.
9. Preserve all existing business logic, API integrations, validation, and functionality.
10. Do not modify backend APIs or database structures.

### Architecture
- src/styles/theme.css
- src/styles/buttons.css
- src/styles/forms.css
- src/styles/layout.css
- src/components/common/

### Important
First inspect the existing React project, its CSS framework, component library and page structure.

Do not replace existing components blindly.

Create a migration plan, implement the design system incrementally, and test all existing pages.

Apply the same visual identity consistently across the entire ERP.

Choose Professional Blue + optional Dark Mode for the entire Pharmacy ERP.

One important question: What CSS/UI framework are you currently using in React?
- Tailwind CSS
- Bootstrap
- Material UI (MUI)
- Ant Design
- Plain CSS