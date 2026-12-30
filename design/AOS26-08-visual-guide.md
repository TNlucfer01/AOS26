AOS26

# Step 8 — Visual guide (all 3 apps, light theme)

> **Why this step:** A few fixed rules for size, spacing, colour and buttons make every screen look consistent, so the eye goes to what matters most. Developers never have to guess "14px or 15px?". Good visual design is mostly using the same few choices everywhere.
>
> **Status (2026-12-11):** draft with **placeholders**. Markitech's real logo and brand colours come from Aathi's supervisor; fonts per app are still to be confirmed. Swap the placeholder values and re-run the contrast check.

> **Update (2026-12-23, SD-13):** the Student app uses the same blue theme as the Academy app, not the orange below.

## Decisions

| ID | Decision |
|----|----------|
| D-41 | Markitech has a logo and brand colours. They'll come from the supervisor. Until then, placeholders are used. |
| D-42 | **One shared brand style** for all 3 apps for now. |
| D-43 | Mood: **student app playful and colourful**; website and academy app **calm and professional**. |
| D-44 | Each app may get **its own font**. To be confirmed later. |
| D-45 | **Light theme only** in V1. Dark mode later. |

## Colour roles

A **colour role** is a job a colour does (for example "danger = red"), not just a colour. Screens use roles, so changing the brand later means changing one value, not 100 screens.

| Role | Hex | Used for | Contrast on white | Passes AA (4.5:1)? |
|------|-----|----------|-------------------|--------------------|
| **brand** | `#2563EB` ⚠️ placeholder | Main buttons, links, active menu item | 5.17 | ✅ |
| text | `#0F172A` | Headings, body text | 17.85 | ✅ |
| text-secondary | `#475569` | Labels, table headers | 7.58 | ✅ |
| text-muted | `#64748B` | Hints, dates, "Saved ✓ (#211)"; also **input borders** | 4.76 | ✅ |
| border-light | `#CBD5E1` | Dividers between rows **only** (decorative) | 1.48 | n/a, never for text or inputs |
| page background | `#F8FAFC` | Behind cards | — | — |
| card / surface | `#FFFFFF` | Cards, tables, dialogs | — | — |
| success | `#15803D` | "Saved ✓", "Sent ✓", 1000 ✓ badge | 5.02 | ✅ |
| warning | `#B45309` | Bars at 80–99%, "Expiring in 3 days" | 5.02 | ✅ |
| danger | `#B91C1C` | Bars at 100% (+ "!"), errors, Delete | 6.47 | ✅ |
| white on brand | — | Text on the main button | 5.17 | ✅ |

Optional accents, if each app later gets its own colour on top of the shared brand (D-42 says shared for now):

| App | Accent | Contrast | |
|-----|--------|----------|-|
| Academy app | `#047857` (green) | 5.48 | ✅ |
| Student app | `#C2410C` (orange) | 5.18 | ✅ |

*All ratios were calculated with the WCAG formula, not guessed. Re-check when the real brand colour arrives: if it scores under 4.5 on white, use a darker shade of it for text and buttons.*

**Rules:**
- Colour never carries meaning alone: 100% bars also show "!", errors also have text (from step 7).
- Use colour sparingly on the website and academy app: mostly white and greys, with brand colour only on what you should click.
- The student app can use more colour (D-43), but text still has to pass 4.5:1.

## Type scale

A **type scale** is a short fixed list of font sizes. Use only these.

| Name | Website & academy app | Student app (bigger: young children, D-43) | Used for |
|------|-----------------------|--------------------------------------------|----------|
| xs | 12 px | 14 px | Tiny labels, footnotes |
| sm | 14 px | 16 px | Table text, hints |
| base | 16 px | 18 px | Body text, inputs |
| lg | 20 px | 24 px | Section titles, card numbers |
| xl | 24 px | 32 px | Page titles |
| 2xl | 30 px | 48 px | Dashboard big numbers; the **sum** on the student test screen |

- **Weights:** regular (400) for text, semibold (600) for titles and key numbers. That's all.
- **Numbers:** use the font's **tabular numbers** setting (every digit the same width), so columns of marks, money and sums line up. This matters a lot in an abacus product.
- **Fonts:** to be confirmed per app (D-44). Placeholder: **Inter** for the website, which is free, very readable, and has clear digits.

## Spacing scale

Only use these gaps (in px): **4 · 8 · 12 · 16 · 24 · 32 · 48 · 64**

- Inside a button or input: 8 top/bottom, 16 left/right
- Between related items (a label and its input): 8
- Between groups (two form sections, two cards): 24
- Around the page content: 32 (laptop) / 16 (phone)
- **Rule:** related things sit closer together than unrelated things. The eye groups by distance (called *proximity*).
- Start with more white space than feels needed; cramped screens look harder than they are.

## Buttons

Only **one primary button per screen**. It's the "main action" marked in the wireframes.

| Level | Looks like | Example |
|-------|-----------|---------|
| **Primary** | Brand background, white text | Pay, Log in, Change limits, Save changes |
| Secondary | White background, grey border, dark text | Cancel, Copy sign-up link, CSV |
| Tertiary | Text only, brand colour | "Forgot password?", "Clear filters" |
| Danger | Red text; red background only inside the delete confirm | Delete question |

- Minimum height: **40 px** on the website, **48 px** on phones (S-03, S-04, apps).
- Disabled and "Saving…" states: same button, lower opacity, not clickable.
- Corner radius: 8 px everywhere (website & academy); 12–16 px in the student app (softer, more playful).

## Progress bars (shared component, U-11)

| Usage | Colour | Extra |
|-------|--------|-------|
| under 80% | brand | — |
| 80–99% | warning | — |
| 100% | danger | "!" after the number |

## What the eye should see first (key screens)

**Squint test:** blur your eyes at the screen. The #1 item should still stand out.

| Screen | 1st | 2nd | 3rd |
|--------|-----|-----|-----|
| S-05 Dashboard | The 3 number cards (2xl, semibold) | Renewals pending table, expired rows first in danger colour | "Copy sign-up link" (secondary button) |
| S-06 Academies | Red/amber bars | Academy names | Search and filter |
| S-12 Add question | Number + answer inputs (base, large boxes) | "Saved ✓ (#211)" in success colour | Type choice |
| S-03 Sign-up step 2 | Total price + "Pay" button | Package choice | Add-ons and months |
| S-14 Portfolio | Growth graph | Student name and level | Marks table |
| S-17 Competition page | Status line + main action (Edit / Release results) | The 4 number cards (A) or the rank table (B) | Filters and Refresh |
| Student test screen (later) | The sum, 2xl/48 px | Answer box + number keypad | Timer (calm, not red until the last minute) |

## Competition status badges (D-51)

No new colours: statuses reuse the existing roles, always with a word (never colour alone).

| Status | Role |
|--------|------|
| Draft | text-muted |
| Registration open | brand |
| Exam live | warning (something is happening now) |
| Marked, results not released | text-secondary |
| Results out ✓ | success |
| Unpaid (students table) | warning + "○ Unpaid" |

## To finish this step

- [ ] Get logo + brand hex codes from the supervisor → replace `#2563EB` → re-run contrast
- [ ] Confirm one font per app (D-44)
- [ ] Decide whether the optional per-app accents are used
