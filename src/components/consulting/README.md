# frontend/src/components/consulting

Consulting-side form pieces, extracted from the Consulting pages so those pages stay
focused on their flow. Presentational and self-contained: they call the `api/queries`
mutation hooks directly and hold no business logic (the API is always the gate).

| File | What's inside |
|---|---|
| `ClientForms.tsx` | The **New Client** (name + Stripe opt-in + one required billing contact) and **+ Add Property** (name only) forms, shared by both sides via a `service` prop. Used by the Consulting Data Entry page and the shared `ClientsManager`. Accounting IDs are **not** collected here — the Reviewer completes them, so the record stays a draft. More contacts are added later in `ContactsEditor`. |
| `CompletePropertyRow.tsx` | The Reviewer's editable row for setting a property's missing Sage / Stripe IDs. Used by both Review pages. |
