-- Create user and databases for Twiggy
-- Run with: psql -U postgres -p 5433 -f scripts/setup_local_pg.sql

-- Drop databases if they exist (to recreate cleanly)
DROP DATABASE IF EXISTS twiggy;
DROP DATABASE IF EXISTS twiggy_test;

-- Create databases
CREATE DATABASE twiggy;
CREATE DATABASE twiggy_test;

-- Grant privileges to the current user (postgres or your admin user)
-- Note: You'll be using your existing PostgreSQL admin credentials
