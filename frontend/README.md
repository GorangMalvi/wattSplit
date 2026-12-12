# Electricity Bill Splitter — Frontend

A single-page React dashboard for managing electricity bill splits among flatmates.

## Tech Stack

- React 18/19 + Vite
- Tailwind CSS v3
- Axios

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the Vite dev server:
   ```bash
   npm run dev
   ```
   The app will be available at `http://localhost:5173` (or the next free port).

3. Make sure the backend is running at `http://localhost:8000` with CORS enabled.

4. To create a production build:
   ```bash
   npm run build
   ```

## Environment Variables

You can override the backend URL by creating a `.env` file in this directory:

```env
VITE_API_URL=http://localhost:8000/api
```

If not set, the frontend defaults to `http://localhost:8000/api`.

## Project Structure

```
frontend/
├── public/
├── src/
│   ├── api.js                # Axios instance and API helper functions
│   ├── App.jsx               # Main dashboard page
│   ├── components/
│   │   ├── BalanceCard.jsx
│   │   ├── BillSplitTable.jsx
│   │   ├── ErrorAlert.jsx
│   │   ├── LoadingSpinner.jsx
│   │   ├── MonthSelector.jsx
│   │   ├── ReadingsTable.jsx
│   │   ├── RechargesTable.jsx
│   │   └── SummaryCard.jsx
│   ├── index.css             # Tailwind directives and base styles
│   └── main.jsx
├── index.html
├── package.json
├── postcss.config.js
├── tailwind.config.js
└── vite.config.js
```

## Shared UI

- `public/theme.css` defines the design tokens for the React app and standalone pages. Use semantic utilities such as `bg-card`, `text-muted-foreground`, and `min-h-control`. Tailwind maps them to those tokens.
- Import atoms from `@/components/ui` and molecules from `@/components/molecules`. Set variants where you use them, and edit an atom when the change should apply across the app.
- `renderPrimitive` applies shared styles and native props. With `asChild`, a single child keeps its HTML element, events, and ref. Its utility classes can override the atom's defaults.
- Molecules such as `FormField` and `Feedback` compose these atoms. `FormField` links its label and descriptions to the control you pass in, while the control keeps its own input props and handlers.

```jsx
import { Button, Card, Input } from '@/components/ui';
import { FormField } from '@/components/molecules';

<Card asChild>
  <section>
    <FormField label="Email">
      <Input type="email" autoComplete="email" />
    </FormField>
    <Button asChild variant="secondary">
      <a href="/privacy.html">Privacy policy</a>
    </Button>
  </section>
</Card>
```

For another React project, reuse the atoms, molecules, and theme mapping together. Change the CSS token values to apply that project's brand.
