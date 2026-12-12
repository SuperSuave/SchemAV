# Live Field Commissioning Mode & Printable Wire-Label Suite

Turns **SchemAV** from a pre-build CAD tool into a full-lifecycle engineering and job-site commissioning suite. Field technicians can lock the schematic against accidental edits, click any cable or device to log real-world installation progress and hardware asset data, generate an As-Built Sign-Off Report PDF, and print standards-compliant (**AVIXA F501.01 / ANSI/TIA-606-C**) wrap-around wire labels tailored for PDF sheets, **Panduit PanTher LS8EQ**, **Brady Workstation**, and **Brother P-Touch**.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Updated per your feedback**: Wrap-around wire labels now follow **AVIXA F501.01 (Cable Labeling for Audiovisual Systems)** and **ANSI/TIA-606-C**—printing **only the unique Cable ID** (repeated vertically across the printable white zone for 360° readability around the cable jacket, at both ends of every run) instead of cramming From/To ports, signal descriptions, or QR codes onto a small label. Detailed routing, port names, and test data stay in the Cable Schedule and As-Built Sign-Off Report where standards place them.

- **Confirmed — Full-Kit Field Data Model**: Tracks multi-stage cable commissioning (`Unpulled` → `Pulled` → `Terminated` → `Continuity Tested` → `Signal Verified`, plus `Fault / Re-Term`), actual measured length (with planned-vs-actual variance), continuity test readings, technician/timestamp, and fault notes—plus full device asset records (`Pending` → `Mounted` → `Powered` → `Configured` → `Verified` / `Fault`, Serial Number, MAC Address, Firmware Version, verified IP/hostname, and notes).
- **Confirmed — Wire-Label Targets**: Includes a **Printable PDF Wrap-Around Label Sheet** alongside dedicated export profiles for **Panduit PanTher LS8EQ** (Easy-Mark Plus™ CSV + P1™ cassette presets `S100X150VAC` / `S100X225VAC` + handheld QWERTY quick-entry reference sheet), **Brady Workstation** (B-427 self-laminating CSV), and **Brother P-Touch** (TZe Flexible ID CSV).
- **Revised — Industry-Standard Wrap-Around Label Content (AVIXA F501.01 / ANSI/TIA-606-C)**:
  - Prints **Cable ID only**, matching the schematic and Cable Schedule character-for-character.
  - Defaults to **8 pt** font size (tuned specifically to your **Panduit PanTher LS8EQ** field preference, adjustable `6–12 pt`), driving both the true-to-scale preview/PDF typography and exact character-width overflow checks across `1.00"` cassettes.
  - Supports **1×, 2×, or 3× vertical repeat lines** of the Cable ID inside the printable white window (at `8 pt`, `3×` fits cleanly inside `0.50"` and `0.75"` print zones), mirroring the PanTher LS8EQ's wire-marker repeat mode so the ID stays readable 360° around the jacket without untwisting cables.
  - Optional **TIA-606 Signal Color Bar** toggle (a clean color edge band on PDF sheets, off by default for monochrome thermal printers like the LS8EQ).
- **Confirmed — Locked Commissioning Canvas & Inspector Drawer**: Switching into **Commissioning Mode** locks schematic geometry/wiring against accidental edits, overlays explicit status visuals onto cables and devices, and opens a docked right-hand **Commissioning Inspector Drawer** when clicking any cable or device.
- **Recommended Default — Dual-End Label Printing (`2× per cable`)**: Enabled by default per AVIXA F501.01 / TIA-606-C (both ends of every cable run labeled within 2–6 inches of termination), with a `1× single-end` option when re-printing a damaged marker.
- **Recommended Default — Local Persistence & Project JSON Sync**: All commissioning records live directly inside the project's cable, device, and metadata structures so progress auto-saves locally in the browser and travels seamlessly inside SchemAV's existing Project Exchange `.json` export/import.

---

## 1. Overview & Core Concept

- **What It Does**: Adds two tightly integrated capabilities to SchemAV:
  1. **Live Field Commissioning Mode**: A dedicated workspace mode that locks schematic edits, renders real-time commissioning status overlays directly on the CAD canvas, provides a click-to-inspect right-hand drawer for logging cable tests and device asset details (Serial, MAC, Firmware), tracks punch-list completion across all sheets, and exports a formal **As-Built Commissioning Sign-Off PDF**.
  2. **Printable Wire-Label Studio**: A dedicated label generation and export workspace that converts project cables into clean, standards-compliant wrap-around Cable ID markers—outputting print-ready vector PDF label sheets and hardware-specific CSV/reference packages for the **Panduit PanTher LS8EQ**, **Brady Workstation**, and **Brother P-Touch**.
- **Target Audience / Persona**: Commercial AV Design Engineers (CTS-D), Lead Field Technicians, and Project Managers transitioning from design submittal drawings to on-site cable pull, termination, rack build, testing, and client sign-off.
- **Key Value**: Eliminates red-Sharpie paper markups, manual spreadsheet re-entry into label printers, and lost "as-built" changes (actual cable lengths, MAC addresses, serial numbers, and firmware revisions) by making the live schematic the single source of truth from design through handover.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Entering Commissioning Mode (Schematic Lock)**
   - In the CAD workspace toolbar, the user switches the mode control from **Design** to **Commission**.
   - Drawing tools (Wire, Symbol, Delete, Clear, Auto-Space, drag-repositioning, port rewiring) immediately lock into a safe read-only schematic state, while Pan, Zoom, Sheet Switching, and Signal Path Tracing remain active for navigating large drawings.
   - The left sidebar seamlessly transforms from the Equipment Library into the **Commissioning Progress & Punch-List Navigator**, showing overall project completion (`Verified / Total` cables and devices), segmented status filters (`All`, `Remaining`, `Faults`, `Verified`), and a searchable list of cables and devices that centers/selects the item on click.

2. **Canvas Status Overlays & Click-to-Inspect Drawer**
   - On the canvas, every cable renders a clear visual state paired with an explicit status tag/icon (never hue-only):
     - `Unpulled`: subdued dashed trace with neutral badge
     - `Pulled`: sky-blue trace with pull marker
     - `Terminated`: indigo trace with termination marker
     - `Continuity Tested`: cyan trace with meter/check marker
     - `Signal Verified`: crisp emerald trace with verified checkmark
     - `Fault / Re-Term`: high-contrast crimson trace with explicit `FAULT` warning badge
   - Every device node displays a compact corner verification strip showing its install stage and quick asset indicators (Serial / MAC logged).
   - Clicking any cable or device opens the docked right-hand **Commissioning Inspector Drawer** (380px wide) without obstructing the schematic. Technicians can:
     - Advance status with a single click via a 5-stage progress stepper or flag a **Fault / Re-Term** punch item.
     - Log **Actual Measured Length** (toggleable `m` / `ft`) alongside the planned length, automatically showing exact delta (`+2.4 m / +16%`).
     - Log **Continuity & Signal Test Results** (`Pass`, `Fail`, `Not Tested`), technician initials, date/time stamp, and field/remediation notes.
     - On devices, log **Serial Number**, **MAC Address** (with format helper), **Firmware Version**, verified **IP / Hostname**, and **Installed Location**, plus jump directly to any cable attached to that device.
     - Use **Previous / Next Unverified** buttons at the bottom of the drawer to walk through an entire rack or room rapidly.

3. **Printable Wire-Label Studio (PDF + Panduit PanTher LS8EQ + Brady + P-Touch)**
   - Accessible from both the Commissioning Navigator and the Cable Schedule / toolbar via a **Wire Labels** action button.
   - Left column configures:
     - **Target Printer Profile**: `PDF Wrap-Around Sheet`, `Panduit PanTher LS8EQ`, `Brady Workstation`, or `Brother P-Touch`.
     - **Cassette / Media Preset**:
       - *Panduit PanTher LS8EQ (P1™ Cassettes)*: `S100X150VAC` (`1.00" × 1.50"`, `0.50"` print zone), `S100X225VAC` (`1.00" × 2.25"`, `0.75"` print zone), `S100X125VAC` (`1.00" × 1.25"`, `0.38"` print zone), and `H000X044H1C` (Heat-Shrink).
       - *Brady Workstation*: `B-427 Self-Laminating 1.00" × 1.50"` (`M6-11-427`), `B-427 1.00" × 2.25"` (`M6-32-427`), `M21-750-427`.
       - *Brother P-Touch*: `TZe-FX241 (18mm Flex ID)`, `TZe-FX251 (24mm Flex ID)`.
       - *PDF Label Sheet*: `US Letter (8.5" × 11")` or `A4` self-laminating wrap-around grid (`1.00" × 1.50"` or `1.00" × 2.25"`).
     - **Label Formatting (AVIXA F501.01 / TIA-606-C)**:
       - **Font Size**: Defaults to **`8 pt`** (matching your PanTher LS8EQ sweet spot; adjustable `6–12 pt`) and reflected in the PDF vector output, live preview, LS8EQ Easy-Mark Plus™ setup instructions, and handheld reference header.
       - **Cable ID Repeat Lines**: `1×`, `2×`, or `3×` stacked repeats inside the white print window for 360° wrap legibility (default `3×` at `8 pt`).
       - **Ends per Cable**: `2× Both Ends` (default per standard) or `1× Single End`.
       - **Optional Color Accent Band** (PDF sheets only): off by default, or subtle signal-category edge strip.
       - **Scope & Filtering**: All sheets vs. current sheet, filter by signal category or commissioning status (e.g., print labels only for `Unpulled` cables), plus search and individual cable checkboxes.
   - Right column displays an **Interactive True-to-Scale Label Preview**:
     - Shows the crisp white printable zone with bold monospace **Cable ID** rendered at the selected point size (default `8 pt`, repeated cleanly to the selected line count) paired with the translucent clear overlaminate wrap tail and cut guides.
     - Automatically flags any **Cable ID length overflow** for narrow cassettes (calculated from the active font size and cassette print width at 180 dpi) and flags any **duplicate Cable IDs** across the project (violating AVIXA F501.01 uniqueness).
   - Export actions:
     - **Download Printable PDF Label Sheet** (crisp vector PDF grid at `8 pt` default with cut crop marks and clear overlaminate boundary guides).
     - **Download Printer-Ready CSV** formatted specifically for **Panduit Easy-Mark Plus™ (LS8EQ USB import)**, **Brady Workstation** (`CableID` / repeated lines header-ready), or **Brother P-Touch Editor** (UTF-8 BOM), with a concise inline quick-import guide (including recommended `8 pt` font setting for LS8EQ).
     - **Download LS8EQ Handheld Field Reference PDF** (when Panduit LS8EQ is selected): a compact pocket checklist showing cassette + `8 pt` setup settings and pairing each exact **Cable ID** with its From/To device & port reference for techs keying directly on the LS8EQ's QWERTY keypad.

4. **As-Built Commissioning Sign-Off Report PDF**
   - One-click **Export As-Built Report PDF** button inside Commissioning Mode (and available as an optional appendix checkbox inside the existing PDF Export modal).
   - Generates a structured engineering deliverable containing:
     1. Cover & Executive Progress Summary (total cables/devices verified, open faults, technician & client sign-off lines).
     2. Cable Verification & Measured Length Schedule (Cable ID, From/To, Status, Continuity Result, Planned vs. Actual Length + Variance, Verified By/Date, Notes).
     3. Device Asset Register (Tag, Model, Location, Status, Serial Number, MAC Address, Firmware Version, IP Address).
     4. Open Punch-List & Remediation Log (all `Fault / Re-Term` items grouped by sheet).

### Visual Identity & Theme

- **Aesthetic Direction**: Extends SchemAV's precision desktop CAD dark engineering aesthetic—high-contrast technical clarity built for both dimly lit equipment racks and bright job-site tablets.
- **Color Palette & Mood**: Preserves SchemAV's existing Tailwind v4 / HeroUI semantic tokens (`--background: #090d16`, `--surface: #0f172a`, `--surface-secondary: #141e33`, `--border: #253349`, `--accent: #0284c7`, `--foreground: #f1f5f9`, `--muted: #94a3b8`) and uses semantic status colors strictly for commissioning state—always paired with explicit text labels and icons:
  - Verified: Emerald (`#10b981`) + Check icon + `"Verified"`
  - In-Progress stages (`Pulled` / `Terminated` / `Tested`): Sky (`#38bdf8`) / Indigo (`#818cf8`) / Cyan (`#22d3ee`) + explicit stage label
  - Fault / Punch-List: Crimson (`#ef4444`) + Alert icon + `"Fault"`
  - Unpulled / Pending: Cool Slate (`#64748b`) + `"Unpulled"`
- **Typography & Hierarchy**: Strictly maintains SchemAV's `Plus Jakarta Sans` UI sans-serif paired with `JetBrains Mono` (`tabular-nums`) for all cable IDs, lengths, variances, MAC addresses, serial numbers, IP addresses, and completion counts.
- **Component Styling & Layout**:
  - Preserves SchemAV's clean single-row top bar without adding clutter—placing the **Design / Commission** workspace mode toggle in the CAD toolbar where active tools live, keeping all controls single-line (`whitespace-nowrap shrink-0`).
  - Uses clean unboxed metadata with typographic separators (`·`) instead of cluttered pill-badge clusters; single-elevation flat panels with `1px` hairline borders (`--border`) and no thick left accent stripes.
- **Interactive Feedback & Motion**: Instant stage transitions ($\le 150\text{ms}$), subtle hover highlighting between Punch-List rows and canvas elements, clear empty states (e.g., `"0 open faults — ready for client sign-off"`), and explicit confirmation banner when schematic editing is locked.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: AVIXA F501.01 / TIA-606-C Cable-ID-Only Wrap Labels**
  - *Chosen Approach*: Print only the unique **Cable ID** on wrap-around wire labels (repeated 1×–3× vertically in the white print window for 360° legibility, 2× per cable for both ends), and run a uniqueness check across all sheets to catch duplicate IDs before printing.
  - *Why*: Matches AVIXA F501.01 and ANSI/TIA-606-C industry practice—physical `0.50"`–`0.75"` self-laminating print windows cannot legibly hold verbose port descriptions, signal types, or volatile room/IP details, and cramming text onto 180 dpi thermal tape causes unreadable smears. Full From/To metadata belongs in the Cable Schedule and As-Built Report (and the optional LS8EQ Handheld Reference Sheet).
  - *Alternatives Considered*: Multi-field labels with From/To tags and QR codes—removed because they overcrowd real self-laminating cassettes and deviate from standard AV/telecom cable marking conventions.

- **Decision 2: Embedded Commissioning State Inside Project Entities vs. Separate Sidecar Store**
  - *Chosen Approach*: Attach optional `commissioning?: CableCommissioningRecord` to every cable and `commissioning?: DeviceCommissioningRecord` to every placed device, plus `commissioningSummary` sign-off metadata on the project.
  - *Why*: Keeps every cable/device permanently linked to its field test record, automatically survives cross-sheet updates, works seamlessly with SchemAV's existing JSON Project Exchange import/export, and avoids orphaned IDs when projects are shared or templates are loaded.
  - *Alternatives Considered*: A separate dictionary keyed by IDs—rejected because cross-sheet deletions or template switches easily leave stale records behind.

- **Decision 3: First-Class Panduit PanTher LS8EQ Workflow**
  - *Chosen Approach*: Provide both **Easy-Mark Plus™ USB CSV export** (pre-mapped to Panduit P1™ cassette dimensions `S100X150VAC` / `S100X225VAC` / `S100X125VAC` / `H000X044H1C` with 180 dpi width checks) AND a **Handheld QWERTY Quick-Entry Reference PDF**.
  - *Why*: The PanTher LS8EQ prints from PC via USB using Panduit's Easy-Mark Plus™ software (which imports CSV data files), while technicians on a ladder also key Cable IDs directly on its built-in QWERTY keypad. Supporting both workflows makes SchemAV immediately practical in the field.
  - *Alternatives Considered*: Generic single CSV format—rejected because technicians would have to manually reformat headers, duplicate rows for both cable ends, and guess whether long Cable IDs fit inside a `0.50"` self-laminating print window.

- **Decision 4: Auto-Save Active Project State to Browser Storage**
  - *Chosen Approach*: Persist active sheets and metadata (including all commissioning logs) to `localStorage` automatically alongside the existing JSON export/import.
  - *Why*: A technician commissioning 60 cables across a boardroom cannot risk losing logged serial numbers and test checks if the browser tab reloads.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                               SchemAV App Shell                              │
│  workspaceMode: 'design' | 'commission'   +   Auto-Persisted Project State   │
└──────────────┬──────────────────────────┬──────────────────────────┬─────────┘
               │                          │                          │
               ▼                          ▼                          ▼
┌──────────────────────────┐ ┌─────────────────────────┐ ┌─────────────────────┐
│  Top Header & CAD Toolbar│ │  Workspace Main Canvas  │ │  Deliverable Modals │
│  • Design / Commission   │ │  ┌───────────────────┐  │ │  • Wire-Label Studio│
│    Mode Switch           │ │  │ Left Sidebar      │  │ │    - AVIXA F501.01  │
│  • Wire Labels Trigger   │ │  │ Design: Equipment │  │ │      Cable ID Only  │
│  • As-Built Report CTA   │ │  │ Comm: Punch-List  │  │ │    - PDF Label Grid │
│  • Locked-Edit Indicator │ │  │   & Filter Tree   │  │ │    - Panduit LS8EQ  │
│                          │ │  └─────────┬─────────┘  │ │      (CSV + Ref PDF)│
└──────────────────────────┘ │            │            │ │    - Brady CSV      │
                             │  ┌─────────▼─────────┐  │ │    - P-Touch CSV    │
                             │  │ Interactive Canvas│  │ │  • As-Built SignOff │
                             │  │ • Read-Only Lock  │  │ │    Report Generator │
                             │  │ • Cable Stage     │  │ │  • Existing PDF     │
                             │  │   Overlays & Tags │  │ │    Export (optional │
                             │  │ • Device Asset    │  │ │    As-Built sheets) │
                             │  │   Status Corners  │  │ └─────────────────────┘
                             │  └─────────┬─────────┘  │
                             │            │ Click Item │
                             │  ┌─────────▼─────────┐  │
                             │  │ Right Commissioning│ │
                             │  │ Inspector Drawer  │  │
                             │  │ • 5-Stage Stepper │  │
                             │  │ • Measured Length │  │
                             │  │ • Continuity/Fault│  │
                             │  │ • Serial/MAC/FW   │  │
                             │  │ • Prev/Next Queue │  │
                             │  └───────────────────┘  │
                             └─────────────────────────┘
                                          │
                                          ▼
                   ┌──────────────────────────────────────────┐
                   │   Domain Utilities & Vector Engines      │
                   │ • Commissioning Stats & Variance Math    │
                   │ • AVIXA F501.01 Duplicate ID Audit       │
                   │ • Label Preset Formatter (LS8EQ / Brady  │
                   │   / P-Touch / PDF Self-Laminating Grid)  │
                   │ • As-Built Sign-Off PDF Builder          │
                   └──────────────────────────────────────────┘
```

### Data Model & State

- **Cable Commissioning Record** (stored optionally on each `CableConnection`):
  - `status`: `'unpulled' | 'pulled' | 'terminated' | 'tested' | 'verified' | 'fault'`
  - `measuredLengthMeters?: number` (compared against planned `lengthMeters` to calculate variance)
  - `continuityResult?: 'not-tested' | 'pass' | 'fail'`
  - `signalTestNote?: string` (e.g., `"4K60 EDID locked"`, `"1kHz tone -10dBu clean"`, `"70V tap 15W verified"`)
  - `testedBy?: string` and `updatedAt?: string`
  - `faultNote?: string` (populates the Punch-List when status is `'fault'`)
- **Device Commissioning Record** (stored optionally on each `PlacedDevice`):
  - `status`: `'pending' | 'mounted' | 'powered' | 'configured' | 'verified' | 'fault'`
  - `serialNumber?: string`
  - `macAddress?: string`
  - `firmwareVersion?: string`
  - `verifiedIp?: string`
  - `verifiedBy?: string` and `updatedAt?: string`
  - `notes?: string`
- **Project Commissioning Sign-Off** (stored optionally on `ProjectMetadata`):
  - `leadTechnician?: string`, `clientRepresentative?: string`, `commissioningDate?: string`, `acceptanceStatus?: 'in-progress' | 'conditional' | 'accepted'`, `generalNotes?: string`
- **Wire Label Configuration State**:
  - `printerProfile`: `'pdf-sheet' | 'panduit-ls8eq' | 'brady' | 'brother-ptouch'`
  - `cassettePresetId`: cassette dimensions, print-on height, and 180/300 dpi character-fit calculations
  - `fontSizePt`: `6 | 7 | 8 | 9 | 10 | 12` (defaults to `8` pt per Panduit PanTher LS8EQ preference)
  - `repeatLines`: `1 | 2 | 3` (stacked Cable ID repeats inside the white print window for 360° wrap visibility; defaults to `3` at `8 pt`)
  - `copiesPerCable`: `1 | 2` (`2× Both Ends` default per AVIXA F501.01 / TIA-606-C)
  - `includeColorBar`: `boolean` (default `false`; optional TIA-606 signal-category edge accent on PDF sheets)
  - `sheetScope`: `'all' | 'current'`, `signalFilter`, `statusFilter`, `selectedCableIds`

### Interactive Component & State Mapping

- **Workspace Mode Toggle (`Design` / `Commission`)**:
  - Toggling to `Commission` locks schematic mutation handlers in the canvas (blocking drag-move, wire creation, waypoint dragging, symbol placement, device drop, Delete/Backspace deletion, and Clear Sheet) while keeping pan, zoom, sheet tab switching, and selection active.
  - Selecting a cable or device in `Commission` mode sets the active inspection target and opens the right-hand **Commissioning Inspector Drawer** (instead of the design-edit floating popovers).
- **Commissioning Progress & Punch-List Sidebar**:
  - Computes real-time aggregate progress across the active sheet or entire project (deduplicating cross-sheet cables).
  - Live search (by Cable ID, Device Tag, Model, Serial, MAC, or Fault Note) + segmented filter (`All`, `Open`, `Faults`, `Verified`) + entity switch (`Cables` / `Devices`).
  - Clicking any row switches to the item's sheet if needed, selects it on the canvas, pans/centers it smoothly into view, and loads it into the right-hand Inspector Drawer.
  - Includes a bulk action menu (e.g., `"Mark Current Sheet Cables as Pulled"` or `"Reset Commissioning Progress"` with inline confirmation) for fast field workflows.
- **Commissioning Inspector Drawer**:
  - **Cable View**: One-click stage buttons (`Unpulled` → `Pulled` → `Terminated` → `Tested` → `Verified` + `Flag Fault`), Planned vs. Actual Measured Length input with live metric/imperial conversion and variance readout, Continuity Pass/Fail segmented toggle, Technician/Date auto-stamp, Fault/Notes textarea, a clean mini **Wrap-Around Cable ID Preview** with an `"Open Wire-Label Studio"` shortcut, and `Prev / Next Unverified` stepper controls.
  - **Device View**: One-click install stage stepper (`Pending` → `Mounted` → `Powered` → `Configured` → `Verified` + `Flag Fault`), inputs for **Serial Number**, **MAC Address** (with auto-uppercase/colon formatting helper), **Firmware Version**, **Verified IP / Hostname**, and **Field Notes**, plus a clickable list of all cables terminating at that device so techs can inspect a rack unit and all its rear connections in sequence.
- **Printable Wire-Label Studio Modal**:
  - Live-renders accurate SVG wrap-around label previews showing the printable white zone (bold monospace **Cable ID** repeated `1×`–`3×` for 360° readability) and translucent clear overlaminate wrap tail to scale.
  - Runs a live **AVIXA F501.01 Uniqueness & Width Check** to warn before printing if any Cable ID is duplicated across sheets or exceeds the chosen cassette's printable character width (e.g., Panduit `S100X150VAC` `1.00"` wide at 180 dpi).
  - Triggers immediate client-side downloads for:
    - Vector **PDF Wrap-Around Label Sheet** (`jsPDF` with clean cut crop marks, bold monospace repeated Cable IDs, and clear overlaminate tail shading).
    - **Panduit PanTher LS8EQ Easy-Mark Plus™ CSV** (with 2× both-end rows and cassette-matched line columns) plus **LS8EQ Handheld QWERTY Quick-Entry Reference PDF** (mapping each Cable ID to its From/To device & port for techs on a ladder).
    - **Brady Workstation CSV** and **Brother P-Touch Editor CSV**.
- **As-Built Commissioning Sign-Off Report**:
  - Available directly from Commissioning Mode (with Technician / Client sign-off fields) and optionally toggleable inside the existing PDF Export Modal so teams can bundle schematics + schedules + commissioning sign-off in one PDF package.

### Key Sequences & Integrations

- **Zero External Dependencies Needed**: Uses SchemAV's existing `jsPDF` vector engine and pure TypeScript formatters so label PDFs, printer CSVs, and As-Built Sign-Off reports generate instantaneously and work 100% offline in equipment rooms.
- **Cross-Sheet Cable Synchronization**: Updating a cross-sheet cable's commissioning status or measured length automatically updates both sheet instances in lockstep via the central cable update handler, ensuring counts, schedules, and wire-label batches never diverge.
