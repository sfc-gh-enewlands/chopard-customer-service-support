# Account context

Customer and engagement context for the Chopard customer care use case. This folder holds **soft context** (ideas, meeting notes, handovers). It does not define the data. When anything here conflicts with `datashape-context/` (DDL and the profile of the real 2026 `CASE` table), `datashape-context/` wins.

| File | What it is | Authority |
|---|---|---|
| `Chopard - Customer Care Handover.html` | Handover brief, prepared 30 Nov 2026, covering Jul to Oct 2026. Built from Obsidian notes (Chopard log, client overview, Sherpa status) | Ideas and meeting notes; **not authoritative** |
| `HANDOVER-DIGEST.md` | Structured extract of the handover, checked against `datashape-context/` (where they agree, where they conflict, what is new) | Derived; inherits the handover's status |
| `APP-ENRICHMENT-PLAN.md` | How the handover could shape the case-exploration app and the deliverable. Plan only; nothing in `frontend/` or `backend/` has changed | Proposal for discussion |

Source tags used in these files:
- **[Handover]**: the handover HTML (indicative)
- **[Profile]**: `datashape-context/CASE-PROFILE.md` (measured on real 2026 data)
- **[Datashape]**: `datashape-context/README.md` (mix of customer facts, web facts and assumptions)
- **[Inference]**: our own reasoning; validate before relying on it
