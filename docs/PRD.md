# Canteen Punching Management System

## Product Scope, Product Requirements Document (PRD), Technical Design, Test Plan and Free-Tier Deployment Guide

**Document status:** Baseline specification for implementation\
**Version:** 1.0\
**Prepared:** 10 December 2026\
**Target deployment budget:** ₹0 recurring infrastructure cost, subject
to provider quotas and terms\
**Primary users:** Administrators, managers and read-only viewers\
**Platforms:** Responsive web application and installable mobile PWA for
Android and iOS

------------------------------------------------------------------------

# 1. Executive summary

Build a secure Canteen Punching Management System that checks a Gmail
inbox daily for a message matching a configured sender, subject and body
template; retrieves its Excel attachment; validates and processes the
workbook; stores normalized punch records; and presents interactive
analytics through a responsive web application that can also be
installed on Android and iOS as a Progressive Web App (PWA).

The initial source workbook is `CANTEEN PUNCHING DETAILS.xlsx`. It
contains two worksheets:

1.  `CONTRACT LIST`
2.  `EXECUTIVES ASSOCIATES APPRENTIC`

The two sheets have different schemas and must remain distinguishable in
storage and reporting. Do not merge them into one undifferentiated table
or assume missing attributes.

The system must support: - Daily Gmail ingestion and processing logs. -
Excel schema validation and safe import. - Idempotent processing (the
same email/file cannot create duplicate imports). - Employee identity
mapping across source sheets. - Department, contractor, canteen,
employee and date analytics. - Duplicate punch review. - First/last
punch analysis. - Filterable custom reports and CSV/XLSX export. -
Login, roles, permissions and audit trail. - Responsive web and mobile
PWA experiences. - Error notifications and manual retry by an authorized
administrator.

## 1.1 Important zero-cost deployment decision

For a genuinely zero-recurring-cost first release, use:

-   **Frontend:** React + TypeScript + Vite, deployed as static assets
    on Cloudflare Pages.
-   **Database, authentication and file storage:** Supabase Free
    (PostgreSQL, Supabase Auth, Storage and Row Level Security).
-   **Daily Gmail ingestion:** Google Apps Script time-driven trigger,
    running under the Gmail owner's Google account.
-   **Excel parsing:** Google Apps Script + Google Drive conversion to
    Google Sheets, or a tested JavaScript XLSX parser where conversion
    is not reliable.
-   **PWA:** Installable responsive web app, rather than native
    app-store releases at launch.
-   **Source control and CI:** GitHub Free.

This is preferred over a permanently running Render worker or a Vercel
Hobby deployment for a business-facing use case: - Render documents its
free instances as unsuitable for production, free Postgres expires after
30 days, and free web services have sleep/instance-hour constraints. -
Vercel Hobby is restricted to personal and non-commercial use. Do not
use it for a company operational system unless the applicable plan and
terms permit the intended use. - Supabase Free is useful for a
prototype/small pilot, but free projects can be paused after a week of
low activity and do not include automatic backups. - Apps Script has
execution-time and daily service quotas; a daily run should be designed
to finish within the execution limit. - A PWA can be installed without
paying app-store developer fees. Publishing native apps to stores is not
free: Google Play currently lists a US\$25 one-time registration fee and
Apple's Developer Program lists US\$99/year.

**Zero cost is a target, not a service-level guarantee.** Provider
terms, quotas and free plans can change. A company-critical system with
employee data should move to paid hosting, backups and a managed
operational account when reliability, compliance or volume requires it.

------------------------------------------------------------------------

# 2. Product vision and goals

## 2.1 Vision

Provide one reliable source of truth for canteen punching data, removing
repetitive manual Excel downloading, consolidation and report
preparation.

## 2.2 Business goals

1.  Automatically find the expected daily email.
2.  Import both supported worksheets without losing source information.
3.  Reduce manual reporting and spreadsheet errors.
4.  Make daily and historical usage visible by employee, department,
    contractor, canteen and date.
5.  Give managers controlled access to reports.
6.  Give administrators visibility into automation health and failed
    imports.
7.  Keep the first implementation deployable without recurring hosting
    spend.

## 2.3 Success measures

-   At least 99% of valid test workbooks import without manual
    correction.
-   Re-running the same email or attachment creates no additional source
    records.
-   Dashboard totals reconcile to the accepted source rows for a
    selected date and source.
-   Every failed run has an actionable error message.
-   Unauthorized users cannot access protected records or administrative
    functions.
-   Web and PWA show the same data and permissions.
-   Daily ingestion completes within Apps Script execution quotas for
    the agreed workbook size.

These are acceptance targets for testing, not claims of current
performance.

## 2.4 Non-goals for version 1

-   Payroll calculation.
-   Attendance or shift compliance decisions.
-   Meal billing or subsidy calculation.
-   Facial recognition or biometric capture.
-   Live connection to physical punching devices.
-   Automatic disciplinary or employee-performance decisions.
-   Native iOS/Android app-store distribution at zero cost.
-   AI-based anomaly decisions.
-   Unapproved enrichment of employee records from external sources.

------------------------------------------------------------------------

# 3. Source workbook contract

## 3.1 Worksheet: CONTRACT LIST

The uploaded workbook's first row is blank; the actual headers are on
row 2. Import logic must detect or explicitly configure the header row
rather than treating row 1 as the header.

  Source field                    Meaning / handling
  ------------------------------- ----------------------------------------------------
  Sr.No.                          Source row sequence; not a stable primary key
  Card Number                     Source card identifier; preserve as text
  Employee Code                   Employee identifier from this source
  Employee No. (Custom Field 1)   Secondary/custom employee identifier
  Employee Name                   Source employee name
  Department                      Source department text
  Category                        Employee category
  Contractor                      Contractor/company text
  Swipe Date                      Punch date
  Swipe Time                      Punch time
  Door                            Door/location label; candidate for canteen mapping

Sample workbook values include department `MOULDING EL`, category
`Third Party Contract Labour`, contractor `BISMILLA ENTERPRISES_EF`, and
door `ALFD ENR CANTEEN 1`. These are examples from the supplied
workbook, not an exhaustive master list.

## 3.2 Worksheet: EXECUTIVES ASSOCIATES APPRENTIC

  -----------------------------------------------------------------------
  Source field                        Meaning / handling
  ----------------------------------- -----------------------------------
  Punch date                          Punch date

  Version                             Source version; preserve as text

  Employee No                         Employee identifier; trim
                                      whitespace

  Old Emp. No                         Legacy employee identifier

  Employee Name                       Source employee name

  Dept Code                           Department code

  Start Time                          Punch time candidate; business
                                      meaning must be confirmed

  Process Date                        Source processing date

  Process Status                      Source processing status

  Punch Type (source column J)        First Punch Type column

  Clock No                            Source clock identifier

  Punched@PA                          Source field; preserve as text
                                      until defined

  Punch Type (source column M)        Second Punch Type column; sample
                                      contains
                                      `System Upload (Through Clock)`
  -----------------------------------------------------------------------

The two columns named `Punch Type` must be assigned distinct internal
names, for example `punch_type_code` and `punch_type_description`, based
on column position. Do not overwrite one with the other.

## 3.3 Source data rules

-   Preserve source values and source worksheet identity.
-   Preserve employee/card identifiers as strings; never coerce them
    into numbers.
-   Trim surrounding whitespace for matching, but retain original values
    in raw/audit data.
-   Parse dates and times using explicit supported formats.
-   Reject or quarantine invalid required values; do not silently invent
    values.
-   Record source filename, Gmail message ID, attachment ID/name,
    worksheet, source row number and import batch.
-   Keep CONTRACT and EXECUTIVES source records separately addressable.
-   Do not assume the `Door` field exists in the EXECUTIVES worksheet.
-   Do not assume contractor exists in the EXECUTIVES worksheet.
-   Do not treat `Start Time` as a verified punch event until the source
    owner confirms it.
-   Do not infer attendance duration or meal entitlement from first/last
    punch without approved rules.

## 3.4 Required schema validation

The import must validate: - Workbook opens successfully. - Expected
worksheets exist (configurable aliases allowed). - Required headers
exist. - Duplicate header labels are handled by position and normalized
internal names. - At least one data row exists, unless an empty-day file
is explicitly allowed. - Required date/time and employee identifier
fields are parseable. - Unexpected extra columns are logged and retained
in raw metadata where feasible. - Row counts and rejected-row counts are
saved.

A schema version must be stored with every import so future workbook
format changes can be handled deliberately.

------------------------------------------------------------------------

# 4. User personas and access model

## 4.1 Personas

### Super Administrator

Owns application configuration, user administration, Gmail integration,
source mappings, imports and all reports.

### Administrator

Manages users, permissions, import review, mappings, reports and
operational settings, subject to assigned permissions.

### Manager

Views permitted analytics and downloads authorized reports. Cannot
change Gmail credentials or application security settings unless
explicitly granted.

### Viewer

Read-only access to approved dashboards and employee details.

## 4.2 Permission model

Use permission codes, not only hard-coded role checks.

Suggested permissions:

  Permission              Description
  ----------------------- ----------------------------------------------
  `dashboard.view`        View overview
  `analytics.view`        View analytics
  `employee.view`         View employee details
  `punch.view`            View punch records
  `reports.view`          View reports
  `reports.export`        Export permitted reports
  `imports.view`          View import history
  `imports.retry`         Retry failed imports
  `duplicates.review`     Review duplicate candidates
  `mappings.manage`       Manage employee and location mappings
  `users.view`            View users
  `users.manage`          Create, edit, disable users and assign roles
  `roles.manage`          Manage roles and permissions
  `email_config.manage`   Change email matching rules
  `automation.manage`     Change schedule and automation controls
  `audit.view`            View audit logs
  `settings.manage`       Manage application settings

Default role mapping: - Super Admin: all permissions. - Admin: all
operational permissions except ownership-critical account recovery and
platform billing. - Manager: dashboard, analytics, employee/punch view,
reports view/export, imports view. - Viewer: dashboard, analytics,
employee/punch view only where allowed.

All permissions must also be enforced by database Row Level Security
(RLS), not just hidden in the UI.

------------------------------------------------------------------------

# 5. Functional requirements

Priority labels: - **P0:** Required for first usable release. - **P1:**
Required for complete v1. - **P2:** Future enhancement.

## 5.1 Authentication and account management

  -----------------------------------------------------------------------
  ID                      Priority                Requirement
  ----------------------- ----------------------- -----------------------
  AUTH-01                 P0                      Users sign in with
                                                  email and password
                                                  through Supabase Auth.

  AUTH-02                 P0                      Protected routes
                                                  require a valid
                                                  authenticated session.

  AUTH-03                 P0                      Admin can invite/create
                                                  users through a secure
                                                  admin workflow.

  AUTH-04                 P0                      Users receive roles and
                                                  permission assignments.

  AUTH-05                 P0                      Disabled users cannot
                                                  start new sessions or
                                                  access protected data.

  AUTH-06                 P1                      Password reset flow is
                                                  available.

  AUTH-07                 P1                      Session expiry and
                                                  logout are handled
                                                  safely.

  AUTH-08                 P1                      Login and important
                                                  account events are
                                                  auditable.
  -----------------------------------------------------------------------

Do not store plaintext passwords. Use the authentication provider's
password storage. Do not build a custom password table.

## 5.2 Gmail integration and daily automation

  -----------------------------------------------------------------------
  ID                      Priority                Requirement
  ----------------------- ----------------------- -----------------------
  MAIL-01                 P0                      A designated Google
                                                  account authorizes Apps
                                                  Script to read matching
                                                  Gmail messages.

  MAIL-02                 P0                      Match sender address
                                                  exactly against
                                                  configuration.

  MAIL-03                 P0                      Match subject using an
                                                  explicit
                                                  exact/contains/regex
                                                  rule.

  MAIL-04                 P0                      Validate required email
                                                  body template
                                                  markers/keywords.

  MAIL-05                 P0                      Find supported Excel
                                                  attachment (`.xlsx`;
                                                  `.xls` only if
                                                  explicitly implemented
                                                  and tested).

  MAIL-06                 P0                      Process only messages
                                                  not already
                                                  successfully imported.

  MAIL-07                 P0                      Store Gmail message ID
                                                  and attachment identity
                                                  for idempotency.

  MAIL-08                 P0                      Save run result,
                                                  timestamps, row counts
                                                  and errors.

  MAIL-09                 P1                      Administrator can run a
                                                  manual import/retry.

  MAIL-10                 P1                      Administrator can view
                                                  last run and next
                                                  expected run.

  MAIL-11                 P1                      Missing
                                                  email/attachment and
                                                  processing failures
                                                  generate an alert.

  MAIL-12                 P1                      Email rules and
                                                  schedule are editable
                                                  only by authorized
                                                  users.
  -----------------------------------------------------------------------

### Email matching policy

All three conditions must pass: 1. Sender matches configured sender. 2.
Subject matches configured subject rule. 3. Body contains the required
template markers.

Attachment must also pass file type and workbook validation.

The actual sender, subject, body markers and daily run time are
deployment configuration values and are not yet known. Never invent
these values.

### Daily schedule

Use an Apps Script time-driven trigger. Google may execute a time
trigger within a time window rather than at an exact minute. The product
UI must call this an approximate schedule, not a guaranteed exact start
time.

Recommended default: one daily run in the morning, configured to the
account's `Asia/Kolkata` timezone. Confirm the exact hour with the
process owner.

### Gmail search window and late-arriving emails

-   Search a rolling lookback window (recommended 3--7 days) to catch
    delayed messages.
-   Deduplicate by message/attachment identity.
-   Do not rely only on `is:unread`.
-   Allow multiple matching messages on the same date, but require a
    business rule to decide whether they are separate batches,
    corrections or duplicates.
-   Preserve the original Gmail message and attachment references in
    logs.
-   Do not delete or modify the original email.

### Apps Script quota handling

-   Keep each run within the current Apps Script execution time limit.
-   Process one workbook at a time.
-   Use batch inserts/upserts rather than one network request per row.
-   For large workbooks, split into resumable chunks and store a
    checkpoint.
-   Use exponential backoff for transient API/network failures.
-   Log quota failures and retry on the next scheduled run.
-   Review current Apps Script quotas before production.

## 5.3 Excel import and validation

  -----------------------------------------------------------------------
  ID                      Priority                Requirement
  ----------------------- ----------------------- -----------------------
  XLS-01                  P0                      Read both supported
                                                  worksheets.

  XLS-02                  P0                      Support the CONTRACT
                                                  LIST header row at row
                                                  2.

  XLS-03                  P0                      Handle duplicate
                                                  `Punch Type` headers by
                                                  source column position.

  XLS-04                  P0                      Normalize dates, times
                                                  and whitespace.

  XLS-05                  P0                      Preserve employee
                                                  identifiers as strings.

  XLS-06                  P0                      Validate mandatory
                                                  fields and report
                                                  row-level errors.

  XLS-07                  P0                      Store import batch ID
                                                  and source row number.

  XLS-08                  P0                      Prevent duplicate batch
                                                  imports.

  XLS-09                  P1                      Provide rejected-row
                                                  report for
                                                  administrators.

  XLS-10                  P1                      Support approved schema
                                                  versions and aliases.
  -----------------------------------------------------------------------

### Import strategy

Preferred free-first approach: 1. Apps Script finds and downloads the
`.xlsx` attachment. 2. Copy the original attachment into a restricted
Drive folder for source retention if permitted by organizational policy.
3. Convert a temporary copy to Google Sheets using the Drive API/Drive
conversion workflow. 4. Read the two worksheet tabs. 5. Normalize rows
and construct batched JSON payloads. 6. Send authenticated batches to
the Supabase ingestion endpoint. 7. Delete temporary converted files
after successful processing, according to retention policy. 8. Keep the
original attachment only for the approved retention period.

Before implementation, verify the Google Drive API conversion behavior
on the actual workbook, including formatting, date serials, blank first
row and duplicate header labels. If conversion changes data, use a
tested JavaScript XLSX parser in Apps Script or a separately budgeted
processor. Never silently accept a conversion that alters punch
timestamps.

## 5.4 Employee identity and master data

  -----------------------------------------------------------------------
  ID                      Priority                Requirement
  ----------------------- ----------------------- -----------------------
  EMP-01                  P0                      Keep a canonical
                                                  employee entity
                                                  separate from source
                                                  records.

  EMP-02                  P0                      Store source-specific
                                                  employee identifiers.

  EMP-03                  P0                      Map CONTRACT LIST
                                                  Employee Code/Custom
                                                  Field 1 to canonical
                                                  employee.

  EMP-04                  P0                      Map EXECUTIVES Employee
                                                  No/Old Emp. No to
                                                  canonical employee.

  EMP-05                  P0                      Flag ambiguous/unmapped
                                                  employees for review.

  EMP-06                  P1                      Allow authorized admins
                                                  to merge/correct
                                                  mappings with audit
                                                  history.

  EMP-07                  P1                      Preserve historical
                                                  source name/department
                                                  values.
  -----------------------------------------------------------------------

Do not automatically merge employees based only on name. Names can be
duplicated or spelled differently. Prefer approved employee numbers;
manual review is required when identifiers conflict.

## 5.5 Punch normalization and duplicate review

Create a normalized event view/table while preserving raw source rows.

Proposed normalized fields: - source_system / source_sheet -
source_row_id - import_batch_id - canonical_employee_id (nullable until
mapped) - source_employee_id - employee_name_snapshot -
department_snapshot - contractor_snapshot (nullable) -
canteen/location_id (nullable) - punch_date - punch_time -
event_timestamp - event_type/source_type - source_record_hash -
duplicate_status

### Duplicate rules

For CONTRACT LIST, a candidate exact key may be:
`source + employee identifier + swipe date + swipe time + door`.

This is only a candidate rule. Confirm whether identical timestamp/door
records can legitimately occur.

For EXECUTIVES, define the key only after the business owner confirms
the meaning of `Start Time`, `Punch Type`, `Clock No`, `Punched@PA` and
source process status.

Duplicate workflow: - Exact duplicate: same source record/hash or
confirmed business key. - Potential duplicate: same employee/time within
an agreed time window. - Valid repeated punch: separate legitimate
event. - Do not delete duplicates automatically in v1. - Show duplicate
candidates and allow authorized review. - Store reviewer, decision,
timestamp and reason.

## 5.6 Analytics and dashboard

  -----------------------------------------------------------------------
  ID                      Priority                Requirement
  ----------------------- ----------------------- -----------------------
  ANA-01                  P0                      Daily total source rows
                                                  and accepted punch
                                                  records.

  ANA-02                  P0                      Unique employee count
                                                  based on canonical
                                                  mapping.

  ANA-03                  P0                      Date-wise trend.

  ANA-04                  P0                      Department-wise totals.

  ANA-05                  P0                      Employee-wise search
                                                  and history.

  ANA-06                  P0                      Contractor-wise totals
                                                  for CONTRACT LIST only
                                                  unless mapped source
                                                  data is approved.

  ANA-07                  P0                      Canteen-wise totals
                                                  from mapped Door values
                                                  in CONTRACT LIST.

  ANA-08                  P0                      Duplicate candidate
                                                  count and review
                                                  status.

  ANA-09                  P1                      First/last punch by
                                                  employee/date after
                                                  event semantics are
                                                  approved.

  ANA-10                  P1                      Cross-source
                                                  consolidated analytics
                                                  after identity mapping.

  ANA-11                  P1                      Custom report builder.

  ANA-12                  P1                      CSV/XLSX export of
                                                  authorized filtered
                                                  results.

  ANA-13                  P1                      Dashboard shows latest
                                                  successful import and
                                                  data freshness.
  -----------------------------------------------------------------------

### Dashboard layout

1.  Overview
    -   Total punches
    -   Unique employees
    -   Departments represented
    -   Contractors represented
    -   Canteen locations represented
    -   Duplicate candidates
    -   Last successful import
2.  Daily trend chart
3.  Department breakdown
4.  Contractor breakdown
5.  Canteen/location breakdown
6.  Top employees by punch count
7.  Import health and validation summary
8.  Filter panel

Filters: - Date range - Source worksheet - Department - Contractor -
Canteen/location - Employee identifier/name - Duplicate status

All charts and tables must respond to the same filter state. Clicking a
chart segment should navigate to the corresponding filtered detail list.

### Analytics interpretation safeguards

-   A row count is not necessarily a meal count.
-   A punch count is not necessarily a unique meal count.
-   First/last punch is not automatically attendance duration.
-   Door is only a canteen location after mapping/approval.
-   Executive sheet has no Contractor or Door field in the supplied
    workbook.
-   Department code and department name must not be treated as identical
    without a lookup.
-   Dashboard must clearly show source coverage and unmapped data.

## 5.7 Custom reports

Version 1 report builder: - Select a report template. - Select date
range. - Select source sheet. - Select allowed dimensions. - Select
allowed metrics. - Apply filters. - Preview rows. - Export CSV or XLSX.

Do not expose arbitrary SQL or unrestricted user-supplied query
execution.

Suggested templates: - Daily punch summary - Department summary -
Contractor summary - Canteen usage - Employee punch history - Duplicate
review - Import reconciliation - Unmapped employees

## 5.8 Import and audit administration

Admin screens: - Gmail integration status (never display refresh
tokens). - Email matching configuration. - Automation schedule. - Last
run and next approximate run. - Import history. - Accepted/rejected row
counts. - Error details. - Retry action. - Employee mapping review. -
Door-to-canteen mapping. - Duplicate review. - User/role management. -
Audit log.

------------------------------------------------------------------------

# 6. Non-functional requirements

## 6.1 Security

-   Supabase Auth for password management and sessions.
-   Enable RLS on every table exposed through Supabase APIs.
-   Deny access by default.
-   Use server-side/service-role credentials only in trusted server
    environments; never place the Supabase service-role key in browser
    or mobile bundles.
-   Apps Script ingestion secret stored in Script Properties, not source
    code.
-   Use a dedicated Google account or authorized company account for
    Gmail automation.
-   Request the minimum Gmail scope required to read matching messages
    and attachments.
-   Never request Gmail send/delete permissions unless a later feature
    explicitly needs them.
-   HTTPS for all public application traffic.
-   Do not log access tokens, passwords, full employee personal details
    or sensitive attachment contents.
-   Apply rate limits to sensitive administrative operations.
-   Audit role changes, exports, mapping changes, retries and
    configuration changes.
-   Use environment variables/secrets for all credentials.
-   Rotate ingestion secrets if exposed.
-   Provide an account deactivation process.

## 6.2 Privacy and data governance

Punch records and employee identifiers are personal/workplace data.
Before production: - Obtain approval from the organization/data owner. -
Define purpose and lawful basis with the organization's responsible
team. - Define data retention and deletion policy. - Restrict
employee-level access to approved roles. - Avoid exposing employee
records in public URLs or analytics tracking. - Do not use production
employee data in public demos or test repositories. - Use synthetic or
masked data for development/testing. - Confirm where data is stored and
whether the provider's region meets company requirements. - Review
applicable Indian privacy, employment and company policies with the
organization.

## 6.3 Reliability

-   Idempotent imports.
-   Batch inserts/upserts.
-   Import transaction or staged-batch promotion.
-   Retry transient failures.
-   Dead-letter/error state for permanently invalid imports.
-   Daily run logs.
-   Reconciliation totals.
-   Backup/export procedure.
-   Monitoring of free-tier quotas and project pause status.

## 6.4 Performance

Initial targets to validate: - Dashboard overview loads within 3 seconds
for normal pilot data. - Filtered report returns within 5 seconds for
typical date ranges. - Excel import completes within the Apps Script
execution quota. - Pagination required for detailed employee/punch
tables. - Avoid loading all historical punch records into the browser. -
Use indexed date, employee, department, contractor, location and
import-batch columns.

## 6.5 Accessibility and usability

-   Responsive desktop, tablet and mobile layouts.
-   Keyboard-accessible controls.
-   Visible focus states.
-   Sufficient contrast.
-   Labels for charts and tables.
-   Do not communicate status by color alone.
-   Clear empty, loading, error and permission-denied states.
-   Use `Asia/Kolkata` for display and scheduling.

------------------------------------------------------------------------

# 7. Recommended free-first technology stack

  -----------------------------------------------------------------------
  Layer                   Recommended choice      Why
  ----------------------- ----------------------- -----------------------
  Language                TypeScript              Shared type safety and
                                                  maintainability

  Frontend                React + Vite            Static build,
                                                  lightweight and simple
                                                  hosting

  UI                      Tailwind CSS +          Modern responsive
                          shadcn/ui               components without paid
                                                  UI dependency

  Charts                  Recharts                React-friendly charts

  Tables                  TanStack Table          Filtering, sorting and
                                                  pagination

  Forms                   React Hook Form + Zod   Validation

  Data fetching           TanStack Query          Caching and
                                                  server-state management

  Routing                 React Router            Client-side routes

  PWA                     Vite PWA plugin         Installable app
                                                  experience

  Database                Supabase PostgreSQL     Managed database and
                                                  SQL

  Authentication          Supabase Auth           Login, sessions and
                                                  recovery

  Authorization           PostgreSQL RLS +        Enforced access control
                          permission tables       

  File storage            Supabase Storage or     Small import artifacts,
                          restricted Google Drive subject to quotas

  Gmail automation        Google Apps Script      Runs on Google
                                                  infrastructure with
                                                  daily triggers

  Excel conversion        Google Drive API        Reuse Google ecosystem;
                          conversion              validate conversion
                                                  fidelity

  Backend logic           PostgreSQL              Avoid always-on server
                          functions/RPC + minimal 
                          Supabase Edge Functions 
                          if required             

  Hosting                 Cloudflare Pages /      Static frontend hosting
                          static assets           

  Repository              GitHub                  Source control and CI

  Testing                 Vitest, Testing         Unit, component and
                          Library, Playwright     end-to-end tests

  API testing             Postman or Bruno        Manual endpoint
                                                  verification
  -----------------------------------------------------------------------

## 7.1 Why not start with .NET + Python + Render?

The earlier architecture with ASP.NET Core, Python and a permanent
worker is a good conventional enterprise architecture, but it creates
always-on compute requirements. Render free services are not suitable
for a dependable always-on production worker. The free-first design
avoids a permanent server by using Apps Script as the scheduled
ingestion runtime and Supabase as managed data/auth.

If the project later needs a long-running worker, larger Excel files,
complex Python processing, high availability or company SLA, move
ingestion to a paid worker or approved company server. Do not force a
free serverless design beyond its limits.

## 7.2 Why not Vercel Hobby?

Vercel Hobby is free but its terms restrict use to
personal/non-commercial projects. A company canteen-management
application is likely operational/business use. Use Cloudflare Pages for
the static frontend unless the intended Vercel plan and usage terms are
confirmed to permit the project.

## 7.3 Why PWA first instead of React Native?

A PWA: - Runs on Android and iOS browsers. - Can be added to the home
screen. - Uses the same frontend and backend as the website. - Avoids
separate app builds and store review for the first release. - Keeps
deployment and maintenance costs lower.

PWA limitations: - iOS browser capabilities differ from Android. -
Background tasks and push notifications have platform/browser
restrictions. - It is not a native app-store listing. - Offline access
should be limited to cached application shell, not sensitive punch data
by default.

If native store apps become mandatory, consider React Native/Expo in a
later phase. Expo's free tier currently includes a limited monthly
number of Android/iOS builds, but app-store developer account fees
remain separate.

------------------------------------------------------------------------

# 8. Free-tier deployment plan and constraints

## 8.1 Cloudflare Pages

Use Cloudflare Pages for the Vite static frontend. - Connect GitHub
repository. - Build command: `npm run build`. - Output directory:
`dist`. - Use the generated `pages.dev` domain initially. - Configure
custom domain only if a free domain is available and the owner controls
DNS; domain registration itself may cost money. - Store no private
credentials in frontend environment variables. - Static asset requests
are suitable for this app; do not put heavy Excel processing in a
Cloudflare Worker Free function.

Cloudflare Workers Free currently documents 100,000 requests/day, 10 ms
CPU per invocation and five cron triggers per account. This is not the
chosen Excel processor because the CPU limit is too restrictive for
workbook parsing.

## 8.2 Supabase Free

Use Supabase for: - PostgreSQL database. - Authentication. - RLS. -
Storage only if necessary. - SQL views/functions.

Current published Free-plan values include: - 500 MB database. - 1 GB
file storage. - 5 GB egress. - 50,000 monthly active users. - Two active
free projects. - Free projects may pause after a week of low activity.

Important: - No automatic backups on the free plan. - Export database
backups manually on a schedule to a separate controlled location. - A
free project pause can interrupt the application. - A free tier is not
an uptime guarantee. - Do not store original Excel attachments
indefinitely in the database. - Monitor database size and egress.

## 8.3 Google Apps Script

Use Apps Script for the daily Gmail job. - Create a standalone Apps
Script project owned by the designated mailbox owner. - Set project
timezone to `Asia/Kolkata`. - Add a daily time-driven trigger. - Store
non-public configuration in Script Properties. - Use Gmail read-only
access where possible. - Use Drive API only if needed for conversion. -
Store Supabase ingestion endpoint and secret in Script Properties. - Use
batch HTTP calls. - Write logs to an `automation_runs` table. - Add a
manual `runDailyImport()` function for testing.

Current published Apps Script quotas include a 6-minute execution limit
per execution for consumer accounts and Workspace accounts. Consumer
account trigger runtime quota is currently 90 minutes/day. Quotas can
change. A daily workbook must be tested against these limits.

## 8.4 GitHub

-   Private repository for source code.
-   Never commit `.env`, credentials, service-role keys, OAuth tokens,
    employee files or production exports.
-   Use GitHub Actions for lint/test/build checks only.
-   Do not rely on GitHub Actions as the only production scheduler.
-   Use protected branches and pull requests where possible.
-   Add secret scanning and dependency alerts where available.

## 8.5 Render

Do not use Render Free as the primary database or always-on background
worker for this system. - Render describes free instances as
preview/testing/hobby resources and says not to use them for production
applications. - Free Render Postgres databases expire after 30 days. -
Free web services can spin down and have instance-hour limits.

Render can be used for a temporary prototype, not as the core production
data store.

## 8.6 Vercel

Do not select Vercel Hobby for company operational deployment unless its
current terms permit the exact intended use. Hobby is restricted to
personal/non-commercial use.

## 8.7 Native app publishing costs

Zero-cost launch target: - Deploy the web application. - Make it a
PWA. - Users install it from the browser on Android/iOS.

Native store publishing is not zero-cost: - Google Play Console
currently lists a US\$25 one-time developer registration fee. - Apple
Developer Program currently lists US\$99 per year. - Expo EAS free
builds do not remove those store account fees.

------------------------------------------------------------------------

# 9. Proposed application information architecture

## 9.1 Main navigation

1.  Overview
2.  Daily Analytics
3.  Department Analytics
4.  Contractor Analytics
5.  Canteen Analytics
6.  Employee Analytics
7.  Punch Explorer
8.  Duplicate Review
9.  Custom Reports
10. Import History
11. Email Automation
12. Employee Mapping
13. Canteen Mapping
14. Users & Roles
15. Audit Logs
16. Settings

Menu visibility is permission-driven. Backend RLS remains the
enforcement layer.

## 9.2 Dashboard KPI definitions

  -----------------------------------------------------------------------
  KPI                                 Definition
  ----------------------------------- -----------------------------------
  Total punch rows                    Count of accepted normalized punch
                                      records for filters

  Unique employees                    Count of distinct mapped canonical
                                      employees

  Unmapped employees                  Distinct source employee IDs
                                      without canonical mapping

  Departments                         Distinct non-empty department
                                      values in the selected
                                      source/filter

  Contractors                         Distinct contractor values where
                                      available

  Canteen locations                   Distinct approved mapped
                                      Door/location values

  Duplicate candidates                Count of records currently flagged
                                      as duplicate candidates

  Rejected rows                       Count of source rows rejected
                                      during validation

  Last import                         Timestamp of latest successful
                                      import batch
  -----------------------------------------------------------------------

Every KPI must show the selected source and date scope. Avoid mixing raw
row counts with unique people counts.

------------------------------------------------------------------------

# 10. Database schema proposal

Use PostgreSQL with UUID primary keys, timestamps, constraints and
indexes. Final SQL migrations must be reviewed before production.

## 10.1 Core tables

### `profiles`

-   `id uuid primary key references auth.users(id)`
-   `display_name text`
-   `is_active boolean`
-   `created_at timestamptz`
-   `updated_at timestamptz`

### `roles`

-   `id uuid primary key`
-   `code text unique`
-   `name text`
-   `description text`

### `permissions`

-   `id uuid primary key`
-   `code text unique`
-   `description text`

### `user_roles`

-   `user_id uuid`
-   `role_id uuid`
-   unique (`user_id`, `role_id`)

### `role_permissions`

-   `role_id uuid`
-   `permission_id uuid`
-   unique (`role_id`, `permission_id`)

### `employees`

-   `id uuid primary key`
-   `canonical_employee_code text unique`
-   `display_name text`
-   `is_active boolean`
-   `created_at timestamptz`
-   `updated_at timestamptz`

### `employee_source_identifiers`

-   `id uuid primary key`
-   `employee_id uuid nullable`
-   `source_sheet text`
-   `identifier_type text`
-   `identifier_value text`
-   `mapping_status text`
-   `reviewed_by uuid nullable`
-   `reviewed_at timestamptz nullable`
-   unique (`source_sheet`, `identifier_type`, `identifier_value`)

### `departments`

-   `id uuid primary key`
-   `source_code text nullable`
-   `name text`
-   `source_system text`
-   `is_active boolean`

### `contractors`

-   `id uuid primary key`
-   `name text unique`
-   `is_active boolean`

### `canteen_locations`

-   `id uuid primary key`
-   `source_door_value text unique`
-   `display_name text`
-   `is_active boolean`

## 10.2 Ingestion tables

### `email_imports`

-   `id uuid primary key`
-   `gmail_message_id text`
-   `attachment_id text`
-   `attachment_name text`
-   `sender text`
-   `subject text`
-   `received_at timestamptz`
-   `status text`
-   `started_at timestamptz`
-   `completed_at timestamptz`
-   `error_message text`
-   unique (`gmail_message_id`, `attachment_id`)

### `import_batches`

-   `id uuid primary key`
-   `email_import_id uuid nullable`
-   `source_filename text`
-   `file_sha256 text`
-   `schema_version text`
-   `status text`
-   `contract_rows_total integer`
-   `contract_rows_accepted integer`
-   `executive_rows_total integer`
-   `executive_rows_accepted integer`
-   `rows_rejected integer`
-   `created_at timestamptz`
-   unique (`file_sha256`, `schema_version`) only if business rules
    confirm identical file means identical batch. Otherwise keep a
    reviewed duplicate-file policy.

### `automation_runs`

-   `id uuid primary key`
-   `started_at timestamptz`
-   `completed_at timestamptz`
-   `status text`
-   `messages_scanned integer`
-   `attachments_found integer`
-   `imports_completed integer`
-   `error_summary text`
-   `runtime_ms integer`

### `processing_errors`

-   `id uuid primary key`
-   `import_batch_id uuid`
-   `source_sheet text`
-   `source_row_number integer`
-   `error_code text`
-   `error_message text`
-   `created_at timestamptz`

## 10.3 Punch data tables

### `contract_punch_raw`

Store all source columns and metadata: - `id uuid primary key` -
`import_batch_id uuid` - `source_row_number integer` - `sr_no text` -
`card_number text` - `employee_code text` - `custom_employee_no text` -
`employee_name text` - `department text` - `category text` -
`contractor text` - `swipe_date date` - `swipe_time time` -
`door text` - `source_record_hash text` - `created_at timestamptz`

### `executive_punch_raw`

-   `id uuid primary key`
-   `import_batch_id uuid`
-   `source_row_number integer`
-   `punch_date date`
-   `version text`
-   `employee_no text`
-   `old_employee_no text`
-   `employee_name text`
-   `dept_code text`
-   `start_time time nullable`
-   `process_date timestamptz nullable`
-   `process_status text`
-   `punch_type_code text`
-   `clock_no text`
-   `punched_at_pa text`
-   `punch_type_description text`
-   `source_record_hash text`
-   `created_at timestamptz`

### `punch_events`

Normalized analytics layer: - `id uuid primary key` -
`source_sheet text` - `source_record_id uuid` - `import_batch_id uuid` -
`employee_id uuid nullable` - `source_employee_identifier text` -
`employee_name_snapshot text` - `department_id uuid nullable` -
`department_snapshot text` - `contractor_id uuid nullable` -
`contractor_snapshot text nullable` -
`canteen_location_id uuid nullable` -
`location_snapshot text nullable` - `punch_date date` -
`punch_time time` - `event_timestamp timestamptz nullable` -
`event_semantics_status text` - `duplicate_status text` -
`created_at timestamptz`

### `duplicate_reviews`

-   `id uuid primary key`
-   `punch_event_id uuid`
-   `candidate_group_id uuid`
-   `review_status text`
-   `decision text nullable`
-   `review_reason text nullable`
-   `reviewed_by uuid nullable`
-   `reviewed_at timestamptz nullable`

## 10.4 Audit table

### `audit_logs`

-   `id uuid primary key`
-   `actor_user_id uuid nullable`
-   `action text`
-   `entity_type text`
-   `entity_id text`
-   `details jsonb`
-   `created_at timestamptz`

Do not place secrets or full sensitive employee data in `details`.

## 10.5 Indexes

Create indexes on: - `punch_events(punch_date)` -
`punch_events(employee_id, punch_date)` -
`punch_events(department_id, punch_date)` -
`punch_events(contractor_id, punch_date)` -
`punch_events(canteen_location_id, punch_date)` -
`punch_events(import_batch_id)` -
`contract_punch_raw(employee_code, swipe_date)` -
`executive_punch_raw(employee_no, punch_date)` -
`email_imports(status, received_at)` -
`processing_errors(import_batch_id)`

Use database migrations in version control. Never manually alter
production schema without a migration.

------------------------------------------------------------------------

# 11. API and database access contract

For the free-first version, prefer Supabase client + RLS-protected
queries and SQL views/RPCs. Use Edge Functions only for operations that
must not run in the browser.

Suggested logical endpoints/functions:

  ----------------------------------------------------------------------------
  Name                         Purpose                 Access
  ---------------------------- ----------------------- -----------------------
  `get_dashboard_summary`      KPI summary             authenticated +
                                                       dashboard permission

  `get_daily_trend`            Date-wise series        analytics permission

  `get_department_summary`     Department metrics      analytics permission

  `get_contractor_summary`     Contractor metrics      analytics permission

  `get_canteen_summary`        Canteen metrics         analytics permission

  `search_employee_punches`    Employee history        employee/punch
                                                       permission

  `get_duplicate_candidates`   Duplicate review list   duplicate review
                                                       permission

  `get_import_history`         Import batches          imports view permission

  `retry_import`               Controlled retry        imports retry
                                                       permission

  `ingest_punch_batch`         Ingestion from Apps     server-only secret
                               Script                  

  `manage_employee_mapping`    Mapping update          mapping permission

  `export_report`              Export authorized data  report export
                                                       permission
  ----------------------------------------------------------------------------

The Apps Script ingestion endpoint must authenticate independently from
user sessions. Use a high-entropy secret stored only in Apps Script
Script Properties and a server-side secret store. Do not expose it to
the browser.

For stronger verification, sign each request with HMAC-SHA256 over
timestamp + request body and reject stale timestamps/replayed requests.
Rotate the secret if exposed.

------------------------------------------------------------------------

# 12. User interface requirements

## 12.1 Design system

-   Modern enterprise dashboard.
-   Light theme first; dark theme optional.
-   Neutral background, clear typography and restrained accent colors.
-   Sidebar navigation on desktop.
-   Bottom navigation or compact drawer on mobile.
-   Consistent loading skeletons.
-   Toast notifications for success/error.
-   Confirm destructive actions.
-   Clear empty states.
-   Tables with pagination and export.
-   Avoid decorative charts that do not answer a business question.

## 12.2 Required pages

### Login

-   Email/password.
-   Forgot password.
-   Clear invalid credentials message.
-   No public self-registration by default.

### Overview

-   KPI cards.
-   Daily trend.
-   Department chart.
-   Contractor and canteen chart.
-   Latest import health.
-   Date/source filters.

### Punch Explorer

-   Search by employee ID/name.
-   Date range.
-   Source sheet.
-   Department, contractor and location filters.
-   Paginated rows.
-   Export respecting permissions.

### Employee Detail

-   Canonical employee identity.
-   Source identifiers.
-   Mapping status.
-   Date-wise punch history.
-   Source data provenance.

### Duplicate Review

-   Candidate groups.
-   Side-by-side event comparison.
-   Keep/mark duplicate decision.
-   Reason and reviewer audit.

### Import History

-   File name.
-   Email received date.
-   Import date.
-   Source row counts.
-   Accepted/rejected counts.
-   Status and error.
-   Retry action.

### Email Automation

-   Sender and subject rule.
-   Template markers.
-   Schedule/timezone.
-   Last run.
-   Manual test.
-   Enable/disable automation.
-   Never show OAuth tokens.

### Users & Roles

-   Create/invite user.
-   Activate/deactivate.
-   Assign role.
-   Review permission matrix.

### Settings

-   Department aliases.
-   Door-to-canteen mapping.
-   Employee identifier rules.
-   Retention settings.
-   Timezone.
-   Export policy.

------------------------------------------------------------------------

# 13. Testing strategy and test cases

## 13.1 Unit tests

-   Header normalization.
-   Header row detection.
-   Duplicate header handling.
-   Date parsing.
-   Time parsing.
-   Identifier normalization.
-   Source hash generation.
-   Employee mapping.
-   Duplicate candidate classification.
-   Analytics aggregation.
-   Permission checks.

## 13.2 Workbook fixtures

Create synthetic test workbooks: 1. Valid workbook matching supplied
schema. 2. Missing CONTRACT LIST sheet. 3. Missing EXECUTIVES sheet. 4.
Missing required header. 5. Duplicate `Punch Type` headers. 6. Blank
first row and header on row 2. 7. Empty workbook. 8. Invalid date/time.
9. Employee identifier with leading zero. 10. Whitespace around employee
number. 11. Same file imported twice. 12. Same Gmail attachment
processed twice. 13. Workbook with extra columns. 14. Large workbook
near expected production volume. 15. Corrupt or password-protected
workbook.

Do not commit the real employee workbook to a public repository. Use
synthetic records.

## 13.3 Functional tests

  -----------------------------------------------------------------------
  Test ID                 Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  T-001                   Matching sender,        Candidate is imported
                          subject, body and       
                          attachment              

  T-002                   Wrong sender            Skipped

  T-003                   Wrong subject           Skipped

  T-004                   Wrong template          Skipped and logged

  T-005                   No attachment           Error recorded

  T-006                   Wrong file extension    Rejected

  T-007                   Missing worksheet       Validation failure

  T-008                   Missing required column Validation failure with
                                                  column name

  T-009                   Duplicate header names  Both source columns
                                                  preserved

  T-010                   Same message processed  No duplicate import
                          again                   

  T-011                   Same attachment retried Idempotent result

  T-012                   Invalid row             Row rejected and
                                                  explained

  T-013                   Unmapped employee       Record retained and
                                                  flagged

  T-014                   User without permission Denied by RLS
                          calls protected query   

  T-015                   Viewer attempts user    Denied
                          administration          

  T-016                   Manager exports         Export succeeds
                          permitted report        

  T-017                   Dashboard date filter   All metrics use same
                                                  date filter

  T-018                   Canteen chart clicked   Corresponding filtered
                                                  rows shown

  T-019                   Duplicate decision      Reviewer and reason
                          saved                   audited

  T-020                   Apps Script API timeout Retry/checkpoint
                                                  without duplicate
                                                  records
  -----------------------------------------------------------------------

## 13.4 Reconciliation tests

For each imported workbook: - Source row count = accepted rows +
rejected rows + intentionally blank rows (as separately reported). -
Dashboard source totals match normalized accepted records. - No record
is counted twice after a retry. - Employee totals use canonical employee
mapping and show unmapped records separately. - Contractor and canteen
totals exclude sources where those attributes do not exist. - First/last
punch calculations only include approved event types.

## 13.5 Security tests

-   Anonymous user cannot read any punch table.
-   Viewer cannot access admin RPC.
-   Manager cannot change email settings.
-   Disabled user loses access.
-   Supabase service-role key is absent from frontend bundles.
-   Apps Script secret is absent from GitHub.
-   RLS cannot be bypassed through direct REST calls by a normal user.
-   Export obeys the same row-level rules as on-screen data.
-   Audit logs do not leak secrets.

## 13.6 Browser/device tests

-   Chrome desktop.
-   Edge desktop.
-   Android Chrome PWA installation.
-   iOS Safari Add to Home Screen.
-   Narrow mobile viewport.
-   Tablet viewport.
-   Slow network.
-   Expired session.
-   Offline app shell behavior.

------------------------------------------------------------------------

# 14. Release and deployment checklist

## 14.1 Before deployment

-   [ ] Confirm sender email.
-   [ ] Confirm exact subject rule.
-   [ ] Confirm body template markers.
-   [ ] Confirm daily schedule and timezone.
-   [ ] Confirm workbook schema with actual emailed files.
-   [ ] Confirm employee mapping rules.
-   [ ] Confirm duplicate rules.
-   [ ] Confirm `Start Time` meaning.
-   [ ] Confirm `Punch Type` meanings.
-   [ ] Confirm Door-to-canteen mapping.
-   [ ] Approve privacy and retention policy.
-   [ ] Create private GitHub repository.
-   [ ] Create Supabase project.
-   [ ] Create Cloudflare account/project.
-   [ ] Create Apps Script project under approved Google account.
-   [ ] Configure secrets outside source control.
-   [ ] Run all synthetic test cases.

## 14.2 Supabase setup

1.  Create a Supabase project.
2.  Select a region approved by the data owner.
3.  Apply database migrations.
4.  Create role and permission seed records.
5.  Enable RLS on every exposed table.
6.  Create policies for authenticated users and permissions.
7.  Configure Auth redirect URLs.
8.  Disable public sign-up unless explicitly required.
9.  Create a first administrator through a secure controlled process.
10. Test direct REST access with viewer and manager accounts.
11. Document manual backup/export steps.

## 14.3 Cloudflare Pages setup

1.  Push the frontend to a private GitHub repository.
2.  Create a Pages project and connect the repository.
3.  Set framework preset to Vite.
4.  Build command: `npm run build`.
5.  Build output directory: `dist`.
6.  Set only public Supabase URL and anon/publishable key as frontend
    variables.
7.  Configure SPA fallback/redirects for client-side routes.
8.  Enable HTTPS.
9.  Test preview deployment.
10. Promote tested commit to production.

Never add a Supabase service-role key or Gmail token to frontend
variables.

## 14.4 Apps Script setup

1.  Create a standalone Apps Script project.
2.  Set timezone to `Asia/Kolkata`.
3.  Enable required Gmail and Drive services.
4.  Authorize the minimum Gmail read scope.
5.  Add Supabase ingestion URL and secret to Script Properties.
6.  Add email sender, subject and template rules.
7.  Implement `runDailyImport()`.
8.  Test using a controlled test email.
9.  Create one daily time-driven trigger.
10. Confirm execution logs and Supabase import records.
11. Test retry and duplicate handling.
12. Set owner/account recovery procedures.

## 14.5 PWA release

-   [ ] Web app has valid web app manifest.
-   [ ] App icons and splash assets exist.
-   [ ] HTTPS is enabled.
-   [ ] Responsive layout is tested.
-   [ ] Service worker caches only safe static assets.
-   [ ] Sensitive punch data is not cached offline by default.
-   [ ] Android installation tested.
-   [ ] iOS Add to Home Screen tested.
-   [ ] PWA update process tested.

------------------------------------------------------------------------

# 15. Project repository structure

``` text
canteen-punching-management/
├── apps/
│   └── web/
│       ├── public/
│       │   ├── icons/
│       │   └── manifest.webmanifest
│       ├── src/
│       │   ├── app/
│       │   ├── components/
│       │   ├── features/
│       │   │   ├── auth/
│       │   │   ├── dashboard/
│       │   │   ├── analytics/
│       │   │   ├── employees/
│       │   │   ├── punches/
│       │   │   ├── duplicates/
│       │   │   ├── imports/
│       │   │   ├── reports/
│       │   │   ├── users/
│       │   │   └── settings/
│       │   ├── hooks/
│       │   ├── lib/
│       │   ├── routes/
│       │   ├── types/
│       │   └── styles/
│       ├── tests/
│       ├── package.json
│       └── vite.config.ts
├── automation/
│   └── apps-script/
│       ├── Code.gs
│       ├── GmailMatcher.gs
│       ├── ExcelImport.gs
│       ├── SupabaseClient.gs
│       ├── Validation.gs
│       └── README.md
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   ├── functions/
│   └── tests/
├── test-fixtures/
│   ├── synthetic-valid.xlsx
│   ├── missing-sheet.xlsx
│   └── invalid-dates.xlsx
├── docs/
│   ├── PRD.md
│   ├── DATA_DICTIONARY.md
│   ├── SECURITY.md
│   ├── DEPLOYMENT.md
│   └── TEST_PLAN.md
├── .env.example
├── .gitignore
└── README.md
```

------------------------------------------------------------------------

# 16. Environment configuration

Frontend `.env.example`:

``` env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_APP_ENV=development
```

These are public client configuration values. Database security must be
enforced by RLS.

Apps Script Script Properties (never commit these): - `SUPABASE_URL` -
`SUPABASE_INGEST_SECRET` - `GMAIL_ALLOWED_SENDER` -
`GMAIL_SUBJECT_RULE` - `GMAIL_TEMPLATE_MARKERS` -
`GMAIL_SEARCH_LOOKBACK_DAYS` - `DRIVE_TEMP_FOLDER_ID` - `APP_TIMEZONE`

Do not put production values in `.env.example`. Do not commit real
`.env` files.

------------------------------------------------------------------------

# 17. Implementation milestones

## Milestone 0 --- Business-rule confirmation

Deliverables: - Real email sample and sender/subject rules. - Confirmed
Excel schema and representative files. - Employee mapping
specification. - Duplicate definition. - Door/canteen mapping. -
Executive punch semantics. - Retention and access approval.

Exit criteria: all blocking business rules documented.

## Milestone 1 --- Foundation

Deliverables: - Private GitHub repository. - Vite React TypeScript
app. - Supabase project and migrations. - Authentication and roles. -
RLS policies. - Cloudflare preview deployment.

Exit criteria: authenticated users see only permitted pages and records.

## Milestone 2 --- Excel parser and import

Deliverables: - Workbook parser/conversion. - Header detection. -
Required field validation. - Raw table ingestion. - Import batch logs. -
Idempotency. - Reconciliation report.

Exit criteria: supplied workbook and synthetic edge cases import
correctly.

## Milestone 3 --- Gmail automation

Deliverables: - Gmail authorization. - Sender/subject/body matching. -
Attachment retrieval. - Daily trigger. - Error logging and retry. -
Manual test/import action.

Exit criteria: controlled test email is imported exactly once.

## Milestone 4 --- Analytics

Deliverables: - Dashboard KPIs. - Date-wise analytics. - Department-wise
analytics. - Contractor and canteen analytics where source fields
support them. - Employee analytics. - Duplicate review. - First/last
punch after business approval. - Custom reports.

Exit criteria: analytics reconcile to imported source records.

## Milestone 5 --- Responsive PWA

Deliverables: - Mobile responsive navigation. - Installable PWA. -
Employee search. - Mobile dashboard. - Secure session behavior. -
Android/iOS browser tests.

Exit criteria: users can install and use the app on supported devices.

## Milestone 6 --- Security and release

Deliverables: - RLS penetration tests. - Permission matrix
verification. - Audit trail. - Backup/export procedure. - Production
deployment. - Admin and user guides.

Exit criteria: all P0 tests pass and data owner approves release.

------------------------------------------------------------------------

# 18. Risks, limitations and mitigations

  -----------------------------------------------------------------------
  Risk                    Impact                  Mitigation
  ----------------------- ----------------------- -----------------------
  Free provider changes   Service interruption    Monitor usage; keep
  limits                                          migration plan

  Supabase inactivity     App unavailable         Monitor activity;
  pause                                           understand restore
                                                  process; paid upgrade
                                                  if operational
                                                  dependency grows

  No automatic free       Data loss               Scheduled manual
  backups                                         exports to a separately
                                                  controlled location

  Apps Script execution   Incomplete import       Batch processing,
  quota                                           checkpoint, test real
                                                  workbook volume

  Google Drive conversion Wrong punch times       Compare converted
  changes values                                  values to original
                                                  workbook; reject if
                                                  mismatch

  Gmail account owner     Automation stops        Use approved
  leaves                                          shared/managed mailbox
                                                  ownership and
                                                  documented recovery

  Employee mapping        Incorrect unique        Manual mapping review
  ambiguity               employee counts         and audit

  Duplicate rules unclear False duplicate alerts  Business-owner approval
                                                  before automatic
                                                  classification

  PWA platform            Different mobile        Test Android Chrome and
  differences             behavior                iOS Safari

  App store fees          Cannot publish natively Launch PWA first
                          for free                

  Employee data exposure  Privacy/security        RLS, least privilege,
                          incident                minimal data, audit,
                                                  approved hosting region

  Free tier not           Operational downtime    Do not promise uptime;
  production SLA                                  plan
                                                  paid/company-hosted
                                                  migration
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 19. Open questions that block final business-rule implementation

These are configuration/business decisions, not reasons to delay
creating the foundation:

1.  What is the exact sender email address?
2.  What is the exact email subject or subject pattern?
3.  What text/markers must exist in the email body?
4.  At what approximate time should the daily check run?
5.  Can multiple valid emails arrive for the same date?
6.  Which employee identifier is authoritative for each worksheet?
7.  Is `Start Time` in the EXECUTIVES sheet a punch time?
8.  What do the two `Punch Type` columns mean?
9.  What does `Punched@PA` represent?
10. What is the approved duplicate definition and time tolerance?
11. Does each `Door` value correspond to one canteen?
12. Should a valid empty-day workbook be treated as success?
13. What is the approved data retention period?
14. Who owns the Gmail account and Supabase project?
15. Is the application for a personal demonstration, internal company
    pilot or operational company use?

------------------------------------------------------------------------

# 20. Definition of Done

Version 1 is complete only when:

-   [ ] Gmail matching checks sender, subject and body template.
-   [ ] Daily automation runs under the approved Google account.
-   [ ] Both workbook sheets are validated and imported.
-   [ ] Duplicate header columns are preserved correctly.
-   [ ] Original source values and import provenance are retained.
-   [ ] Duplicate email/file processing is idempotent.
-   [ ] Unmapped employee records are visible and reviewable.
-   [ ] Department analytics work.
-   [ ] Contractor analytics correctly reflect source coverage.
-   [ ] Canteen analytics use approved Door mapping.
-   [ ] Employee and date analytics work.
-   [ ] Duplicate review works.
-   [ ] First/last punch uses approved event semantics.
-   [ ] Custom reports and exports work.
-   [ ] Login and role/permission enforcement work.
-   [ ] RLS tests pass through direct API access.
-   [ ] Audit logging works for sensitive actions.
-   [ ] Web app is deployed on HTTPS.
-   [ ] PWA is installable on Android and iOS.
-   [ ] All P0 tests pass.
-   [ ] Backup/export and recovery instructions exist.
-   [ ] Data owner approves production use.

------------------------------------------------------------------------

# 21. Official provider references

Check these pages again before deployment because free quotas,
eligibility and terms can change.

-   [Cloudflare Pages
    documentation](https://developers.cloudflare.com/pages/)
-   [Cloudflare Workers
    limits](https://developers.cloudflare.com/workers/platform/limits/)
-   [Cloudflare Pages
    limits](https://developers.cloudflare.com/pages/platform/limits/)
-   [Supabase pricing](https://supabase.com/pricing)
-   [Supabase free project
    pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
-   [Google Apps Script
    quotas](https://developers.google.com/apps-script/guides/services/quotas)
-   [Google Apps Script installable
    triggers](https://developers.google.com/apps-script/guides/triggers/installable)
-   [Render free deployment limitations](https://render.com/docs/free)
-   [Vercel Hobby terms](https://vercel.com/legal/terms)
-   [Expo pricing](https://expo.dev/pricing)
-   [Google Play Console
    registration](https://support.google.com/googleplay/android-developer/answer/6112435)
-   [Apple Developer Program
    membership](https://developer.apple.com/programs/)

------------------------------------------------------------------------

# 22. Final recommendation

Build the first release as a **React + TypeScript PWA on Cloudflare
Pages, Supabase PostgreSQL/Auth for data and identity, and Google Apps
Script for daily Gmail/Excel automation**.

This is the simplest architecture that can plausibly operate within
free-tier limits without an always-on server. Start with a controlled
pilot and synthetic test data, then validate the actual workbook and
Gmail flow. Do not promise production-grade availability, backup
guarantees or zero-cost native store publishing from free plans.

For a company operational rollout involving employee records, obtain
approval from the data owner and security/privacy team. If the system
becomes business-critical, move to paid or company-managed
infrastructure rather than relying on free-tier availability.
