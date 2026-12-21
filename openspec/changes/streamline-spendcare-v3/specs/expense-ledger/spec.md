## ADDED Requirements

### Requirement: Offline SMS and bill smart fill on Add Expense
The system SHALL provide a collapsible `Smart Fill from SMS / Bill Text` panel on `expense/add.tsx` styled with reactive `useAppTheme().colors` that parses amount, date, payment method, expense type, odometer, and fuel liters completely offline.

#### Scenario: Auto-filling a fuel expense from UPI SMS
- **WHEN** the user pastes a UPI fuel SMS containing amount, date, liters, and odometer reading and taps `Parse & Auto-Fill`
- **THEN** the corresponding form fields are populated without leaving the screen or making network requests
