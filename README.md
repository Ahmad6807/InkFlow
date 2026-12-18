# Handwritten — text to handwriting

A full-stack Next.js app for turning typed text into handwriting, drawing your
own TrueType font, and saving pages to a real database.

- **Rich text editor** — paste your text and format it with a Home/Insert
  ribbon: styles (Title, Heading 1, Subtitle, Heading 2, Normal), fonts and
  sizes, bold/italic/underline/strike, colours and highlights, subscript and
  superscript, bullets and numbering, alignment, clear formatting and a
  copy/apply format painter. Insert tables (choose rows and columns first, then
  add rows/columns), images from your device, and shapes with editable text.
- **Live preview** — every keystroke and every format change redraws the paper
  on the right at ~80 ms with the selected handwriting font, size, line height,
  ink colour and paper style (plain / ruled / grid).
- **Download as PNG or PDF** — the page is rendered as real DOM, and html2canvas
  captures exactly that page, including tables, images, shapes and custom fonts.
  The PNG is the whole sheet; the PDF slices it into A4 pages in one file.
- **Font workshop** —   make a font in two ways. **Draw** all 221 glyphs (a–z,
  A–Z, 0–9, 11 punctuation marks, 99 math symbols and 49 Greek letters) on a guided canvas with variable-width
  ink, undo, clear, skip and redo; the server compiles the strokes into a real
  `.ttf`. Or **upload** a `.ttf` or `.otf` file from your device (up to 5 MB);
  the server checks it, stores it in the database and the font appears in the
  picker immediately. Either way the font works in the editor, preview, PNG,
  PDF, saved pages and download.
- **Spacer** — every custom font has two Spacer sliders, **Letter gap** and
  **Word gap** (in em). Letter gap sets the space between letters inside a word;
  Word gap sets the space between words and never closes fully. Drawn fonts bake
  the gaps into the `.ttf`; uploaded fonts apply them as CSS `letter-spacing` and
  `word-spacing`. The sliders live in the font workshop and in the Tools panel
  for the active custom font.
- **Fonts are editable** — load any saved font back into the builder, redraw
  glyphs, rename it, change the Spacer and rebuild. Uploaded fonts can be
  renamed and get the same Spacer. Download the `.ttf`/`.otf` at any time.
- **Accounts** — a login/signup screen is the first thing a signed-out visitor
  sees. Accounts are stored in the database, and each account's pages, fonts
  and sessions are private to it.
- **Saved pages** — the page HTML, font and every style setting are stored
  together for the signed-in account, then can be reopened or deleted.

## Run it

Requirements: Node.js 20+ (tested on Node 24), npm, and the Neon CLI
(`npm i -g neon@latest`) for linking the database.

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # fresh clone; `neon link` replaces the placeholders
neon link                   # link the Neon project and pull DATABASE_URL + DATABASE_URL_UNPOOLED
npx prisma migrate deploy   # apply prisma/migrations to Neon
npm run dev                 # http://localhost:3000
```

The first visit shows the account screen: create an account to open the studio.
Pages and fonts are saved against that account and are waiting after the next
sign-in.

The only external service is Neon Postgres. There are no API keys or hosted
auth accounts to configure. The three handwriting fonts are self-hosted in
`public/fonts`, so the UI itself works offline.

Other scripts:

```bash
npm run build        # production build
npm run start        # serve the production build
npm run lint         # ESLint
npm run db:studio    # browse the Neon data in Prisma Studio
npm run test:font    # end-to-end font + document pipeline test (dev server must be running)
```

## How the app is put together

```
app/page.tsx                     server shell → renders the studio
components/studio/handwriting-studio.tsx   ← FRONT END: all page state, layout, API calls
components/studio/rich-editor.tsx          Home/Insert ribbon + Tiptap editor
components/studio/paper-preview.tsx        live DOM paper (html2canvas export target)
components/studio/font-builder.tsx         the 3-step font workshop (draw or upload + Spacer)
components/studio/glyph-pad.tsx            drawing surface (guides, pointer capture, ink width)
components/studio/documents-panel.tsx      saved-pages list
```

```
app/api/auth/signup/route.ts         create account + session cookie
app/api/auth/login/route.ts          verify password + session cookie
app/api/auth/logout/route.ts         delete the session
app/api/fonts/route.ts               GET list · POST compile + store a drawn font
app/api/fonts/upload/route.ts        POST store an uploaded .ttf/.otf file
app/api/fonts/[id]/route.ts          GET strokes · PATCH rename/redraw/Spacer · DELETE
app/api/fonts/[id]/file/route.ts     serves the font file (?download=1 to save it)
app/api/documents/route.ts           GET list · POST save page
app/api/documents/[id]/route.ts      GET · PUT · DELETE one page
```

```
prisma/schema.prisma      database models (Font, Document)
lib/db.ts                 Prisma client singleton (the only place the app connects)
lib/auth.ts               scrypt passwords, sessions, cookie helpers, route guard
lib/document-payload.ts   validation for saved pages (HTML aware)
lib/rich-text.ts          HTML → plain text, title/snippet, empty-page checks
lib/editor-extensions.ts  Tiptap headings with variants, sup/sub, shapes, shortcuts
lib/glyph-set.ts          glyph list, guides, name/stroke validation (shared client + server)
lib/font-builder.ts       strokes → TTF with opentype.js (server only)
lib/font-file.ts          checks an uploaded .ttf/.otf (signature, tables, glyph count)
lib/font-spacing.ts       Spacer defaults and ranges (letter gap, word gap, em)
lib/export-png.ts         html2canvas capture + PNG download of the rendered page
lib/export-pdf.ts         same capture, sliced into A4 pages and saved with jsPDF
lib/fonts.ts              bundled fonts + runtime @font-face for saved fonts
lib/api-client.ts         typed fetch helpers for the UI
```

The UI talks to the app only through those route handlers — no server actions
and no second server. The database is touched exclusively inside
`app/api/**` (via `lib/db.ts`).

### Accounts and sessions

- `app/page.tsx` reads the session cookie on the server. Without a valid
  session it renders `components/auth/auth-screen.tsx`; otherwise the studio is
  rendered with the signed-in user.
- Signup validates the name, email and password, stores a salted **scrypt**
  hash (never the password), creates the user and returns an HttpOnly,
  `SameSite=Lax` cookie that expires after 30 days (Secure in production).
- `Session` rows store only a SHA-256 hash of the cookie token, so the database
  cannot be used to replay a live session. Logout deletes the row and clears
  the cookie.
- Every font/document query is scoped by the session user (`userId`); lookups by
  id use `findFirst({ where: { id, userId } })`, so one account cannot read or
  change another account's page even if it knows the id.
- Signed-out API calls return `401`; the font file route is owner-only, so a
  saved font is only served to the account that drew it.
- Deleting a user cascades to their fonts, pages and sessions.

### Data model

```prisma
model User {
  id           String   @id @default(cuid())
  name         String
  email        String   @unique   // stored lower-cased
  passwordHash String              // scrypt$salt$hash
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  fonts        Font[]
  documents    Document[]
  sessions     Session[]
}

model Session {
  tokenHash String   @id            // sha256 of the cookie token
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  expiresAt DateTime
  createdAt DateTime @default(now())
}

model Font {
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  name       String
  nameKey    String              // lower-cased name, unique per account
  strokes    String              // drawn: JSON source; uploaded: "{}"
  ttf        Bytes                // drawn: compiled font; uploaded: the .ttf/.otf file
  glyphCount Int      @default(0) // drawn chars, or glyphs in the uploaded file
  source     String   @default("drawn") // "drawn" or "uploaded"
  format     String   @default("ttf")   // "ttf" or "otf"
  letterGap  Float    @default(0.03)   // Spacer letter gap, in em
  wordGap    Float    @default(0.26)   // Spacer word gap (space width), in em
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  documents  Document[]
  @@unique([userId, nameKey])
  @@index([userId, createdAt])
}

model Document {
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  title      String
  content    String
  fontSize   Int      @default(22)
  lineHeight Float    @default(1.7)
  inkColor   String   @default("#22304a")
  paperStyle String   @default("ruled")
  fontId     String?
  fontName   String?              // snapshot, so a deleted font still has a label
  font       Font?    @relation(fields: [fontId], references: [id], onDelete: SetNull)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  @@index([userId, updatedAt])
  @@index([fontId])
}
```

`Document.content` is HTML produced by the editor (paragraphs, headings with
`data-variant`, marks, tables, `<img>` data URLs and `div[data-doc-shape]`
blocks). The API validates it as HTML, caps it at 4,000,000 characters (images
are embedded) and derives titles/snippets from its text.

`Font` is unique on `[userId, nameKey]`, so two accounts can both have a font
called “My Hand”. The stroke JSON is the editable source of truth; the TTF is
derived data. Editing a font recompiles it and updates `updatedAt`, which the
UI uses as a cache-busting version so the browser never serves old outlines.

### The rich text editor

`components/studio/rich-editor.tsx` mounts Tiptap with StarterKit plus text
style, colour, font family and size, highlight, alignment, tables, images,
super/subscript and the custom extensions in `lib/editor-extensions.ts`.

- **Home** — undo/redo; style picker (Title, Heading 1, Subtitle, Heading 2,
  Normal); selection font and size; bold, italic, underline, strike, superscript,
  subscript; text and highlight colours; bullets/numbering and list indent;
  alignment; copy formatting → apply formatting; clear formatting.
- **Insert** — table row/column counts followed by Insert; add/delete row,
  column and table; choose an image from the device (resized to ≤1400 px and
  embedded as a data URL); insert a rectangle, rounded rectangle or ellipse and
  type inside it.
- **Real time** — the editor emits HTML on every transaction. The studio keeps
  it as `content`, debounces the preview by 80 ms, and `PaperPreview` renders the
  same HTML in the paper so formatting appears live.
- **Format painter** — copy reads the marks and block attributes at the
  selection; apply re-applies them (block type, marks, alignment) to the new
  selection.

Keyboard shortcuts (⌘ on macOS, Ctrl elsewhere):

| Action | Shortcut |
| --- | --- |
| Bold / italic / underline | `Mod-B` / `Mod-I` / `Mod-U` |
| Strikethrough | `Mod-Shift-S` |
| Highlight | `Mod-Shift-H` |
| Superscript / subscript | `Mod-Shift-.` / `Mod-Shift-,` |
| Grow / shrink selection font | `Mod-]` / `Mod-[` |
| Align left/centre/right/justify | `Mod-Shift-L` / `E` / `R` / `J` |
| Title / Subtitle / Heading 1 / Heading 2 / Normal | `Mod-Alt-1` / `2` / `3` / `4` / `0` |
| Clear formatting | `Mod-Alt-X` |
| Copy / apply formatting | `Mod-Alt-C` / `Mod-Alt-V` |
| Insert table | `Mod-Alt-T` |
| Insert image | `Mod-Alt-I` |
| Bullets / numbered list | `Mod-Shift-8` / `Mod-Shift-7` |
| Undo / redo | `Mod-Z` / `Mod-Shift-Z` |

The complete list is also in the “Keyboard shortcuts” panel under the editor.

### How TTF generation works

1. The canvas is 300×300 with the baseline at y=240. Font units are **4 per
   canvas pixel**, so the em square is 1000 units, ascender 880, descender −220.
2. Each pointer sample stores `{x, y, w}`; `w` is the pen width (speed and pen
   pressure make it swell/taper).
3. On the server (`lib/font-builder.ts`) strokes are smoothed with two Chaikin
   subdivision passes, converted to font units (y flipped so up is positive), and
   expanded into a filled ribbon by offsetting each point left/right along its
   local normal by half the pen width. Round caps are added as circles.
4. A font cannot "stroke", only fill, so every contour is wound the same way and
   repeated strokes are separate contours — the non-zero winding rule makes
   overlaps fill solid instead of punching holes.
5. Each glyph is shifted so its ink starts at the left side bearing, and its
   advance width is the ink width plus the two side bearings plus the Spacer
   letter gap. Where the letter was drawn on the canvas no longer pushes the
   next letter away, so a word reads as a word. Each glyph is mapped to its
   Unicode codepoint (`uni0061` for `a`). `.notdef` and space are always
   included; the space advance is the Spacer word gap (at least 0.12 em, so
   words never touch).
6. `opentype.js` serialises it; the bytes are stored in `Font.ttf` and served by
   `GET /api/fonts/:id/file`, which the browser loads with `new FontFace(...)`.

### Uploaded fonts and the Spacer

- `POST /api/fonts/upload` takes `name` and `file` (multipart form data).
  `lib/font-file.ts` reads the sfnt table directory: the file must be TrueType
  (`0x00010000` / `true`) or OpenType CFF (`OTTO`), fit in 5 MB, and have a
  `head`, `cmap` and `maxp` table with at least two glyphs. The bytes are stored
  as they are; `format` tells `/api/fonts/:id/file` to serve `font/ttf` or
  `font/otf`, and the browser registers it with the matching `format()` hint.
- **Spacer** (`letterGap`, `wordGap`, in em):
  - Drawn font — `PATCH /api/fonts/:id` (or a changed slider in the Tools
    panel) recompiles the TTF with the new gaps. Letter gap range is −0.10 to
    0.50 em; word gap is 0.00 to 1.20 em and the space advance never drops below
    0.12 em.
  - Uploaded font — the file is never changed. The gaps are applied as CSS
    `letter-spacing` and `word-spacing` in the editor, the paper preview and
    the PNG/PDF capture. Letter gap range is −0.10 to 0.50 em; word gap is 0.00
    to 1.20 em (extra space on top of the font's own space).
- The Tools panel saves the Spacer 450 ms after the slider stops moving, and
  updates the font list and preview as soon as the server answers.

`npm run test:font` proves this path: it signs up a throwaway account, verifies
signed-out requests are rejected, posts dummy strokes, downloads the binary,
parses it with opentype.js, checks each glyph's outline/advance width and
Unicode mapping, then creates/updates/deletes a document. It deletes its test
account (and everything cascading from it) at the end.

### Bundled fonts

`Caveat`, `Kalam` and `Patrick Hand` are bundled in `public/fonts` under the SIL
Open Font License 1.1 (see `public/fonts/LICENSE.md`). They are served locally;
no Google Fonts request is made at runtime.

## Database (Neon Postgres)

The app uses a Neon Postgres project (`text-to-handwriting`, region
`aws-ap-southeast-1` / Singapore). `prisma/schema.prisma` reads two variables:

```env
DATABASE_URL=...            # pooled connection: application runtime
DATABASE_URL_UNPOOLED=...   # direct connection: Prisma Migrate
```

`neon link` (or `neon env pull`) writes both; `.env.example` has placeholders.
Prisma uses the pooled URL for app queries and the direct URL for migrations,
so schema changes bypass the pooler.

```bash
npx prisma migrate dev --name <change>   # create + apply a migration in development
npx prisma migrate deploy                # apply pending migrations (CI/production)
npm run db:studio                        # browse the Neon data
```

Migrations live in `prisma/migrations`. No model changes were needed for the
move: Prisma maps `Bytes` to `bytea` and the rest to the usual Postgres types.
Route handlers, the Prisma client and the UI are unchanged.

## Notes and known limits

- Accounts are first-party and local: no email verification, password reset or
  OAuth provider is connected. Anyone who can reach the server can sign up.
- Sessions last 30 days and are stored as hashed rows. Changing a password is
  not exposed in the UI yet; delete the account row to remove a user.
- A saved font only contains the glyphs you drew. Missing characters fall back to
  Caveat (the CSS stack is `"your-font", "Caveat", cursive`), so a partial
  alphabet still renders a whole page.
- Generated glyphs have no kerning pairs or ligatures, and there is no bold or
  italic variant. Uploaded fonts keep whatever tables they carry, but the app
  uses only the regular face in the file.
- `opentype.js` writes CFF-flavoured OpenType outlines (file signature `OTTO`)
  and the app serves a drawn font as `.ttf`. Browsers load it perfectly through
  FontFace; a desktop installer that insists on TrueType `glyf` outlines may
  prefer the `.otf` extension.
- Fonts drawn before the Spacer existed still have the old wide advances until
  they are rebuilt: move a Spacer slider once, or open Edit font and save.
- The preview is one long DOM sheet with no text truncation. The PNG export
  scale is reduced automatically (down to 0.4×) for pages large enough to hit
  browser canvas limits.
- The PDF uses that same bitmap and cuts it every A4 aspect ratio, so an
  extremely long page becomes a multi-page PDF. Page breaks can fall mid-line;
  the PDF is a Capture of the rendered sheet, not a reflowed document.
- Images are embedded in the page HTML, so very image-heavy pages grow the
  saved content; the API cap is 4,000,000 characters.
- The editor and preview share one set of `.doc-content` styles, so a saved page
  looks the same in the editor, the paper and the PNG.
- `DATABASE_URL`, `DATABASE_URL_UNPOOLED` and the `NEON_*` values live in the
git-ignored `.env`. Commit only the `.env.example` placeholders.
