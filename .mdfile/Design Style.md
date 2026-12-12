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


////////////////////////////////

Act as a Senior UI/UX Designer and React Frontend Developer.

Redesign the existing login page of my Pharmacy ERP system (Al-Shifa Pharmacy).

### 1. Visual Design
Create a premium, modern healthcare login experience.

Use a split-screen layout:

LEFT SIDE:
- Add a beautiful, intelligent pharmacy-related hero image.
- Show a modern pharmacy interior, medicine shelves, medical products and subtle healthcare technology elements.
- Use professional blue and green tones.
- The image should look realistic, elegant and welcoming.
- Add a subtle gradient overlay.
- Display:
  "Al-Shifa Pharmacy"
  "Your Health, Our Priority"

RIGHT SIDE:
Create a clean login card containing:
- Pharmacy logo.
- Al-Shifa Pharmacy title.
- Welcome Back heading.
- Username input with user icon.
- Password input with lock icon.
- Show/Hide password functionality.
- Remember Me checkbox.
- Forgot Password link (only if supported by existing authentication).
- Professional Login button.
- Loading indicator during authentication.
- Clear validation and error messages.

### 2. UI Requirements
- React reusable components.
- Responsive design.
- Arabic RTL and English LTR support.
- Light blue and green healthcare color palette.
- Smooth animations and transitions.
- Rounded input fields and modern buttons.
- Professional typography.
- Full desktop and mobile support.

### 3. Security Requirements
- Preserve existing authentication functionality.
- Do not hardcode usernames or passwords.
- Do not store passwords in localStorage.
- Never bypass JWT authentication.
- Preserve existing authorization and session handling.
- Ensure password visibility does not expose credentials in logs.

### 4. Implementation
First inspect the existing React login page and authentication architecture.

Create or update:
- LoginPage.jsx
- LoginPage.css
- LoginForm.jsx

Use an AI-generated pharmacy image if image generation is available; otherwise use an appropriate existing local asset.

Optimize image size and loading performance.

Do not modify backend APIs, JWT logic, database structures, or existing authentication rules.

Implement the design without breaking existing functionality.

ملاحظة مهمة: اطلب من Claude Code إنشاء الصورة كملف محلي داخل المشروع، وليس تحميل صورة من الإنترنت في كل مرة تفتح فيها شاشة الدخول. هذا أفضل للأداء ويضمن ظهور الصورة دائماً.

///////////////

Act as a Senior React UI/UX Developer.

Improve the color styling of all tabs inside Item Master → Master Tabs in Al-Shifa Pharmacy ERP.

Requirements:

1. Apply a consistent professional blue healthcare theme.
2. Active tab:
   - Background: #2563EB
   - Text: #FFFFFF
   - Font weight: 600
3. Inactive tabs:
   - Background: #F1F5F9
   - Text: #334155
4. Hover:
   - Background: #DBEAFE
   - Smooth transition.
5. Border: #CBD5E1.
6. Add a subtle active indicator.
7. Support Arabic RTL and English LTR.
8. Maintain responsive layout.
9. Apply consistent styling to every Item Master tab.
10. Preserve existing tab navigation, component state, forms, validation, and business logic.

First inspect the existing tab component and CSS framework.
Use centralized reusable CSS classes or theme tokens.
Do not duplicate CSS or introduce conflicting styles.

IMPORTANT:
Only change the visual appearance of Item Master tabs.
Do not modify database, APIs, or business logic.