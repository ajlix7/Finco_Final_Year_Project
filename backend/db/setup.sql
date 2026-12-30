-- FincoERP: one-time database setup.
--
-- Run once on each PostgreSQL server, as a superuser (for example postgres):
--
--   psql -h localhost -U postgres -f db/setup.sql
--
-- It asks for two new passwords. Nothing secret is stored in this file.
-- To run it without prompts (for example in a script), pass them in:
--
--   psql -U postgres -v owner_pw=... -v app_pw=... -f db/setup.sql
--
-- It creates:
--   finco_owner  owns the tables and runs the migrations
--   finco_app    used by the API at run time. Migration 011 gives it
--                SELECT, INSERT and UPDATE only: it can never delete a row,
--                and it can only add rows to the audit trail.
--   finco_dev    the development database
--   finco_test   the database used by the automated tests
--
-- Safe to run again: anything that already exists is left alone
-- (existing passwords are not changed).

\set ON_ERROR_STOP on

\if :{?owner_pw}
\else
  \prompt 'New password for finco_owner: ' owner_pw
\endif
\if :{?app_pw}
\else
  \prompt 'New password for finco_app: ' app_pw
\endif

SELECT format('CREATE ROLE finco_owner LOGIN PASSWORD %L', :'owner_pw')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'finco_owner') \gexec

SELECT format('CREATE ROLE finco_app LOGIN PASSWORD %L', :'app_pw')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'finco_app') \gexec

SELECT 'CREATE DATABASE finco_dev OWNER finco_owner ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'finco_dev') \gexec

SELECT 'CREATE DATABASE finco_test OWNER finco_owner ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'finco_test') \gexec

-- Only the two FincoERP roles may connect to these databases.
REVOKE CONNECT ON DATABASE finco_dev, finco_test FROM PUBLIC;
GRANT CONNECT ON DATABASE finco_dev, finco_test TO finco_owner, finco_app;

-- The app role can see the schema but cannot create objects in it.
\connect finco_dev
GRANT USAGE ON SCHEMA public TO finco_app;

\connect finco_test
GRANT USAGE ON SCHEMA public TO finco_app;

\echo 'FincoERP setup complete: roles finco_owner and finco_app, databases finco_dev and finco_test.'
