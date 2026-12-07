-- Create the two application roles on a hosted Postgres (Neon etc.). Run once as the provider's admin role:
--   psql "$ADMIN_URL" -v owner_pw="'...'" -v user_pw="'...'" -f infra/postgres/roles.sql
-- app_owner runs migrations; app_user is what the API connects as and can never bypass row-level security.
CREATE ROLE app_owner LOGIN PASSWORD :owner_pw NOBYPASSRLS;
CREATE ROLE app_user LOGIN PASSWORD :user_pw NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT app_owner TO CURRENT_USER;
GRANT CONNECT ON DATABASE neondb TO app_owner, app_user;
ALTER SCHEMA public OWNER TO app_owner;
GRANT USAGE ON SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;
