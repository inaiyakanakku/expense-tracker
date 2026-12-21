## ADDED Requirements

### Requirement: Vehicle fuel efficiency tracking (`km/L` and cost/km)
The system SHALL persist optional integer fuel volume (`fuel_liters_ml`) on fuel expenses and display calculated average `km/L`, best `km/L`, and cost per km on vehicle asset detail screens when consecutive odometer + liter readings exist.

#### Scenario: Viewing fuel efficiency on a vehicle asset
- **WHEN** a vehicle asset has at least two fuel expenses with `odometer_km` and positive `fuel_liters_ml`
- **THEN** the Asset Detail screen displays the `Fuel Efficiency` card using reactive theme colors (`useAppTheme().colors`)

### Requirement: Warranty and invoice smart fill on asset forms
The system SHALL allow users on `asset/new.tsx` and `asset/edit.tsx` to paste invoice or warranty text and auto-fill matched `purchasePrice`, `purchaseDate`, and `warrantyExpiresOn` fields using `parseExpenseOrWarrantyText()`.

#### Scenario: Pasting warranty invoice text when adding an asset
- **WHEN** the user pastes `"Daikin Split AC Invoice Total: ₹42,000. Warranty valid until 15 Dec 2028."` and taps `Parse & Auto-Fill`
- **THEN** `purchasePrice` is filled with `42000` and `warrantyExpiresOn` is filled with `2028-12-15`
