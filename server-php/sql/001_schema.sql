-- DeskOS tables (SQL Server 2016 or newer: ISJSON). Safe to run again: it only adds what is missing.
-- Run inside the database (DeskOS_Dev / DeskOS_UAT): php tools/schema.php does that, creating the database first.
--
-- Every data table: id, the item as JSON (data), list order, when it last changed (updated_at, ms,
-- strictly increasing per table) and a deleted mark, so the next poll of other users sees deletions.
-- The other columns are copies of fields in data, kept for searching and permission checks
-- (lib/db.php store_columns() fills them; never write them by hand).

IF OBJECT_ID('dbo.requests') IS NULL
CREATE TABLE dbo.requests (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    code NVARCHAR(50) NULL,
    form_id NVARCHAR(100) NULL,
    requestor_email NVARCHAR(200) NULL,
    status NVARCHAR(20) NULL,
    department_id NVARCHAR(50) NULL,
    current_approver_email NVARCHAR(200) NULL,
    current_department_id NVARCHAR(50) NULL
);
GO
IF OBJECT_ID('dbo.request_drafts') IS NULL
CREATE TABLE dbo.request_drafts (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    created_by NVARCHAR(200) NULL
);
GO
-- Attachments of requests and articles. The bytes are a file under DATA_DIR (path), not in the database.
IF OBJECT_ID('dbo.files') IS NULL
CREATE TABLE dbo.files (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    owner_kind NVARCHAR(20) NULL,
    owner_id NVARCHAR(100) NULL,
    uploaded_by NVARCHAR(200) NULL,
    path NVARCHAR(400) NULL
);
GO
IF OBJECT_ID('dbo.notifications') IS NULL
CREATE TABLE dbo.notifications (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    recipient_email NVARCHAR(200) NULL
);
GO
IF OBJECT_ID('dbo.team_tasks') IS NULL
CREATE TABLE dbo.team_tasks (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    department_id NVARCHAR(50) NULL
);
GO
IF OBJECT_ID('dbo.menu_permissions') IS NULL
CREATE TABLE dbo.menu_permissions (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    created_by NVARCHAR(200) NULL
);
GO
IF OBJECT_ID('dbo.workflows') IS NULL
CREATE TABLE dbo.workflows (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    created_by NVARCHAR(200) NULL
);
GO
IF OBJECT_ID('dbo.employees') IS NULL
CREATE TABLE dbo.employees (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    email NVARCHAR(200) NULL,
    department_id NVARCHAR(50) NULL,
    role NVARCHAR(30) NULL,
    disabled BIT NOT NULL DEFAULT 0
);
GO
IF OBJECT_ID('dbo.kb_articles') IS NULL
CREATE TABLE dbo.kb_articles (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    created_by NVARCHAR(200) NULL,
    visibility NVARCHAR(20) NULL,
    visible_department_id NVARCHAR(50) NULL,
    shared_with NVARCHAR(MAX) NULL -- JSON list of lower-case emails
);
GO
-- The vendor register (lib/vendors.php): looked up on the server, never synced to the web
IF OBJECT_ID('dbo.vendors') IS NULL
CREATE TABLE dbo.vendors (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    tax_id NVARCHAR(20) NULL,
    name_key NVARCHAR(400) NULL,
    name_key_en NVARCHAR(400) NULL
);
GO
-- What happened to each request, round by round (lib/requests_api.php): the server only adds to it
IF OBJECT_ID('dbo.request_history') IS NULL
CREATE TABLE dbo.request_history (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0,
    request_id NVARCHAR(100) NULL
);
GO
-- Markers such as "starting data loaded" (Firestore's meta/{id} before)
IF OBJECT_ID('dbo.meta') IS NULL
CREATE TABLE dbo.meta (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    data NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data) = 1),
    sort_order FLOAT NULL,
    updated_at BIGINT NOT NULL,
    deleted BIT NOT NULL DEFAULT 0
);
GO

-- Request numbers: one counter per form prefix per year, taken inside a transaction so two
-- people sending the same form at once never get the same number.
IF OBJECT_ID('dbo.request_numbers') IS NULL
CREATE TABLE dbo.request_numbers (
    prefix NVARCHAR(30) NOT NULL,
    year INT NOT NULL,
    last_no INT NOT NULL,
    PRIMARY KEY (prefix, year)
);
GO

-- Sign-ins still in effect (Task 2). id = SHA-256 of the cookie's token, never the token itself.
IF OBJECT_ID('dbo.sessions') IS NULL
CREATE TABLE dbo.sessions (
    id NVARCHAR(100) NOT NULL PRIMARY KEY,
    email NVARCHAR(200) NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL
);
GO

-- The last updated_at given out per table. Writes to one table take this row's lock in turn, so
-- updated_at only goes up and a change is committed before any later one: a poll that asks for
-- "changed since T" never misses a row.
IF OBJECT_ID('dbo.write_clock') IS NULL
CREATE TABLE dbo.write_clock (
    table_name NVARCHAR(50) NOT NULL PRIMARY KEY,
    last_ms BIGINT NOT NULL
);
GO
INSERT INTO dbo.write_clock (table_name, last_ms)
SELECT t.name, 0
FROM (VALUES ('requests'), ('request_drafts'), ('files'), ('notifications'), ('team_tasks'),
             ('menu_permissions'), ('workflows'), ('employees'), ('kb_articles'), ('vendors'), ('request_history'), ('meta')) AS t(name)
WHERE NOT EXISTS (SELECT 1 FROM dbo.write_clock c WHERE c.table_name = t.name);
GO

-- Indexes: "changed since" polls, and the permission columns read per signed-in user.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_requests_updated') CREATE INDEX ix_requests_updated ON dbo.requests (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_request_history_updated') CREATE INDEX ix_request_history_updated ON dbo.request_history (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_request_history_request') CREATE INDEX ix_request_history_request ON dbo.request_history (request_id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_requests_requestor') CREATE INDEX ix_requests_requestor ON dbo.requests (requestor_email);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_requests_approver') CREATE INDEX ix_requests_approver ON dbo.requests (current_approver_email);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_request_drafts_updated') CREATE INDEX ix_request_drafts_updated ON dbo.request_drafts (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_request_drafts_owner') CREATE INDEX ix_request_drafts_owner ON dbo.request_drafts (created_by);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_files_updated') CREATE INDEX ix_files_updated ON dbo.files (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_files_owner') CREATE INDEX ix_files_owner ON dbo.files (owner_kind, owner_id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_notifications_updated') CREATE INDEX ix_notifications_updated ON dbo.notifications (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_notifications_recipient') CREATE INDEX ix_notifications_recipient ON dbo.notifications (recipient_email);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_team_tasks_updated') CREATE INDEX ix_team_tasks_updated ON dbo.team_tasks (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_menu_permissions_updated') CREATE INDEX ix_menu_permissions_updated ON dbo.menu_permissions (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_workflows_updated') CREATE INDEX ix_workflows_updated ON dbo.workflows (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_employees_updated') CREATE INDEX ix_employees_updated ON dbo.employees (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_employees_email') CREATE INDEX ix_employees_email ON dbo.employees (email);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_kb_articles_updated') CREATE INDEX ix_kb_articles_updated ON dbo.kb_articles (updated_at);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_vendors_tax_id') CREATE INDEX ix_vendors_tax_id ON dbo.vendors (tax_id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_sessions_expires') CREATE INDEX ix_sessions_expires ON dbo.sessions (expires_at);
GO
